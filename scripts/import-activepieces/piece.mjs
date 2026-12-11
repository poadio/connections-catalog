// Analyse d'une pièce Activepieces : métadonnées, authentification, appel libre, appel de test, actions.
// Renvoie un type de connexion du catalogue (objet prêt à écrire en YAML) et le détail de ce qui a été écarté.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { SCHEMA_PATH } from '../lib/catalog.mjs';
import { validateSchema } from '../lib/schema.mjs';
import { coerceParams, renderAction } from '../../test/lib/render.mjs';
import { AS_TEXT, AuthObj, AuthRef, Base64, Ext, Fn, Interpreter, Item, JsonOf, Mapped, Opaque, Param, Resp, RespBody, ThrowSignal, Tpl, Unsupported, keyParam } from './interp.mjs';

export const CATEGORIES = {
  ARTIFICIAL_INTELLIGENCE: 'ai',
  UNIVERSAL_AI: 'ai',
  PRODUCTIVITY: 'productivity',
  MARKETING: 'marketing',
  COMMUNICATION: 'communication',
  SALES_AND_CRM: 'sales-crm',
  DEVELOPER_TOOLS: 'developer-tools',
  CONTENT_AND_FILES: 'content-files',
  BUSINESS_INTELLIGENCE: 'business-intelligence',
  COMMERCE: 'commerce',
  FORMS_AND_SURVEYS: 'forms-surveys',
  ACCOUNTING: 'accounting',
  CUSTOMER_SUPPORT: 'customer-support',
  PAYMENT_PROCESSING: 'payments',
  HUMAN_RESOURCES: 'human-resources',
};
const CONNECTION_TYPES = { SecretText: 'SECRET_TEXT', CustomAuth: 'CUSTOM_AUTH', OAuth2: 'OAUTH2', BasicAuth: 'BASIC_AUTH' };
const VARIANT_ORDER = ['SecretText', 'CustomAuth', 'BasicAuth', 'OAuth2'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const SCHEMA = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));

/** Valeurs factices de l'authentification (aucune vraie clé n'existe dans ce dépôt). */
export const FAKE = { secret: 'faux-secret-0123456789', token: 'faux-jeton-oauth-0123', username: 'faux-identifiant', password: 'faux-mot-de-passe' };

export const snake = (s) =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

