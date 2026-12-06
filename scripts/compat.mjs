#!/usr/bin/env node
// Contrôle de compatibilité des actions avec la dernière version publiée du catalogue (lancé par la CI).
// Base comparée : CATALOG_COMPAT_BASE si elle est donnée ; sinon origin/<branche cible> dans une demande de fusion,
// HEAD^ sur main (le commit précédent, publié s'il était vert).
// Usage : node scripts/compat.mjs [dossier du catalogue]
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { loadCatalog } from './lib/catalog.mjs';
import { compareCatalogs } from './lib/compat.mjs';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const git = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 }).toString();

const forced = process.env.CATALOG_COMPAT_BASE;
const base = forced || (process.env.GITHUB_EVENT_NAME === 'pull_request' ? `origin/${process.env.GITHUB_BASE_REF || 'main'}` : 'HEAD^');

let commit;
try {
  commit = git('rev-parse', '--verify', `${base}^{commit}`).trim();
} catch {
  if (forced) {
    console.error(`Base de comparaison introuvable : ${base}`);
    process.exit(1);
  }
  console.log(`Aucune version publiée à comparer (${base} introuvable) : contrôle de compatibilité sans objet.`);
  process.exit(0);
}

const TYPE_FILE = /^(generiques\/[^/]+\.yaml|connecteurs\/([^/]+)\/\2\.yaml)$/;
const before = new Map();
for (const file of git('ls-tree', '-r', '--name-only', commit).split('\n').filter((f) => TYPE_FILE.test(f))) {
  try {
    const type = parseYaml(git('show', `${commit}:${file}`));
    if (type?.id) before.set(type.id, { type, file });
  } catch {
    // un fichier illisible à la base n'a pas pu être publié : rien à comparer
  }
}
const after = new Map(loadCatalog(root).entries.filter((e) => e.type?.id).map((e) => [e.type.id, { type: e.type, file: e.file }]));

const problems = compareCatalogs(before, after);
if (problems.length) {
  for (const p of problems) console.error(`${p.file} : ${p.path} : ${p.message}`);
  console.error(`\n${problems.length} modification${problems.length > 1 ? 's' : ''} incompatible${problems.length > 1 ? 's' : ''} avec ${base} (${commit.slice(0, 12)}).`);
  process.exit(1);
}
console.log(`Actions compatibles avec ${base} (${commit.slice(0, 12)}) : ${before.size} types publiés comparés.`);
