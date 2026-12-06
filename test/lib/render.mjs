// Rendu d'une action du catalogue et émulation de la sortie de poad, pour les tests.
// Fidèle à la sémantique documentée dans le README (section « Actions ») et à celle du service meta de poad
// (coerceParams / renderAction) : défauts appliqués, valeurs converties à leur type, gabarit entier typé, clés vides
// retirées, objet vidé retiré, « ... » étalé, clé gabarit, paramètres d'URL (liste → clé répétée), pas de corps
// avec GET ni DELETE. La sortie pose l'authentification du type et n'envoie le secret qu'aux hôtes déclarés.

const TEMPLATE = /\{\{\s*([^}]*?)\s*\}\}/g;
const WHOLE = /^\{\{\s*([a-z][a-z0-9_]*)\s*\}\}$/;
const NUMERIC = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const absent = (v) => v === undefined || v === null || v === '';
const wholeRef = (v) => (typeof v === 'string' ? (WHOLE.exec(v)?.[1] ?? null) : null);

function coerceOne(p, v) {
  const bad = (what) => {
    throw new Error(`paramètre « ${p.key} » : ${what}`);
  };
  switch (p.type) {
    case 'text':
    case 'textarea':
      return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
    case 'number':
    case 'integer': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && NUMERIC.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isFinite(n)) bad('un nombre est attendu');
      if (p.type === 'integer' && !Number.isInteger(n)) bad('un entier est attendu');
      if (p.options && !p.options.some((o) => o.value === String(n))) bad('hors options');
      return n;
    }
    case 'boolean':
      if (typeof v === 'boolean') return v;
      if (v === 'true') return true;
      if (v === 'false') return false;
      return bad('true ou false');
    case 'datetime': {
      const t = Date.parse(String(v));
      return Number.isFinite(t) ? new Date(t).toISOString() : bad('date et heure');
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : bad('date');
    case 'select': {
      const text = String(v);
      if (p.options && !p.options.some((o) => o.value === text)) bad('hors options');
      return text;
    }
    case 'list': {
      const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;]/).map((x) => x.trim()).filter(Boolean) : [v];
      if (p.items === 'number') return list.map((x) => coerceOne({ ...p, type: 'number', options: undefined }, x));
      if (p.items === 'text') return list.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
      return list;
    }
    case 'object':
      return isObj(v) ? v : bad('un objet est attendu');
    case 'path':
      return String(v);
  }
  return v;
}

/** Paramètres donnés → valeurs converties (défauts appliqués, obligatoires contrôlés). */
export function coerceParams(action, given = {}) {
  const params = action.params ?? [];
  for (const k of Object.keys(given)) if (!params.some((p) => p.key === k)) throw new Error(`paramètre inconnu « ${k} »`);
  const values = {};
  for (const p of params) {
    const v = absent(given[p.key]) ? p.default : given[p.key];
    if (absent(v)) {
      if (p.required) throw new Error(`paramètre « ${p.key} » obligatoire`);
      continue;
    }
    values[p.key] = coerceOne(p, v);
  }
  return values;
}

const DROP = Symbol('drop');
const textOf = (v) => (typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
const interpolate = (s, values) => s.replace(TEMPLATE, (_, k) => (absent(values[k]) ? '' : textOf(values[k])));

function renderValue(v, values) {
  if (typeof v === 'string') {
    const ref = wholeRef(v);
    if (ref) return absent(values[ref]) ? { value: DROP, dropped: true } : { value: values[ref], dropped: false };
    return { value: interpolate(v, values), dropped: false };
  }
  if (Array.isArray(v)) {
    const out = [];
    let dropped = false;
    for (const x of v) {
      const r = renderValue(x, values);
      if (r.dropped) dropped = true;
      else out.push(r.value);
    }
    if (dropped && out.length === 0 && v.length > 0) return { value: DROP, dropped: true };
    return { value: out, dropped: false };
  }
  if (isObj(v)) {
    const out = {};
    let dropped = false;
    for (const [k, x] of Object.entries(v)) {
      if (k === '...') {
        const ref = wholeRef(x);
        const spread = ref ? values[ref] : undefined;
        if (isObj(spread)) Object.assign(out, spread);
        else dropped = true;
        continue;
      }
      const key = interpolate(k, values);
      if (!key) {
        dropped = true;
        continue;
      }
      const r = renderValue(x, values);
      if (r.value === DROP) dropped = true;
      else out[key] = r.value;
    }
    if (dropped && Object.keys(out).length === 0 && Object.keys(v).length > 0) return { value: DROP, dropped: true };
    return { value: out, dropped: dropped && Object.values(v).some((x) => typeof x === 'string' && wholeRef(x) && absent(values[wholeRef(x)])) };
  }
  return { value: v, dropped: false };
}

const queryText = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v));