const fail = (code, detail) => {
  throw new Unsupported(code, detail);
};
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const clip = (s, n) => {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 20)).replace(/[\s,;:.]+$/, '')}…`;
};

// --- Lecture de la pièce ----------------------------------------------------------------------------------------

/** Licence d'une pièce : refus si son package.json ou un fichier LICENSE de la pièce dit autre chose que MIT. */
export function pieceLicense(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (pkg.license && !/^MIT$/i.test(pkg.license)) return { ok: false, detail: `package.json : licence ${pkg.license}` };
  for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE']) {
    const f = join(dir, name);
    if (existsSync(f) && !/\bMIT\b/.test(readFileSync(f, 'utf8'))) return { ok: false, detail: `${name} : licence autre que MIT` };
  }
  return { ok: true, version: pkg.version, name: pkg.name };
}

/** Le nœud `createPiece({...})` de src/index.ts. */
function findPieceCall(interp, mod) {
  let found = null;
  const visit = (node) => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      try {
        const callee = interp.lookup(node.expression.text, interp.moduleScope(mod));
        if (callee instanceof Ext && callee.name === 'createPiece' && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
          found = node.arguments[0];
          return;
        }
      } catch {
        // nom non résolu : ce n'est pas l'appel cherché
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(mod.sf);
  return found;
}

/** Valeur d'une propriété d'un littéral objet, évaluée seule (une propriété illisible n'empêche pas les autres). */
function propNode(obj, key) {
  return obj.properties.find((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name && (p.name.text === key));
}
function evalProp(interp, mod, obj, key) {
  const p = propNode(obj, key);
  if (!p) return undefined;
  const scope = interp.moduleScope(mod);
  return ts.isShorthandPropertyAssignment(p) ? interp.lookup(p.name.text, scope) : interp.eval(p.initializer, scope);
}
/** Éléments d'une liste (actions, triggers), chacun évalué seul. */
function evalList(interp, mod, obj, key) {
  const p = propNode(obj, key);
  if (!p) return [];
  const scope = interp.moduleScope(mod);
  const init = ts.isShorthandPropertyAssignment(p) ? null : p.initializer;
  if (init && ts.isArrayLiteralExpression(init)) {
    const out = [];
    for (const el of init.elements) {
      if (ts.isSpreadElement(el)) {
        try {
          const v = interp.eval(el.expression, scope);
          for (const x of Array.isArray(v) ? v : []) out.push({ value: x });
        } catch (e) {
          out.push({ error: e, text: el.getText().slice(0, 80) });
        }
        continue;
      }
      try {
        out.push({ value: interp.eval(el, scope), text: el.getText().slice(0, 80) });
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
        out.push({ error: e, text: el.getText().slice(0, 80) });
      }
    }
    return out;
  }
  try {
    const v = evalProp(interp, mod, obj, key);
    return (Array.isArray(v) ? v : []).map((x) => ({ value: x }));
  } catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    return [{ error: e, text: key }];
  }
}

// --- Analyse ----------------------------------------------------------------------------------------------------

/**
 * Analyse la pièce du dossier `dir` (le dossier community/<nom>). `tr` traduit un texte anglais (fr.json).
 * Renvoie { piece, version, status, reason, meta, type, actions, triggers, fixture }.
 */
export function analyzePiece(dir, name, tr) {
  const out = { piece: name, status: 'ecarte', actions: [], triggers: [] };
  const lic = pieceLicense(dir);
  if (!lic.ok) return { ...out, reason: { code: 'licence', detail: lic.detail } };
  out.version = lic.version;
  const interp = new Interpreter(dir);
  let mod;
  try {
    mod = interp.load(join(dir, 'src', 'index.ts'));
  } catch (e) {
    return { ...out, reason: reasonOf(e) };
  }
  const obj = findPieceCall(interp, mod);
  if (!obj) return { ...out, reason: { code: 'piece_introuvable', detail: 'createPiece absent de src/index.ts' } };

  const meta = {};
  for (const key of ['displayName', 'description', 'categories', 'auth']) {
    try {
      meta[key] = evalProp(interp, mod, obj, key);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      meta[`${key}Error`] = e;
    }
  }
  out.meta = { displayName: meta.displayName, description: meta.description, categories: (Array.isArray(meta.categories) ? meta.categories : []).map((c) => CATEGORIES[c]).filter(Boolean) };
  out.meta.categories = [...new Set(out.meta.categories)];

  // Déclencheurs : listés pour un lot suivant (webhooks entrants, sondage)
  for (const t of evalList(interp, mod, obj, 'triggers')) {
    if (t.error) out.triggers.push({ name: t.text, strategy: 'illisible' });
    else if (isObj(t.value)) out.triggers.push({ name: t.value.name, label: t.value.displayName, strategy: t.value.type ?? 'inconnue' });
  }
  const actions = evalList(interp, mod, obj, 'actions');
  if (typeof meta.displayName !== 'string') return { ...out, reason: { code: 'piece_illisible', detail: 'displayName' } };
  if (meta.authError) return { ...out, reason: { code: 'auth_illisible', detail: meta.authError.message } };
  const capi = actions.find((a) => a.value?.__createCustomApiCallAction)?.value;
  if (!capi) return { ...out, reason: { code: 'sans_appel_libre', detail: 'pas de createCustomApiCallAction : adresse de base et authentification inconnues' }, actions: actionList(actions) };
  if (!meta.auth || meta.auth.__auth === 'None') return { ...out, reason: { code: 'sans_auth', detail: 'pièce sans authentification' } };

  // Variantes d'authentification, dans l'ordre de préférence ; la première qui se convertit est retenue
  const raw = (Array.isArray(meta.auth) ? meta.auth : [meta.auth]).filter((a) => isObj(a) && a.__auth);
  const variants = raw
    .map((a) => ({ kind: a.__auth, def: a, connectionType: CONNECTION_TYPES[a.__auth], fields: a.__auth === 'CustomAuth' ? Object.keys(a.props ?? {}) : [] }))
    .sort((a, b) => VARIANT_ORDER.indexOf(a.kind) - VARIANT_ORDER.indexOf(b.kind));
  let ctx = null;
  const tried = [];
  for (const v of variants) {
    if (!VARIANT_ORDER.includes(v.kind)) {
      tried.push({ kind: v.kind, code: 'auth_non_prise_en_charge', detail: v.kind });
      continue;
    }
    try {
      ctx = buildAuth(interp, v, capi, tr);
      break;
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      tried.push({ kind: v.kind, code: e.code, detail: e.detail });
    }
  }
  if (!ctx) {
    const first = tried[0] ?? { code: 'auth_non_prise_en_charge', detail: '' };
    return { ...out, reason: { code: first.code, detail: `${first.kind ?? ''}${first.detail ? ` : ${first.detail}` : ''}${tried.length > 1 ? ` (+ ${tried.slice(1).map((t) => `${t.kind} : ${t.code}`).join(', ')})` : ''}` }, actions: actionList(actions) };
  }
  ctx.pieceName = name;
  ctx.tr = tr;
  ctx.interp = interp;
  out.authVariant = ctx.variant.kind;

  // Actions
  const used = new Set(['http_request']);
  const converted = [];
  const fixtures = [];
  for (const a of actions) {
    if (a.value?.__createCustomApiCallAction) continue;
    if (a.error) {
      out.actions.push({ id: a.text, status: 'ecartee', reason: reasonOf(a.error) });
      continue;
    }
    const def = a.value;
    if (!isObj(def) || !def.__createAction) {
      out.actions.push({ id: a.text, status: 'ecartee', reason: { code: 'action_illisible', detail: '' } });
      continue;
    }
    try {
      const r = convertAction(ctx, def, used);
      converted.push(r.action);
      READ_ACTIONS.set(r.action, ['READ', 'SEARCH'].includes(def.classification));
      fixtures.push({ id: r.action.id, cases: r.cases });
      out.actions.push({ id: r.action.id, name: def.name, status: 'convertie' });
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      out.actions.push({ id: def.name, label: def.displayName, status: 'ecartee', reason: { ...reasonOf(e), at: interp.where() } });
    }
  }

  // Appel de test
  let test;
  try {
    test = buildTest(ctx, converted, actions.filter((a) => isObj(a.value) && a.value.__createAction).map((a) => a.value));
  } catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    return { ...out, reason: { code: 'pas_de_test', detail: e.message } };
  }

  out.status = 'converti';
  out.type = buildType(ctx, out, converted, test.spec, lic.version);
  out.fixture = { id: null, piece: name, version: lic.version, auth: ctx.fixtureAuth, fields: ctx.fixtureFields, test: test.expected, actions: fixtures };
  return out;
}

function actionList(actions) {
  return actions.filter((a) => !a.value?.__createCustomApiCallAction).map((a) => ({ id: a.value?.name ?? a.text, label: a.value?.displayName, status: 'ecartee', reason: { code: 'piece_ecartee', detail: '' } }));
}
export function reasonOf(e) {
  if (e instanceof Unsupported) return { code: e.code, detail: String(e.detail ?? '').slice(0, 200) };
  return { code: 'erreur', detail: String(e?.message ?? e).slice(0, 200) };
}

// --- Authentification et adresse de base ------------------------------------------------------------------------

/** Forme d'une valeur d'authentification : { prefix, ref } ou { basic: { user, pass } }. */
function authForm(v) {
  if (v instanceof AuthRef) return { prefix: '', ref: v.name };
  if (v instanceof Base64) return { base64: v.of };
  if (v instanceof Tpl) {
    const parts = v.parts;
    if (parts.length === 2 && typeof parts[0] === 'string' && parts[1] instanceof AuthRef) return { prefix: parts[0], ref: parts[1].name };
    if (parts.length === 2 && typeof parts[0] === 'string' && parts[1] instanceof Base64) return { prefix: parts[0], base64: parts[1].of };
    if (parts.some((p) => p instanceof AuthRef || p instanceof Base64)) fail('auth_forme', 'secret entouré de texte');
  }
  return null;
}
function basicOf(of) {
  const parts = of instanceof Tpl ? of.parts : [of];
  if (parts.length === 3 && parts[0] instanceof AuthRef && parts[1] === ':' && parts[2] instanceof AuthRef) return { user: parts[0].name, pass: parts[2].name };
  if (parts.length === 2 && parts[0] instanceof AuthRef && parts[1] === ':') fail('basic_cle_seule', 'Basic avec la clé en identifiant et un mot de passe vide');
  fail('basic_forme', 'Basic d’une forme inconnue');
}
const lowerKeys = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]));

/** Un hôte public sûr (pas d'adresse IP, pas de localhost). */
function safeHost(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    fail('adresse_invalide', url);
  }
  if (u.protocol !== 'https:') fail('adresse_non_https', url);
  if (u.username || u.password) fail('adresse_identifiants', url);
  if (u.port) fail('adresse_port', url);
  const h = u.hostname;
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h)) fail('hote_invalide', h);
  if (/(^|\.)(localhost|local|internal|example|test)$/.test(h)) fail('hote_invalide', h);
  return h;
}

function buildAuth(interp, variant, capi, tr) {
  const oauthHosts = [];
  interp.mode = 'sym';
  interp.lenient = false;
  interp.guards = [];
  const auth = new AuthObj(variant);
  const def = variant.def;
  if (variant.kind === 'OAuth2') {
    if (typeof def.authUrl !== 'string' || typeof def.tokenUrl !== 'string') fail('oauth2_adresse_calculee', 'authUrl ou tokenUrl non fixe');
    // Adresses calculées (chantier OAuth, lot 3) : {tenant_id}, {region}… pris dans les champs non secrets de la
    // connexion (texte ou liste) et traduits en {{champ}} ; un champ dans le nom d'hôte n'en remplace que le premier
    // label (https://{sub}.demo.io → hôte *.demo.io déclaré). Un champ que les adresses n'emploient pas : écarté.
    const used = [...new Set([...(def.authUrl + def.tokenUrl).matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]))];
    for (const [k, p] of Object.entries(def.props ?? {})) {
      if (!used.includes(k)) fail('oauth2_props', `champ supplémentaire hors des adresses : ${k}`);
      if (!['ShortText', 'StaticDropdown'].includes(p?.__prop)) fail('oauth2_props', `champ ${k} : ${p?.__prop ?? '?'}`);
      if (p.__prop === 'StaticDropdown' && (p.options?.options ?? []).some((o) => typeof o.value !== 'string')) fail('oauth2_props', `liste ${k}`);
    }
    for (const k of used) if (!def.props?.[k]) fail('oauth2_adresse_calculee', `{${k}} n’est pas un champ de la connexion`);
    oauthHosts.length = 0;
    for (const u of [def.authUrl, def.tokenUrl]) {
      if (/\{[^}]*$|^[^{]*\}/.test(u)) fail('oauth2_adresse_calculee', u);
      const m = /^https:\/\/([^/]+)/.exec(u);
      const hostPart = m ? m[1] : '';
      if (/\{/.test(hostPart) && !/^\{[A-Za-z_][A-Za-z0-9_]*\}\.[^{}]+$/.test(hostPart)) fail('oauth2_adresse_calculee', `hôte ${hostPart}`);
      const h = safeHost(u.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, 'x'));
      if (/\{/.test(hostPart)) {
        if (h.split('.').length < 3) fail('oauth2_adresse_calculee', `hôte ${hostPart} : domaine trop court pour *.`);
        oauthHosts.push(`*.${h.split('.').slice(1).join('.')}`);
      }
    }
    if (def.grantType && def.grantType !== 'authorization_code' && def.grantType !== 'AUTHORIZATION_CODE') fail('oauth2_grant', String(def.grantType));
    if (!Array.isArray(def.scope) || def.scope.some((s) => typeof s !== 'string')) fail('oauth2_scopes', 'scopes non fixes');
    // Le générique OAuth 2 demande ses portées : une application sans portée ne s'y exprime pas
    if (!def.scope.length) fail('oauth2_scopes', 'aucune portée déclarée');
    if (def.discovery) fail('oauth2_discovery');
    if (def.extra && Object.values(def.extra).some((v) => typeof v !== 'string')) fail('oauth2_extra');
  }

  // Adresse de base
  let base = capi.baseUrl;
  if (base instanceof Fn) base = interp.callFn(base, [auth]);
  if (base instanceof Tpl) {
    const p = base.parts;
    const field = p.find((x) => x instanceof AuthRef);
    if (field) fail(variant.kind === 'CustomAuth' && p[0] instanceof AuthRef && p.length <= 2 ? 'adresse_saisie' : 'hote_variable', `adresse de base calculée depuis le champ « ${field.name} »`);
    fail('hote_variable', 'adresse de base calculée');
  }
  if (typeof base !== 'string') fail('hote_variable', 'adresse de base non fixe');
  base = base.replace(/\/+$/, '');
  const host = safeHost(base);

  // Authentification posée par l'appel libre
  if (!(capi.authMapping instanceof Fn)) fail('auth_absente', 'appel libre sans authMapping');
  const mapping = interp.callFn(capi.authMapping, [auth, {}]);
  if (!isObj(mapping)) fail('auth_forme', 'authMapping ne rend pas un objet');
  const location = capi.authLocation ?? 'headers';
  const secrets = [];
  const extraHeaders = {};
  let sig = null;
  for (const [k, v] of Object.entries(mapping)) {
    const form = authForm(v);
    const lk = k.toLowerCase();
    if (form) {
      secrets.push({ name: k, form });
      continue;
    }
    if (typeof v === 'string') {
      if (location === 'queryParams') fail('auth_forme', 'paramètre fixe dans l’authentification par l’adresse');
      if ((lk === 'content-type' && /json/.test(v)) || (lk === 'accept' && /^application\/json/.test(v))) continue;
      if (lk === 'content-type') fail('corps_non_json', v);
      extraHeaders[k] = v;
      continue;
    }
    if (v === undefined) continue;
    fail('auth_forme', `valeur d’en-tête ${k} non fixe`);
  }
  if (secrets.length === 0) fail('auth_absente', 'aucun secret posé par authMapping');
  if (secrets.length > 1) {
    // Champs non secrets d'une CustomAuth recopiés en en-têtes {{champ}} ; un seul secret au plus
    if (variant.kind !== 'CustomAuth') fail('plusieurs_secrets', secrets.map((s) => s.name).join(', '));
    const props = def.props ?? {};
    const isSecretProp = (ref) => props[ref]?.__auth === 'SecretText' || props[ref]?.__prop === 'SecretText';
    const secretOnes = secrets.filter((s) => !s.form.ref || isSecretProp(s.form.ref) || s.form.base64);
    const plain = secrets.filter((s) => !secretOnes.includes(s));
    if (secretOnes.length !== 1) fail('plusieurs_secrets', secrets.map((s) => s.name).join(', '));
    for (const s of plain) {
      if (s.form.prefix || location !== 'headers') fail('plusieurs_secrets', s.name);
      extraHeaders[s.name] = `{{${snake(s.form.ref)}}}`;
    }
    secrets.splice(0, secrets.length, ...secretOnes);
  }
  const [{ name: hname, form }] = secrets;
  const fields = [];
  const fixtureFields = {};
  const fixtureAuth = {};
  let authYaml;
  let ext;
  const secretField = (ref) => {
    if (variant.kind === 'SecretText') {
      if (ref !== 'secret') fail('auth_forme', ref);
      return { key: 'api_key', label: clip(tr(def.displayName) ?? 'Clé d’API', 80), hint: clip(tr(def.description), 400) };
    }
    if (variant.kind === 'CustomAuth') {
      const p = (def.props ?? {})[ref];
      if (!p) fail('auth_forme', ref);
      return { key: snake(ref), label: clip(tr(p.displayName) ?? ref, 80), hint: clip(tr(p.description), 400) };
    }
    if (variant.kind === 'OAuth2') {
      if (ref !== 'token') fail('auth_forme', ref);
      return null;
    }
    fail('auth_forme', ref);
  };

  if (location === 'queryParams') {
    if (form.prefix || form.base64) fail('auth_forme', 'préfixe dans l’adresse');
    const f = secretField(form.ref);
    sig = { kind: 'query', name: hname, ref: form.ref };
    ext = 'generique-query';
    fields.push({ ...f, kind: 'secret', required: true });
    authYaml = { type: 'query', secret: f.key, param: hname };
  } else if (form.base64 !== undefined || variant.kind === 'BasicAuth') {
    const b = form.base64 !== undefined ? basicOf(form.base64) : null;
    if (!b || hname.toLowerCase() !== 'authorization' || form.prefix !== 'Basic ') fail('basic_forme', `${hname}: ${form.prefix ?? ''}…`);
    sig = { kind: 'basic', user: b.user, pass: b.pass };
    ext = 'generique-basic';
    if (variant.kind === 'BasicAuth') {
      if (b.user !== 'username' || b.pass !== 'password') fail('basic_forme', 'champs inversés');
      fields.push({ key: 'username', label: clip(tr(def.username?.displayName) ?? 'Identifiant', 80), kind: 'text', required: true, hint: clip(tr(def.username?.description), 400) });
      fields.push({ key: 'password', label: clip(tr(def.password?.displayName) ?? 'Mot de passe', 80), kind: 'secret', required: true, hint: clip(tr(def.password?.description), 400) });
      authYaml = { type: 'basic', username: 'username', password: 'password' };
    } else if (variant.kind === 'CustomAuth') {
      const props = def.props ?? {};
      if (props[b.user]?.__auth === 'SecretText' || props[b.user]?.__prop === 'SecretText') fail('basic_forme', 'identifiant secret');
      const u = props[b.user];
      const p = props[b.pass];
      if (!u || !p) fail('basic_forme', 'champs inconnus');
      fields.push({ key: snake(b.user), label: clip(tr(u.displayName) ?? b.user, 80), kind: 'text', required: true, hint: clip(tr(u.description), 400) });
      fields.push({ key: snake(b.pass), label: clip(tr(p.displayName) ?? b.pass, 80), kind: 'secret', required: true, hint: clip(tr(p.description), 400) });
      authYaml = { type: 'basic', username: snake(b.user), password: snake(b.pass) };
    } else fail('basic_cle_seule', variant.kind);
  } else if (variant.kind === 'OAuth2') {
    if (hname.toLowerCase() !== 'authorization' || form.prefix !== 'Bearer ' || form.ref !== 'token') fail('oauth2_pas_bearer', `${hname}: ${form.prefix}…`);
    sig = { kind: 'header', name: 'authorization', prefix: 'Bearer ', ref: 'token' };
    ext = 'generique-oauth2';
    const service = def.displayName && def.displayName !== 'Connection' ? tr(def.displayName) : null;
    fields.push({ key: 'client_id', label: 'Identifiant client OAuth', kind: 'text', required: true, hint: 'L’identifiant de l’application OAuth créée chez le service ; l’adresse de rappel à déclarer est montrée par poad.' });
    fields.push({ key: 'client_secret', label: 'Secret client OAuth', kind: 'secret', required: true });
    // Champs des adresses calculées (texte ou liste), non secrets
    for (const [k, p] of Object.entries(def.props ?? {})) {
      const opts = p.__prop === 'StaticDropdown' ? (p.options?.options ?? []) : null;
      fields.push({ key: snake(k), label: clip(tr(p.displayName) ?? k, 80), kind: opts ? 'select' : 'text', required: true, hint: clip(tr(p.description), 400), ...(opts ? { options: opts.map((o) => ({ value: o.value, label: clip(tr(o.label) ?? o.value, 80) })) } : {}) });
      fixtureFields[snake(k)] = opts?.length ? opts[0].value : `faux-${snake(k)}`;
    }
    void service;
    authYaml = {
      type: 'oauth2',
      client_id: 'client_id',
      client_secret: 'client_secret',
      authorize_url: def.authUrl.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, k) => `{{${snake(k)}}}`),
      token_url: def.tokenUrl.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, k) => `{{${snake(k)}}}`),
      scopes: def.scope.length ? def.scope : undefined,
      client_auth: def.authorizationMethod === 'HEADER' ? 'basic' : def.authorizationMethod === 'BODY' ? 'body' : undefined,
      authorize_params: { ...(def.extra ?? {}), ...(['consent', 'login', 'none'].includes(def.prompt) ? { prompt: def.prompt } : {}) },
      pkce: def.pkce === true,
    };
    if (!Object.keys(authYaml.authorize_params).length) delete authYaml.authorize_params;
    if (!def.scope.length) delete authYaml.scopes;
    if (authYaml.client_auth === undefined) delete authYaml.client_auth;
  } else {
    const f = secretField(form.ref);
    if (hname.toLowerCase() === 'authorization' && form.prefix === 'Bearer ') {
      sig = { kind: 'header', name: 'authorization', prefix: 'Bearer ', ref: form.ref };
      ext = 'generique-bearer';
      authYaml = { secret: f.key };
    } else {
      if (!/^[A-Za-z0-9-]{1,60}$/.test(hname)) fail('auth_forme', `en-tête ${hname}`);
      sig = { kind: 'header', name: hname.toLowerCase(), prefix: form.prefix, ref: form.ref };
      ext = 'generique-header';
      authYaml = { type: 'header', secret: f.key, header: hname, ...(form.prefix ? { prefix: form.prefix } : {}) };
    }
    fields.push({ ...f, kind: 'secret', required: true });
  }

  // Champs non secrets recopiés en en-têtes
  for (const [k, v] of Object.entries(extraHeaders)) {
    const m = /^\{\{([a-z0-9_]+)\}\}$/.exec(v);
    if (!m) continue;
    const ref = Object.keys(def.props ?? {}).find((x) => snake(x) === m[1]);
    const p = def.props[ref];
    const opts = p.__prop === 'StaticDropdown' ? (p.options?.options ?? []) : null;
    if (opts && opts.some((o) => typeof o.value !== 'string')) fail('auth_forme', `liste ${ref}`);
    fields.push({ key: m[1], label: clip(tr(p.displayName) ?? ref, 80), kind: opts ? 'select' : 'text', required: true, hint: clip(tr(p.description), 400), ...(opts ? { options: opts.map((o) => ({ value: o.value, label: clip(tr(o.label) ?? o.value, 80) })) } : {}) });
    fixtureFields[m[1]] = opts ? opts[0].value : `faux-${m[1]}`;
    void k;
  }
  for (const f of fields) {
    if (f.key in fixtureFields) continue;
    if (f.key === 'client_id') fixtureFields.client_id = 'faux-client';
    else if (f.key === 'client_secret') fixtureFields.client_secret = 'faux-secret-client';
    else if (f.kind === 'secret') fixtureFields[f.key] = FAKE.secret;
    else fixtureFields[f.key] = f.key === 'username' || authYaml.username === f.key ? FAKE.username : `faux-${f.key}`;
  }
  if (variant.kind === 'OAuth2') fixtureAuth.token = FAKE.token;
  for (const f of fields) if (f.hint === undefined) delete f.hint;

  // Objet d'authentification concret (code d'Activepieces) : mêmes valeurs factices
  const concreteProps = {};
  for (const k of variant.fields) {
    const p = def.props[k];
    const snakeKey = snake(k);
    if (snakeKey in fixtureFields) concreteProps[k] = fixtureFields[snakeKey];
    else concreteProps[k] = p?.__prop === 'StaticDropdown' ? p.options?.options?.[0]?.value : `inutilise-${k}`;
  }
  const concrete =
    variant.kind === 'SecretText'
      ? { type: 'SECRET_TEXT', secret_text: fixtureFields.api_key, [AS_TEXT]: fixtureFields.api_key }
      : variant.kind === 'OAuth2'
        ? { type: 'OAUTH2', access_token: FAKE.token, data: {}, props: Object.fromEntries(Object.keys(def.props ?? {}).map((k) => [k, fixtureFields[snake(k)]])) }
        : variant.kind === 'BasicAuth'
          ? { type: 'BASIC_AUTH', username: fixtureFields.username, password: fixtureFields.password }
          : { type: 'CUSTOM_AUTH', props: concreteProps, ...concreteProps };

  return { variant, auth, base, host, oauthHosts: [...new Set(oauthHosts)], sig, ext, fields, authYaml, extraHeaders, fixtureFields, fixtureAuth, concrete, capi };
}

// --- Requêtes ---------------------------------------------------------------------------------------------------

/** Signature d'authentification d'une requête symbolique ; null si aucune. Retire les en-têtes d'authentification. */
function requestAuth(ctx, req, headers) {
  const found = [];
  if (isObj(req.authentication)) {
    const a = req.authentication;
    if (a.type === 'BEARER_TOKEN') {
      const f = authForm(a.token);
      if (!f || f.prefix) fail('auth_differente', 'jeton porteur d’une forme inconnue');
      found.push({ kind: 'header', name: 'authorization', prefix: 'Bearer ', ref: f.ref });
    } else if (a.type === 'BASIC') {
      if (!(a.username instanceof AuthRef) || !(a.password instanceof AuthRef)) fail('auth_differente', 'Basic d’une forme inconnue');
      found.push({ kind: 'basic', user: a.username.name, pass: a.password.name });
    } else fail('auth_differente', String(a.type));
  }
  for (const [k, v] of Object.entries(headers)) {
    const form = authForm(v);
    if (!form) continue;
    delete headers[k];
    if (form.base64 !== undefined) {
      if (k.toLowerCase() !== 'authorization' || form.prefix !== 'Basic ') fail('auth_differente', k);
      const b = basicOf(form.base64);
      found.push({ kind: 'basic', user: b.user, pass: b.pass });
    } else found.push({ kind: 'header', name: k.toLowerCase(), prefix: form.prefix, ref: form.ref });
  }
  return found;
}
const sameSig = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Traduit une requête symbolique en morceaux d'action : { method, path, query, headers, body, uses }.
 * `uses` : Map nom AP → { inPath, fallbacks: Set }.
 */
function requestToSpec(ctx, req) {
  if (!isObj(req)) fail('requete', 'forme inconnue');
  const uses = new Map();
  const use = (p, inPath = false, inBody = false) => {
    if (!uses.has(p.name)) uses.set(p.name, { inPath: false, fallbacks: new Set(), textInBody: false, numeric: false });
    const u = uses.get(p.name);
    if (inPath) u.inPath = true;
    // mis en texte dans le corps : poad enverrait la valeur typée (nombre, booléen) là où Activepieces envoie un texte
    if (inBody && p.stringified) u.textInBody = true;
    if (p.numeric) u.numeric = true;
    if (p.fallback !== undefined) u.fallbacks.add(JSON.stringify(p.fallback));
    return snake(p.name);
  };
  const method = req.method;
  if (typeof method !== 'string' || !METHODS.includes(method.toUpperCase())) fail('methode', String(method instanceof Param ? `paramètre ${method.name}` : method));
  if (req.responseType && req.responseType !== 'json') fail('reponse_binaire', String(req.responseType));
  for (const k of Object.keys(req)) if (!['method', 'url', 'headers', 'queryParams', 'body', 'authentication', 'timeout', 'retries', 'responseType', 'followRedirects', 'redactBodyInErrors'].includes(k)) fail('requete', `option ${k}`);

  // Adresse : l'adresse de base, puis un chemin relatif
  const parts = req.url instanceof Tpl ? [...req.url.parts] : [req.url];
  if (typeof parts[0] !== 'string') fail('url_hors_base', 'adresse qui ne commence pas par un texte fixe');
  if (!parts[0].startsWith(ctx.base)) fail('url_hors_base', parts[0].slice(0, 80));
  parts[0] = parts[0].slice(ctx.base.length);
  if (parts[0] !== '' && !/^[/?]/.test(parts[0])) fail('url_hors_base', `${ctx.base}${parts[0]}`.slice(0, 80));
  if (parts[0] === '' && parts.length > 1) fail('url_hors_base', 'chemin calculé collé à l’adresse de base');
  // Séparer le chemin des paramètres d'adresse écrits dans l'URL
  let path = '';
  const urlQuery = [];
  let inQuery = false;
  let entry = [];
  for (const p of parts) {
    if (typeof p === 'string') {
      let s = p;
      if (!inQuery) {
        const i = s.indexOf('?');
        if (i === -1) {
          path += s;
          continue;
        }
        path += s.slice(0, i);
        s = s.slice(i + 1);
        inQuery = true;
      }
      const chunks = s.split('&');
      chunks.forEach((c, i) => {
        if (i > 0) {
          urlQuery.push(entry);
          entry = [];
        }
        if (c) entry.push(c);
      });
      continue;
    }
    if (p instanceof Param) {
      if (inQuery) entry.push(p);
      else path += `{{${use(p, true)}}}`;
      continue;
    }
    fail(p instanceof AuthRef ? 'secret_dans_url' : 'url_calculee', p?.constructor?.name ?? typeof p);
  }
  if (entry.length) urlQuery.push(entry);
  if (path === '') path = '/';
  if (/#|\s/.test(path)) fail('url_calculee', path);
  if (path.includes('{{') && /\{\{[^}]+\}\}[^/]*\{\{/.test(path)) fail('url_calculee', 'deux paramètres dans un segment');
  const query = {};
  for (const e of urlQuery) {
    if (typeof e[0] !== 'string' || !e[0].includes('=')) fail('url_calculee', 'paramètre d’adresse calculé');
    const i = e[0].indexOf('=');
    const k = decodeURIComponent(e[0].slice(0, i));
    const rest = [e[0].slice(i + 1), ...e.slice(1)].filter((x) => x !== '');
    if (rest.length === 1 && rest[0] instanceof Param) query[k] = `{{${use(rest[0])}}}`;
    else query[k] = rest.map((x) => (typeof x === 'string' ? decodeURIComponent(x) : x instanceof Param ? `{{${use(x)}}}` : fail('url_calculee', 'valeur'))).join('');
  }
  if (req.queryParams !== undefined && req.queryParams !== null) {
    if (!isObj(req.queryParams)) fail('query', 'paramètres d’adresse non objet');
    for (const [k, v] of Object.entries(req.queryParams)) {
      if (k === '...') fail('query', 'étalement d’un paramètre dans l’adresse');
      if (v === undefined || v === null) continue;
      if (v instanceof AuthRef) {
        if (ctx.sig.kind === 'query' && ctx.sig.name === k && ctx.sig.ref === v.name) continue;
        fail('auth_differente', `secret en paramètre ${k}`);
      }
      if (v instanceof Param) query[k] = `{{${use(v)}}}`;
      else if (v instanceof Tpl) query[k] = tplText(v, use);
      else if (['string', 'number', 'boolean'].includes(typeof v)) query[k] = String(v);
      else fail('query', `valeur de ${k}`);
    }
  }
  if (ctx.sig.kind === 'query') {
    // l'authentification par l'adresse doit être là, comme dans l'appel libre
    const q = req.queryParams ?? {};
    if (!(q[ctx.sig.name] instanceof AuthRef)) fail('auth_differente', 'clé absente de l’adresse');
  }

  // En-têtes
  const headers = {};
  if (req.headers !== undefined) {
    if (!isObj(req.headers)) fail('en_tetes', 'non objet');
    Object.assign(headers, req.headers);
  }
  if ('...' in headers) fail('en_tetes', 'étalement');
  const found = requestAuth(ctx, req, headers);
  if (ctx.sig.kind === 'query') {
    if (found.length) fail('auth_differente', 'en-tête d’authentification en plus de la clé dans l’adresse');
  } else {
    if (found.length !== 1) fail('auth_differente', found.length ? 'plusieurs authentifications' : 'requête sans l’authentification de la connexion');
    if (!sameSig(found[0], ctx.sig)) fail('auth_differente', `${found[0].name ?? found[0].kind} au lieu de ${ctx.sig.name ?? ctx.sig.kind}`);
  }
  const outHeaders = {};
  const typeHeaders = lowerKeys(ctx.extraHeaders);
  for (const [k, v] of Object.entries(headers)) {
    const lk = k.toLowerCase();
    if (v === undefined) continue;
    if (lk === 'content-type') {
      if (typeof v === 'string' && /json/.test(v)) continue;
      fail('corps_non_json', String(v));
    }
    if (lk === 'accept' && typeof v === 'string' && /^application\/json/.test(v)) continue;
    if (typeHeaders[lk] !== undefined && typeHeaders[lk] === v) continue;
    if (/^(authorization|proxy-authorization|cookie|host|content-length|x-api-key|api-key|apikey)$|^x-poad-/i.test(k)) fail('en_tete_interdit', k);
    if (v instanceof Param) outHeaders[k] = `{{${use(v)}}}`;
    else if (v instanceof Tpl) outHeaders[k] = tplText(v, use);
    else if (typeof v === 'string' || typeof v === 'number') outHeaders[k] = String(v);
    else fail('en_tetes', `valeur de ${k}`);
  }
  for (const [k, v] of Object.entries(ctx.extraHeaders)) {
    if (!(k.toLowerCase() in lowerKeys(headers)) && !/^\{\{/.test(v)) {
      // en-tête fixe de l'appel libre absent de la requête de l'action : poad l'ajoutera quand même (en-tête du type)
    }
  }

  // Corps
  let body;
  const m = method.toUpperCase();
  if (req.body !== undefined && req.body !== null && m !== 'GET') {
    if (m === 'DELETE') fail('corps_delete', 'DELETE avec un corps');
    const b = req.body instanceof JsonOf ? req.body.of : req.body;
    if (typeof b === 'string') fail('corps_non_json', 'corps texte');
    body = toTemplate(b, (p, inPath) => use(p, inPath, true), 'body', true);
    if (body === SKIP) body = undefined;
  }
  return { method: m, path, query, headers: outHeaders, body, uses };
}

const SKIP = Symbol('absent');
function tplText(t, use) {
  return t.parts
    .map((p) => {
      if (typeof p === 'string') {
        if (p.includes('{{')) fail('texte_gabarit', p);
        return p;
      }
      if (p instanceof Param) return `{{${use(p.with({ stringified: false }))}}}`; // dans un texte : même rendu des deux côtés
      fail(p instanceof AuthRef ? 'secret_dans_corps' : 'texte_calcule', p?.constructor?.name);
    })
    .join('');
}
function toTemplate(v, use, where, body = false) {
  void body;
  if (v === undefined) return SKIP;
  if (v instanceof Param) return `{{${use(v)}}}`;
  if (v instanceof Tpl) return tplText(v, use);
  if (typeof v === 'string') {
    if (v.includes('{{')) fail('texte_gabarit', v.slice(0, 60));
    return v;
  }
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  if (v instanceof AuthRef || v instanceof AuthObj) fail('secret_dans_corps', where);
  if (Array.isArray(v)) return v.map((x, i) => toTemplate(x, use, `${where}/${i}`)).filter((x) => x !== SKIP);
  if (isObj(v)) {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === '...') {
        if (!(x instanceof Param)) fail('etalement', where);
        out['...'] = `{{${use(x)}}}`;
        continue;
      }
      const kp = keyParam(v, k);
      const key = kp ? `{{${use(kp)}}}` : k;
      if (!kp && k.includes('{{')) fail('texte_gabarit', k);
      const t = toTemplate(x, use, `${where}/${k}`);
      if (t !== SKIP) out[key] = t;
    }
    return out;
  }
  fail('corps_calcule', `${where} : ${v?.constructor?.name ?? typeof v}`);
}

// --- Actions ----------------------------------------------------------------------------------------------------

const PROP_TYPES = {
  ShortText: 'text',
  LongText: 'textarea',
  RichText: 'textarea',
  Number: 'number',
  Checkbox: 'boolean',
  DateTime: 'datetime',
  StaticDropdown: 'select',
  StaticMultiSelectDropdown: 'list',
  Dropdown: 'text',
  MultiSelectDropdown: 'list',
  Array: 'list',
  Json: 'object',
  Object: 'object',
  Color: 'text',
};

/** Paramètre du catalogue pour une propriété Activepieces. */
function paramOf(ctx, key, prop, usage) {
  const t = PROP_TYPES[prop.__prop];
  if (!t) fail('propriete', `${key} : ${prop.__prop ?? 'inconnue'}`);
  const tr = ctx.tr;
  const p = { key: snake(key), label: clip(tr(prop.displayName) ?? key, 80), label_en: clip(prop.displayName ?? key, 80), type: t };
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(p.key)) fail('propriete', `clé ${key}`);
  if (prop.__prop === 'StaticDropdown') {
    const opts = prop.options?.options;
    if (!Array.isArray(opts) || !opts.length) fail('propriete', `${key} : liste sans options`);
    const kinds = new Set(opts.map((o) => typeof o.value));
    if (kinds.size !== 1) fail('propriete', `${key} : options de types mêlés`);
    const kind = [...kinds][0];
    if (kind === 'number') p.type = opts.every((o) => Number.isInteger(o.value)) ? 'integer' : 'number';
    else if (kind !== 'string') fail('propriete', `${key} : options ${kind}`);
    if (opts.some((o) => String(o.value).length > 120 || String(o.value).length === 0)) fail('propriete', `${key} : option trop longue`);
    p.options = opts.map((o) => {
      const label = clip(String(tr(o.label) ?? o.label ?? o.value), 80);
      const en = clip(String(o.label ?? o.value), 80);
      return { value: String(o.value), label, ...(en !== label ? { label_en: en } : {}) };
    });
  }
  if (prop.__prop === 'Array') p.items = prop.properties && Object.keys(prop.properties).length ? 'object' : 'text';
  if (['StaticMultiSelectDropdown', 'MultiSelectDropdown'].includes(prop.__prop)) p.items = 'text';
  if (prop.required === true || usage.inPath) p.required = true;
  // Défaut : celui de la propriété, ou la valeur de repli du code (« ?? x ») ; les deux, s'ils diffèrent : écarté
  const fallbacks = [...usage.fallbacks].map((x) => JSON.parse(x));
  let def = prop.defaultValue;
  if (fallbacks.length > 1) fail('defaut_ambigu', key);
  if (fallbacks.length === 1) {
    if (def !== undefined && JSON.stringify(def) !== JSON.stringify(fallbacks[0])) fail('defaut_ambigu', key);
    def = fallbacks[0];
  }
  if (def !== undefined && def !== null && def !== '') {
    const ok =
      (['number', 'integer'].includes(p.type) && typeof def === 'number') ||
      (p.type === 'boolean' && typeof def === 'boolean') ||
      (['text', 'textarea', 'select', 'datetime'].includes(p.type) && typeof def === 'string') ||
      (p.type === 'list' && Array.isArray(def)) ||
      (p.type === 'object' && isObj(def));
    if (!ok) fail('defaut_type', `${key} : ${JSON.stringify(def).slice(0, 40)}`);
    if (p.options && !p.options.some((o) => o.value === String(def))) fail('defaut_type', `${key} : défaut hors options`);
    if (!(p.type === 'list' && def.length === 0) && !(p.type === 'object' && !Object.keys(def).length)) p.default = def;
  }
  const hint = clip(tr(prop.description), 400);
  const hintEn = clip(prop.description, 400);
  if (prop.__prop === 'Dropdown' || prop.__prop === 'MultiSelectDropdown') {
    const extra = 'Identifiant, tel que l’attend l’API (la liste d’Activepieces n’est pas reprise).';
    p.hint = clip(hint ? `${hint} ${extra}` : extra, 400);
    p.hint_en = clip(`${hintEn ? `${hintEn} ` : ''}Identifier, as the API expects it.`, 400);
  } else if (prop.__prop === 'StaticMultiSelectDropdown') {
    const vals = (prop.options?.options ?? []).map((o) => o.value).join(', ');
    p.hint = clip(`${hint ? `${hint} ` : ''}Valeurs : ${vals}.`, 400);
    p.hint_en = clip(`${hintEn ? `${hintEn} ` : ''}Values: ${vals}.`, 400);
  } else {
    if (hint) p.hint = hint;
    if (hintEn && hintEn !== hint) p.hint_en = hintEn;
  }
  return p;
}

/** Valeurs d'essai d'un paramètre (concrètes, pour Activepieces et pour poad). */
function sampleOf(p) {
  switch (p.type) {
    case 'text':
    case 'textarea':
      return `valeur-${p.key.replace(/_/g, '-')}`;
    case 'number':
      return 42;
    case 'integer':
      return 7;
    case 'boolean':
      return true;
    case 'datetime':
      return '2026-12-06T10:00:00.000Z';
    case 'date':
      return '2026-12-06';
    case 'list':
      return p.items === 'object' ? [{ cle: 'valeur' }] : ['un', 'deux'];
    case 'object':
      return { cle: 'valeur' };
  }
  return 'x';
}
function sampleFor(p) {
  if (p.options) return p.type === 'select' ? p.options[0].value : Number(p.options[0].value);
  return sampleOf(p);
}

function convertAction(ctx, def, used) {
  const interp = ctx.interp;
  if (!(def.run instanceof Fn)) fail('action_illisible', 'run');
  const props = def.props ?? {};
  if (!isObj(props)) fail('action_illisible', 'props');

  // 1. Requête symbolique
  interp.mode = 'sym';
  interp.lenient = false;
  interp.guards = [];
  interp.guardedParams = [];
  interp.requests = [];
  interp.steps = 0;
  const propsValue = Object.fromEntries(Object.keys(props).map((k) => [k, new Param(k)]));
  const context = { auth: ctx.auth, propsValue, server: new Opaque('server'), project: new Opaque('project'), run: new Opaque('run'), store: new Opaque('store'), files: new Opaque('files'), connections: new Opaque('connections'), flows: new Opaque('flows'), executionType: 'BEGIN', agent: new Opaque('agent') };
  interp.callFn(def.run, [context]);
  if (interp.requests.length === 0) fail('sans_requete', 'aucune requête HTTP');
  if (interp.requests.length > 1) fail('plusieurs_requetes', `${interp.requests.length} requêtes`);
  const spec = requestToSpec(ctx, interp.requests[0]);

  // 2. Paramètres utilisés
  const params = [];
  const byKey = new Map();
  for (const [name, usage] of spec.uses) {
    const prop = props[name];
    if (!isObj(prop) || !prop.__prop) fail('parametre_inconnu', name);
    const p = paramOf(ctx, name, prop, usage);
    if (byKey.has(p.key)) fail('parametre_double', p.key);
    byKey.set(p.key, name);
    params.push(p);
  }
  for (const p of params) {
    const u = spec.uses.get(byKey.get(p.key));
    if (u.textInBody && ['number', 'integer', 'boolean', 'list', 'object'].includes(p.type)) fail('type_texte', `${p.key} (${p.type}) mis en texte dans le corps`);
    if (u.numeric && !['number', 'integer'].includes(p.type)) fail('type_nombre', `${p.key} (${p.type}) converti en nombre`);
  }
  for (const g of interp.guardedParams ?? []) {
    const p = params.find((x) => x.key === snake(g.param.name));
    if (p && g.kind === 'truthy' && ['number', 'integer', 'boolean'].includes(p.type)) fail('condition', `« si ${g.param.name} » sur un ${p.type} (0 ou false omis par Activepieces, envoyés par poad)`);
  }
  // Liste dynamique : une liste lue sur l'API, quand la fonction options() s'y réduit
  for (const p of params) {
    const name = byKey.get(p.key);
    const prop = props[name];
    if (prop.__prop !== 'Dropdown' && prop.__prop !== 'MultiSelectDropdown') continue;
    try {
      const of = optionsFrom(ctx, prop, params, byKey);
      if (of) {
        p.options_from = of;
        p.hint = clip(tr0(ctx.tr, prop.description), 400);
        p.hint_en = clip(prop.description, 400);
        if (!p.hint) delete p.hint;
        if (!p.hint_en || p.hint_en === p.hint) delete p.hint_en;
      }
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
    }
  }

  // 3. Action
  let id = snake(def.name ?? '');
  const prefix = `${snake(ctx.pieceName)}_`;
  if (id.startsWith(prefix) && id.length > prefix.length) id = id.slice(prefix.length);
  if (!/^[a-z]/.test(id)) id = `a_${id}`;
  id = id.slice(0, 41).replace(/_+$/, '');
  if (used.has(id)) fail('action_double', id);
  used.add(id);
  const tr = ctx.tr;
  const action = {
    id,
    version: '1.0.0',
    label: clip(tr(def.displayName) ?? id, 80),
    label_en: clip(def.displayName ?? id, 80),
  };
  const desc = clip(tr(def.description), 400);
  if (desc) action.description = desc;
  if (def.description && clip(def.description, 400) !== desc) action.description_en = clip(def.description, 400);
  else if (def.description) action.description_en = clip(def.description, 400);
  const docs = docsOf(def, ctx);
  if (docs) action.docs = docs;
  action.method = spec.method;
  action.path = spec.path;
  if (Object.keys(spec.query).length) action.query = spec.query;
  if (Object.keys(spec.headers).length) action.headers = spec.headers;
  if (spec.body !== undefined) action.body = spec.body;
  if (params.length) action.params = params;
  // Forme du catalogue (longueurs, motifs) : une action hors schéma est écartée
  const schemaErrors = validateSchema(SCHEMA.$defs.action, action, SCHEMA);
  if (schemaErrors.length) fail('schema', `${schemaErrors[0].path} : ${schemaErrors[0].message}`.slice(0, 200));

  // 4. Requêtes attendues, calculées par le code d'Activepieces avec des valeurs d'essai
  const full = {};
  const minimal = {};
  for (const p of params) {
    const name = byKey.get(p.key);
    full[name] = sampleFor(p);
    if (p.required) minimal[name] = sampleFor(p);
    else if (p.default !== undefined) minimal[name] = p.default;
  }
  const cases = [];
  for (const values of [full, minimal]) {
    const expected = concreteRequest(ctx, def.run, values, props);
    // Activepieces enverrait un corps vide « {} » : poad retire un corps vidé, la requête ne serait pas la même
    if (expected.body !== undefined && typeof expected.body === 'object' && expected.body !== null && Object.keys(expected.body).length === 0) fail('corps_vide', 'corps « {} » quand les paramètres facultatifs manquent');
    const c = { params: Object.fromEntries(Object.entries(values).map(([k, v]) => [snake(k), v])), expected };
    // Rendue comme poad la rend (gabarits : valeur absente retirée, objet vidé retiré…), l'action doit donner les mêmes
    // paramètres d'URL et le même corps que le code d'Activepieces ; sinon elle est écartée, jamais publiée fausse
    const got = renderAction(action, coerceParams(action, c.params));
    const sortQ = (q) => JSON.stringify([...q].sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])));
    if (sortQ(got.query) !== sortQ(expected.query)) fail('rendu_different', 'paramètres d’URL différents de ceux d’Activepieces (valeur vide envoyée, par exemple)');
    if (JSON.stringify(got.body) !== JSON.stringify(expected.body)) fail('rendu_different', 'corps différent de celui d’Activepieces (objet vide envoyé, élément de liste retiré, par exemple)');
    cases.push(c);
  }
  if (JSON.stringify(cases[0]) === JSON.stringify(cases[1])) cases.pop();
  return { action, cases };
}
const tr0 = (tr, s) => tr(s);

/** Documentation officielle citée dans le fichier de l'action (lien vers le domaine du service), sinon aucune. */
function docsOf(def, ctx) {
  const node = def.run?.node;
  if (!node) return undefined;
  const text = node.getSourceFile().text;
  const domain = ctx.host.split('.').slice(-2).join('.');
  for (const m of text.matchAll(/https:\/\/[A-Za-z0-9.-]+\/[^\s'"`)<>\]]*/g)) {
    let u;
    try {
      u = new URL(m[0]);
    } catch {
      continue;
    }
    if (u.hostname === ctx.host) continue;
    if (!u.hostname.endsWith(domain)) continue;
    if (!/doc|developer|reference|api/i.test(u.href)) continue;
    return u.href.replace(/[.,;]+$/, '');
  }
  return undefined;
}

