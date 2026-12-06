#!/usr/bin/env node
// Convertisseur des pièces Activepieces (MIT) en types de connexion du catalogue.
//
// Usage :
//   node scripts/import-activepieces/index.mjs <dossier community> [--only a,b] [--write] [--paquet N] [--simple-icons <dossier>]
//
//   <dossier community>   packages/pieces/community d'un clone d'Activepieces
//   --only a,b            n'analyse que ces pièces (le rapport et PROGRESS.md ne sont alors pas réécrits)
//   --write               écrit les connecteurs des paquets (paquets.yaml), leurs icônes, ICON.md et fixtures de test,
//                         ainsi que les versions comparées des connecteurs faits main (compare/<id>.yaml)
//   --paquet N            avec --write : n'écrit que les paquets 1 à N
//   --simple-icons <dir>  le paquet simple-icons 16.39.0 déballé (data/simple-icons.json, icons/)
//
// Le code des pièces est lu par l'API du compilateur TypeScript, jamais exécuté (voir interp.mjs). Ce qui n'est pas
// sûr d'être traduit est écarté et noté dans import-report.json ; un connecteur fait main n'est jamais écrasé.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, stringify } from 'yaml';
import { SIMPLE_ICONS_VERSION, loadSimpleIcons, matchSimpleIcon, monogram } from './icons.mjs';
import { analyzePiece, reasonOf } from './piece.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '..', '..');

/** Pièces dont le connecteur existe déjà, fait main : jamais écrasé, version convertie écrite à part. */
export const EXISTING = {
  claude: 'anthropic',
  'google-gemini': 'gemini',
  'mistral-ai': 'mistral',
  notion: 'notion',
  airtable: 'airtable',
  // google-sheets, gmail, google-calendar, google-bigquery : produits du type google écrit à la main (06/12/2026)
  'google-sheets': 'google',
  gmail: 'google',
  'google-calendar': 'google',
  'google-bigquery': 'google',
  todoist: 'todoist',
  calendly: 'calendly',
  openai: 'openai',
  nocodb: 'nocodb',
  mysql: 'mysql',
  postgres: 'postgres',
};

/**
 * Pièces que le convertisseur sait convertir mais qu'une relecture humaine écarte : l'hôte qui recevrait le secret
 * n'est pas sûrement celui du service pour tous ses utilisateurs. Au moindre doute, la pièce est écartée.
 */
export const ECARTEES_A_LA_RELECTURE = {
  aianswer: 'adresse de base sur un hôte de développement (backend-development-….onrender.com), pas celui du service (app.aianswer.us)',
  'omni-co': "adresse de base sur le sous-domaine d'exemple blobsrus.omniapp.co : chaque organisation Omni a le sien",
  'toggl-track': 'deux authentifications (Toggl Track classique, Toggl 2.0) aux adresses différentes : hôte variable',
  'vouchery-io': "adresse de base sur l'hôte de bac à sable admin.sandbox.vouchery.app, pas celui de production",
};

function args(argv) {
  const out = { only: null, write: false, paquet: Infinity, simpleIcons: null, dir: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--only') out.only = new Set(argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    else if (a === '--write') out.write = true;
    else if (a === '--paquet') out.paquet = Number(argv[++i]);
    else if (a === '--simple-icons') out.simpleIcons = argv[++i];
    else if (!out.dir) out.dir = a;
    else throw new Error(`argument inconnu : ${a}`);
  }
  if (!out.dir) throw new Error('usage : node scripts/import-activepieces/index.mjs <dossier community> [--only a,b] [--write] [--paquet N] [--simple-icons <dossier>]');
  return out;
}

const pieceId = (name) => {
  const id = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 41).replace(/-+$/, '');
  return /^[a-z][a-z0-9-]{1,40}$/.test(id) ? id : null;
};

