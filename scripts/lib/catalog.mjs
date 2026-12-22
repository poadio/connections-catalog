// Chargement et contrôle du catalogue des types de connexion.
// Disposition : generiques/<id>.yaml (+ <id>.svg) et connecteurs/<id>/<id>.yaml (+ icon.svg, ICON.md).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { validateSchema } from './schema.mjs';
import { loadTables } from './tables.mjs';
import { steampipeTables } from './steampipe.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const SCHEMA_PATH = join(HERE, '..', '..', 'schema', 'connection-type.schema.json');

export const FAMILIES = ['applications', 'ia', 'infra', 'bases', 'generique'];
/**
 * Version du format de dist/catalog.json lue par poad (`schema` du permalink). À monter seulement pour un
 * changement que les engines déjà publiés ne savent pas lire.
 */
// 2 : tables d'API (`tables` des types, lues à partir de l'engine 0.77)
// 3 : serveur MCP distant (`mcp` des types, lu à partir de l'engine 0.78) ; contient le 2
// 4 : modes d'authentification d'un même service (`auth_modes`, lus à partir de l'engine 0.81) ; contient le 3
export const SCHEMA_VERSION = 4;
/**
 * Le schéma 4 (clé « auth_modes ») n'est lu qu'à partir de l'engine 0.81.0, la clé plugin_unavailable d'un mode
 * (GitLab en OAuth) à partir de la 0.81.1 : min_engine de son entrée du permalink.
 */
// Clés apis, scope_groups, auth.subject, actions à fichiers (message, upload, download, then) : engine 0.84.0
// Machine à machine (auth.grant, client_credentials, assertion JWT), auth.refresh_token_ttl : engine 0.93.3
export const MIN_ENGINE = '0.93.171';
/** Clés qu'un mode d'authentification peut donner (le reste du type est commun à tous les modes) */
export const MODE_KEYS = ['description', 'docs', 'base_url', 'base_url_editable', 'per_user', 'per_user_default', 'webhooks', 'hosts', 'fields', 'auth', 'headers', 'test', 'rules', 'plugin_unavailable'];
/** Identifiant interne du type d'un mode (contrôle seulement, jamais publié) : <type>-<mode> ; le premier est le type */
export const modeTypeId = (type, mode, index) => (index === 0 ? type.id : `${type.id}-${mode.id}`);

/**
 * Les modes autres que le premier, chacun résolu comme un type qui étend le service (même fusion que meta) : sert à
 * contrôler chaque mode avec les règles d'un type. Pure.
 */
export function modeTypes(type) {
  if (!Array.isArray(type?.auth_modes)) return [];
  return type.auth_modes.slice(1).map((m, i) => {
    const out = { id: modeTypeId(type, m, i + 1), name: `${type.name} (${m.label})`, family: type.family };
    if (m.description) out.description = m.description;
    out.extends = type.id;
    for (const k of MODE_KEYS) if (k !== 'description' && m[k] !== undefined) out[k] = m[k];
    return out;
  });
}
const ICON_MAX_BYTES = 20 * 1024;
const SECRET_KINDS = new Set(['secret', 'secret_textarea']);
const NO_HOST_AUTH = new Set(['none', 'postgres', 'mysql', 'oracle', 'sqlserver', 'sqlite', 'plugin']);
const TEMPLATE = /\{\{\s*([^}]*?)\s*\}\}/g;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,40}$/;

/** Charge les fichiers du catalogue situé à `root`. Renvoie { entries, errors }. */
export function loadCatalog(root) {
  const entries = [];
  const errors = [];
  const err = (file, path, message) => errors.push({ file, path, message });

  const genDir = join(root, 'generiques');
  if (existsSync(genDir)) {
    for (const name of readdirSync(genDir).sort()) {
      if (name.endsWith('.svg')) {
        const id = name.slice(0, -4);
        if (!existsSync(join(genDir, `${id}.yaml`))) err(`generiques/${name}`, '/', 'icône sans type (aucun YAML du même nom)');
        continue;
      }
      if (!name.endsWith('.yaml')) {
        if (name.endsWith('.yml')) err(`generiques/${name}`, '/', 'extension « .yml » : utiliser « .yaml »');
        continue;
      }
      entries.push({ dir: genDir, folderId: name.slice(0, -5), kind: 'generique', file: `generiques/${name}`, path: `generiques/${name.slice(0, -5)}` });
    }
  }

  const conDir = join(root, 'connecteurs');
  if (existsSync(conDir)) {
    for (const name of readdirSync(conDir).sort()) {
      const dir = join(conDir, name);
      if (!statSync(dir).isDirectory()) {
        err(`connecteurs/${name}`, '/', 'fichier inattendu : chaque connecteur vit dans son propre dossier');
        continue;
      }
      const file = `connecteurs/${name}/${name}.yaml`;
      if (!existsSync(join(root, file))) {
        err(`connecteurs/${name}`, '/', `fichier « ${name}.yaml » absent du dossier`);
        continue;
      }
      entries.push({ dir, folderId: name, kind: 'connecteur', file, path: `connecteurs/${name}` });
    }
  }

  for (const entry of entries) {
    try {
      const text = readFileSync(join(root, entry.file), 'utf8');
      entry.type = parseYaml(text, { uniqueKeys: true });
    } catch (e) {
      err(entry.file, '/', `YAML illisible : ${e.message.split('\n')[0]}`);
    }
  }

  return { entries: entries.filter((e) => e.type !== undefined), errors };
}

/** Fusion d'un type avec son parent : superficielle ; auth, headers, rules, test fusionnés clé par clé. */
function merge(parent, child) {
  const out = { ...parent, ...child };
  for (const key of ['auth', 'headers', 'rules', 'test']) {
    if (parent[key] && child[key]) out[key] = { ...parent[key], ...child[key] };
  }
  if (parent.actions || child.actions) out.actions = mergeActions(parent.actions, child.actions);
  delete out.extends;
  return out;
}

/** Version d'une action (« 1.0.0 » par défaut) et sa majeure. */
export const actionVersion = (a) => (typeof a?.version === 'string' ? a.version : '1.0.0');
export const actionMajor = (a) => Number(actionVersion(a).split('.')[0]);

/** Compare deux versions semver x.y.z : négatif, zéro ou positif. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/**
 * Actions héritées : celles du parent, puis celles du type ; une action de même (id, majeure) remplace celle du
 * parent (une autre majeure du même id s'ajoute à côté).
 */
export function mergeActions(parent = [], child = []) {
  const out = [...(Array.isArray(parent) ? parent : [])];
  for (const a of Array.isArray(child) ? child : []) {
    const i = out.findIndex((x) => x?.id === a?.id && actionMajor(x) === actionMajor(a));
    if (i === -1) out.push(a);
    else out[i] = a;
  }
  return out;
}

