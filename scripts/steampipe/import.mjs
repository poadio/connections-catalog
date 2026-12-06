#!/usr/bin/env node
// Empaquette des plugins Steampipe (scripts/steampipe/paquets.yaml) en types de connexion, sans rien écrire à la main
// par plugin : clone de l'étiquette épinglée (commit vérifié, ou relevé puis écrit dans paquets.yaml), lecture du code
// (scripts/steampipe/inspect : champs de configuration, hôtes littéraux du plugin et de ses bibliothèques clientes),
// de config/<plugin>.spc (exemples) et de docs/index.md (nom, catégorie), contrôle des hôtes déclarés, écriture du
// type (nouveau) ou du seul bloc steampipe (type existant du même service), icône (simple-icons CC0, sinon monogramme
// poad), puis compilation reproductible (build.sh : sha256, schema.json des tables). Écrit PAQUETS.md.
//
//   node scripts/steampipe/import.mjs --paquet 1 [--only slack,openai] [--no-build] --simple-icons <dossier>
//   node scripts/steampipe/import.mjs --paquet 1 --retest   (bloc HTTP et écarts seulement, depuis paquets.yaml)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseDocument } from 'yaml';
import { loadSimpleIcons, matchSimpleIcon, monogram, SIMPLE_ICONS_VERSION } from '../import-activepieces/icons.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const manifestPath = join(root, 'scripts/steampipe/paquets.yaml');
const args = process.argv.slice(2);
const arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const paquet = arg('--paquet');
const only = arg('--only')?.split(',') ?? null;
const build = !args.includes('--no-build');
const si = args.includes('--retest') ? null : loadSimpleIcons(arg('--simple-icons'));
if (!paquet) {
  console.error('usage : import.mjs --paquet N [--only a,b] [--no-build] --simple-icons <dossier>');
  process.exit(2);
}

const sh = (cmd, a, opts = {}) => execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, ...opts });

// --- Champs ------------------------------------------------------------------------------------------------------

// Réglages du plugin, chemins de fichiers, listes : jamais proposés (valeur par défaut du plugin)
const NOT_A_FIELD = /(^|_)(path|file)$|^max_|^min_|timeout|retr(y|ies)|backoff|^ignore_|page_size|^enable_msi$|^msi_endpoint$|^browser_auth$|insecure|^ca_cert$|^tls_|^objects$|naming_convention|two_factor|^regions$|^profile$/;
const SECRET = /token|secret|password|passphrase|private_key|api_key|app_key|^key$|_key$|credentials/;
const NOT_SECRET = /(_id|_sid|_name|_url)$|^public_key$|^username$/;
const LABELS = {
  token: "Jeton d'API", api_token: "Jeton d'API", access_token: "Jeton d'accès", auth_token: "Jeton d'authentification",
  personal_access_token: "Jeton d'accès personnel", private_app_token: "Jeton d'application privée", api_key: "Clé d'API",
  app_key: "Clé d'application", api_secret: "Secret d'API", secret_key: 'Clé secrète', private_key: 'Clé privée',
  public_key: 'Clé publique', email: 'Adresse e-mail', username: 'Identifiant', user: 'Identifiant', password: 'Mot de passe',
  subdomain: 'Sous-domaine', domain: 'Domaine', shop_name: 'Boutique', account_sid: 'Account SID', client_id: 'Identifiant client',
  client_secret: 'Secret client', tenant_id: 'Identifiant du locataire (tenant)', team: 'Équipe', tailnet_name: 'Tailnet',
  region: 'Région', base_url: "Adresse de l'API", url: "Adresse de l'API", api_url: "Adresse de l'API", org_id: "Identifiant de l'organisation",
  app_id: "Identifiant d'application", account: 'Compte', organization: 'Organisation', project: 'Projet', environment: 'Environnement',
};
const human = (k) => LABELS[k] ?? k.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

