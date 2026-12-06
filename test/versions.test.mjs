// Versions d'actions, listes dynamiques (options_from), provenance (source), contrôle SVG et compatibilité.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareVersions, loadCatalog, mergeActions, resolveType, svgProblems, validateCatalog } from '../scripts/lib/catalog.mjs';
import { compareCatalogs } from '../scripts/lib/compat.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>';
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const BEARER = `id: generique-bearer
name: Jeton porteur
family: generique
description: Générique de test.
icon: generique-bearer.svg
icon_source: { origin: poad, license: CC0-1.0 }
base_url: https://api.exemple.fr
base_url_editable: true
hosts: [base_url]
fields:
  - { key: token, label: Jeton, kind: secret, required: true }
auth: { type: bearer, secret: token }
test: { method: GET, path: / }
provides: [http]
actions:
  - id: create
    label: Créer (parent)
    label_en: Create (parent)
    docs: https://api.exemple.fr/docs
    method: POST
    path: /items
    body: { title: "{{title}}" }
    params:
      - { key: title, label: Titre, label_en: Title, type: text, required: true }
`;

const demo = (extra, actions) => `id: demo
name: Démo
family: applications
description: Connecteur de test.
extends: generique-bearer
icon: icon.svg
icon_source: { origin: poad, license: CC0-1.0 }
base_url: https://api.demo.fr/v1
base_url_editable: false
hosts: [api.demo.fr]
test: { method: GET, path: /me }
${extra}actions:
${actions}`;

const ACTION = (version, extraParams = '', body = 'body: { title: "{{title}}" }') => `  - id: create
    version: "${version}"
    label: Créer
    label_en: Create
    docs: https://api.demo.fr/docs
    method: POST
    path: /items
    ${body}
    params:
      - { key: title, label: Titre, label_en: Title, type: text, required: true }
${extraParams}`;

function catalog(extra, actions, icon = ICON) {
  const root = mkdtempSync(join(tmpdir(), 'poad-versions-'));
  dirs.push(root);
  mkdirSync(join(root, 'generiques'));
  mkdirSync(join(root, 'connecteurs', 'demo'), { recursive: true });
  writeFileSync(join(root, 'generiques', 'generique-bearer.yaml'), BEARER);
  writeFileSync(join(root, 'generiques', 'generique-bearer.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), demo(extra, actions));
  writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), icon);
  writeFileSync(join(root, 'connecteurs', 'demo', 'ICON.md'), '# Icône\n');
  return { root, errors: validateCatalog(root).errors };
}
const text = (errors) => errors.map((e) => `${e.path} : ${e.message}`).join('\n') || '(aucune erreur)';
const refused = (extra, actions, re) => {
  const { errors } = catalog(extra, actions);
  assert.ok(errors.some((e) => re.test(`${e.path} : ${e.message}`)), `attendu ${re}, reçu :\n${text(errors)}`);
};
const accepted = (extra, actions) => {
  const { root, errors } = catalog(extra, actions);
  assert.deepEqual(errors, [], text(errors));
  return root;
};

describe('versions des actions', () => {
  it('compare les versions semver', () => {
    assert.ok(compareVersions('1.10.0', '1.9.3') > 0);
    assert.equal(compareVersions('2.0.0', '2.0.0'), 0);
    assert.ok(compareVersions('1.0.0', '2.0.0') < 0);
  });

  it('accepte deux majeures d’une même action et les garde côte à côte à l’héritage', () => {
    const root = accepted('', `${ACTION('1.2.0')}${ACTION('2.0.0', '      - { key: note, label: Note, label_en: Note, type: text }\n', 'body: { title: "{{title}}", note: "{{note}}" }')}`);
    const byId = new Map(loadCatalog(root).entries.map((e) => [e.type.id, e]));
    const actions = resolveType('demo', byId).actions;
    // La 1.2.0 du type remplace la 1.0.0 du parent (même majeure), la 2.0.0 s’ajoute à côté
    assert.deepEqual(actions.map((a) => `${a.id}@${a.version ?? '1.0.0'}`), ['create@1.2.0', 'create@2.0.0']);
  });

  it('fusionne l’héritage par (id, majeure)', () => {
    const merged = mergeActions([{ id: 'a', label: 'p1' }, { id: 'a', version: '2.1.0', label: 'p2' }], [{ id: 'a', version: '2.3.0', label: 'e2' }, { id: 'a', version: '3.0.0' }]);
    assert.deepEqual(merged.map((a) => `${a.id}@${a.version ?? '1.0.0'}:${a.label ?? ''}`), ['a@1.0.0:p1', 'a@2.3.0:e2', 'a@3.0.0:']);
  });

  it('refuse deux actions de même (id, majeure)', () => refused('', `${ACTION('1.0.0')}${ACTION('1.4.0')}`, /action « create » en double \(majeure 1\)/));
  it('refuse une version qui n’est pas semver', () => refused('', ACTION('1.0'), /\/version : .*ne respecte pas le motif/));
});