/** Documentation du type : un lien vers le domaine du service cité par la pièce, sinon sa page Activepieces. */
function typeDocs(dir, name, host) {
  const domain = host.split('.').slice(-2).join('.');
  const files = [join(dir, 'README.md'), ...listTs(join(dir, 'src'))];
  // Le meilleur lien : un site de documentation (docs., developer.) ou une page d'API, le plus court
  let best = null;
  for (const f of files) {
    if (!existsSync(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/https:\/\/[A-Za-z0-9.-]+\/[^\s'"`)<>\]]*/g)) {
      let u;
      try {
        u = new URL(m[0].replace(/[.,;]+$/, ''));
      } catch {
        continue;
      }
      if (u.hostname === host || !u.hostname.endsWith(domain)) continue;
      if (!/doc|developer|reference/i.test(u.href)) continue;
      const score = (/^(docs?|developers?|dev)\./.test(u.hostname) ? 4 : 0) + (/\/(api|reference)\b/i.test(u.pathname) ? 2 : 0) + (/\/docs?\b/i.test(u.pathname) ? 1 : 0) - u.pathname.split('/').length * 0.5;
      if (!best || score > best.score) best = { score, href: u.href };
    }
  }
  return best?.href ?? `https://www.activepieces.com/pieces/${name}`;
}
function listTs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) {
      if (n !== 'i18n') listTs(p, out);
    } else if (n.endsWith('.ts')) out.push(p);
  }
  return out;
}

function iconMd(t, icon) {
  const name = t.name;
  if (icon.slug) {
    return `# Icône : ${name}

| | |
|---|---|
| Origine | [simple-icons](https://simple-icons.org/), icône « ${icon.slug} » |
| Version | ${SIMPLE_ICONS_VERSION} (épinglée) |
| Licence du dessin | CC0-1.0 |
| Source | https://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/icons/${icon.slug}.svg |
| Paquet | https://www.npmjs.com/package/simple-icons/v/${SIMPLE_ICONS_VERSION} |
| Couleur | \`#${icon.hex}\`, couleur officielle donnée par simple-icons, posée en \`fill\` sur le tracé |

Le fichier \`icon.svg\` est la copie du fichier de simple-icons, à l'ajout près de l'attribut \`fill\`. Choisie par le
convertisseur Activepieces (correspondance exacte du nom), jamais reprise du CDN d'Activepieces.

La licence CC0 couvre le dessin du fichier, pas la marque : le nom et le logo « ${name} » restent la propriété de leur
titulaire et ne sont employés ici que pour désigner le service auquel la connexion donne accès, sans affiliation ni
approbation de sa part. Voir les avertissements de simple-icons :
https://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/DISCLAIMER.md
`;
  }
  return `# Icône : ${name}

| | |
|---|---|
| Origine | poad (pictogramme neutre écrit par le convertisseur Activepieces) |
| Version | sans objet |
| Licence | CC0-1.0 |
| Source | ce dépôt, \`connecteurs/${t.id}/icon.svg\` |

${icon.homonyme ? `L'icône « ${icon.homonyme} » de simple-icons ${SIMPLE_ICONS_VERSION} porte le même nom mais désigne un autre produit` : `${name} ne figure pas dans simple-icons ${SIMPLE_ICONS_VERSION} (version épinglée par le catalogue)${icon.refused ? ` ou son icône y a une licence autre que CC0 (${icon.refused})` : ''}`}. Plutôt que
d'imiter un logo, l'icône est un pictogramme neutre : un disque à la couleur de la catégorie et les initiales du nom.

Le nom « ${name} » reste la propriété de son titulaire ; il n'est employé ici que pour désigner le service auquel la
connexion donne accès, sans affiliation ni approbation de sa part.
`;
}

function yamlOf(t, r) {
  const head = `# Converti depuis la pièce Activepieces « ${r.piece} » ${r.version} (licence MIT, voir NOTICE) par
# scripts/import-activepieces : non vérifié contre le service (verified: false). Ne pas modifier à la main sans retirer
# la pièce du paquet : le convertisseur réécrit ce fichier.
`;
  return head + stringify(t, { lineWidth: 0, defaultStringType: 'PLAIN', defaultKeyType: 'PLAIN' });
}

/** Complète le type (id, icône, docs) ; renvoie { type, icon }. */
function finish(r, id, dir, si) {
  const t = { ...r.type, id };
  const ordered = {};
  let icon = matchSimpleIcon(si, r.meta.displayName, r.piece);
  if (!icon || icon.refused || icon.homonyme) icon = { svg: monogram(r.meta.displayName, r.meta.categories), refused: icon?.refused, homonyme: icon?.homonyme };
  t.icon_source = icon.slug ? { origin: 'simple-icons', version: SIMPLE_ICONS_VERSION, license: 'CC0-1.0', url: `https://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/icons/${icon.slug}.svg` } : { origin: 'poad', license: 'CC0-1.0' };
  t.docs = typeDocs(dir, r.piece, t.hosts[0]);
  for (const [k, v] of Object.entries(t)) if (v !== undefined && v !== null) ordered[k] = v;
  return { type: ordered, icon };
}

