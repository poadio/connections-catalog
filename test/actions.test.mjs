// Actions (étapes de flow) : forme, gabarits, héritage depuis un générique, pagination, sortie.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { mergeActions, modeTypes, resolveType, loadCatalog, validateCatalog } from '../scripts/lib/catalog.mjs';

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
  - id: http_request
    label: Appel libre
    label_en: Free request
    method: "{{method}}"
    path: "{{path}}"
    params:
      - { key: method, label: Méthode, label_en: Method, type: select, default: GET, options: [{ value: GET, label: GET }, { value: POST, label: POST }] }
      - { key: path, label: Chemin, label_en: Path, type: path, required: true }
`;

const ACTION = `  - id: create
    label: Créer
    label_en: Create
    docs: https://api.demo.fr/docs
    method: POST
    path: /items
    body: { title: "{{title}}" }
    params:
      - { key: title, label: Titre, label_en: Title, type: text, required: true }
`;

const demo = (actions) => `id: demo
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
actions:
${actions}`;

function catalog(actions) {
  const root = mkdtempSync(join(tmpdir(), 'poad-actions-'));
  dirs.push(root);
  mkdirSync(join(root, 'generiques'));
  mkdirSync(join(root, 'connecteurs', 'demo'), { recursive: true });
  writeFileSync(join(root, 'generiques', 'generique-bearer.yaml'), BEARER);
  writeFileSync(join(root, 'generiques', 'generique-bearer.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), demo(actions));
  writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'ICON.md'), '# Icône\n');
  return { root, errors: validateCatalog(root).errors };
}
const refused = (actions, re) => {
  const { errors } = catalog(actions);
  assert.ok(errors.some((e) => re.test(`${e.path} : ${e.message}`)), `attendu ${re}, reçu :\n${errors.map((e) => `${e.path} : ${e.message}`).join('\n') || '(aucune erreur)'}`);
};

describe('actions', () => {
  it('le vrai catalogue est valide et ses connecteurs ont des actions', () => {
    const { errors, entries } = validateCatalog(REPO);
    assert.deepEqual(errors, []);
    const byId = new Map(entries.map((e) => [e.type.id, e]));
    const ids = (id) => resolveType(id, byId).actions.map((a) => a.id);
    assert.deepEqual(ids('todoist'), ['http_request', 'create_task', 'close_task', 'filter_tasks']);
    // Schéma 4 : le mode OAuth de Todoist (ancien type todoist-oauth) étend todoist, donc garde ses actions
    const oauth = modeTypes(byId.get('todoist').type).find((t) => t.id === 'todoist-oauth');
    assert.equal(oauth?.extends, 'todoist', 'todoist-oauth est le mode oauth de todoist');
    for (const id of ['openai', 'anthropic', 'mistral', 'gemini']) assert.ok(ids(id).includes('generate_text'), id);
    for (const id of ['notion', 'airtable', 'nocodb', 'google-sheets', 'calendly']) assert.ok(ids(id).length >= 2, id);
  });

  it('accepte une action simple et hérite de l’appel libre du générique', () => {
    const { root, errors } = catalog(ACTION);
    assert.deepEqual(errors, []);
    const { entries } = loadCatalog(root);
    const byId = new Map(entries.map((e) => [e.type.id, e]));
    assert.deepEqual(resolveType('demo', byId).actions.map((a) => a.id), ['http_request', 'create']);
  });

  it('une action de même id remplace celle du parent', () => {
    const merged = mergeActions([{ id: 'a', label: 'parent' }, { id: 'b' }], [{ id: 'a', label: 'enfant' }]);
    assert.deepEqual(merged, [{ id: 'a', label: 'enfant' }, { id: 'b' }]);
  });

  it('refuse un gabarit qui ne désigne aucun paramètre', () => refused(ACTION.replace('"{{title}}"', '"{{titre}}"'), /gabarit \{\{titre\}\} : paramètre inconnu/));
  it('refuse un paramètre jamais utilisé', () => refused(`${ACTION}      - { key: note, label: Note, label_en: Note, type: text }\n`, /paramètre « note » jamais utilisé/));
  it('refuse une action sans documentation', () => refused(ACTION.replace('    docs: https://api.demo.fr/docs\n', ''), /\/docs : une action cite la page/));
  it('refuse un libellé anglais absent', () => refused(ACTION.replace('    label_en: Create\n', ''), /label_en/));
  it('refuse un corps avec GET', () => refused(ACTION.replace('method: POST', 'method: GET'), /pas de corps pour GET/));
  it('refuse un en-tête d’authentification', () => refused(`${ACTION}    headers: { Authorization: "x" }\n`, /en-tête « Authorization » interdit/));
  it('refuse un paramètre facultatif dans le chemin', () =>
    refused(ACTION.replace('path: /items', 'path: "/items/{{id}}"').replace('type: text, required: true }', 'type: text, required: true }\n      - { key: id, label: Id, label_en: Id, type: text }'), /\{\{id\}\} figure dans le chemin : il doit être obligatoire/));
  it('refuse une pagination sur une sortie objet', () => refused(`${ACTION}    pagination: { type: cursor, param: c, next: n }\n`, /une action paginée rend une liste/));
  it('refuse « ... » sur un paramètre texte', () => refused(ACTION.replace('body: { title: "{{title}}" }', 'body: { "...": "{{title}}" }'), /« \.\.\. » étale un paramètre « object »/));
  it('refuse un objet glissé dans un texte', () =>
    refused(ACTION.replace('"{{title}}"', '"Titre : {{title}}"').replace('type: text, required: true', 'type: object, required: true'), /ne peut être qu’une valeur entière/));
  it('refuse un chemin libre dans un morceau de chemin', () =>
    refused(ACTION.replace('path: /items', 'path: "/items/{{title}}"').replace('type: text, required: true', 'type: path, required: true').replace('    body: { title: "{{title}}" }\n', ''), /est un chemin : il ne sert que comme chemin entier/));
  it('refuse une méthode gabarit qui n’est pas une liste de méthodes', () =>
    refused(ACTION.replace('method: POST', 'method: "{{title}}"'), /un paramètre « select » dont les options sont des méthodes HTTP/));
});