describe('listes dynamiques (options_from)', () => {
  const withList = (optionsFrom, more = '') =>
    ACTION('1.0.0', `      - { key: project, label: Projet, label_en: Project, type: text, options_from: ${optionsFrom} }\n${more}`, 'body: { title: "{{title}}", project: "{{project}}", folder: "{{folder}}" }');
  const folder = '      - { key: folder, label: Dossier, label_en: Folder, type: text }\n';

  it('accepte une liste lue en GET qui dépend d’un autre paramètre', () => accepted('', withList('{ path: "/folders/{{folder}}/projects", items: data, value: id, label: name }', folder)));
  it('accepte une liste lue en POST avec un corps', () => accepted('', withList('{ method: POST, path: /search, body: { filter: { folder: "{{folder}}" } }, items: results, value: id, label: title.0.plain_text }', folder)));
  it('refuse un gabarit qui ne désigne aucun paramètre', () => refused('', withList('{ path: "/x/{{inconnu}}", value: id, label: name }', folder), /options_from\/path : gabarit \{\{inconnu\}\} : paramètre inconnu/));
  it('refuse une liste qui dépend d’elle-même', () => refused('', withList('{ path: "/x/{{project}}", value: id, label: name }', folder), /une liste ne dépend pas d’elle-même/));
  it('refuse une liste en POST sans corps', () => refused('', withList('{ method: POST, path: /search, value: id, label: name }', folder), /une liste en POST doit donner son corps/));
  it('refuse un corps avec GET', () => refused('', withList('{ path: /search, body: { a: 1 }, value: id, label: name }', folder), /body réservé à method: POST/));
  it('refuse options et options_from ensemble', () =>
    refused('', ACTION('1.0.0', '      - { key: project, label: Projet, label_en: Project, type: integer, options: [{ value: "1", label: Un }], options_from: { path: /p, value: id, label: name } }\n', 'body: { title: "{{title}}", project: "{{project}}" }'), /options fixes ou options_from, pas les deux/));
});

describe('provenance d’un type converti', () => {
  const SOURCE = 'source: { origin: activepieces, piece: demo, version: 0.1.3, license: MIT }\nverified: false\ncategories: [productivity, communication]\n';
  const noDocs = ACTION('1.0.0').replace('    docs: https://api.demo.fr/docs\n', '');

  it('accepte un type converti dont l’action renvoie à la documentation du type', () => accepted(`${SOURCE}docs: https://www.activepieces.com/pieces/demo\n`, noDocs));
  it('refuse une action convertie sans documentation du type', () => refused(SOURCE, noDocs, /suppose la documentation du type/));
  it('refuse toujours une action faite main sans documentation', () => refused('docs: https://api.demo.fr/docs\n', noDocs, /une action cite la page de la documentation officielle/));
  it('refuse une licence autre que MIT', () => refused(SOURCE.replace('license: MIT', 'license: GPL-3.0'), ACTION('1.0.0'), /\/source\/license : valeur « GPL-3.0 » non permise/));
  it('refuse une catégorie inconnue', () => refused(SOURCE.replace('productivity', 'jeux'), ACTION('1.0.0'), /\/categories\/0 : valeur « jeux »/));
});

describe('icônes : contrôle du SVG', () => {
  const bad = {
    '<script>': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    foreignObject: '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
    'lien externe': '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://exemple.fr/x.png"/></svg>',
    'xlink externe': '<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="https://exemple.fr/s.svg#a"/></svg>',
    'on…=': '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><path d="M0 0"/></svg>',
    'url() externe': '<svg xmlns="http://www.w3.org/2000/svg"><path style="fill:url(https://exemple.fr/f)"/></svg>',
    '@import': '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "x.css";</style></svg>',
    iframe: '<svg xmlns="http://www.w3.org/2000/svg"><iframe src="x"></iframe></svg>',
    'animation de href': '<svg xmlns="http://www.w3.org/2000/svg"><a href="#a"><set attributeName="href" to="javascript:x"/></a></svg>',
    ENTITY: '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"></svg>',
  };
  for (const [name, svg] of Object.entries(bad)) it(`refuse ${name}`, () => assert.ok(svgProblems(svg).length > 0, svg));
  it('accepte une icône propre (lien interne #)', () => assert.deepEqual(svgProblems('<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="a" d="M0 0"/></defs><use href="#a"/></svg>'), []));
  it('refuse une icône du CDN d’Activepieces', () => {
    const { errors } = catalog('', ACTION('1.0.0'));
    assert.deepEqual(errors, []);
    const root = dirs.at(-1);
    const file = join(root, 'connecteurs', 'demo', 'demo.yaml');
    writeFileSync(file, readFileSync(file, 'utf8').replace('icon_source: { origin: poad, license: CC0-1.0 }', 'icon_source: { origin: activepieces, license: MIT, url: "https://cdn.activepieces.com/pieces/demo.svg" }'));
    assert.ok(validateCatalog(root).errors.some((e) => /CDN d’Activepieces/.test(e.message)));
  });
});

