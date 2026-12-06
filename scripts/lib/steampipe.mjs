// Tables d'un plugin Steampipe exécuté tel quel (engine 0.77.0) : connecteurs/<id>/steampipe/schema.json (écrit par
// scripts/steampipe/build.sh, d'après GetSchema du binaire épinglé) devient la liste `tables` du type dans
// dist/catalog.json, chaque table portant `plugin: <son nom chez le plugin>` (pas de `list` : le plugin lit).
// Traductions relues : connecteurs/<id>/steampipe/fr.yaml (table → description_fr, columns: colonne → description_fr).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
const OPS = new Set(['=', '<>', '<', '<=', '>', '>=']);
// Colonnes de Steampipe lui-même (connexion, contexte) : sans objet dans poad
const META_COLUMNS = new Set(['_ctx', 'sp_connection_name', 'sp_ctx']);
const TYPES = { BOOL: 'boolean', INT: 'bigint', DOUBLE: 'double precision', STRING: 'text', JSON: 'jsonb', DATETIME: 'timestamptz', TIMESTAMP: 'timestamptz', IPADDR: 'inet', INET: 'inet', CIDR: 'cidr', LTREE: 'text' };
// Derniers mots laissés au singulier (adjectifs, indénombrables, déjà au pluriel)
const KEEP = new Set(['daily', 'weekly', 'monthly', 'code', 'data', 'metadata', 'info', 'information', 'status', 'usage', 'settings', 'access', 'stats', 'analysis', 'news', 'traffic', 'detail', 'current', 'forecast', 'me', 'iam', 'billing', 'compliance', 'protection', 'security', 'search', 'tree']);

/** Pluriel anglais du dernier mot d'un nom de table (« garder le pluriel » des tables poad). Pure. */
export const pluralize = (name) => {
  const parts = name.split('_');
  const last = parts[parts.length - 1];
  if (!last || KEEP.has(last)) return name;
  if (/s$/.test(last) && !/(ss|us|is)$/.test(last)) return name;
  let p;
  if (/[^aeiou]y$/.test(last)) p = `${last.slice(0, -1)}ies`;
  else if (/(s|x|z|ch|sh)$/.test(last)) p = `${last}es`;
  else p = `${last}s`;
  parts[parts.length - 1] = p;
  return parts.join('_');
};

/** Nom poad d'une table du plugin : préfixe du plugin retiré, dernier mot au pluriel. Pure. */
export const tableName = (plugin, name) => {
  const bare = name.startsWith(`${plugin}_`) ? name.slice(plugin.length + 1) : name;
  return pluralize(bare);
};

const keyOps = (k) => {
  const ops = (k.operators?.length ? k.operators : ['=']).filter((o) => OPS.has(o));
  return [...new Set(ops)];
};

/**
 * Tables du plugin d'un type. Rend { tables, errors } ; une table sans colonne utilisable est écartée (erreur).
 */
export function steampipeTables(root, id, sp) {
  const errors = [];
  const file = `connecteurs/${id}/steampipe/schema.json`;
  const path = join(root, file);
  if (!existsSync(path)) return { tables: [], errors: [{ file, path: '/', message: `schéma du plugin absent : lancez scripts/steampipe/build.sh ${id}` }] };
  let schema;
  try {
    schema = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    return { tables: [], errors: [{ file, path: '/', message: `JSON invalide : ${e.message}` }] };
  }
  const frPath = join(root, `connecteurs/${id}/steampipe/fr.yaml`);
  const fr = existsSync(frPath) ? parseYaml(readFileSync(frPath, 'utf8')) ?? {} : {};
  const version = String(sp.version).replace(/^v/, '').replace(/-.*/, '');
  const seen = new Set();
  const tables = [];
  for (const t of schema.tables ?? []) {
    let name = tableName(sp.plugin, t.name);
    if (seen.has(name)) name = t.name.startsWith(`${sp.plugin}_`) ? t.name.slice(sp.plugin.length + 1) : t.name;
    if (!NAME_RE.test(name) || seen.has(name)) {
      errors.push({ file, path: `/tables/${t.name}`, message: `nom de table inutilisable « ${name} »` });
      continue;
    }
    const columns = [];
    for (const c of t.columns ?? []) {
      if (META_COLUMNS.has(c.name) || !NAME_RE.test(c.name)) continue;
      const col = { name: c.name, type: TYPES[c.type] ?? 'text' };
      if (c.description) col.description = c.description;
      const cfr = fr[t.name]?.columns?.[c.name];
      if (typeof cfr === 'string' && cfr) col.description_fr = cfr;
      columns.push(col);
    }
    if (!columns.length) {
      errors.push({ file, path: `/tables/${t.name}`, message: 'aucune colonne utilisable' });
      continue;
    }
    const colNames = new Set(columns.map((c) => c.name));
    const keys = new Map();
    for (const k of t.list ?? []) {
      if (!colNames.has(k.name)) continue;
      const ops = keyOps(k);
      if (!ops.length && k.require !== 'required') continue;
      keys.set(k.name, { name: k.name, ...(k.require === 'required' ? { required: true } : {}), operators: ops.length ? ops : ['='] });
    }
    for (const k of t.get ?? []) {
      if (!colNames.has(k.name) || keys.has(k.name)) continue;
      keys.set(k.name, { name: k.name, operators: keyOps(k).length ? keyOps(k) : ['='] });
    }
    const getKeys = (t.get ?? []).filter((k) => k.require === 'required' && colNames.has(k.name)).map((k) => k.name);
    const tfr = fr[t.name];
    const description = t.description || t.name;
    tables.push({
      name,
      version,
      title: name,
      description,
      ...(typeof (tfr?.description_fr ?? tfr) === 'string' ? { description_fr: tfr.description_fr ?? tfr } : {}),
      plugin: t.name,
      source: { origin: 'steampipe', plugin: sp.repo, version: sp.version, commit: sp.commit, license: sp.license, url: `https://github.com/${sp.repo}/tree/${sp.version}` },
      key_columns: [...keys.values()],
      ...(getKeys.length ? { get: { key_columns: getKeys } } : {}),
      columns,
    });
    seen.add(name);
  }
  return { tables, errors };
}