/** Exemples et commentaires de config/<plugin>.spc : clé → { example, comment }. */
function spcOf(src) {
  const out = {};
  const dir = join(src, 'config');
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.spc'))) {
    let comment = [];
    for (const raw of readFileSync(join(dir, f), 'utf8').split('\n')) {
      const line = raw.trim();
      const m = line.match(/^#?\s*([a-z_][a-z0-9_]*)\s*=\s*"([^"]*)"/);
      if (m && m[1] !== 'plugin') {
        out[m[1]] ??= { example: m[2], comment: comment.join(' ') };
        comment = [];
      } else if (line.startsWith('#')) comment.push(line.replace(/^#+\s*/, ''));
      else comment = [];
    }
  }
  return out;
}

/** Front matter de docs/index.md. */
function docsOf(src) {
  const p = join(src, 'docs/index.md');
  if (!existsSync(p)) return {};
  const m = readFileSync(p, 'utf8').match(/^---\n([\s\S]*?)\n---/);
  try {
    return m ? parse(m[1]) : {};
  } catch {
    return {};
  }
}

// --- Hôtes -------------------------------------------------------------------------------------------------------

/** Dossiers des dépendances directes (bibliothèques clientes du service), pour le relevé des hôtes. */
function depDirs(src) {
  const mod = readFileSync(join(src, 'go.mod'), 'utf8');
  const reqs = [];
  let block = false;
  for (const line of mod.split('\n')) {
    const t = line.trim();
    if (t.startsWith('require (')) block = true;
    else if (block && t === ')') block = false;
    else if ((block || t.startsWith('require ')) && !t.includes('// indirect')) {
      const parts = t.replace(/^require\s+/, '').split(/\s+/);
      if (parts.length >= 2 && parts[0].includes('/')) reqs.push(`${parts[0]}@${parts[1]}`);
    }
  }
  const skip = /turbot\/(steampipe-plugin-sdk|go-kit)|hashicorp\/|google\.golang\.org\/(grpc|protobuf)|golang\.org\/x\/|sethvargo|stretchr|mitchellh/;
  return reqs
    .filter((r) => !skip.test(r))
    .map((r) => {
      try {
        return JSON.parse(sh('go', ['mod', 'download', '-json', r], { cwd: src, env: { ...process.env, GOFLAGS: '-mod=mod' } })).Dir;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** Un hôte déclaré est attesté s'il apparaît (lui, ou un sous-domaine pour un joker) parmi les hôtes relevés. */
const attested = (h, found) => {
  const names = Object.keys(found).map((k) => k.replace(/^dep:/, ''));
  return h.startsWith('*.') ? names.some((n) => n.endsWith(h.slice(1))) : names.includes(h);
};

// --- Type --------------------------------------------------------------------------------------------------------

const FAMILY = (cats) => (cats.includes('ai') ? 'ia' : cats.some((c) => ['public cloud', 'software development', 'security', 'internet'].includes(c)) ? 'infra' : 'applications');
const q = (s) => JSON.stringify(String(s));

function fieldsOf(entry, insp, spc) {
  const drop = new Set(entry.drop ?? []);
  const fs = [];
  for (const f of insp.fields) {
    if (drop.has(f.name) || NOT_A_FIELD.test(f.name) || f.type.startsWith('[]') || f.type.startsWith('map[')) continue;
    const kind = f.type === 'bool' ? 'boolean' : /^u?int/.test(f.type) ? 'number' : SECRET.test(f.name) && !NOT_SECRET.test(f.name) ? 'secret' : 'text';
    const over = entry.fields?.[f.name] ?? {};
    const key = entry.rename?.[f.name] ?? f.name;
    const out = { key, from: f.name, label: over.label ?? human(key), kind: over.kind ?? kind };
    const ex = spc[f.name]?.example;
    if (over.placeholder ?? (ex && kind !== 'secret' && !/YOUR|<|>/.test(ex))) out.placeholder = over.placeholder ?? ex;
    for (const k of ['required', 'default', 'options', 'hint']) if (over[k] !== undefined) out[k] = over[k];
    fs.push(out);
  }
  // Champs de la seule connexion HTTP (appel « Tester »), absents de la configuration du plugin
  for (const f of entry.http?.fields ?? []) fs.push({ ...f, from: null });
  const secrets = fs.filter((f) => f.kind === 'secret');
  if (secrets.length === 1 && secrets[0].required === undefined) secrets[0].required = true;
  return fs;
}

function yamlField(f) {
  const lines = [`  - key: ${f.key}`, `    label: ${q(f.label)}`, `    kind: ${f.kind}`];
  if (f.required) lines.push('    required: true');
  if (f.default !== undefined) lines.push(`    default: ${q(f.default)}`);
  if (f.placeholder) lines.push(`    placeholder: ${q(f.placeholder)}`);
  if (f.hint) lines.push(`    hint: ${q(f.hint)}`);
  if (f.options) {
    lines.push('    options:');
    for (const o of f.options) lines.push(`      - { value: ${q(o.value)}, label: ${q(o.label)} }`);
  }
  return lines.join('\n');
}

function steampipeBlock(sp) {
  const lines = [
    "# Plugin Steampipe exécuté tel quel par poad-files (engine 0.77.0) : binaire compilé par la CI de ce dépôt depuis",
    "# l'étiquette épinglée (scripts/steampipe/build.sh), vérifié par son sha256 avant chaque lancement ; tables dans",
    '# steampipe/schema.json. Bloc écrit par scripts/steampipe/import.mjs (paquets.yaml).',
    'steampipe:',
    `  plugin: ${sp.plugin}`,
    `  repo: ${sp.repo}`,
    `  version: ${sp.version}`,
    `  commit: ${sp.commit}`,
    `  license: ${sp.license}`,
    '  sha256:',
    `    linux_amd64: "${sp.sha256.linux_amd64}"`,
    `    linux_arm64: "${sp.sha256.linux_arm64}"`,
  ];
  const cfg = Object.entries(sp.config);
  lines.push(cfg.length ? '  config:' : '  config: {}');
  for (const [k, v] of cfg) lines.push(`    ${k}: ${q(v)}`);
  return lines.join('\n') + '\n';
}

/** Remplace (ou ajoute) le bloc steampipe en fin de fichier, commentaire d'en-tête compris. */
function withSteampipe(text, block) {
  const lines = text.replace(/\s+$/, '').split('\n');
  let i = lines.findIndex((l) => l.startsWith('steampipe:'));
  if (i >= 0) {
    let start = i;
    while (start > 0 && lines[start - 1].startsWith('#')) start--;
    let end = i + 1;
    while (end < lines.length && (lines[end].startsWith(' ') || lines[end] === '')) end++;
    lines.splice(start, end - start);
  }
  return lines.join('\n').replace(/\s+$/, '') + '\n' + block;
}

function writeIcon(dir, name, plugin, cats) {
  const m = matchSimpleIcon(si, name, plugin);
  if (m?.svg) {
    writeFileSync(join(dir, 'icon.svg'), m.svg + '\n');
    writeFileSync(
      join(dir, 'ICON.md'),
      `# Icône : ${name}\n\n| | |\n|---|---|\n| Origine | [simple-icons](https://simple-icons.org/), icône « ${m.slug} » |\n| Version | ${SIMPLE_ICONS_VERSION} (épinglée) |\n| Licence du dessin | CC0-1.0 |\n| Source | https://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/icons/${m.slug}.svg |\n| Paquet | https://www.npmjs.com/package/simple-icons/v/${SIMPLE_ICONS_VERSION} |\n| Couleur | \`#${m.hex}\`, couleur officielle donnée par simple-icons, posée en \`fill\` sur le tracé |\n\nLe fichier \`icon.svg\` est la copie du fichier de simple-icons, à l'ajout près de l'attribut \`fill\`. Choisie par\nscripts/steampipe/import.mjs (correspondance exacte du nom).\n\nLa licence CC0 couvre le dessin du fichier, pas la marque : le nom et le logo « ${name} » restent la propriété de leur\ntitulaire et ne sont employés ici que pour désigner le service auquel la connexion donne accès, sans affiliation ni\napprobation de sa part. Voir les avertissements de simple-icons :\nhttps://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/DISCLAIMER.md\n`,
    );
    return { origin: 'simple-icons', version: SIMPLE_ICONS_VERSION, license: 'CC0-1.0', url: `https://github.com/simple-icons/simple-icons/blob/${SIMPLE_ICONS_VERSION}/icons/${m.slug}.svg` };
  }
  writeFileSync(join(dir, 'icon.svg'), monogram(name, cats) + '\n');
  writeFileSync(join(dir, 'ICON.md'), `# Icône : ${name}\n\nMonogramme neutre dessiné pour ce catalogue (origine poad, CC0-1.0) : initiales sur un disque de couleur, jamais\nune imitation du logo de la marque, absente de simple-icons ${SIMPLE_ICONS_VERSION}${m?.refused ? ` (icône écartée : ${m.refused})` : ''}.\n`);
  return { origin: 'poad', license: 'CC0-1.0' };
}

// --- Paquet ------------------------------------------------------------------------------------------------------

// Connexion HTTP du type : l'appel de « Tester » (obligatoire pour meta) et les appels REST de la connexion. Le secret
// part par la sortie vers les seuls hôtes du type ; le plugin, lui, signe ses propres appels.
const HTTP_BLOCK = /^# (Lu seulement par le plugin|Appel de « Tester »|Auth et « Tester » par le plugin)[\s\S]*?\nprovides:\n(  - [\w-]+\n)+/m;

/** Table de « Tester » d'un type à plugin : la plus légère à lister sans colonne obligatoire (compte, utilisateur…). */
const TEST_TABLE_HINT = [/(^|_)(caller_identity|whoami|me|current_user|my_member|account|accounts|organization|organizations|tenant|subscription|project|projects|user|users)$/, /(account|organization|user|project|tenant|subscription|team|workspace)/];
function pickTestTable(schema) {
  const free = schema.tables.filter((t) => t.list && !t.list.some((k) => k.require === 'required'));
  for (const re of TEST_TABLE_HINT) {
    const hit = free.filter((t) => re.test(t.name)).sort((a, b) => a.name.length - b.name.length)[0];
    if (hit) return hit.name;
  }
  return free.sort((a, b) => a.name.length - b.name.length)[0]?.name ?? null;
}

/** Auth et « Tester » faits par le plugin (engine 0.79.1) : pas de GET de meta, une ligne lue par le plugin */
function pluginLines(table) {
  return [
    '# Auth et « Tester » par le plugin (engine 0.79.1) : les champs, secrets compris, vont au plugin par sa configuration ;',
    '# meta ne compose aucun en-tête. « Tester » lit une ligne de la table ci-dessous, par poad-files et la sortie.',
    'auth:',
    '  type: "plugin"',
    'test:',
    '  kind: plugin',
    `  table: ${q(table)}`,
    'provides:',
    '  - tabular',
    '',
  ].join('\n');
}
const authLines = (entry, table) => (entry.http ? httpLines(entry.http) : pluginLines(entry.test_table ?? table ?? 'a_choisir'));
const withAuth = (text, entry, table) => {
  if (!HTTP_BLOCK.test(text)) throw new Error('bloc auth/provides du type généré introuvable');
  return text.replace(HTTP_BLOCK, authLines(entry, table));
};
function httpLines(h) {
  if (!h?.test) throw new Error("http sans test : un GET léger du service");
  const auth = h.auth ?? { type: 'none' };
  return [
    '# Appel de « Tester » (GET léger du service) et appels HTTP de la connexion, par la sortie : le secret ne part que vers',
    '# les hôtes du type. Écrit depuis http: de scripts/steampipe/paquets.yaml.',
    ...(h.base_url ? [`base_url: ${q(h.base_url)}`] : []),
    ...(h.base_url_editable ? ['base_url_editable: true'] : []),
    'auth:',
    ...Object.entries(auth).map(([k, v]) => `  ${k}: ${Array.isArray(v) ? JSON.stringify(v) : q(v)}`),
    ...(h.headers ? ['headers:', ...Object.entries(h.headers).map(([k, v]) => `  ${k}: ${q(v)}`)] : []),
    'test:',
    `  method: ${h.method ?? 'GET'}`,
    `  path: ${q(h.test)}`,
    // http : la connexion sert aussi aux appels REST ; ses tables viennent du plugin (la console les range dans Sources
    // › Connecteurs par steampipe/schema.json), pas d'un bloc tabular
    'provides:',
    '  - http',
    '',
  ].join('\n');
}
const generated = (file) => existsSync(file) && readFileSync(file, 'utf8').startsWith('# Type écrit par scripts/steampipe/import.mjs');

const doc = parseDocument(readFileSync(manifestPath, 'utf8'));
const entries = doc.getIn(['paquets', Number(paquet)]);
if (!entries) throw new Error(`paquet ${paquet} absent de paquets.yaml`);
const srcRoot = join(root, 'build/src');
mkdirSync(srcRoot, { recursive: true });
const report = [];
const inspectBin = join(root, 'build/inspect');
// --retest : réécrit seulement le bloc HTTP (appel « Tester ») des types générés du paquet, sans clone ni compilation
const retest = args.includes('--retest');
if (retest)
  for (const node of entries.items) {
    const e = node.toJSON();
    const plugin = e.repo.split('/')[1].replace(/^steampipe-plugin-/, '');
    const id = e.type ?? plugin;
    const file = join(root, 'connecteurs', id, `${id}.yaml`);
    const row = { plugin, repo: e.repo, version: e.version, type: id, status: e.excluded ? 'écarté' : e.type ? 'ajouté au type existant' : 'nouveau type', tables: 0, reason: e.excluded ?? '' };
    report.push(row);
    if (e.excluded) {
      if (!e.type && generated(file)) rmSync(join(root, 'connecteurs', id), { recursive: true, force: true });
      continue;
    }
    const sch = existsSync(join(root, 'connecteurs', id, 'steampipe/schema.json')) ? JSON.parse(readFileSync(join(root, 'connecteurs', id, 'steampipe/schema.json'), 'utf8')) : null;
    if (sch) row.tables = sch.tables.length;
    if (!e.type && generated(file)) writeFileSync(file, withAuth(readFileSync(file, 'utf8'), e, sch ? pickTestTable(sch) : null));
  }
else sh('go', ['build', '-o', inspectBin, '.'], { cwd: join(root, 'scripts/steampipe/inspect') });

for (const [idx, node] of (retest ? [] : entries.items.entries())) {
  const entry = node.toJSON();
  const plugin = entry.repo.split('/')[1].replace(/^steampipe-plugin-/, '');
  if (only && !only.includes(plugin)) continue;
  const row = { plugin, repo: entry.repo, version: entry.version, type: entry.type ?? plugin, status: '', tables: 0, reason: '' };
  report.push(row);
  if (entry.excluded) {
    row.status = 'écarté';
    row.reason = entry.excluded;
    continue;
  }
  try {
    // 1. Clone de l'étiquette, commit vérifié ou relevé
    const src = join(srcRoot, plugin);
    if (!existsSync(src)) sh('git', ['clone', '--quiet', '--depth', '1', '--branch', entry.version, `https://github.com/${entry.repo}`, src]);
    const commit = sh('git', ['-C', src, 'rev-parse', 'HEAD']).trim();
    if (entry.commit && entry.commit !== commit) throw new Error(`étiquette ${entry.version} : commit ${commit}, attendu ${entry.commit}`);
    if (!entry.commit) doc.setIn(['paquets', Number(paquet), idx, 'commit'], commit);
    const lic = readFileSync(join(src, readdirSync(src).find((f) => /^LICEN[CS]E/i.test(f)) ?? 'LICENSE'), 'utf8');
    const license = /Apache License/.test(lic) ? 'Apache-2.0' : /MIT License|Permission is hereby granted/.test(lic) ? 'MIT' : /Redistribution and use in source and binary forms/.test(lic) ? (/Neither the name/.test(lic) ? 'BSD-3-Clause' : 'BSD-2-Clause') : null;
    if (!license) throw new Error('licence non permissive ou non reconnue');
    // 2. Code, exemples, documentation
    const insp = JSON.parse(sh(inspectBin, [src, ...depDirs(src)]));
    if (insp.dynamic) row.reason = 'schéma dynamique : tables lues sans configuration seulement';
    const spc = spcOf(src);
    const docs = docsOf(src);
    // 3. Hôtes
    const hosts = entry.hosts ?? [];
    if (!hosts.length) throw new Error('hôtes non déterminés');
    const unproven = hosts.filter((h) => !attested(h, insp.hosts));
    if (unproven.length && !entry.hosts_evidence) throw new Error(`hôtes non relevés dans le code : ${unproven.join(', ')} (hosts_evidence pour les justifier)`);
    // 4. Type
    const id = entry.type ?? plugin;
    const dir = join(root, 'connecteurs', id);
    const file = join(dir, `${id}.yaml`);
    // Sans compilation : les sha256 déjà épinglés pour cette étiquette sont gardés
    const prevSp = existsSync(file) ? parse(readFileSync(file, 'utf8'))?.steampipe : null;
    // Type existant du même service : désigné par type: dans paquets.yaml ; un id déjà pris par un type versionné
    // sans type: est une homonymie à trancher
    const existing = Boolean(entry.type);
    if (!existing && !generated(file) && sh('git', ['-C', root, 'ls-files', `connecteurs/${id}/${id}.yaml`]).trim()) throw new Error(`un type ${id} existe déjà : type: ${id} et config (correspondance) à préciser`);
    let config = {};
    if (existing) {
      // Type existant du même service : seul le bloc steampipe s'ajoute ; ses champs ne changent pas
      if (!entry.config) throw new Error(`type ${id} existant : config (correspondance vers ses champs) requise`);
      config = entry.config;
      const t = parse(readFileSync(file, 'utf8'));
      const extra = hosts.filter((h) => !(t.hosts ?? []).includes(h));
      if (extra.length) throw new Error(`type ${id} existant : hôtes ${extra.join(', ')} absents de ses hosts`);
    } else {
      const fields = fieldsOf(entry, insp, spc);
      config = Object.fromEntries(fields.filter((f) => f.from).map((f) => [f.from, `{{${f.key}}}`]));
      Object.assign(config, entry.config ?? {});
      const name = docs.display_name ?? docs.title ?? plugin;
      const cats = docs.category ?? [];
      mkdirSync(dir, { recursive: true });
      const icon = writeIcon(dir, name, plugin, entry.categories ?? []);
      const lines = [
        `# Type écrit par scripts/steampipe/import.mjs depuis le plugin Steampipe ${entry.repo} ${entry.version} (${license},`,
        '# voir NOTICE) : champs tirés de sa configuration, hôtes revus dans scripts/steampipe/paquets.yaml. Ne pas modifier',
        '# à la main : le script réécrit ce fichier.',
        `id: ${id}`,
        `name: ${q(name)}`,
        `family: ${FAMILY(cats)}`,
        `description: ${q(`Tables de ${name} lues par le plugin Steampipe ${entry.repo} (${license}), exécuté par poad.`)}`,
        'icon: icon.svg',
        'icon_source:',
        ...Object.entries(icon).map(([k, v]) => `  ${k}: ${q(v)}`),
        `docs: ${q(`https://github.com/${entry.repo}/blob/${entry.version}/docs/index.md`)}`,
        'verified: false',
        authLines(entry, null).replace(/\n$/, ''),
        ...(entry.categories?.length ? ['categories:', ...entry.categories.map((c) => `  - ${c}`)] : []),
        'hosts:',
        ...hosts.map((h) => `  - ${q(h)}`),
        ...(fields.length ? ['fields:', ...fields.map(yamlField)] : ['fields: []']),
        '',
      ];
      writeFileSync(file, lines.join('\n'));
    }
    const keep = prevSp && prevSp.commit === commit && prevSp.sha256 ? prevSp.sha256 : null;
    const sp = { plugin, repo: entry.repo, version: entry.version, commit, license, sha256: keep ?? { linux_amd64: '0'.repeat(64), linux_arm64: '0'.repeat(64) }, config };
    writeFileSync(file, withSteampipe(readFileSync(file, 'utf8'), steampipeBlock(sp)));
    // 5. Compilation : sha256 et tables
    if (!build && existsSync(join(dir, 'steampipe/schema.json'))) {
      const schema = JSON.parse(readFileSync(join(dir, 'steampipe/schema.json'), 'utf8'));
      row.tables = (schema.tables ?? []).length;
      if (!existing && !entry.http) writeFileSync(file, withAuth(readFileSync(file, 'utf8'), entry, pickTestTable(schema)));
    }
    if (build) {
      const out = sh(join(root, 'scripts/steampipe/build.sh'), [id], { stdio: ['ignore', 'pipe', 'inherit'] });
      sp.sha256.linux_amd64 = out.match(/linux_amd64: ([0-9a-f]{64})/)[1];
      sp.sha256.linux_arm64 = out.match(/linux_arm64: ([0-9a-f]{64})/)[1];
      writeFileSync(file, withSteampipe(readFileSync(file, 'utf8'), steampipeBlock(sp)));
      const schema = JSON.parse(readFileSync(join(dir, 'steampipe/schema.json'), 'utf8'));
      row.tables = (schema.tables ?? []).length;
      if (!row.tables) throw new Error('aucune table sans configuration (schéma dynamique)');
      if (!existing && !entry.http) {
        const table = entry.test_table ?? pickTestTable(schema);
        if (!table) throw new Error('aucune table listable sans colonne obligatoire pour « Tester »');
        writeFileSync(file, withAuth(readFileSync(file, 'utf8'), entry, table));
      }
      const gz = join(root, `build/plugins/${plugin}/${entry.version}/steampipe-plugin-${plugin}_linux_amd64.gz`);
      const size = Number(sh('wc', ['-c', gz]).trim().split(/\s+/)[0]);
      // Binaires décompressés jetés : seuls les .gz servent (essai local, dépôt par la CI)
      for (const a of ['amd64', 'arm64']) rmSync(join(root, `build/plugins/${plugin}/${entry.version}/steampipe-plugin-${plugin}_linux_${a}`), { force: true });
      if (size > 95 * 1024 * 1024) throw new Error(`binaire compressé de ${Math.round(size / 1048576)} Mo : au-delà de la limite de 100 Mo d'un fichier GitHub`);
    }
    row.status = existing ? 'ajouté au type existant' : 'nouveau type';
    if (build) rmSync(src, { recursive: true, force: true });
  } catch (e) {
    row.status = 'échec';
    row.reason = String(e.message ?? e).split('\n')[0].slice(0, 300);
    // Un type neuf en échec n'est pas laissé à moitié écrit
    const id = entry.type ?? plugin;
    if (!entry.type && existsSync(join(root, 'connecteurs', id, `${id}.yaml`)) && !sh('git', ['-C', root, 'ls-files', `connecteurs/${id}`]).trim()) rmSync(join(root, 'connecteurs', id), { recursive: true, force: true });
    else if (entry.type) sh('git', ['-C', root, 'checkout', '--', `connecteurs/${id}`]);
  }
  console.log(`${row.plugin} : ${row.status}${row.tables ? ` (${row.tables} tables)` : ''}${row.reason ? ` — ${row.reason}` : ''}`);
}

writeFileSync(manifestPath, doc.toString({ lineWidth: 0 }));

// NOTICE : un paragraphe par plugin épinglé par un type (tous les types, pas seulement ce paquet)
const AUTHORS = { turbot: 'Turbot', francois2metz: 'François de Metz', theapsgroup: 'The APS Group', ellisvalentiner: 'Ellis Valentiner' };
const LICENSE_URL = { 'Apache-2.0': 'Licence Apache 2.0 : https://www.apache.org/licenses/LICENSE-2.0', MIT: 'Licence MIT : https://opensource.org/license/mit', 'BSD-2-Clause': 'Licence BSD 2 clauses : https://opensource.org/license/bsd-2-clause', 'BSD-3-Clause': 'Licence BSD 3 clauses : https://opensource.org/license/bsd-3-clause' };
const pinned = readdirSync(join(root, 'connecteurs'))
  .filter((id) => existsSync(join(root, 'connecteurs', id, `${id}.yaml`)))
  .map((id) => ({ id, s: parse(readFileSync(join(root, 'connecteurs', id, `${id}.yaml`), 'utf8'))?.steampipe }))
  .filter((x) => x.s)
  .sort((a, b) => a.s.plugin.localeCompare(b.s.plugin));
const notice = readFileSync(join(root, 'NOTICE'), 'utf8');
const start = notice.indexOf('(turbot/steampipe-plugin-sdk, Apache 2.0).\n\n') + '(turbot/steampipe-plugin-sdk, Apache 2.0).\n\n'.length;
const end = notice.indexOf('steampipe-plugin-sdk (protocole gRPC des plugins)');
if (start > 50 && end > start) {
  const list = pinned.map(({ id, s }) => `steampipe-plugin-${s.plugin}\n  Auteur : ${AUTHORS[s.repo.split('/')[0]] ?? s.repo.split('/')[0]}\n  ${LICENSE_URL[s.license]}\n  https://github.com/${s.repo} (${s.version}, commit ${s.commit})\n  Type : connecteurs/${id}/\n`).join('\n');
  writeFileSync(join(root, 'NOTICE'), notice.slice(0, start) + list + '\n' + notice.slice(end));
}
const md = join(root, 'scripts/steampipe/PAQUETS.md');
const prev = existsSync(md) ? readFileSync(md, 'utf8').replace(new RegExp(`\\n## Paquet ${paquet}\\n[\\s\\S]*?(?=\\n## Paquet |$)`), '') : '# Paquets de plugins Steampipe\n\nÉcrit par scripts/steampipe/import.mjs.\n';
const section = `\n## Paquet ${paquet}\n\n| Plugin | Version | Type | Résultat | Tables | Remarque |\n|---|---|---|---|---:|---|\n${report.map((r) => `| ${r.repo} | ${r.version} | ${r.type} | ${r.status} | ${r.tables || ''} | ${r.reason} |`).join('\n')}\n`;
writeFileSync(md, prev.replace(/\s+$/, '') + '\n' + section);