function main() {
  const opt = args(process.argv.slice(2));
  const community = resolve(opt.dir);
  const si = opt.simpleIcons ? loadSimpleIcons(resolve(opt.simpleIcons)) : null;
  if (opt.write && !si) throw new Error('--write demande --simple-icons <dossier du paquet simple-icons 16.39.0>');
  const paquets = parseYaml(readFileSync(join(HERE, 'paquets.yaml'), 'utf8'))?.paquets ?? [];
  const inPaquet = new Map();
  paquets.forEach((p) => p.pieces.forEach((name) => inPaquet.set(name, p.numero)));

  const manual = new Set(
    readdirSync(join(ROOT, 'connecteurs')).filter((id) => {
      const f = join(ROOT, 'connecteurs', id, `${id}.yaml`);
      return existsSync(f) && parseYaml(readFileSync(f, 'utf8'))?.source?.origin !== 'activepieces';
    }),
  );
  const names = readdirSync(community).filter((n) => statSync(join(community, n)).isDirectory() && existsSync(join(community, n, 'package.json'))).sort();
  const results = [];
  for (const name of names) {
    if (opt.only && !opt.only.has(name)) continue;
    const dir = join(community, name);
    const frFile = join(dir, 'src', 'i18n', 'fr.json');
    const fr = existsSync(frFile) ? JSON.parse(readFileSync(frFile, 'utf8')) : {};
    const tr = (s) => (typeof s === 'string' ? (typeof fr[s] === 'string' && fr[s].trim() ? fr[s] : s) : undefined);
    let r;
    try {
      r = analyzePiece(dir, name, tr);
    } catch (e) {
      r = { piece: name, status: 'ecarte', reason: { code: 'erreur_convertisseur', detail: reasonOf(e).detail }, actions: [], triggers: [] };
    }
    const id = EXISTING[name] ?? pieceId(name);
    r.id = id;
    if (r.status === 'converti') {
      if (!id) {
        r.status = 'ecarte';
        r.reason = { code: 'nom', detail: 'nom de pièce inutilisable comme identifiant' };
      } else if (ECARTEES_A_LA_RELECTURE[name]) {
        r.status = 'ecarte';
        r.reason = { code: 'relecture', detail: ECARTEES_A_LA_RELECTURE[name] };
        r.actions = (r.actions ?? []).map((a) => ({ id: a.id, label: a.label, status: 'ecartee', reason: { code: 'piece_ecartee', detail: '' } }));
      } else if (EXISTING[name] || manual.has(id)) {
        r.status = 'existant';
        r.compare = `scripts/import-activepieces/compare/${id}.yaml`;
      }
    }
    r.dir = dir;
    results.push(r);
    process.stderr.write(`${name} : ${r.status}${r.reason ? ` (${r.reason.code})` : ''}\n`);
  }

  // Écriture des connecteurs des paquets, des versions comparées et des fixtures
  const written = [];
  if (opt.write) {
    for (const r of results) {
      const n = inPaquet.get(r.piece);
      const isCompare = r.status === 'existant' && r.type;
      if (!isCompare && (n === undefined || n > opt.paquet)) continue;
      if (!isCompare && r.status !== 'converti') throw new Error(`paquet ${n} : la pièce « ${r.piece} » n'est pas convertie (${r.status}${r.reason ? ` : ${r.reason.code}` : ''})`);
      const { type, icon } = finish(r, r.id, r.dir, si);
      const fixtureFile = join(ROOT, 'test', 'fixtures', 'activepieces', `${r.id}.json`);
      let file;
      if (isCompare) {
        mkdirSync(join(HERE, 'compare'), { recursive: true });
        file = join(HERE, 'compare', `${r.id}.yaml`);
        writeFileSync(file, yamlOf({ ...type, icon: undefined, icon_source: undefined }, r).replace(/^icon: null\n/m, ''));
      } else {
        const cdir = join(ROOT, 'connecteurs', r.id);
        const yfile = join(cdir, `${r.id}.yaml`);
        if (existsSync(yfile) && parseYaml(readFileSync(yfile, 'utf8'))?.source?.origin !== 'activepieces') throw new Error(`connecteur fait main ${r.id} : jamais écrasé`);
        mkdirSync(cdir, { recursive: true });
        writeFileSync(yfile, yamlOf(type, r));
        writeFileSync(join(cdir, 'icon.svg'), `${icon.svg}\n`);
        writeFileSync(join(cdir, 'ICON.md'), iconMd(type, icon));
        file = yfile;
      }
      mkdirSync(join(ROOT, 'test', 'fixtures', 'activepieces'), { recursive: true });
      writeFileSync(fixtureFile, `${JSON.stringify({ ...r.fixture, id: r.id, file: relative(ROOT, file) }, null, 2)}\n`);
      written.push(r.id);
    }
  }

  if (!opt.only) writeReport(results, paquets);
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`${results.length} pièces : ${count('converti')} converties, ${count('existant')} déjà au catalogue (faites main), ${count('ecarte')} écartées.${opt.write ? ` Écrits : ${written.length} (${written.join(', ')}).` : ''}`);
}