/** Exécution « concrète » (dans l'interprète, jamais par Node) de run() avec des valeurs d'essai. */
function concreteRequest(ctx, run, values, props) {
  const interp = ctx.interp;
  interp.mode = 'concrete';
  interp.lenient = false;
  interp.guards = [];
  interp.requests = [];
  interp.steps = 0;
  const propsValue = {};
  for (const k of Object.keys(props)) propsValue[k] = values[k];
  const context = { auth: ctx.concrete, propsValue, server: new Opaque('server'), project: new Opaque('project'), run: new Opaque('run'), store: new Opaque('store'), files: new Opaque('files'), connections: new Opaque('connections'), flows: new Opaque('flows'), executionType: 'BEGIN', agent: new Opaque('agent') };
  try {
    interp.callFn(run, [context]);
  } catch (e) {
    if (e instanceof ThrowSignal) fail('essai_concret', `erreur levée par le code avec les valeurs d’essai : ${e.value?.message ?? ''}`);
    throw e;
  } finally {
    interp.mode = 'sym';
  }
  if (interp.requests.length !== 1) fail('essai_concret', `${interp.requests.length} requêtes avec les valeurs d’essai`);
  return normalizeConcrete(ctx, interp.requests[0]);
}

/** Requête concrète d'Activepieces → { method, path, query, auth, body } comparable à celle de poad. */
export function normalizeConcrete(ctx, req) {
  const method = String(req.method).toUpperCase();
  let u;
  try {
    u = new URL(String(req.url));
  } catch {
    fail('essai_concret', `adresse ${req.url}`);
  }
  if (u.hostname !== ctx.host) fail('essai_concret', `hôte ${u.hostname}`);
  const query = [...u.searchParams.entries()];
  for (const [k, v] of Object.entries(req.queryParams ?? {})) {
    if (v === undefined || v === null) continue; // Activepieces enverrait « undefined » : on compare sans
    if (ctx.sig.kind === 'query' && k === ctx.sig.name) continue;
    query.push([k, typeof v === 'object' ? fail('essai_concret', `query ${k}`) : String(v)]);
  }
  query.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  const headers = Object.fromEntries(Object.entries(req.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  let auth;
  if (ctx.sig.kind === 'query') auth = { query: [ctx.sig.name, String(req.queryParams?.[ctx.sig.name] ?? '')] };
  else if (req.authentication?.type === 'BEARER_TOKEN') auth = { header: 'authorization', value: `Bearer ${req.authentication.token}` };
  else if (req.authentication?.type === 'BASIC') auth = { header: 'authorization', value: `Basic ${Buffer.from(`${req.authentication.username}:${req.authentication.password}`).toString('base64')}` };
  else {
    const name = ctx.sig.kind === 'basic' ? 'authorization' : ctx.sig.name;
    const v = headers[name];
    auth = { header: name, value: v && typeof v === 'object' && AS_TEXT in v ? v[AS_TEXT] : String(v) };
  }
  let body;
  if (method !== 'GET' && req.body !== undefined && req.body !== null) body = typeof req.body === 'string' ? JSON.parse(req.body) : JSON.parse(JSON.stringify(req.body));
  // Un null envoyé par Activepieces (« ?? null ») : poad retire une valeur absente, la requête ne serait pas la même
  const hasNull = (v) => v === null || (typeof v === 'object' && Object.values(v).some(hasNull));
  if (body !== undefined && hasNull(body)) fail('valeur_nulle', 'null envoyé dans le corps');
  if (query.some(([, v]) => v === 'NaN')) fail('essai_concret', 'NaN dans l’adresse');
  const extra = {};
  for (const [k, v] of Object.entries(headers)) {
    if (['content-type', 'accept', 'authorization', auth.header].includes(k)) continue;
    if (typeof v === 'string') extra[k] = v;
  }
  return { method, path: decodeURIComponent(u.pathname), query, auth, ...(Object.keys(extra).length ? { headers: extra } : {}), ...(body !== undefined ? { body } : {}) };
}

/** options_from d'une liste dynamique : une seule requête GET/POST et une transformation .map(x => ({ label, value })). */
function optionsFrom(ctx, prop, params, byKey) {
  if (!(prop.options instanceof Fn)) return null;
  const interp = ctx.interp;
  interp.mode = 'sym';
  interp.lenient = true;
  interp.guards = [];
  interp.requests = [];
  interp.steps = 0;
  const arg = { auth: ctx.auth, searchValue: undefined };
  for (const r of prop.refreshers ?? []) arg[r] = new Param(r);
  let ret;
  try {
    ret = interp.callFn(prop.options, [arg, { server: new Opaque('server') }]);
  } finally {
    interp.lenient = false;
  }
  if (interp.requests.length !== 1 || !isObj(ret) || !(ret.options instanceof Mapped)) return null;
  const spec = requestToSpec(ctx, interp.requests[0]);
  if (!['GET', 'POST'].includes(spec.method) || Object.keys(spec.headers).length) return null;
  if (Object.keys(spec.query).length) return null;
  for (const [name] of spec.uses) if (!params.some((p) => byKey.get(p.key) === name)) return null;
  const mapped = ret.options;
  const item = mapped.value;
  if (!isObj(item) || !(item.label instanceof Item) || !(item.value instanceof Item)) return null;
  if (!item.label.path.length || !item.value.path.length) return null;
  const of = { ...(spec.method === 'POST' ? { method: 'POST' } : {}), path: spec.path };
  if (spec.body !== undefined) of.body = spec.body;
  if (mapped.list.path.length) of.items = mapped.list.path.join('.');
  of.value = item.value.path.join('.');
  of.label = item.label.path.join('.');
  if (spec.method === 'POST' && of.body === undefined) return null;
  return of;
}

// --- Appel de test ----------------------------------------------------------------------------------------------

const READ_ACTIONS = new WeakMap();
function buildTest(ctx, converted, defs = []) {
  const interp = ctx.interp;
  const def = ctx.variant.def;
  const tries = [];
  for (const fnName of ['validate', 'getConnectionIdentifier']) {
    const fn = def[fnName];
    if (!(fn instanceof Fn)) continue;
    interp.mode = 'sym';
    interp.lenient = true;
    interp.guards = [];
    interp.requests = [];
    interp.steps = 0;
    try {
      // validate d'une SecretText reçoit le texte du secret, pas l'objet d'authentification
      interp.callFn(fn, [{ auth: ctx.variant.kind === 'SecretText' ? new AuthRef('secret') : ctx.auth, server: new Opaque('server') }]);
    } catch (e) {
      if (!(e instanceof Unsupported)) {
        if (!(e?.constructor?.name === 'ThrowSignal')) throw e;
      }
      if (e instanceof Unsupported) {
        tries.push(`${fnName} : ${e.message}`);
        if (!interp.requests.length) continue;
      }
    } finally {
      interp.lenient = false;
    }
    if (!interp.requests.length) {
      tries.push(`${fnName} : aucune requête`);
      continue;
    }
    try {
      const spec = requestToSpec(ctx, interp.requests[0]);
      if (spec.method !== 'GET' || spec.uses.size || spec.body !== undefined || Object.keys(spec.headers).length) fail('test', `pas un GET simple (${spec.method}, ${[...spec.uses.keys()].join(',')}, ${Object.keys(spec.headers).join(',')})`);
      const q = new URLSearchParams(spec.query).toString();
      const path = `${spec.path}${q ? `?${q}` : ''}`;
      // attendu : la même requête, calculée avec les valeurs factices
      interp.mode = 'concrete';
      interp.lenient = true;
      interp.requests = [];
      try {
        interp.callFn(fn, [{ auth: ctx.variant.kind === 'CustomAuth' ? ctx.concrete : ctx.variant.kind === 'SecretText' ? ctx.concrete[AS_TEXT] : ctx.concrete, server: new Opaque('server') }]);
      } catch (e) {
        if (e instanceof Unsupported) fail('test', `essai concret : ${e.message}`);
      } finally {
        interp.mode = 'sym';
        interp.lenient = false;
      }
      if (!interp.requests.length) fail('test', 'essai concret sans requête');
      const expected = normalizeConcrete(ctx, interp.requests[0]);
      return { spec: { method: 'GET', path }, expected };
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      tries.push(`${fnName} : ${e.message}`);
    }
  }
  // Sinon : une action convertie en GET sans paramètre
  // ou sans paramètre obligatoire (lecture d'une liste, paramètres facultatifs omis)
  const noParam = (x) => x.method === 'GET' && !x.params?.length && !x.headers;
  const optional = (x) => x.method === 'GET' && !x.headers && !x.path.includes('{{') && (x.params ?? []).every((p) => !p.required && p.default === undefined) && Object.values(x.query ?? {}).every((v) => /^\{\{[a-z0-9_]+\}\}$/.test(v) || !v.includes('{{'));
  const a = converted.find(noParam) ?? converted.find(optional);
  if (a) {
    const q = new URLSearchParams(Object.entries(a.query ?? {}).filter(([, v]) => !v.includes('{{'))).toString();
    return { spec: { method: 'GET', path: `${a.path}${q ? `?${q}` : ''}` }, expected: null };
  }
  // Sinon : une action de lecture (classée READ ou SEARCH par Activepieces) en POST, sans paramètre ni corps variable
  const readPost = converted.find((x) => READ_ACTIONS.get(x) && x.method === 'POST' && !x.params?.length && !x.headers && !x.query);
  if (readPost) return { spec: { method: 'POST', path: readPost.path, ...(readPost.body !== undefined ? { body: readPost.body } : {}) }, expected: null };
  // Sinon : la lecture d'une liste déroulante qui ne dépend d'aucun autre paramètre (liste des canaux, des espaces…)
  for (const def of defs) {
    for (const prop of Object.values(isObj(def.props) ? def.props : {})) {
      if (!isObj(prop) || !(prop.options instanceof Fn) || !['Dropdown', 'MultiSelectDropdown'].includes(prop.__prop)) continue;
      if ((prop.refreshers ?? []).some((r) => r !== 'auth')) continue;
      interp.mode = 'sym';
      interp.lenient = true;
      interp.guards = [];
      interp.requests = [];
      interp.steps = 0;
      try {
        interp.callFn(prop.options, [{ auth: ctx.auth, searchValue: undefined }, { server: new Opaque('server') }]);
      } catch (e) {
        if (!(e instanceof Unsupported) && !(e instanceof ThrowSignal)) throw e;
      } finally {
        interp.lenient = false;
      }
      if (!interp.requests.length) continue;
      try {
        const spec = requestToSpec(ctx, interp.requests[0]);
        if (spec.method !== 'GET' || spec.uses.size || spec.body !== undefined || Object.keys(spec.headers).length) continue;
        const q = new URLSearchParams(spec.query).toString();
        return { spec: { method: 'GET', path: `${spec.path}${q ? `?${q}` : ''}` }, expected: null };
      } catch (e) {
        if (!(e instanceof Unsupported)) throw e;
      }
    }
  }
  fail('pas_de_test', tries.join(' ; ') || 'ni validate, ni getConnectionIdentifier, ni action GET sans paramètre, ni liste déroulante simple');
}

// --- Type -------------------------------------------------------------------------------------------------------

function buildType(ctx, out, actions, test, version) {
  const tr = ctx.tr;
  const cats = out.meta.categories;
  const t = {
    id: null,
    name: clip(out.meta.displayName, 60),
    family: cats.includes('ai') ? 'ia' : 'applications',
    description: clip(tr(out.meta.description) || out.meta.displayName, 300),
    extends: ctx.ext,
    icon: 'icon.svg',
    icon_source: null,
    docs: null,
    source: { origin: 'activepieces', piece: ctx.pieceName, version, license: 'MIT' },
    verified: false,
    ...(cats.length ? { categories: cats } : {}),
    base_url: ctx.base,
    base_url_editable: false,
    hosts: [ctx.host, ...(ctx.oauthHosts ?? []).filter((h) => h !== ctx.host)],
    fields: ctx.fields,
    auth: ctx.authYaml,
    ...(Object.keys(ctx.extraHeaders).length ? { headers: ctx.extraHeaders } : {}),
    test,
    provides: ['http'],
    ...(actions.length ? { actions } : {}),
  };
  return t;
}

/** Valeurs concrètes de l'objet d'authentification : utile au test (inutilisé ici). */
export const _internals = { requestToSpec, toTemplate, authForm, Resp, RespBody, Item };