describe('compatibilité avec la version publiée', () => {
  const type = (actions) => ({ type: { id: 'demo', actions }, file: 'connecteurs/demo/demo.yaml' });
  const p = (key, more = {}) => ({ key, label: key, label_en: key, type: 'text', ...more });
  const base = new Map([['demo', type([{ id: 'create', version: '1.1.0', params: [p('title', { required: true }), p('note')] }])]]);
  const check = (actions) => compareCatalogs(base, new Map([['demo', type(actions)]])).map((x) => x.message);

  it('accepte un paramètre facultatif ajouté et une montée de mineure', () => assert.deepEqual(check([{ id: 'create', version: '1.2.0', params: [p('title', { required: true }), p('note'), p('tag')] }]), []));
  it('accepte un obligatoire ajouté avec un défaut', () => assert.deepEqual(check([{ id: 'create', version: '1.2.0', params: [p('title', { required: true }), p('note'), p('lang', { required: true, default: 'fr' })] }]), []));
  it('accepte une nouvelle majeure à côté de l’ancienne', () =>
    assert.deepEqual(check([{ id: 'create', version: '1.1.0', params: [p('title', { required: true }), p('note')] }, { id: 'create', version: '2.0.0', params: [p('titre', { required: true })] }]), []));
  it('refuse un paramètre retiré', () => assert.match(check([{ id: 'create', version: '1.2.0', params: [p('title', { required: true })] }]).join('\n'), /paramètre « note » retiré/));
  it('refuse un type changé', () => assert.match(check([{ id: 'create', params: [p('title', { required: true }), p('note', { type: 'number' })] }]).join('\n'), /type du paramètre « note » changé \(text → number\)/));
  it('refuse un obligatoire ajouté sans défaut', () => assert.match(check([{ id: 'create', version: '1.2.0', params: [p('title', { required: true }), p('note'), p('lang', { required: true })] }]).join('\n'), /paramètre obligatoire « lang » ajouté sans défaut/));
  it('refuse un paramètre devenu obligatoire', () => assert.match(check([{ id: 'create', version: '1.2.0', params: [p('title', { required: true }), p('note', { required: true })] }]).join('\n'), /« note » devenu obligatoire/));
  it('refuse une majeure retirée (remplacée par la 2)', () => assert.match(check([{ id: 'create', version: '2.0.0', params: [p('title', { required: true })] }]).join('\n'), /action « create », majeure 1 retirée/));
  it('refuse un type retiré qui avait des actions', () => assert.match(compareCatalogs(base, new Map()).map((x) => x.message).join('\n'), /type « demo » retiré/));

  it('compare au commit donné par CATALOG_COMPAT_BASE (script de la CI)', () => {
    const root = mkdtempSync(join(tmpdir(), 'poad-compat-'));
    dirs.push(root);
    const g = (...args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    mkdirSync(join(root, 'connecteurs', 'demo'), { recursive: true });
    const yaml = (params) => `id: demo\nname: Démo\nfamily: applications\ndescription: x\nactions:\n  - id: create\n    label: Créer\n    method: POST\n    path: /items\n    params:\n${params}`;
    writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), yaml('      - { key: title, label: Titre, type: text }\n      - { key: note, label: Note, type: text }\n'));
    g('init', '-q');
    g('-c', 'user.name=t', '-c', 'user.email=t@exemple.fr', 'add', '.');
    g('-c', 'user.name=t', '-c', 'user.email=t@exemple.fr', 'commit', '-qm', 'publié');
    writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), yaml('      - { key: title, label: Titre, type: text }\n'));
    const run = () => {
      try {
        execFileSync('node', [join(REPO, 'scripts', 'compat.mjs'), root], { env: { ...process.env, CATALOG_COMPAT_BASE: 'HEAD' }, stdio: ['ignore', 'pipe', 'pipe'] });
        return { code: 0, out: '' };
      } catch (e) {
        return { code: e.status, out: e.stderr.toString() };
      }
    };
    const r = run();
    assert.equal(r.code, 1);
    assert.match(r.out, /paramètre « note » retiré/);
  });
});