// --- Rapport et avancement --------------------------------------------------------------------------------------

/** JSON lisible mais compact : une ligne par action, par déclencheur et par valeur simple. */
function compactJson(v, indent = '') {
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (v.every((x) => typeof x !== 'object' || x === null || !Object.values(x).some((y) => Array.isArray(y) && y.length))) return `[\n${v.map((x) => `${indent}  ${JSON.stringify(x)}`).join(',\n')}\n${indent}]`;
    return `[\n${v.map((x) => `${indent}  ${compactJson(x, `${indent}  `)}`).join(',\n')}\n${indent}]`;
  }
  if (v && typeof v === 'object') {
    const e = Object.entries(v);
    if (!e.length) return '{}';
    return `{\n${e.map(([k, x]) => `${indent}  ${JSON.stringify(k)}: ${typeof x === 'object' && x !== null && !(Array.isArray(x) ? false : Object.keys(x).length <= 3 && Object.values(x).every((y) => typeof y !== 'object' || y === null)) ? compactJson(x, `${indent}  `) : JSON.stringify(x)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(v);
}
function writeReport(results, paquets) {
  const pieces = {};
  for (const r of results) {
    const actions = (r.actions ?? []).map((a) => ({ id: a.id, ...(a.label ? { label: a.label } : {}), status: a.status, ...(a.reason ? { reason: a.reason } : {}) }));
    const entry = {
      status: r.status,
      ...(r.id ? { id: r.id } : {}),
      ...(r.version ? { version: r.version } : {}),
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.authVariant ? { auth: r.authVariant } : {}),
      ...(r.meta?.categories?.length ? { categories: r.meta.categories } : {}),
      actions_converties: actions.filter((a) => a.status === 'convertie').length,
      actions_ecartees: actions.filter((a) => a.status !== 'convertie').length,
      actions,
      triggers: (r.triggers ?? []).map((t) => ({ name: t.name, strategy: t.strategy })),
    };
    if (r.status === 'existant' && r.type) {
      entry.compare = r.compare;
      const manualFile = join(ROOT, 'connecteurs', r.id, `${r.id}.yaml`);
      const manual = existsSync(manualFile) ? parseYaml(readFileSync(manualFile, 'utf8')) : {};
      const have = new Set((manual.actions ?? []).map((a) => `${a.method} ${String(a.path).replace(/\{\{[^}]+\}\}/g, '{}')}`));
      entry.actions_candidates = (r.type.actions ?? [])
        .filter((a) => !have.has(`${a.method} ${a.path.replace(/\{\{[^}]+\}\}/g, '{}')}`))
        .map((a) => ({ id: a.id, method: a.method, path: a.path }));
      entry.note = 'connecteur fait main : rien n’est ajouté sans relecture ; actions candidates listées ici';
    }
    pieces[r.piece] = entry;
  }
  const reasons = {};
  for (const r of results.filter((x) => x.status === 'ecarte')) reasons[r.reason.code] = (reasons[r.reason.code] ?? 0) + 1;
  const actionReasons = {};
  let aConv = 0;
  let aEc = 0;
  for (const r of results) {
    for (const a of r.actions ?? []) {
      if (a.status === 'convertie') aConv++;
      else {
        aEc++;
        actionReasons[a.reason?.code ?? '?'] = (actionReasons[a.reason?.code ?? '?'] ?? 0) + 1;
      }
    }
  }
  const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const triggers = results.reduce((n, r) => n + (r.triggers?.length ?? 0), 0);
  const report = {
    description: 'Rapport du convertisseur Activepieces (scripts/import-activepieces) : statut de chaque pièce, raisons codées, actions converties ou écartées, déclencheurs listés pour un lot suivant.',
    simple_icons: SIMPLE_ICONS_VERSION,
    totaux: {
      pieces: results.length,
      converties: results.filter((r) => r.status === 'converti').length,
      existantes: results.filter((r) => r.status === 'existant').length,
      ecartees: results.filter((r) => r.status === 'ecarte').length,
      actions_converties: aConv,
      actions_ecartees: aEc,
      declencheurs: triggers,
    },
    raisons_pieces: sortObj(reasons),
    raisons_actions: sortObj(actionReasons),
    pieces,
  };
  writeFileSync(join(HERE, 'import-report.json'), `${compactJson(report)}\n`);
  writeFileSync(join(HERE, 'PROGRESS.md'), progress(report, results, paquets));
}

