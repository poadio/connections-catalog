// Cas de refus du validateur : chaque test part d'un mini-catalogue valide et y introduit un défaut.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../scripts/lib/catalog.mjs';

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
`;

const DEMO = `id: demo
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
`;

/** Crée un mini-catalogue ; `patch` reçoit le dossier pour y introduire un défaut. */
function catalog(patch = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'poad-catalogue-'));
  dirs.push(root);
  mkdirSync(join(root, 'generiques'));
  mkdirSync(join(root, 'connecteurs', 'demo'), { recursive: true });
  writeFileSync(join(root, 'generiques', 'generique-bearer.yaml'), BEARER);
  writeFileSync(join(root, 'generiques', 'generique-bearer.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'demo.yaml'), DEMO);
  writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON);
  writeFileSync(join(root, 'connecteurs', 'demo', 'ICON.md'), '# Icône\n');
  patch(root);
  return validateCatalog(root).errors;
}

const demo = (root) => join(root, 'connecteurs', 'demo', 'demo.yaml');
const edit = (file, from, to) => {
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes(from), `texte à remplacer introuvable : ${from}`);
  writeFileSync(file, text.replace(from, to));
};
const expectError = (errors, pattern) =>
  assert.ok(
    errors.some((e) => pattern.test(`${e.file} : ${e.path} : ${e.message}`)),
    `erreur attendue ${pattern}, reçu :\n${errors.map((e) => `${e.file} : ${e.path} : ${e.message}`).join('\n') || '(aucune)'}`,
  );

describe('validateur du catalogue', () => {
  it('accepte le catalogue du dépôt', () => {
    assert.deepEqual(validateCatalog(REPO).errors, []);
  });

  it('accepte le mini-catalogue de référence', () => {
    assert.deepEqual(catalog(), []);
  });

  it('vérifie la lecture que change un choix fixe (OVH : factures, consommation)', () => {
    const tab = `provides: [http, tabular]
tabular:
  objects:
    - id: resource
      label: Données
      choices:
        - { value: bills, label: Factures, records: { path: "/x/{inconnu}", each: { path: "/me/bill/{item}" } } }
        - { value: rows, label: Lignes, records: { shape: rows, values: notion } }
  records: { path: /me/bill, pagination: { type: none } }
`;
    const errors = catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }\n', `test: { method: GET, path: /me }\n${tab}`));
    expectError(errors, /choices\/0\/records\/path : \{inconnu\} ne désigne aucun objet/);
    expectError(errors, /choices\/1\/records\/values : le décodeur notion lit des objets/);
  });

  it('refuse un each sans {item}', () => {
    const tab = `provides: [http, tabular]
tabular:
  objects: [{ id: resource, label: Données, choices: [{ value: a, label: A }] }]
  records: { path: /me/bill, each: { path: /me/bill }, pagination: { type: none } }
