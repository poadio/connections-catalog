// Tables d'API (connecteurs/<id>/tables/*.yaml) : celles du dépôt, et les règles de checkTable.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../scripts/lib/catalog.mjs';
import { checkTable } from '../scripts/lib/tables.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const TYPE = { id: 'x', hosts: ['api.x.fr'], provides: ['http'] };
const base = () => ({
  name: 't',
  version: '1.0.0',
  description: 'd',
  key_columns: [{ name: 'repo', required: true }, { name: 'id' }],
  list: { path: '/r/{repo}/items' },
  get: { key_columns: ['repo', 'id'], path: '/r/{repo}/items/{id}' },
  columns: [{ name: 'repo', type: 'text', from: '@repo' }, { name: 'id', type: 'text' }],
});
const problems = (t, type = TYPE) => {
  const out = [];
  checkTable(t, 't', type, (path, message) => out.push(`${path} ${message}`));
  return out;
};

describe('tables du dépôt', () => {
  it('OVH, GitHub, Jira et Stripe se chargent, avec leur attribution', () => {
    const { errors, entries } = validateCatalog(REPO);
    assert.deepEqual(errors, []);
    const tables = (id) => entries.find((e) => e.type.id === id)?.tables ?? [];
    assert.equal(tables('ovh').length, 23); // iam_resource (API v2) reste à écrire
    for (const [id, names] of [['github', ['issues', 'pull_requests', 'repositories']], ['jira', ['issues', 'projects']], ['stripe', ['charges', 'customers', 'invoices']]]) {
      assert.deepEqual(tables(id).map((t) => t.name).sort(), names);
    }
    for (const e of entries) for (const t of e.tables ?? []) {
      assert.match(t.source.origin, /^steampipe-plugin-/);
      assert.equal(t.source.license, 'Apache-2.0');
      assert.match(t.source.commit, /^[0-9a-f]{40}$/);
    }
    // Aucune colonne de lien signé ni de mot de passe
    const bill = tables('ovh').find((t) => t.name === 'bill');
    assert.ok(!bill.columns.some((c) => ['password', 'url', 'pdf_url'].includes(c.name)));
  });
});

describe('checkTable', () => {
  it('une table correcte passe', () => assert.deepEqual(problems(base()), []));
  it('chemin hors de la connexion refusé', () => {
    const t = base();
    t.list.path = '/r/{repo}/../../admin';
    assert.match(problems(t).join(), /sans « \.\. »/);
  });
  it('clé du chemin : obligatoire', () => {
    const t = base();
    t.key_columns[0].required = false;
    assert.match(problems(t).join(), /doit être obligatoire/);
  });
  it('« @x » doit nommer une colonne clé, « __key » réservé', () => {
    const t = base();
    t.columns.push({ name: 'a', type: 'text', from: '@inconnue' }, { name: 'b', type: 'text', from: '__key.repo' });
    const p = problems(t).join();
    assert.match(p, /@inconnue n'est pas une colonne clé/);
    assert.match(p, /« __key » est réservé/);
  });
  it('type sans hôtes : pas de table', () => assert.match(problems(base(), { id: 'y', hosts: [], provides: ['http'] }).join(), /ne déclare pas d'hôtes/));
  it('get : clé du chemin hors get.key_columns', () => {
    const t = base();
    t.get.key_columns = ['id'];
    assert.match(problems(t).join(), /\{repo\} n'est pas dans get.key_columns/);
  });
  it('borne des appels plafonnée', () => {
    const t = { ...base(), limits: { max_calls: 5000 } };
    assert.match(problems(t).join(), /de 1 à 2000/);
  });
});
