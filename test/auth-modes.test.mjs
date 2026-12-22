// Modes d'authentification d'un même service (schéma 4, auth_modes) : validation et catalogue construit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { modeTypeId, modeTypes, validateCatalog } from '../scripts/lib/catalog.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>';
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const OAUTH = `  - id: oauth
    label: OAuth
    fields:
      - { key: client_id, label: Client ID, kind: text, required: true }
      - { key: client_secret, label: Client secret, kind: secret, required: true }
    per_user_default: true
    auth:
      type: oauth2
      client_id: client_id
      client_secret: client_secret
      authorize_url: https://demo.fr/oauth/authorize
      token_url: https://api.demo.fr/oauth/token
`;
const demo = (modes) => `id: demo
name: Démo
family: applications
description: Connecteur de test.
icon: icon.svg
icon_source: { origin: poad, license: CC0-1.0 }
base_url: https://api.demo.fr/v1
hosts: [api.demo.fr]
fields:
  - { key: token, label: Jeton, kind: secret, required: true }
auth: { type: bearer, secret: token }
test: { method: GET, path: /me }
auth_modes:
  - { id: token, label: Jeton }
${modes}provides: [http]
`;

function catalog(modes, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'poad-modes-'));
  dirs.push(root);
  for (const [id, text] of Object.entries({ demo: demo(modes), ...extra })) {
    mkdirSync(join(root, 'connecteurs', id), { recursive: true });
    writeFileSync(join(root, 'connecteurs', id, `${id}.yaml`), text);
    writeFileSync(join(root, 'connecteurs', id, 'icon.svg'), ICON);
    writeFileSync(join(root, 'connecteurs', id, 'ICON.md'), '# Icône\n');
  }
  return root;
}
const errorsOf = (modes, extra) => validateCatalog(catalog(modes, extra)).errors.map((e) => `${e.path} : ${e.message}`);
const refused = (modes, re, extra) => {
  const errors = errorsOf(modes, extra);
  assert.ok(errors.some((e) => re.test(e)), `attendu ${re}, reçu :\n${errors.join('\n') || '(aucune erreur)'}`);
};

describe('auth_modes', () => {
  it('accepte un service à deux modes', () => assert.deepEqual(errorsOf(OAUTH), []));

  it('id interne d’un mode : <type>-<mode> ; le premier mode est le type', () => {
    const t = { id: 'demo', auth_modes: [{ id: 'token' }, { id: 'oauth' }] };
    assert.equal(modeTypeId(t, t.auth_modes[0], 0), 'demo');
    assert.equal(modeTypeId(t, t.auth_modes[1], 1), 'demo-oauth');
  });

  it('un mode se résout comme un type qui étend le service', () => {
    const t = { id: 'demo', name: 'Démo', family: 'applications', auth_modes: [{ id: 'token', label: 'Jeton' }, { id: 'oauth', label: 'OAuth', description: 'Par OAuth.', auth: { type: 'oauth2' } }] };
    assert.deepEqual(modeTypes(t), [{ id: 'demo-oauth', name: 'Démo (OAuth)', family: 'applications', description: 'Par OAuth.', extends: 'demo', auth: { type: 'oauth2' } }]);
  });

  it('refuse un premier mode qui surcharge le type (hosts)', () => {
    const errors = validateCatalog(catalog(OAUTH)).errors;
    assert.deepEqual(errors, []);
    const root = catalog(OAUTH);
    const file = join(root, 'connecteurs', 'demo', 'demo.yaml');
    writeFileSync(file, readFileSync(file, 'utf8').replace('  - { id: token, label: Jeton }', '  - { id: token, label: Jeton, hosts: [x.fr] }'));
    assert.ok(validateCatalog(root).errors.some((e) => /premier mode est le type tel que décrit/.test(e.message)));
  });
  it('refuse deux modes de même id', () => refused(`${OAUTH}${OAUTH}`, /mode « oauth » en double/));
  it('refuse un mode qui masquerait un type existant (doublon)', () => refused(OAUTH, /le type « demo-oauth » existe déjà/, { 'demo-oauth': demo('').replace('id: demo', 'id: demo-oauth').replace(/auth_modes:\n.*\n/, '') }));
  it('contrôle chaque mode résolu (oauth2 sans token_url)', () => refused(OAUTH.replace('      token_url: https://api.demo.fr/oauth/token\n', ''), /\/auth_modes\/1\/auth\/token_url/));
  it('refuse per_user_default sur un mode qui n’est pas OAuth', () => refused(`  - id: cle\n    label: Clé\n    per_user_default: true\n    test: { method: GET, path: /ping }\n`, /\/auth_modes\/1\/per_user_default/));
  it('refuse un mode qui ne change rien', () => refused(`  - id: cle\n    label: Clé\n`, /change au moins une clé/));
});

describe('catalogue construit', () => {
  it('un seul type par service, ses modes dans auth_modes, schéma 4', () => {
    execFileSync('node', [join(REPO, 'scripts/build.mjs'), REPO], { stdio: 'ignore' });
    const doc = JSON.parse(readFileSync(join(REPO, 'dist/catalog.json'), 'utf8'));
    assert.equal(doc.schema_version, 4);
    assert.equal(doc.min_engine, '0.93.171'); // bases externes par dbgate (Oracle, SQL Server, SQLite, écriture)
    const ids = new Set(doc.types.map((t) => t.id));
    for (const id of ['todoist-oauth', 'notion-oauth', 'google-sheets-oauth']) assert.ok(!ids.has(id), `${id} : doublon retiré`);
    assert.ok(!doc.types.some((t) => / \(OAuth\)$/.test(t.name)), 'aucune fiche « (OAuth) »');
    for (const id of ['todoist', 'notion']) assert.deepEqual(doc.types.find((t) => t.id === id).auth_modes.map((m) => m.id).slice(-1), ['oauth'], id);
  });
});

describe('GitLab : Jeton | OAuth, plugin en mode Jeton seulement (0.81.1)', () => {
  it('un type, deux modes ; Tester par le plugin en Jeton, GET /user en OAuth ; tables indisponibles en OAuth', () => {
    execFileSync('node', [join(REPO, 'scripts/build.mjs'), REPO], { stdio: 'ignore' });
    const doc = JSON.parse(readFileSync(join(REPO, 'dist/catalog.json'), 'utf8'));
    const g = doc.types.find((t) => t.id === 'gitlab');
    assert.deepEqual(g.auth_modes.map((m) => m.id), ['token', 'oauth']);
    assert.equal(g.steampipe.plugin, 'gitlab');
    assert.deepEqual(g.test, { kind: 'plugin', table: 'gitlab_version' });
    const o = g.auth_modes[1];
    assert.equal(o.auth.type, 'oauth2');
    assert.equal(o.test.kind, 'http');
    assert.match(o.plugin_unavailable, /mode Jeton/);
    assert.ok(!doc.types.some((t) => t.id.startsWith('gitlab-')), 'pas de type GitLab en double');
  });
});