/** La requête d'une action : { method, path, query: [[k, v]], headers, body? }. */
export function renderAction(a, values) {
  const methodRef = wholeRef(a.method);
  const method = methodRef ? String(values[methodRef] ?? '').toUpperCase() : a.method;
  const pathRef = wholeRef(a.path);
  const path = pathRef
    ? String(values[pathRef])
    : a.path.replace(TEMPLATE, (_, k) => {
        if (absent(values[k])) throw new Error(`paramètre « ${k} » obligatoire (chemin)`);
        return encodeURIComponent(textOf(values[k]));
      });
  const query = [];
  if (typeof a.query === 'string') {
    const obj = values[wholeRef(a.query) ?? ''];
    if (isObj(obj)) for (const [k, v] of Object.entries(obj)) if (!absent(v)) for (const x of Array.isArray(v) ? v : [v]) query.push([k, queryText(x)]);
  } else
    for (const [k, tpl] of Object.entries(a.query ?? {})) {
      const ref = wholeRef(tpl);
      if (ref) {
        const v = values[ref];
        if (absent(v)) continue;
        for (const x of Array.isArray(v) ? v : [v]) query.push([k, queryText(x)]);
      } else {
        const text = interpolate(tpl, values);
        if (text !== '') query.push([k, text]);
      }
    }
  const headers = {};
  for (const [k, tpl] of Object.entries(a.headers ?? {})) {
    const text = interpolate(tpl, values).replace(/[\r\n]/g, ' ');
    if (text !== '') headers[k] = text;
  }
  let body;
  if (a.body !== undefined && !['GET', 'DELETE'].includes(method)) {
    const r = renderValue(a.body, values);
    if (r.value !== DROP) body = r.value;
  }
  return { method, path, query, headers, ...(body !== undefined ? { body } : {}) };
}

// --- Sortie de poad (émulation) -----------------------------------------------------------------------------------

const hostCovered = (host, hosts) => hosts.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : h === host));
const fill = (s, fields) => String(s).replace(TEMPLATE, (_, k) => fields[k] ?? '');

/**
 * Envoie la requête rendue `req` d'un type `t` (résolu), avec les valeurs de connexion `fields` et, en OAuth 2, le
 * jeton `token`. `target` remplace l'origine de base_url (le faux serveur) ; l'hôte déclaré est envoyé dans
 * X-Hote-Prevu. Refuse d'envoyer le secret à un hôte hors de `hosts`. Renvoie la réponse de fetch.
 */
export async function egressSend(t, req, { fields, token, target }) {
  const base = new URL(fill(t.base_url, fields));
  if (!hostCovered(base.hostname, t.hosts ?? [])) throw new Error(`sortie : l’hôte ${base.hostname} n’est pas déclaré dans hosts`);
  const basePath = base.pathname.replace(/\/+$/, '');
  const url = new URL(`${basePath}${req.path}`, target);
  for (const [k, v] of req.query) url.searchParams.append(k, v);
  const headers = { 'X-Hote-Prevu': base.hostname };
  for (const [k, v] of Object.entries(t.headers ?? {})) headers[k] = fill(v, fields);
  Object.assign(headers, req.headers);
  const a = t.auth;
  switch (a.type) {
    case 'bearer':
      headers.Authorization = `Bearer ${fields[a.secret]}`;
      break;
    case 'header':
      headers[fill(a.header, fields)] = `${a.prefix ?? ''}${fields[a.secret]}`;
      break;
    case 'query':
      url.searchParams.append(fill(a.param, fields), fields[a.secret]);
      break;
    case 'basic':
      headers.Authorization = `Basic ${Buffer.from(`${fields[a.username]}:${fields[a.password]}`).toString('base64')}`;
      break;
    case 'oauth2':
      headers.Authorization = `Bearer ${token}`;
      break;
    default:
      throw new Error(`sortie : authentification ${a.type} non émulée`);
  }
  if (req.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(url, { method: req.method, headers, body: req.body !== undefined ? JSON.stringify(req.body) : undefined });
}
