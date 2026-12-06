// Tables d'API d'un type : connecteurs/<id>/tables/<nom>.yaml (README, « Tables d'API »).
// Chargées à part du type (un fichier par table : des centaines de tables converties des plugins Steampipe ne
// gonflent pas le YAML du type), contrôlées ici, puis rangées dans dist/catalog.json sous `tables` de leur type.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { validateSchema } from './schema.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const TABLE_SCHEMA_PATH = join(HERE, '..', '..', 'schema', 'table.schema.json');
const MAX_CALLS = 2000;
const refs = (path) => [...path.matchAll(/\{([a-z_][a-z0-9_]*)\}/g)].map((m) => m[1]);

/**
 * Charge et contrôle les tables des connecteurs. `types` : Map id → type résolu (extends appliqué), pour vérifier
 * que le type sait faire de l'HTTP avec des hôtes déclarés. Rend { byType: Map id → tables[], errors }.
 */
export function loadTables(root, types) {
  const schema = JSON.parse(readFileSync(TABLE_SCHEMA_PATH, 'utf8'));
  const byType = new Map();
  const errors = [];
  const conDir = join(root, 'connecteurs');
  if (!existsSync(conDir)) return { byType, errors };
  for (const id of readdirSync(conDir).sort()) {
    const dir = join(conDir, id, 'tables');
    if (!existsSync(dir)) continue;
    const list = [];
    const t0 = types.get(id);
    for (const name of readdirSync(dir).sort()) {
      const file = `connecteurs/${id}/tables/${name}`;
      const err = (path, message) => errors.push({ file, path, message });
      if (!name.endsWith('.yaml')) {
        err('/', 'seuls des fichiers <nom>.yaml');
        continue;
      }
      let t;
      try {
        t = parseYaml(readFileSync(join(dir, name), 'utf8'), { uniqueKeys: true });
      } catch (e) {
        err('/', `YAML illisible : ${e.message.split('\n')[0]}`);
        continue;
      }
      const se = validateSchema(schema, t);
      for (const e of se) err(e.path, e.message);
      if (se.length) continue;
      const before = errors.length;
      checkTable(t, name.slice(0, -5), t0, err);
      if (errors.length === before) list.push(t);
    }
    if (!t0 && list.length) errors.push({ file: `connecteurs/${id}/tables`, path: '/', message: `tables d'un type inconnu « ${id} »` });
    if (list.length) byType.set(id, list);
  }
  return { byType, errors };
}

/** Règles d'une table au-delà du schéma. */
export function checkTable(t, fileName, type, err) {
  if (t.name !== fileName) err('/name', `le nom « ${t.name} » doit être celui du fichier (« ${fileName} »)`);
  if (type) {
    // Le secret ne part qu'aux hôtes du type : une table ne lit que des chemins de la connexion (base_url du type)
    if (!Array.isArray(type.hosts) || type.hosts.length === 0) err('/', `le type « ${type.id} » ne déclare pas d'hôtes : pas de table d'API`);
    if (!(type.provides ?? []).includes('http')) err('/', `le type « ${type.id} » ne fournit pas « http »`);
  }
  const keys = new Map(t.key_columns.map((k) => [k.name, k]));
  if (keys.size !== t.key_columns.length) err('/key_columns', 'colonne clé en double');
  const cols = new Map();
  for (const c of t.columns) {
    if (cols.has(c.name)) err(`/columns/${c.name}`, 'colonne en double');
    cols.set(c.name, c);
    if (c.from?.startsWith('@') && c.from !== '@item' && !keys.has(c.from.slice(1))) err(`/columns/${c.name}`, `${c.from} n'est pas une colonne clé`);
    if (c.from?.startsWith('__key')) err(`/columns/${c.name}`, '« __key » est réservé : écrire « @<colonne clé> »');
  }
  for (const k of t.key_columns) {
    if (!cols.has(k.name)) err(`/key_columns/${k.name}`, 'pas de colonne de ce nom');
    if (k.pattern) {
      try {
        new RegExp(`^(?:${k.pattern})$`);
      } catch {
        err(`/key_columns/${k.name}/pattern`, 'expression invalide');
      }
    }
    for (const op of Object.keys(k.query ?? {})) if (!['=', '<>', '<', '<=', '>', '>=', 'in'].includes(op)) err(`/key_columns/${k.name}/query`, `opérateur « ${op} » inconnu`);
    if (k.options && k.options.table === t.name) err(`/key_columns/${k.name}/options`, 'la saisie guidée lit une autre table');
  }
  const paths = [['/list/path', t.list.path, false]];
  if (t.list.each) paths.push(['/list/each/path', t.list.each.path, true]);
  if (t.get) paths.push(['/get/path', t.get.path, false]);
  for (const [at, p, item] of paths) {
    if (p.includes('..') || p.includes('://') || p.startsWith('//')) err(at, 'un chemin de la connexion, sans « .. » ni adresse absolue');
    for (const r of refs(p)) {
      if (r === 'item' && item) continue;
      if (!keys.has(r)) err(at, `{${r}} n'est pas une colonne clé`);
      else if (at === '/list/path' && !keys.get(r).required) err(at, `{${r}} dans le chemin : la colonne clé doit être obligatoire`);
    }
  }
  if (t.get) {
    for (const k of t.get.key_columns) if (!cols.has(k)) err('/get/key_columns', `« ${k} » n'est pas une colonne`);
    for (const r of refs(t.get.path)) if (!t.get.key_columns.includes(r)) err('/get/path', `{${r}} n'est pas dans get.key_columns`);
  }
  const p = t.list.pagination;
  if (p && p.type !== 'none' && p.type !== 'link' && !p.param) err('/list/pagination', `pagination ${p.type} : « param » obligatoire`);
  if (p?.type === 'cursor' && !p.next && !p.next_item) err('/list/pagination', 'pagination cursor : « next » ou « next_item »');
  if (t.limits?.max_calls !== undefined && (t.limits.max_calls < 1 || t.limits.max_calls > MAX_CALLS)) err('/limits/max_calls', `de 1 à ${MAX_CALLS}`);
  if (t.source && !/^(steampipe|steampipe-plugin-[a-z0-9-]+|poad)$/.test(t.source.origin)) err('/source/origin', 'steampipe, steampipe-plugin-<nom> ou poad');
  if (t.source && t.source.origin !== 'poad' && !t.source.version) err('/source/version', 'version du plugin obligatoire (attribution)');
}
