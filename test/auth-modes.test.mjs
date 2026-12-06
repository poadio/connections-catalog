// Modes d'authentification d'un même service (schéma 4, auth_modes) : validation et catalogue du schéma 3.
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
    alias: demo-oauth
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

  it('id d’un mode : l’alias, sinon <type>-<mode> ; le premier mode est le type', () => {
    const t = { id: 'demo', auth_modes: [{ id: 'token' }, { id: 'oauth', alias: 'demo-oauth' }, { id: 'cle' }] };
    assert.equal(modeTypeId(t, t.auth_modes[0], 0), 'demo');
    assert.equal(modeTypeId(t, t.auth_modes[1], 1), 'demo-oauth');
    assert.equal(modeTypeId(t, t.auth_modes[2], 2), 'demo-cle');
  });

  it('un mode devient, pour le schéma 3, un type qui étend le service', () => {
    const t = { id: 'demo', name: 'Démo', family: 'applications', auth_modes: [{ id: 'token', label: 'Jeton' }, { id: 'oauth', label: 'OAuth', alias: 'demo-oauth', description: 'Par OAuth.', auth: { type: 'oauth2' } }] };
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
  it('refuse deux modes de même id', () => refused(`${OAUTH}${OAUTH.replace('alias: demo-oauth', 'alias: demo-oauth-2')}`, /mode « oauth » en double/));
  it('refuse un alias qui est déjà un type', () => refused(OAUTH.replace('alias: demo-oauth', 'alias: autre'), /le type « autre » existe déjà/, { autre: demo('').replace('id: demo', 'id: autre').replace(/auth_modes:\n.*\n/, '') }));
  it('contrôle chaque mode résolu (oauth2 sans token_url)', () => refused(OAUTH.replace('      token_url: https://api.demo.fr/oauth/token\n', ''), /\/auth_modes\/1\/auth\/token_url/));
  it('refuse per_user_default sur un mode qui n’est pas OAuth', () => refused(`  - id: cle\n    label: Clé\n    per_user_default: true\n    test: { method: GET, path: /ping }\n`, /\/auth_modes\/1\/per_user_default/));
  it('refuse un mode qui ne change rien', () => refused(`  - id: cle\n    label: Clé\n`, /change au moins une clé/));
});

describe('catalogues construits', () => {
  it('le schéma 3 garde les anciens types, le schéma 4 un type par service', () => {
    const out = mkdtempSync(join(tmpdir(), 'poad-build-'));
    dirs.push(out);
    execFileSync('node', [join(REPO, 'scripts/build.mjs'), REPO], { stdio: 'ignore' });
    const v3 = JSON.parse(readFileSync(join(REPO, 'dist/catalog.json'), 'utf8'));
    const v4 = JSON.parse(readFileSync(join(REPO, 'dist/catalog-schema-4.json'), 'utf8'));
    assert.equal(v3.schema_version, 3);
    assert.equal(v4.schema_version, 4);
    const ids3 = new Set(v3.types.map((t) => t.id));
    const ids4 = new Set(v4.types.map((t) => t.id));
    for (const id of ['todoist-oauth', 'notion-oauth', 'google-sheets-oauth']) {
      assert.ok(ids3.has(id), `${id} reste au schéma 3`);
      assert.ok(!ids4.has(id), `${id} n’est plus un type au schéma 4`);
    }
    assert.ok(v3.types.every((t) => t.auth_modes === undefined), 'aucun auth_modes au schéma 3');
    assert.deepEqual(v4.types.find((t) => t.id === 'todoist').auth_modes.map((m) => m.id), ['token', 'oauth']);
    const oauth = v3.types.find((t) => t.id === 'todoist-oauth');
    assert.equal(oauth.extends, 'todoist');
    assert.equal(oauth.name, 'Todoist (OAuth)');
    assert.equal(oauth.auth.type, 'oauth2');
  });
});