`;
    const errors = catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }\n', `test: { method: GET, path: /me }\n${tab}`));
    expectError(errors, /each\/path/);
  });

  it('refuse un SVG avec un script', () => {
    const errors = catalog((root) =>
      writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON.replace('</svg>', '<script>alert(1)</script></svg>')),
    );
    expectError(errors, /demo\.yaml : \/icon : SVG non nettoyé : balise <script/);
  });

  it('refuse un SVG avec un attribut onload', () => {
    const errors = catalog((root) =>
      writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON.replace('<svg ', '<svg onload="x()" ')),
    );
    expectError(errors, /attribut d’événement/);
  });

  it('refuse un SVG qui pointe vers une ressource externe', () => {
    const errors = catalog((root) =>
      writeFileSync(
        join(root, 'connecteurs', 'demo', 'icon.svg'),
        ICON.replace('</svg>', '<image href="https://exemple.fr/x.png"/></svg>'),
      ),
    );
    expectError(errors, /lien externe interdit/);
  });

  it('refuse une icône trop lourde', () => {
    const errors = catalog((root) =>
      writeFileSync(join(root, 'connecteurs', 'demo', 'icon.svg'), ICON.replace('</svg>', `<!-- ${'x'.repeat(21000)} --></svg>`)),
    );
    expectError(errors, /icône trop lourde/);
  });

  it('refuse un connecteur sans icône ni ICON.md', () => {
    const errors = catalog((root) => {
      rmSync(join(root, 'connecteurs', 'demo', 'icon.svg'));
      rmSync(join(root, 'connecteurs', 'demo', 'ICON.md'));
    });
    expectError(errors, /fichier d’icône introuvable/);
    expectError(errors, /ICON\.md absent/);
  });

  it('refuse un hôte de base_url non déclaré dans hosts', () => {
    const errors = catalog((root) => edit(demo(root), 'hosts: [api.demo.fr]', 'hosts: [autre.demo.fr]'));
    expectError(errors, /demo\.yaml : \/hosts : l’hôte « api\.demo\.fr » de base_url n’est pas couvert/);
  });

  it('refuse un type à secret http sans hosts', () => {
    const errors = catalog((root) =>
      edit(join(root, 'generiques', 'generique-bearer.yaml'), 'hosts: [base_url]\n', ''),
    );
    expectError(errors, /generique-bearer\.yaml : \/hosts : hosts obligatoire/);
  });

  it('refuse « base_url » dans hosts pour une adresse fixe', () => {
    const errors = catalog((root) => edit(demo(root), 'hosts: [api.demo.fr]', 'hosts: [base_url]'));
    expectError(errors, /« base_url » dans hosts n’est permis qu’avec base_url_editable/);
  });

  it('refuse un extends inconnu', () => {
    const errors = catalog((root) => edit(demo(root), 'extends: generique-bearer', 'extends: generique-inconnu'));
    expectError(errors, /demo\.yaml : \/extends : type parent inconnu : « generique-inconnu »/);
  });

  it('refuse un id différent du nom du dossier', () => {
    const errors = catalog((root) => edit(demo(root), 'id: demo', 'id: autre'));
    expectError(errors, /l’id « autre » doit être égal au nom du dossier/);
  });

  it('refuse un champ secret recopié dans un gabarit', () => {
    const errors = catalog((root) => edit(demo(root), 'test: {', 'headers: { X-Fuite: "{{token}}" }\ntest: {'));
    expectError(errors, /\/headers\/X-Fuite : gabarit \{\{token\}\} : un champ secret/);
  });

  it('refuse un gabarit vers un champ inconnu', () => {
    const errors = catalog((root) => edit(demo(root), 'path: /me', 'path: "/{{compte}}/me"'));
    expectError(errors, /gabarit \{\{compte\}\} : champ inconnu/);
  });

  it('refuse auth.secret vers un champ non secret', () => {
    const errors = catalog((root) =>
      edit(join(root, 'generiques', 'generique-bearer.yaml'), 'kind: secret', 'kind: text'),
    );
    expectError(errors, /\/auth\/secret : le champ « token » doit être de nature secret/);
  });

  it('refuse une famille inconnue', () => {
    const errors = catalog((root) => edit(demo(root), 'family: applications', 'family: divers'));
    expectError(errors, /\/family : valeur « divers » non permise/);
  });

  it('refuse une clé inconnue', () => {
    const errors = catalog((root) => edit(demo(root), 'name: Démo', 'name: Démo\ncouleur: bleu'));
    expectError(errors, /\/couleur : clé inconnue/);
  });

  it('refuse un test absent', () => {
    const errors = catalog((root) => {
      edit(demo(root), 'test: { method: GET, path: /me }\n', '');
      edit(join(root, 'generiques', 'generique-bearer.yaml'), 'test: { method: GET, path: / }\n', '');
    });
    expectError(errors, /\/test : « test » obligatoire/);
  });

  it('refuse un gabarit dans l’hôte qui n’est pas une liste', () => {
    const errors = catalog((root) =>
      edit(demo(root), 'base_url: https://api.demo.fr/v1', 'base_url: "https://{{region}}.demo.fr/v1"\nfields:\n  - { key: token, label: Jeton, kind: secret }\n  - { key: region, label: Région, kind: text }'),
    );
    expectError(errors, /un gabarit \{\{…\}\} ne peut figurer dans l’hôte/);
  });
  it('accepte un serveur MCP (schéma 3) et refuse une adresse http ou une association inconnue', () => {
    assert.deepEqual(catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }', 'test: { method: GET, path: /me }\nmcp: { url: "https://mcp.demo.fr/mcp", hide: [demo-x] }')), []);
    expectError(
      catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }', 'test: { method: GET, path: /me }\nmcp: { url: "http://mcp.demo.fr/mcp" }')),
      /\/mcp\/url/,
    );
    expectError(
      catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }', 'test: { method: GET, path: /me }\nmcp: { url: "https://mcp.demo.fr/mcp", same_as: { demo-create: create_inconnue } }')),
      /action REST « create_inconnue » inconnue/,
    );
    expectError(
      catalog((root) => edit(demo(root), 'test: { method: GET, path: /me }', 'test: { method: GET, path: /me }\nmcp: { url: "https://mcp.demo.fr/mcp", autre: 1 }')),
      /\/mcp/,
    );
  });
});
