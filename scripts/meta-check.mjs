#!/usr/bin/env node
// Vérifie dist/catalog.json avec le code même de meta (scripts/meta/engine-<v>/check.mjs, empaqueté depuis
// poadio/infra par scripts/meta/bundle.sh), pour chaque version de l'engine qui lira ce catalogue (min_engine ou plus) :
// le catalogue que la CI publie est celui que meta acceptera en ligne, au type près. Le validateur du dépôt
// (scripts/validate.mjs) reste le premier contrôle ; celui-ci est le dernier mot.
//
//   node scripts/meta-check.mjs [dist/catalog.json]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = resolve(process.argv[2] ?? join(root, 'dist/catalog.json'));
const body = readFileSync(file, 'utf8');
const doc = JSON.parse(body);
const cmp = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('-')[0].split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
// L'entrée que le permalink donnera : meta compare l'empreinte et le commit au document
const entry = { schema: doc.schema_version ?? 1, commit: String(doc.commit), sha256: createHash('sha256').update(body, 'utf8').digest('hex'), min_engine: doc.min_engine };
const dir = join(root, 'scripts/meta');
const engines = readdirSync(dir)
  .filter((d) => d.startsWith('engine-') && existsSync(join(dir, d, 'check.mjs')))
  .map((d) => d.slice('engine-'.length))
  .sort(cmp);
const readers = engines.filter((v) => cmp(v, entry.min_engine) >= 0);
if (!readers.length) {
  console.error(`Aucune vérification de meta pour l'engine ${entry.min_engine} ou plus (scripts/meta/engine-*) : scripts/meta/bundle.sh à lancer.`);
  process.exit(1);
}
let failed = false;
for (const v of readers) {
  const { checkCatalog } = await import(pathToFileURL(join(dir, `engine-${v}`, 'check.mjs')).href);
  const source = readFileSync(join(dir, `engine-${v}`, 'SOURCE'), 'utf8').split('\n')[1];
  try {
    // Engine 0.79.1+ : meta écarte un type invalide au lieu de tout refuser ; la CI, elle, n'en tolère aucun
    const rejected = [];
    checkCatalog(entry, body, v, rejected);
    if (rejected.length) throw new Error(`types que meta écarterait : ${rejected.map((r) => `${r.id} : ${r.problems.join(' ; ')}`).join(' | ')}`);
    console.log(`engine ${v} (${source}) : catalogue accepté, ${doc.types.length} types`);
  } catch (e) {
    failed = true;
    console.error(`engine ${v} (${source}) : ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