/** Résout `extends` (avec détection de cycle). Renvoie le type résolu ou null. */
export function resolveType(id, byId, seen = []) {
  const entry = byId.get(id);
  if (!entry) return null;
  const type = entry.type;
  if (!type.extends) return { ...type };
  if (seen.includes(id)) return null;
  const parent = resolveType(type.extends, byId, [...seen, id]);
  if (!parent) return null;
  return merge(parent, type);
}

function templateRefs(text) {
  if (typeof text !== 'string') return [];
  return [...text.matchAll(TEMPLATE)].map((m) => m[1]);
}

function hostCovered(host, hosts, editable) {
  return hosts.some((h) => {
    if (h === 'base_url') return editable;
    if (h.startsWith('*.')) return host.endsWith(h.slice(1)) && host.length > h.length - 1;
    return host === h;
  });
}

/** Contrôle d'un SVG : renvoie la liste des problèmes. */
export function svgProblems(svg) {
  const problems = [];
  if (!/^\s*(<\?xml[^>]*\?>\s*)?<svg[\s>]/.test(svg)) problems.push('le fichier ne commence pas par <svg');
  if (!/<\/svg>\s*$/.test(svg)) problems.push('le fichier ne se termine pas par </svg>');
  if (/<script/i.test(svg)) problems.push('balise <script interdite');
  if (/<foreignObject/i.test(svg)) problems.push('balise <foreignObject interdite');
  for (const tag of ['iframe', 'embed', 'object', 'audio', 'video']) if (new RegExp(`<${tag}[\\s>/]`, 'i').test(svg)) problems.push(`balise <${tag}> interdite`);
  if (/@import/i.test(svg)) problems.push('@import interdit');
  if (/<(animate|set)\b[^>]*attributeName\s*=\s*["']?(xlink:)?href/i.test(svg)) problems.push('animation d’un lien (href) interdite');
  if (/<!ENTITY/i.test(svg)) problems.push('déclaration <!ENTITY interdite');
  if (/<!DOCTYPE/i.test(svg)) problems.push('déclaration <!DOCTYPE interdite');
  if (/\son[a-z]+\s*=/i.test(svg)) problems.push('attribut d’événement (on…=) interdit');
  if (/url\(\s*['"]?\s*(https?:|\/\/|data:)/i.test(svg)) problems.push('url() vers une ressource externe interdite');
  if (/javascript:/i.test(svg)) problems.push('« javascript: » interdit');
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi)) {
    if (!m[2].startsWith('#')) problems.push(`lien externe interdit (${m[0]})`);
  }
  return problems;
}

/**
 * Valide le catalogue situé à `root`. Renvoie { errors, entries } ; chaque erreur : { file, path, message }.
 */
export function validateCatalog(root) {
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  const { entries, errors } = loadCatalog(root);
  const err = (file, path, message) => errors.push({ file, path, message });

  // 1. Schéma, identifiant, doublons.
  const byId = new Map();
  for (const entry of entries) {
    const { type, file } = entry;
    const schemaErrors = validateSchema(schema, type);
    for (const e of schemaErrors) err(file, e.path, e.message);
    entry.schemaOk = schemaErrors.length === 0;
    if (typeof type?.id !== 'string') continue;
    if (type.id !== entry.folderId) {
      err(file, '/id', `l’id « ${type.id} » doit être égal au nom ${entry.kind === 'generique' ? 'du fichier' : 'du dossier'} (« ${entry.folderId} »)`);
    }
    if (byId.has(type.id)) err(file, '/id', `id « ${type.id} » déjà utilisé par ${byId.get(type.id).file}`);
    else byId.set(type.id, entry);
  }

  // 2. Règles, sur les types dont le schéma est correct.
  for (const entry of entries) {
    if (!entry.schemaOk) continue;
    const { type, file, dir, kind } = entry;

    // Famille et emplacement.
    if (kind === 'generique' && type.family !== 'generique') {
      err(file, '/family', 'un type rangé dans generiques/ doit avoir la famille « generique »');
    }
    if (kind === 'connecteur' && type.family === 'generique') {
      err(file, '/family', 'la famille « generique » est réservée aux types de generiques/');
    }

    // Icône.
    const expectedIcon = kind === 'generique' ? `${type.id}.svg` : 'icon.svg';
    if (!type.icon) {
      err(file, '/icon', `icône obligatoire (« icon: ${expectedIcon} »)`);
    } else {
      if (type.icon !== expectedIcon) err(file, '/icon', `l’icône doit s’appeler « ${expectedIcon} » (reçu « ${type.icon} »)`);
      if (!type.icon_source) err(file, '/icon_source', 'icon_source obligatoire avec icon (origine et licence)');
      const iconFile = join(dir, type.icon);
      if (!existsSync(iconFile)) {
        err(file, '/icon', `fichier d’icône introuvable : ${relative(root, iconFile)}`);
      } else {
        const bytes = statSync(iconFile).size;
        if (bytes >= ICON_MAX_BYTES) err(file, '/icon', `icône trop lourde (${bytes} octets, limite ${ICON_MAX_BYTES - 1})`);
        for (const p of svgProblems(readFileSync(iconFile, 'utf8'))) err(file, '/icon', `SVG non nettoyé : ${p}`);
      }
    }
    if (type.icon_source?.origin === 'simple-icons' && (!type.icon_source.version || !type.icon_source.url)) {
      err(file, '/icon_source', 'une icône simple-icons doit donner sa version épinglée et son URL');
    }
    if (/activepieces\.com/i.test(type.icon_source?.url ?? '')) {
      err(file, '/icon_source/url', 'icône prise sur le CDN d’Activepieces : interdit (simple-icons, kit presse ou pictogramme neutre)');
    }
    if (kind === 'connecteur' && !existsSync(join(dir, 'ICON.md'))) {
      err(file, '/icon', 'ICON.md absent : y noter l’origine, la version, la licence et l’URL de l’icône');
    }

    // Actions déclarées : (id, majeure) unique ; plusieurs majeures d’une même action coexistent (modèle n8n).
    // Contrôlé avant l’héritage, qui fusionne par (id, majeure).
    const idMajors = new Set();
    (type.actions ?? []).forEach((a, i) => {
      const idMajor = `${a.id}@${actionMajor(a)}`;
      if (idMajors.has(idMajor)) err(file, `/actions/${i}/id`, `action « ${a.id} » en double (majeure ${actionMajor(a)}) : une nouvelle majeure prend « version: ${actionMajor(a) + 1}.0.0 »`);
      idMajors.add(idMajor);
    });

    // extends.
    let resolved = type;
    if (type.extends) {
      if (type.extends === type.id) {
        err(file, '/extends', 'un type ne peut pas s’étendre lui-même');
        continue;
      }
      if (!byId.has(type.extends)) {
        err(file, '/extends', `type parent inconnu : « ${type.extends} »`);
        continue;
      }
      if (!byId.get(type.extends).schemaOk) continue; // l’erreur est déjà signalée sur le parent
      resolved = resolveType(type.id, byId);
      if (!resolved) {
        err(file, '/extends', `cycle d’héritage à partir de « ${type.extends} »`);
        continue;
      }
    }
    checkResolved(resolved, file, err);
    if (type.auth_modes) checkModes(type, resolved, byId, file, err);
  }

  // 3. Tables d'API (connecteurs/<id>/tables/*.yaml, tables.mjs), rangées sous `tables` de leur type.
  const resolvedById = new Map();
  for (const [id, e] of byId) if (e.schemaOk) resolvedById.set(id, e.type.extends ? resolveType(id, byId) ?? e.type : e.type);
  const tables = loadTables(root, resolvedById);
  errors.push(...tables.errors);
  for (const [id, list] of tables.byType) if (byId.has(id)) byId.get(id).tables = list;
  // 4. Tables d'un plugin Steampipe exécuté tel quel (steampipe.mjs) : jamais en plus de tables décrites à la main
  for (const [id, e] of byId) {
    const sp = e.schemaOk ? e.type.steampipe : undefined;
    if (!sp) continue;
    if (e.tables?.length) {
      errors.push({ file: `connecteurs/${id}/tables`, path: '/', message: 'un type à plugin Steampipe ne décrit pas de tables à la main (le plugin lit)' });
      continue;
    }
    const r = steampipeTables(root, id, sp);
    errors.push(...r.errors);
    e.tables = r.tables;
  }

  return { errors, entries };
}

/** Modes d'authentification (schéma 4) : identifiants, premier mode sans surcharge, chaque mode contrôlé résolu. */
function checkModes(type, resolved, byId, file, err) {
  const seen = new Set();
  const ids = new Set();
  type.auth_modes.forEach((m, i) => {
    const at = `/auth_modes/${i}`;
    if (seen.has(m.id)) err(file, `${at}/id`, `mode « ${m.id} » en double`);
    seen.add(m.id);
    if (i === 0) {
      const extra = Object.keys(m).filter((k) => !['id', 'label', 'label_en'].includes(k));
      if (extra.length) err(file, at, `le premier mode est le type tel que décrit : id, label et label_en seulement (${extra.join(', ')})`);
      return;
    }
    const id = modeTypeId(type, m, i);
    if (byId.has(id)) err(file, `${at}/id`, `le type « ${id} » existe déjà : un mode « ${m.id} » de « ${type.id} » le masquerait (doublon)`);
    ids.add(id);
    if (!MODE_KEYS.some((k) => m[k] !== undefined)) err(file, at, 'un mode autre que le premier change au moins une clé (fields, auth, test…)');
  });
  const prefixed = (i) => (f, path, message) => err(f, `/auth_modes/${i}${path}`, message);
  modeTypes(type).forEach((child, j) => checkResolved(merge(resolved, child), file, prefixed(j + 1)));
}

/** Règles portant sur le type une fois `extends` résolu. */
function checkResolved(t, file, err) {
  // test : meta refuse un type sans appel « Tester », plugin Steampipe ou non (scripts/meta-check.mjs le vérifie aussi)
  for (const key of ['fields', 'auth', 'test', 'provides']) {
    if (t[key] === undefined) err(file, `/${key}`, `« ${key} » obligatoire (ici ou chez le parent)`);
  }
  if (t.steampipe && !t.hosts?.length) err(file, '/hosts', 'hosts obligatoire pour un plugin Steampipe : la sortie ne lui laisse joindre que ces hôtes');
  if (!t.fields || !t.auth) return;
  if (!t.auth.type) {
    err(file, '/auth/type', '« auth.type » obligatoire (ici ou chez le parent)');
    return;
  }

  const fields = new Map();
  t.fields.forEach((f, i) => {
    if (fields.has(f.key)) err(file, `/fields/${i}/key`, `clé de champ en double : « ${f.key} »`);
    fields.set(f.key, f);
    if (f.kind === 'select') {
      if (!f.options) err(file, `/fields/${i}/options`, 'un champ « select » doit donner ses options');
      else if (f.default !== undefined && !f.options.some((o) => o.value === f.default)) {
        err(file, `/fields/${i}/default`, `défaut « ${f.default} » absent des options`);
      }
    } else if (f.options) {
      err(file, `/fields/${i}/options`, 'options réservées aux champs « select »');
    }
    if (SECRET_KINDS.has(f.kind) && f.default !== undefined) {
      err(file, `/fields/${i}/default`, 'un champ secret ne peut pas avoir de valeur par défaut');
    }
    if (f.kind === 'number' && f.default !== undefined && typeof f.default !== 'number') {
      err(file, `/fields/${i}/default`, 'le défaut d’un champ « number » doit être un nombre');
    }
    if (f.kind === 'boolean' && f.default !== undefined && typeof f.default !== 'boolean') {
      err(file, `/fields/${i}/default`, 'le défaut d’un champ « boolean » doit être un booléen');
    }
  });

  const isSecret = (key) => SECRET_KINDS.has(fields.get(key)?.kind);

  // Gabarits {{champ}} : champ existant et non secret.
  const checkTemplates = (path, text) => {
    for (const ref of templateRefs(text)) {
      if (!FIELD_KEY.test(ref)) err(file, path, `gabarit {{${ref}}} mal formé`);
      else if (!fields.has(ref)) err(file, path, `gabarit {{${ref}}} : champ inconnu`);
      else if (isSecret(ref)) err(file, path, `gabarit {{${ref}}} : un champ secret ne peut pas être recopié dans un gabarit`);
    }
  };
  checkTemplates('/base_url', t.base_url);
  for (const [name, value] of Object.entries(t.headers ?? {})) {
    if (!/^[A-Za-z0-9-]+$/.test(name)) err(file, `/headers/${name}`, `nom d’en-tête invalide : « ${name} »`);
    checkTemplates(`/headers/${name}`, value);
  }
  // Serveur MCP (schéma 3) : same_as vise une action REST du type ; un outil caché n'a pas à y être aussi
  if (t.mcp) {
    const ids = new Set((t.actions ?? []).map((a) => a.id));
    for (const [tool, id] of Object.entries(t.mcp.same_as ?? {})) {
      if (!ids.has(id)) err(file, `/mcp/same_as/${tool}`, `action REST « ${id} » inconnue du type`);
    }
    for (const tool of t.mcp.hide ?? []) if (t.mcp.same_as?.[tool]) err(file, `/mcp/hide`, `« ${tool} » est à la fois caché et associé à une action (same_as)`);
  }
  if (t.per_user === true && t.auth.type !== 'oauth2') err(file, '/per_user', 'per_user : seulement avec auth.type oauth2');
  if (t.per_user_default === true && t.auth.type !== 'oauth2') err(file, '/per_user_default', 'per_user_default : seulement avec auth.type oauth2');
  if (t.webhooks?.signature) {
    const k = t.webhooks.signature.secret;
    if (!fields.has(k)) err(file, '/webhooks/signature/secret', `champ « ${k} » introuvable dans fields`);
    else if (!isSecret(k)) err(file, '/webhooks/signature/secret', `le champ « ${k} » doit être secret`);
  }
  for (const key of ['header', 'param', 'authorize_url', 'token_url', 'revoke_url', 'scopes']) {
    if (typeof t.auth[key] === 'string') checkTemplates(`/auth/${key}`, t.auth[key]);
  }
  if (t.test?.path) checkTemplates('/test/path', t.test.path);

  // Champs nommés par auth.
  const needField = (authKey, { secret }) => {
    const key = t.auth[authKey];
    if (key === undefined) {
      err(file, `/auth/${authKey}`, `« auth.${authKey} » obligatoire pour auth.type « ${t.auth.type} »${t.auth.signature ? ` (${t.auth.signature})` : ''}`);
      return;
    }
    if (!fields.has(key)) err(file, `/auth/${authKey}`, `champ « ${key} » introuvable dans fields`);
    else if (secret && !isSecret(key)) err(file, `/auth/${authKey}`, `le champ « ${key} » doit être de nature secret ou secret_textarea`);
    else if (!secret && isSecret(key)) err(file, `/auth/${authKey}`, `le champ « ${key} » ne doit pas être secret`);
  };
  switch (t.auth.type) {
    case 'bearer':
      needField('secret', { secret: true });
      break;
    case 'header':
      needField('secret', { secret: true });
      if (!t.auth.header) err(file, '/auth/header', 'nom d’en-tête obligatoire pour auth.type « header »');
      break;
    case 'query':
      needField('secret', { secret: true });
      if (!t.auth.param) err(file, '/auth/param', 'nom de paramètre obligatoire pour auth.type « query »');
      break;
    case 'basic':
      needField('username', { secret: false });
      needField('password', { secret: true });
      break;
    case 'signature':
      if (!t.auth.signature) err(file, '/auth/signature', 'module de signature obligatoire (ovh | google-service-account)');
      if (t.auth.signature === 'ovh') {
        needField('application_key', { secret: false });
        needField('application_secret', { secret: true });
        needField('consumer_key', { secret: true });
      }
      if (t.auth.signature === 'google-service-account') {
        needField('service_account', { secret: true });
        if (!Array.isArray(t.auth.scopes)) err(file, '/auth/scopes', 'liste de scopes obligatoire pour google-service-account');
      }
      break;
    case 'oauth2': {
      // Machine à machine (engine 0.93.3) : pas d'adresse d'autorisation ; assertion JWT : une clé privée au lieu du secret
      const machine = t.auth.grant === 'client_credentials' || t.auth.grant === 'jwt_bearer';
      const jwt = t.auth.client_auth === 'private_key_jwt' || t.auth.grant === 'jwt_bearer';
      needField('client_id', { secret: false });
      if (jwt) needField('private_key', { secret: true });
      else needField('client_secret', { secret: true });
      for (const key of machine ? ['token_url'] : ['authorize_url', 'token_url']) {
        if (!t.auth[key]) err(file, `/auth/${key}`, `« auth.${key} » obligatoire pour oauth2`);
      }
      if (!machine && (t.auth.grant_type || t.auth.token_params || t.auth.token_format)) err(file, '/auth/grant', 'grant_type, token_params, token_format : seulement en machine à machine (grant client_credentials ou jwt_bearer)');
      if (machine && (t.per_user || t.per_user_default)) err(file, '/per_user', 'per_user : jamais en machine à machine');
      for (const [k, v] of Object.entries(t.auth.token_params ?? {})) {
        checkTemplates(`/auth/token_params/${k}`, v);
        for (const m of String(v).matchAll(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g)) if (isSecret(m[1])) err(file, `/auth/token_params/${k}`, `{{${m[1]}}} : jamais un champ secret`);
      }
      break;
    }
    case 'secret_url':
      // L'adresse entière est le secret (flux iCal…) : son hôte doit être déclaré dans hosts
      needField('url', { secret: true });
      break;
    case 'plugin':
      // Auth faite par le plugin Steampipe seul (SigV4, client_credentials…) : ses champs lui vont par config
      if (!t.steampipe) err(file, '/auth/type', 'auth.type « plugin » : seulement pour un type à plugin (steampipe)');
      if (t.base_url) err(file, '/base_url', 'base_url sans objet pour auth.type « plugin »');
      break;
    case 'postgres':
    case 'mysql':
    case 'oracle':
    case 'sqlserver':
      for (const key of ['host', 'port', 'database', 'user', 'password']) {
        if (!fields.has(key)) err(file, '/fields', `champ « ${key} » obligatoire pour auth.type « ${t.auth.type} »`);
      }
      if (fields.has('password') && !isSecret('password')) err(file, '/fields', 'le champ « password » doit être secret');
      if (!t.provides?.includes(t.auth.type)) err(file, '/provides', `un type « ${t.auth.type} » doit fournir « ${t.auth.type} »`);
      break;
    case 'sqlite':
      // Un fichier du Stockage du projet : un seul champ storage { bucket, path }, jamais d'hôte ni de chemin libre
      if (t.fields?.find((f) => f.key === 'storage')?.kind !== 'storage') err(file, '/fields', 'champ « storage » (kind storage) obligatoire pour auth.type « sqlite »');
      for (const f of t.fields ?? []) if (f.key !== 'storage') err(file, '/fields', `auth.type « sqlite » : seul le champ storage est admis (« ${f.key} »)`);
      if (!t.provides?.includes('sqlite')) err(file, '/provides', 'un type « sqlite » doit fournir « sqlite »');
      break;
  }

  // Test.
  const testKind = t.test?.kind ?? 'http';
  if (t.test) {
    if (testKind === 'plugin') {
      // « Tester » lit une ligne d'une table du plugin (engine 0.79.1) ; meta (npm run meta-check) vérifie qu'elle en est une
      if (!t.steampipe) err(file, '/test/kind', 'test « plugin » : seulement pour un type à plugin (steampipe)');
      if (!t.test.table) err(file, '/test/table', 'test « plugin » : table obligatoire');
    } else if (t.auth.type === 'plugin') {
      err(file, '/test/kind', 'auth.type « plugin » : test.kind « plugin » attendu (meta n’appelle pas le service)');
    } else if (testKind === 'http') {
      if (!t.test.path) err(file, '/test/path', 'un test http doit donner son chemin');
      if (!t.test.method) err(file, '/test/method', 'un test http doit donner sa méthode');
    } else if (testKind === 'token') {
      // Engine 0.93.3 : « Tester » obtient seulement un jeton (machine à machine sans adresse d'essai)
      if (t.auth.type !== 'oauth2' || !['client_credentials', 'jwt_bearer'].includes(t.auth.grant)) err(file, '/test/kind', 'test « token » : seulement en OAuth 2 machine à machine (grant client_credentials ou jwt_bearer)');
    } else if (testKind !== t.auth.type) {
      err(file, '/test/kind', `test « ${testKind} » incohérent avec auth.type « ${t.auth.type} »`);
    }
  }

  // Hôtes autorisés et base_url.
  const httpType = !NO_HOST_AUTH.has(t.auth.type) || t.provides?.includes('http');
  const editable = t.base_url_editable === true;
  if (httpType) {
    if (!t.base_url) err(file, '/base_url', 'base_url obligatoire pour un type http');
    if (!NO_HOST_AUTH.has(t.auth.type) && !t.hosts?.length) {
      err(file, '/hosts', 'hosts obligatoire : la sortie n’envoie le secret qu’aux hôtes déclarés');
    }
  } else {
    if (t.base_url) err(file, '/base_url', `base_url sans objet pour auth.type « ${t.auth.type} »`);
    if (t.hosts && !t.steampipe) err(file, '/hosts', `hosts sans objet pour auth.type « ${t.auth.type} »`);
  }
  const hosts = t.hosts ?? [];
  if (hosts.includes('base_url') && !editable) {
    err(file, '/hosts', '« base_url » dans hosts n’est permis qu’avec base_url_editable: true');
  }
  if (t.base_url) {
    const refs = templateRefs(t.base_url);
    if (refs.length > 0) {
      if (editable) err(file, '/base_url', 'une adresse modifiable ne peut pas contenir de gabarit {{…}}');
      // Gabarit en tête : il porte l’hôte, donc chaque valeur possible doit être couverte.
      // Gabarit ailleurs : l’hôte reste celui de la partie fixe.
      const head = t.base_url.match(/^\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/);
      if (head) {
        const f = fields.get(head[1]);
        if (f && f.kind !== 'select') {
          err(file, '/base_url', `le champ {{${head[1]}}} qui porte l’hôte doit être une liste (select) pour que les hôtes restent connus`);
        } else if (f?.options) {
          for (const o of f.options) checkUrlHost(o.value.trim() + t.base_url.slice(head[0].length), hosts, false, file, `/fields/${head[1]}/options`, err);
        }
      } else {
        const authority = t.base_url.indexOf('/', t.base_url.indexOf('://') + 3);
        if (authority === -1 || t.base_url.indexOf('{{') < authority) {
          err(file, '/base_url', 'un gabarit {{…}} ne peut figurer dans l’hôte que s’il occupe toute la tête de l’adresse (champ select)');
        }
        checkUrlHost(t.base_url.replace(TEMPLATE, 'x'), hosts, editable, file, '/base_url', err);
      }
    } else {
      checkUrlHost(t.base_url, hosts, editable, file, '/base_url', err);
    }
  }

  // Ce que fournit le type.
  const provides = t.provides ?? [];
  if (provides.includes('ai') && !provides.includes('http')) err(file, '/provides', '« ai » suppose « http »');
  if (provides.includes('http') && NO_HOST_AUTH.has(t.auth.type) && t.auth.type !== 'none') {
    err(file, '/provides', `« http » incompatible avec auth.type « ${t.auth.type} »`);
  }

  // Actions (étapes de flow).
  // Adresses nommées (engine 0.84.0) : fixes, chacune couverte par hosts (le secret y part)
  for (const [k, u] of Object.entries(t.apis ?? {})) {
    if (templateRefs(u).length) err(file, `/apis/${k}`, 'une adresse nommée est fixe (pas de gabarit {{…}})');
    else checkUrlHost(u, hosts, false, file, `/apis/${k}`, err);
  }
  if (t.test?.api !== undefined && !(t.apis ?? {})[t.test.api]) err(file, '/test/api', `api « ${t.test.api} » inconnue du type (apis)`);
  if (t.auth.subject !== undefined) {
    if (t.auth.type !== 'signature') err(file, '/auth/subject', 'auth.subject : seulement pour auth.type « signature » (compte de service Google)');
    const f = fields.get(t.auth.subject);
    if (!f || SECRET_KINDS.has(f.kind)) err(file, '/auth/subject', `auth.subject : un champ non secret du type (« ${t.auth.subject} »)`);
  }
  // Produits (engine 0.84.0) : identifiants uniques, actions citées connues du type
  if (t.scope_groups) {
    const actionIds = new Set((t.actions ?? []).map((a) => a.id));
    const seen = new Set();
    t.scope_groups.groups.forEach((g, i) => {
      if (seen.has(g.id)) err(file, `/scope_groups/groups/${i}/id`, `produit « ${g.id} » en double`);
      seen.add(g.id);
      const lv = new Set();
      (g.levels ?? []).forEach((l, j) => {
        if (lv.has(l.id)) err(file, `/scope_groups/groups/${i}/levels/${j}/id`, `niveau « ${l.id} » en double`);
        lv.add(l.id);
      });
      for (const [path, list] of [[`/scope_groups/groups/${i}/actions`, g.actions ?? []], ...(g.levels ?? []).map((l, j) => [`/scope_groups/groups/${i}/levels/${j}/actions`, l.actions ?? []])]) for (const a of list) if (!actionIds.has(a)) err(file, path, `action « ${a} » inconnue du type`);
    });
    if (t.auth.type !== 'oauth2' && t.auth.type !== 'signature' && !(t.auth_modes ?? []).length) err(file, '/scope_groups', 'des produits (portées) supposent OAuth 2 ou un compte de service');
  }
  if (t.actions) checkActions(t, file, err);
  if (t.actions?.length && !provides.includes('http')) err(file, '/actions', 'des actions supposent un type « http »');

  // Lecture tabulaire.
  if (t.tabular) checkTabular(t, file, err);
  if (t.tabular && !provides.includes('tabular')) err(file, '/provides', 'un type avec « tabular » doit fournir « tabular »');
  if (provides.includes('tabular') && !t.tabular && provides.includes('http')) {
    err(file, '/tabular', 'un type http qui fournit « tabular » doit décrire sa lecture tabulaire');
  }
}

function checkUrlHost(url, hosts, editable, file, path, err) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    err(file, path, `adresse invalide : « ${url} »`);
    return;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) err(file, path, `protocole non permis : ${parsed.protocol}`);
  if (parsed.username || parsed.password) err(file, path, 'une adresse ne doit pas contenir d’identifiants');
  if (!hostCovered(parsed.hostname, hosts, editable)) {
    err(file, '/hosts', `l’hôte « ${parsed.hostname} » de ${path.slice(1)} n’est pas couvert par hosts`);
  }
}

function checkTabular(t, file, err) {
  const { objects, records } = t.tabular;
  const known = [];
  const placeholders = (text) => [...String(text).matchAll(/\{([a-z][a-z0-9_]*)\}/g)].map((m) => m[1]);
  objects.forEach((o, i) => {
    const base = `/tabular/objects/${i}`;
    if (known.includes(o.id)) err(file, `${base}/id`, `objet « ${o.id} » en double`);
    const modes = [o.list, o.choices, o.input].filter((x) => x !== undefined && x !== false).length;
    if (modes !== 1) err(file, base, 'un objet donne exactement une façon de choisir : list, choices ou input: true');
    if (o.input && !o.hint) err(file, `${base}/hint`, 'un objet saisi (input: true) doit guider la saisie par un hint');
    if (o.list) {
      for (const p of placeholders(o.list.path)) {
        if (!known.includes(p)) err(file, `${base}/list/path`, `{${p}} ne désigne aucun objet précédent`);
      }
      if (o.list.method === 'POST' && !o.list.body) err(file, `${base}/list/body`, 'une liste en POST doit donner son corps (body)');
      checkPagination(o.list.pagination, file, `${base}/list/pagination`, err);
    }
    known.push(o.id);
  });
  // La lecture du type, puis celle de chaque choix fixe qui la change (fusion superficielle, comme poad)
  const variants = [{ r: records, at: '/tabular/records' }];
  objects.forEach((o, i) =>
    (o.choices ?? []).forEach((c, j) => {
      if (c.records) variants.push({ r: { ...records, ...c.records }, at: `/tabular/objects/${i}/choices/${j}/records` });
    }),
  );
  for (const { r, at } of variants) {
    for (const p of placeholders(r.path)) {
      if (!known.includes(p)) err(file, `${at}/path`, `{${p}} ne désigne aucun objet`);
    }
    if (r.method === 'POST' && !r.body) err(file, `${at}/body`, 'une lecture en POST doit donner son corps (body)');
    if (r.method !== 'POST' && r.body) err(file, `${at}/body`, 'body réservé à method: POST');
    checkPagination(r.pagination, file, `${at}/pagination`, err, r.method);
    const params = new Set((r.params ?? []).map((p) => p.name));
    (r.pushdown ?? []).forEach((p, i) => {
      const base = `${at}/pushdown/${i}`;
      if (!p.column && !p.formula) err(file, base, 'un filtre transmis donne une colonne (column) ou une formule (formula)');
      if (!params.has(p.param)) err(file, `${base}/param`, `paramètre « ${p.param} » absent de records.params`);
    });
    if (r.values === 'notion' && r.shape === 'rows') err(file, `${at}/values`, 'le décodeur notion lit des objets (shape: objects)');
    if (r.each && r.shape === 'rows') err(file, `${at}/each`, 'each lit des identifiants, pas des lignes (shape: rows)');
  }
}

function checkPagination(p, file, path, err, method = 'GET') {
  if (!p) return;
  const need = (key) => {
    if (p[key] === undefined) err(file, `${path}/${key}`, `« ${key} » obligatoire pour une pagination « ${p.type} »`);
  };
  if (p.type === 'cursor') {
    need('param');
    need('next');
  }
  if (p.type === 'offset' || p.type === 'page') need('param');
  if (p.type === 'link') need('next');
  if (p.in === 'body' && method !== 'POST' && path.includes('records')) err(file, `${path}/in`, 'pagination dans le corps réservée à method: POST');
  if (p.size !== undefined && p.size <= 0) err(file, `${path}/size`, 'la taille de page doit être positive');
}

const ACTION_TEMPLATE = /\{\{\s*([^}]*?)\s*\}\}/g;
const WHOLE_TEMPLATE = /^\{\{\s*([a-z][a-z0-9_]*)\s*\}\}$/;
const FORBIDDEN_HEADER = /^(authorization|proxy-authorization|cookie|host|content-length|x-api-key|api-key|apikey)$|^x-poad-/i;
const MAX_PAGES = 50;

