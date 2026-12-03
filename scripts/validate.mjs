#!/usr/bin/env node
// Valide le catalogue : schéma JSON puis règles (icônes, hôtes, extends, champs…).
// Usage : node scripts/validate.mjs [dossier du catalogue]
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from './lib/catalog.mjs';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const { errors, entries } = validateCatalog(root);

if (errors.length > 0) {
  for (const e of errors) console.error(`${e.file} : ${e.path} : ${e.message}`);
  console.error(`\n${errors.length} erreur${errors.length > 1 ? 's' : ''} dans le catalogue.`);
  process.exit(1);
}
console.log(`Catalogue valide : ${entries.length} type${entries.length > 1 ? 's' : ''} de connexion.`);