function progress(report, results, paquets) {
  const by = new Map(results.map((r) => [r.piece, r]));
  const lines = [];
  const t = report.totaux;
  lines.push('# Conversion des pièces Activepieces : avancement', '');
  lines.push('Fichier écrit par `node scripts/import-activepieces/index.mjs` ; ne pas modifier à la main.', '');
  lines.push('| | |', '|---|---|');
  lines.push(`| Pièces lues | ${t.pieces} |`, `| Converties | ${t.converties} |`, `| Déjà au catalogue (faites main, version comparée dans \`compare/\`) | ${t.existantes} |`, `| Écartées | ${t.ecartees} |`);
  lines.push(`| Actions converties | ${t.actions_converties} |`, `| Actions écartées | ${t.actions_ecartees} |`, `| Déclencheurs (lot suivant : webhooks entrants, sondage) | ${t.declencheurs} |`, '');
  lines.push('## Paquets', '');
  let publies = 0;
  for (const p of paquets) {
    lines.push(`### Paquet ${p.numero} : ${p.nom}`, '');
    lines.push('| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |', '|---|---|---|---|---|---|');
    for (const name of p.pieces) {
      const r = by.get(name);
      const e = report.pieces[name];
      if (!r || !e) {
        lines.push(`| ${name} | ? | | | | |`);
        continue;
      }
      publies++;
      lines.push(`| ${name} | \`connecteurs/${e.id}\` | ${e.auth ?? ''} | ${e.actions_converties} | ${e.actions_ecartees} | ${e.triggers.length} |`);
    }
    lines.push('');
  }
  lines.push(`${publies} pièces publiées en ${paquets.length} paquets.`, '');
  lines.push('## Connecteurs faits main : versions comparées', '');
  lines.push('| Pièce | Connecteur | Actions candidates (à relire avant tout ajout) |', '|---|---|---|');
  for (const r of results.filter((x) => x.status === 'existant')) {
    const e = report.pieces[r.piece];
    lines.push(`| ${r.piece} | \`connecteurs/${e.id}\` | ${(e.actions_candidates ?? []).map((a) => a.id).join(', ') || '—'} |`);
  }
  lines.push('', '## Écartées, par raison', '');
  lines.push('| Raison | Pièces |', '|---|---|');
  for (const [code, n] of Object.entries(report.raisons_pieces)) lines.push(`| \`${code}\` | ${n} |`);
  lines.push('', '## Actions écartées, par raison', '');
  lines.push('| Raison | Actions |', '|---|---|');
  for (const [code, n] of Object.entries(report.raisons_actions)) lines.push(`| \`${code}\` | ${n} |`);
  const inP = new Set(paquets.flatMap((p) => p.pieces));
  const todo = results.filter((r) => r.status === 'converti' && !inP.has(r.piece)).sort((a, b) => b.actions.filter((x) => x.status === 'convertie').length - a.actions.filter((x) => x.status === 'convertie').length);
  lines.push('', '## À faire', '');
  lines.push(`- ${todo.length} pièces converties pas encore rangées dans un paquet (\`paquets.yaml\`) : ${todo.map((r) => r.piece).join(', ') || '—'}.`);
  lines.push('- Déclencheurs (webhooks entrants, sondage) : lot suivant, listés par pièce dans `import-report.json`.');
  lines.push('- Pièces écartées : voir les raisons ci-dessus et le détail de chaque pièce dans `import-report.json`.');
  lines.push('');
  return lines.join('\n');
}

main();