/** Gabarits {{x}} d'une valeur JSON (clés et valeurs), avec leur chemin. */
function bodyRefs(value, path, out) {
  // { $each: "{{objet}}", item: gabarit } (engine 0.84.0) : une entrée par clé ; $key, $value, $field dans item
  if (value && typeof value === 'object' && !Array.isArray(value) && '$each' in value) {
    const extra = Object.keys(value).filter((k) => !['$each', 'item'].includes(k));
    const w = typeof value.$each === 'string' ? value.$each.match(WHOLE_TEMPLATE) : null;
    if (!w || extra.length || value.item === undefined) out.push({ ref: '', path, bad: '« $each » : { $each: "{{param}}", item: gabarit }, rien d’autre' });
    else out.push({ ref: w[1], path: `${path}/$each`, whole: true, each: true });
    const inner = bodyRefs(value.item, `${path}/item`, []);
    for (const r of inner) if (!['$key', '$value', '$field'].includes(r.ref)) out.push(r);
    return out;
  }
  if (typeof value === 'string') {
    for (const m of value.matchAll(ACTION_TEMPLATE)) out.push({ ref: m[1], path, whole: WHOLE_TEMPLATE.test(value) });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => bodyRefs(v, `${path}/${i}`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === '...') {
        if (typeof v !== 'string' || !WHOLE_TEMPLATE.test(v)) out.push({ ref: '', path: `${path}/...`, bad: 'la clé « ... » étale un paramètre objet : sa valeur est exactement « {{param}} »' });
        else out.push({ ref: v.match(WHOLE_TEMPLATE)[1], path: `${path}/...`, whole: true, spread: true });
        continue;
      }
      for (const m of k.matchAll(ACTION_TEMPLATE)) out.push({ ref: m[1], path: `${path}/${k}`, key: true });
      bodyRefs(v, `${path}/${k}`, out);
    }
  }
  return out;
}

