// Tables d'API : celles des plugins Steampipe du dépôt (engine 0.77.0), et les règles de checkTable (format `tables:`).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from '../scripts/lib/catalog.mjs';
import { checkTable } from '../scripts/lib/tables.mjs';
import { pluralize, tableName } from '../scripts/lib/steampipe.mjs';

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
  it('OVH, GitHub, Jira et Stripe : tables lues par leur plugin Steampipe, avec leur attribution', () => {
    const { errors, entries } = validateCatalog(REPO);
    assert.deepEqual(errors, []);
    const tables = (id) => entries.find((e) => e.type.id === id)?.tables ?? [];
    for (const [id, name, plugin] of [['github', 'issues', 'github_issue'], ['jira', 'issues', 'jira_issue'], ['stripe', 'customers', 'stripe_customer'], ['ovh', 'cloud_projects', 'ovh_cloud_project']]) {
      const t = tables(id).find((x) => x.name === name);
      assert.ok(t, `${id}.${name}`);
      assert.equal(t.plugin, plugin);
      assert.equal(t.list, undefined);
    }
    assert.ok(tables('github').length > 50);
    for (const e of entries) for (const t of e.tables ?? []) {
      assert.equal(t.source.origin, 'steampipe');
      assert.equal(t.source.license, 'Apache-2.0');
      assert.match(t.source.commit, /^[0-9a-f]{40}$/);
      assert.ok(!t.columns.some((c) => ['_ctx', 'sp_connection_name', 'sp_ctx'].includes(c.name)));
    }
    // Traduction relue reprise (fr.yaml)
    assert.match(tables('github').find((t) => t.name === 'issues').description_fr, /Tickets/);
  });
});

describe('noms des tables de plugin', () => {
  it('préfixe retiré, pluriel', () => {
    assert.equal(tableName('github', 'github_issue'), 'issues');
    assert.equal(tableName('ovh', 'ovh_cloud_project'), 'cloud_projects');
    assert.equal(tableName('ovh', 'ovh_bill_detail'), 'bill_detail');
    assert.equal(tableName('github', 'github_my_repository'), 'my_repositories');
    assert.equal(tableName('stripe', 'stripe_invoice'), 'invoices');
    assert.equal(pluralize('search_code'), 'search_code');
    assert.equal(pluralize('branch'), 'branches');
    assert.equal(pluralize('ip_address'), 'ip_addresses');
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
