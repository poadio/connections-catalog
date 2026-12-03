#!/usr/bin/env node
// Écrit ICONS.md : la provenance de chaque icône (origine, version, licence, source), d'après icon_source des types.
// Usage : node scripts/icons.mjs [--check]   --check : échoue si ICONS.md n'est pas à jour (intégration continue)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAMILIES, validateCatalog } from './lib/catalog.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { errors, entries } = validateCatalog(root);
if (errors.length) {
  console.error('Catalogue invalide : npm run validate');
  process.exit(1);
}
const rows = entries
  .map(({ type, path }) => ({ type, path }))
  .sort((a, b) => FAMILIES.indexOf(a.type.family) - FAMILIES.indexOf(b.type.family) || a.type.name.localeCompare(b.type.name, 'fr'))
  .map(({ type: t, path }) => {
    const s = t.icon_source ?? {};
    const src = s.url ? `[${s.origin}${s.version ? ` ${s.version}` : ''}](${s.url})` : `${s.origin ?? '?'}${s.version ? ` ${s.version}` : ''}`;
    return `| ${t.name} | \`${path}/${t.icon}\` | ${src} | ${s.license ?? '?'} |`;
  });
const text = `# Provenance des icônes

Fichier écrit par \`npm run icons\` d'après le champ \`icon_source\` de chaque type ; l'intégration continue vérifie
qu'il est à jour. Chaque connecteur garde aussi son \`ICON.md\`.

Les icônes de marques viennent de [simple-icons](https://simple-icons.org/) (CC0-1.0), version épinglée. La licence
couvre le dessin, pas la marque : noms et logos restent la propriété de leurs titulaires, employés ici pour désigner le
service, sans affiliation ni approbation. Une marque absente de simple-icons reçoit un monogramme neutre dessiné pour
ce catalogue (origine \`poad\`, CC0-1.0), jamais une imitation de son logo.

| Type | Fichier | Origine | Licence |
|---|---|---|---|
${rows.join('\n')}
`;
const file = join(root, 'ICONS.md');
if (process.argv.includes('--check')) {
  let cur = '';
  try {
    cur = readFileSync(file, 'utf8');
  } catch {}
  if (cur !== text) {
    console.error('ICONS.md n’est pas à jour : npm run icons');
    process.exit(1);
  }
  console.log('ICONS.md à jour.');
} else {
  writeFileSync(file, text);
  console.log(`ICONS.md écrit : ${rows.length} icônes.`);
}
