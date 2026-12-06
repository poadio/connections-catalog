#!/usr/bin/env node
// Construit dist/catalog.json : les types tels que déclarés (extends non résolu), avec leur icône en ligne.
// Usage : node scripts/build.mjs [dossier du catalogue]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAMILIES, MIN_ENGINE, SCHEMA_VERSION, validateCatalog } from './lib/catalog.mjs';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const { errors, entries } = validateCatalog(root);
if (errors.length > 0) {
  for (const e of errors) console.error(`${e.file} : ${e.path} : ${e.message}`);
  console.error('\nConstruction refusée : corriger d’abord le catalogue (npm run validate).');
  process.exit(1);
}

let commit = 'dev';
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  // pas de dépôt git ou aucun commit : « dev »
}

const types = entries
  .map(({ type, dir, path, tables }) => ({
    ...type,
    icon_svg: readFileSync(join(dir, type.icon), 'utf8').trim(),
    path,
    ...(tables?.length ? { tables } : {}),
  }))
  .sort(
    (a, b) =>
      FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family) ||
      a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id),
  );

const out = join(root, 'dist', 'catalog.json');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(out, `${JSON.stringify({ format: 1, schema_version: SCHEMA_VERSION, min_engine: MIN_ENGINE, commit, types }, null, 2)}\n`);
console.log(`dist/catalog.json écrit : ${types.length} types, ${types.reduce((n, t) => n + (t.tables?.length ?? 0), 0)} tables d’API, schéma ${SCHEMA_VERSION} (engine ${MIN_ENGINE} au moins), commit ${commit}.`);
