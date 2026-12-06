// Produits à cocher (scope_groups), adresses nommées (apis) et actions à fichiers (engine 0.84.0) : validation, puis
// les types google et microsoft365 du catalogue construit.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCatalog, validateCatalog } from '../scripts/lib/catalog.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>';
const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ACTIONS = `actions:
  - id: send
    label: Envoyer
    label_en: Send
    docs: https://api.demo.fr/docs
    api: mail
    method: POST
    path: /send
    params:
      - { key: to, label: À, label_en: To, type: list, items: text, required: true }
      - { key: files, label: Fichiers, label_en: Files, type: list, items: file }
    message: { to: "{{to}}", attachments: "{{files}}" }
    body: { raw: "{{$message}}" }
  - id: export
    label: Exporter
    label_en: Export
    docs: https://api.demo.fr/docs
    method: GET
    path: /docs/{{id}}/pdf
    params:
      - { key: id, label: Document, label_en: Document, type: text, required: true }
      - { key: to, label: Fichier, label_en: File, type: file, required: true }
    download: { to: to }
  - id: copy
    label: Copier
    label_en: Copy
    docs: https://api.demo.fr/docs
    method: POST
    path: /docs/{{id}}/copy
    params:
      - { key: id, label: Modèle, label_en: Template, type: text, required: true }
      - { key: fields, label: Champs, label_en: Fields, type: object, required: true }
    body: {}
    then:
      api: mail
      method: POST
      path: /docs/{{$prev.id}}/fill
      body: { requests: { $each: "{{fields}}", item: { replace: "{{$field}}", with: "{{$value}}" } } }
`;
const demo = (extra = '', actions = ACTIONS) => `id: demo
name: Démo
family: applications
description: Connecteur de test.
icon: icon.svg
icon_source: { origin: poad, license: CC0-1.0 }
base_url: https://api.demo.fr/v1
hosts: ["*.demo.fr"]
apis:
  mail: https://mail.demo.fr/v1
fields:
  - { key: client_id, label: Client ID, kind: text, required: true }
  - { key: client_secret, label: Client secret, kind: secret, required: true }
auth:
  type: oauth2
  client_id: client_id
  client_secret: client_secret
  authorize_url: https://demo.fr/oauth/authorize
  token_url: https://api.demo.fr/oauth/token
  scopes: [openid]
test: { method: GET, path: /me, api: mail }
provides: [http]
scope_groups:
  notice: Portées restreintes.
  groups:
    - id: mail
      label: Courriel
      levels:
        - { id: send, label: Envoi, scopes: [mail.send], actions: [send] }
        - { id: full, label: Tout, scopes: [mail.all], restricted: true, actions: [send] }
    - { id: docs, label: Documents, scopes: [docs], actions: [export, copy] }
${extra}${actions}`;

function errorsOf(text) {
  const root = mkdtempSync(join(tmpdir(), 'poad-sg-'));
  dirs.push(root);
  mkdirSync(join(root, 'connecteurs', 'demo'), { recursive: true });
  writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), text);
  writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'ICON.md'), '# Icône\n');
  return validateCatalog(root).errors.map((e) => `${e.path} : ${e.message}`);
}
const refused = (text, re) => {
  const errors = errorsOf(text);
  assert.ok(errors.some((e) => re.test(e)), `attendu ${re}, reçu :\n${errors.join('\n') || '(aucune erreur)'}`);
};

