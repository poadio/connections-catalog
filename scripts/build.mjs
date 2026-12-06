#!/usr/bin/env node
// Construit les catalogues publiés : les types tels que déclarés (extends non résolu), avec leur icône en ligne.
//   dist/catalog-schema-4.json   schéma 4 : un type par service, ses modes d'authentification dans auth_modes
//   dist/catalog.json            schéma 3, pour les engines déjà déployées (0.78 à 0.80) : chaque mode autre que le
//                                premier redevient un type à part qui étend le service (todoist-oauth), comme avant
// Usage : node scripts/build.mjs [dossier du catalogue]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAMILIES, LEGACY_MIN_ENGINE, LEGACY_SCHEMA_VERSION, MIN_ENGINE, modeTypes, SCHEMA_VERSION, validateCatalog } from './lib/catalog.mjs';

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

const order = (a, b) =>
  FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family) ||
  a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) ||
  a.id.localeCompare(b.id);

const types = entries
  .map(({ type, dir, path, tables }) => ({
    ...type,
    icon_svg: readFileSync(join(dir, type.icon), 'utf8').trim(),
    path,
    ...(tables?.length ? { tables } : {}),
  }))
  .sort(order);

// Schéma 3 : auth_modes retiré, un type par mode (icône et provenance de l'icône reprises du service)
const legacy = types
  .flatMap(({ auth_modes, ...t }) => [t, ...modeTypes({ ...t, auth_modes }).map((m) => ({ ...m, icon: t.icon, icon_source: t.icon_source, icon_svg: t.icon_svg, path: t.path }))])
  .sort(order);

mkdirSync(join(root, 'dist'), { recursive: true });
const write = (file, schema, minEngine, list) => {
  writeFileSync(join(root, 'dist', file), `${JSON.stringify({ format: 1, schema_version: schema, min_engine: minEngine, commit, types: list }, null, 2)}\n`);
  console.log(`dist/${file} écrit : ${list.length} types, ${list.reduce((n, t) => n + (t.tables?.length ?? 0), 0)} tables d’API, schéma ${schema} (engine ${minEngine} au moins), commit ${commit}.`);
};
write(`catalog-schema-${SCHEMA_VERSION}.json`, SCHEMA_VERSION, MIN_ENGINE, types);
write('catalog.json', LEGACY_SCHEMA_VERSION, LEGACY_MIN_ENGINE, legacy);