/** Règles des actions : identifiants, paramètres, gabarits, pagination, sortie. */
function checkActions(t, file, err) {
  t.actions.forEach((a, i) => {
    const at = `/actions/${i}`;
    // Une action d’un service cite sa documentation ; l’appel libre d’un générique ({{path}}) n’en a pas. Un type
    // converti (source) sans page propre à l’action renvoie à la documentation du type, qui devient obligatoire.
    if (!a.docs && !WHOLE_TEMPLATE.test(a.path) && !(t.source && t.docs)) err(file, `${at}/docs`, t.source ? 'une action convertie sans page propre (docs) suppose la documentation du type (docs)' : 'une action cite la page de la documentation officielle de l’API (docs)');
    const methodRef = a.method.match(WHOLE_TEMPLATE)?.[1];
    if (!a.label_en) err(file, `${at}/label_en`, 'libellé anglais obligatoire (label_en)');
    const params = new Map();
    (a.params ?? []).forEach((p, j) => {
      const pa = `${at}/params/${j}`;
      if (params.has(p.key)) err(file, `${pa}/key`, `paramètre « ${p.key} » en double`);
      params.set(p.key, p);
      if (p.type === 'select' && !p.options) err(file, `${pa}/options`, 'un paramètre « select » donne ses options');
      // Des options sur un nombre : une liste dont la valeur envoyée reste un nombre (priorité Todoist)
      if (!['select', 'integer', 'number'].includes(p.type) && p.options) err(file, `${pa}/options`, 'options réservées aux paramètres « select », « integer » et « number »');
      if (p.options && ['integer', 'number'].includes(p.type) && p.options.some((o) => !/^-?\d+(\.\d+)?$/.test(o.value))) err(file, `${pa}/options`, 'les options d’un nombre sont des nombres');
      if (p.options && p.default !== undefined && !p.options.some((o) => o.value === String(p.default))) err(file, `${pa}/default`, `défaut « ${p.default} » absent des options`);
      if (p.items && p.type !== 'list') err(file, `${pa}/items`, 'items réservé aux paramètres « list »');
      if (p.shape !== undefined && p.type !== 'list' && p.type !== 'file') err(file, `${pa}/shape`, 'shape réservé aux paramètres « list » et « file »');
      if (p.shape !== undefined) for (const r of bodyRefs(p.shape, `${pa}/shape`, [])) if (r.bad || !['$item', '$name', '$content_type', '$size', '$base64'].includes(r.ref)) err(file, `${pa}/shape`, r.bad ?? `{{${r.ref}}} : seulement {{$item}}, {{$name}}, {{$content_type}}, {{$size}}, {{$base64}} dans shape`);
      if ((p.type === 'file' || p.items === 'file') && p.default !== undefined) err(file, `${pa}/default`, 'un fichier n’a pas de défaut');
      if (['number', 'integer'].includes(p.type) && p.default !== undefined && typeof p.default !== 'number') err(file, `${pa}/default`, 'le défaut d’un nombre est un nombre');
      if (p.type === 'boolean' && p.default !== undefined && typeof p.default !== 'boolean') err(file, `${pa}/default`, 'le défaut d’un booléen est un booléen');
      if (!p.label_en) err(file, `${pa}/label_en`, 'libellé anglais obligatoire (label_en)');
      if (p.options_from && p.options) err(file, `${pa}/options_from`, 'options fixes ou options_from, pas les deux');
      if (p.options_from && !['text', 'integer', 'number', 'list'].includes(p.type)) err(file, `${pa}/options_from`, 'options_from : paramètre « text », « integer », « number » ou « list »');
    });
    // Listes dynamiques : gabarits {{x}} vers un autre paramètre de l’action, contrôlés comme les autres
    (a.params ?? []).forEach((p, j) => {
      const of = p.options_from;
      if (!of) return;
      const pa = `${at}/params/${j}/options_from`;
      const refOk = (ref, path) => {
        if (!FIELD_KEY.test(ref)) return err(file, path, `gabarit {{${ref}}} mal formé`);
        const q = params.get(ref);
        if (!q) return err(file, path, `gabarit {{${ref}}} : paramètre inconnu de l’action`);
        if (ref === p.key) return err(file, path, `{{${ref}}} : une liste ne dépend pas d’elle-même`);
        if (['object', 'list', 'path'].includes(q.type)) err(file, path, `{{${ref}}} (${q.type}) ne peut pas servir dans une liste dynamique`);
      };
      for (const m of of.path.matchAll(ACTION_TEMPLATE)) refOk(m[1], `${pa}/path`);
      if (/[?#]/.test(of.path)) err(file, `${pa}/path`, 'pas de « ? » ni de « # » dans le chemin');
      if (of.body !== undefined) {
        if (of.method !== 'POST') err(file, `${pa}/body`, 'body réservé à method: POST');
        for (const r of bodyRefs(of.body, `${pa}/body`, [])) {
          if (r.bad) err(file, r.path, r.bad);
          else refOk(r.ref, r.path);
        }
      }
      if (of.method === 'POST' && of.body === undefined) err(file, `${pa}/body`, 'une liste en POST doit donner son corps (body)');
      checkPagination(of.pagination, file, `${pa}/pagination`, err, of.method ?? 'GET');
    });
    const used = new Set();
    if (methodRef) {
      const mp = params.get(methodRef);
      if (!mp || mp.type !== 'select' || !mp.options?.every((o) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(o.value))) err(file, `${at}/method`, `{{${methodRef}}} : un paramètre « select » dont les options sont des méthodes HTTP`);
      used.add(methodRef);
    }
    const use = (ref, path, extra = {}) => {
      // Variables de poad (engine 0.84.0) : $message (message composé), $prev.<chemin> (seconde requête)
      if (ref === '$message') return a.message ? undefined : err(file, path, '{{$message}} suppose un message (clé message)');
      if (/^\$prev\.[A-Za-z0-9_@.-]+$/.test(ref)) return extra.then ? undefined : err(file, path, `{{${ref}}} : seulement dans la seconde requête (then)`);
      if (!FIELD_KEY.test(ref)) return err(file, path, `gabarit {{${ref}}} mal formé`);
      const p = params.get(ref);
      if (!p) return err(file, path, `gabarit {{${ref}}} : paramètre inconnu de l’action`);
      used.add(ref);
      if (p.type === 'path' && !extra.wholePath) err(file, path, `{{${ref}}} est un chemin : il ne sert que comme chemin entier (path: "{{${ref}}}")`);
      if (extra.spread && p.type !== 'object') err(file, path, `« ... » étale un paramètre « object » ({{${ref}}} est « ${p.type} »)`);
      if (extra.inText && ['object', 'list'].includes(p.type)) err(file, path, `{{${ref}}} (${p.type}) ne peut être qu’une valeur entière, pas un morceau de texte`);
      if (extra.segment && !p.required && p.default === undefined) err(file, path, `{{${ref}}} figure dans le chemin : il doit être obligatoire`);
    };
    // Chemin
    const whole = a.path.match(WHOLE_TEMPLATE);
    if (whole) use(whole[1], `${at}/path`, { wholePath: true });
    else for (const m of a.path.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/path`, { segment: true, inText: true });
    if (/[?#]/.test(a.path)) err(file, `${at}/path`, 'pas de « ? » ni de « # » dans le chemin : les paramètres d’URL vont dans « query »');
    // Paramètres d’URL
    if (typeof a.query === 'string') use(a.query.match(WHOLE_TEMPLATE)[1], `${at}/query`, { spread: true });
    else
      for (const [k, v] of Object.entries(a.query ?? {})) {
        const w = v.match(WHOLE_TEMPLATE);
        for (const m of v.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/query/${k}`, w ? {} : { inText: true });
      }
    // En-têtes
    for (const [k, v] of Object.entries(a.headers ?? {})) {
      if (!/^[A-Za-z0-9-]+$/.test(k) || FORBIDDEN_HEADER.test(k)) err(file, `${at}/headers/${k}`, `en-tête « ${k} » interdit dans une action (l’authentification est celle de la connexion)`);
      for (const m of v.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/headers/${k}`, { inText: true });
    }
    // Corps
    if (a.body !== undefined) {
      if (['GET', 'DELETE'].includes(a.method)) err(file, `${at}/body`, `pas de corps pour ${a.method}`);
      for (const r of bodyRefs(a.body, `${at}/body`, [])) {
        if (r.bad) err(file, r.path, r.bad);
        else use(r.ref, r.path, { spread: r.spread, inText: r.key || !r.whole });
      }
    }
    // Adresse nommée, message, fichiers, seconde requête (engine 0.84.0)
    const apis = t.apis ?? {};
    if (a.api !== undefined && !apis[a.api]) err(file, `${at}/api`, `api « ${a.api} » inconnue du type (apis : ${Object.keys(apis).join(', ') || 'aucune'})`);
    const fileParam = (k, path, what) => {
      const p = params.get(k);
      if (!p || p.type !== 'file') return err(file, path, `${what} : un paramètre « file » de l’action`);
      used.add(k);
    };
    if (a.upload) {
      fileParam(a.upload.file, `${at}/upload/file`, 'upload.file');
      if (['GET', 'DELETE'].includes(a.method)) err(file, `${at}/upload`, `pas d’envoi de fichier en ${a.method}`);
      if (a.upload.as === 'raw' && a.body !== undefined) err(file, `${at}/upload`, 'upload raw : le corps est le fichier, pas de body');
    }
    if (a.download) {
      fileParam(a.download.to, `${at}/download/to`, 'download.to');
      if (a.output && a.output.type !== 'object') err(file, `${at}/output`, 'une action download rend l’objet écrit (output.type: object)');
    }
    if (a.message) {
      if (['GET', 'DELETE'].includes(a.method)) err(file, `${at}/message`, `pas de message en ${a.method}`);
      const refs = bodyRefs(a.body ?? null, `${at}/body`, []);
      if (!refs.some((r) => r.ref === '$message')) err(file, `${at}/message`, 'le corps envoie le message composé ({{$message}})');
      for (const [k, v] of Object.entries(a.message)) {
        const w = v.match(WHOLE_TEMPLATE);
        if (k === 'attachments') {
          const p = w ? params.get(w[1]) : null;
          if (!p || !(p.type === 'file' || (p.type === 'list' && p.items === 'file'))) err(file, `${at}/message/attachments`, 'attachments : « {{param}} » d’un paramètre file, ou list de file');
          else used.add(w[1]);
          continue;
        }
        for (const m of v.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/message/${k}`, w ? {} : { inText: true });
      }
    }
    if (a.then) {
      const th = a.then;
      if (th.api !== undefined && !apis[th.api]) err(file, `${at}/then/api`, `api « ${th.api} » inconnue du type`);
      for (const m of th.path.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/then/path`, { segment: true, inText: true, then: true });
      if (/[?#]/.test(th.path)) err(file, `${at}/then/path`, 'pas de « ? » ni de « # » dans le chemin');
      for (const [k, v] of Object.entries(th.query ?? {})) for (const m of v.matchAll(ACTION_TEMPLATE)) use(m[1], `${at}/then/query/${k}`, { inText: !WHOLE_TEMPLATE.test(v) && !/^\{\{\s*\$prev/.test(v), then: true });
      if (th.body !== undefined) {
        if (['GET', 'DELETE'].includes(th.method)) err(file, `${at}/then/body`, `pas de corps pour ${th.method}`);
        for (const r of bodyRefs(th.body, `${at}/then/body`, [])) {
          if (r.bad) err(file, r.path, r.bad);
          else use(r.ref, r.path, { spread: r.spread, inText: r.key || (!r.whole && !r.ref.startsWith('$')), then: true });
        }
      }
      if (a.pagination && a.pagination.type !== 'none') err(file, `${at}/then`, 'une action paginée n’a pas de seconde requête');
    }
    if (a.download && a.pagination && a.pagination.type !== 'none') err(file, `${at}/download`, 'une action download n’est pas paginée');
    for (const key of params.keys()) if (!used.has(key)) err(file, `${at}/params`, `paramètre « ${key} » jamais utilisé (chemin, query, en-têtes ou corps)`);
    // Pagination et sortie
    const pg = a.pagination;
    const out = a.output ?? { type: 'object' };
    if (pg && pg.type !== 'none') {
      if (out.type !== 'list') err(file, `${at}/pagination`, 'une action paginée rend une liste (output.type: list)');
      if (pg.type === 'cursor' && (!pg.param || !pg.next)) err(file, `${at}/pagination`, 'pagination « cursor » : param et next obligatoires');
      if ((pg.type === 'offset' || pg.type === 'page') && !pg.param) err(file, `${at}/pagination`, `pagination « ${pg.type} » : param obligatoire`);
      if (pg.in === 'body' && !['POST', 'PUT', 'PATCH'].includes(a.method)) err(file, `${at}/pagination/in`, 'pagination dans le corps : méthode POST, PUT ou PATCH');
      if (pg.max_pages !== undefined && (pg.max_pages < 1 || pg.max_pages > MAX_PAGES)) err(file, `${at}/pagination/max_pages`, `de 1 à ${MAX_PAGES} pages`);
      if (pg.size !== undefined && pg.size <= 0) err(file, `${at}/pagination/size`, 'la taille de page doit être positive');
    }
    if (out.items !== undefined && out.type !== 'list') err(file, `${at}/output/items`, 'items réservé à output.type: list');
    (a.errors ?? []).forEach((e, j) => {
      if (e.status < 400 || e.status > 599) err(file, `${at}/errors/${j}/status`, 'un statut d’erreur HTTP (400 à 599)');
    });
  });
}