describe('scope_groups, apis, actions à fichiers', () => {
  it('accepte produits, niveaux, adresse nommée, message, download, then et $each', () => assert.deepEqual(errorsOf(demo()), []));
  it('refuse une action inconnue citée par un produit', () => refused(demo().replace('actions: [export, copy]', 'actions: [export, inconnue]'), /action « inconnue » inconnue du type/));
  it('refuse un produit en double', () => refused(demo().replace('- { id: docs, label: Documents', '- { id: mail, label: Documents'), /produit « mail » en double/));
  it('refuse un produit sans portée ni niveau', () => refused(demo().replace('scopes: [docs], ', ''), /scope_groups/));
  it('refuse une adresse nommée hors des hôtes', () => refused(demo().replace('mail: https://mail.demo.fr/v1', 'mail: https://ailleurs.example/v1'), /ailleurs\.example.*n’est pas couvert par hosts/));
  it('refuse une api inconnue (action, test)', () => {
    refused(demo().replace('    api: mail\n    method: POST\n    path: /send', '    api: autre\n    method: POST\n    path: /send'), /api « autre » inconnue/);
    refused(demo().replace('api: mail }', 'api: autre }'), /\/test\/api/);
  });
  it('refuse un message sans {{$message}} dans le corps, des pièces jointes qui ne sont pas des fichiers', () => {
    refused(demo().replace('body: { raw: "{{$message}}" }', 'body: { raw: "x" }'), /\{\{\$message\}\}/);
    refused(demo().replace('items: file }', 'items: text }'), /attachments/);
  });
  it('refuse download vers un paramètre qui n’est pas un fichier, $prev hors de then', () => {
    refused(demo().replace("{ key: to, label: Fichier, label_en: File, type: file, required: true }", "{ key: to, label: Fichier, label_en: File, type: text, required: true }"), /download\.to/);
    refused(demo().replace('path: /docs/{{id}}/copy', 'path: /docs/{{$prev.id}}/copy'), /seulement dans la seconde requête/);
  });
});

describe('Google et Microsoft 365 (catalogue du dépôt)', () => {
  // Types tels que publiés (dist/catalog.json les reprend tels que déclarés) ; lus ici sans construire dist, que
  // d'autres fichiers de tests construisent en parallèle
  const byId = new Map(loadCatalog(REPO).entries.map((e) => [e.type.id, e.type]));

  it('un seul type Google : gmail, google-calendar, google-sheets, google-bigquery, googleworkspace retirés, sans alias', () => {
    for (const id of ['gmail', 'google-calendar', 'google-sheets', 'google-bigquery', 'googleworkspace']) assert.ok(!byId.has(id), id);
    const g = byId.get('google');
    assert.deepEqual(g.auth_modes.map((m) => m.id), ['oauth', 'service-account']);
    assert.deepEqual(g.scope_groups.groups.map((x) => x.id), ['gmail', 'docs', 'drive', 'calendar', 'sheets', 'slides', 'tasks', 'contacts', 'bigquery']);
    assert.match(g.scope_groups.notice, /CASA/);
    assert.equal(g.steampipe.plugin, 'googleworkspace');
    assert.match(g.plugin_unavailable, /Compte de service/);
    assert.equal(g.auth_modes[1].test.kind, 'plugin');
  });
  it('Google : portées les moins sensibles par défaut, restreintes signalées', () => {
    const g = byId.get('google').scope_groups.groups;
    const gmail = g.find((x) => x.id === 'gmail');
    assert.deepEqual(gmail.levels[0].scopes, ['https://www.googleapis.com/auth/gmail.send']);
    assert.equal(gmail.levels[1].restricted, true);
    const drive = g.find((x) => x.id === 'drive');
    assert.deepEqual(drive.levels[0].scopes, ['https://www.googleapis.com/auth/drive.file']);
    assert.equal(drive.levels[1].restricted, true);
  });
  it('Google : au moins une action d’écriture par produit (sauf Contacts, en lecture seule)', () => {
    const t = byId.get('google');
    const write = new Set(t.actions.filter((a) => a.method !== 'GET' || a.download).map((a) => a.id));
    for (const grp of t.scope_groups.groups.filter((x) => x.id !== 'contacts')) {
      const acts = [...(grp.actions ?? []), ...(grp.levels ?? []).flatMap((l) => l.actions ?? [])];
      assert.ok(acts.some((a) => write.has(a)), grp.id);
    }
  });
  it('Microsoft 365 : OAuth, produits, plugin rattaché ; azuread reste à part', () => {
    const m = byId.get('microsoft365');
    assert.equal(m.auth.type, 'oauth2');
    assert.deepEqual(m.scope_groups.groups.map((x) => x.id), ['mail', 'calendar', 'onedrive', 'excel', 'todo', 'contacts', 'teams']);
    assert.equal(m.steampipe.plugin, 'microsoft365');
    for (const id of ['mail_send', 'mail_create_draft', 'calendar_create_event', 'onedrive_upload', 'onedrive_share', 'excel_add_row']) assert.ok(m.actions.some((a) => a.id === id), id);
    assert.ok(byId.has('azuread'));
  });
});
