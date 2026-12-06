// Connecteurs convertis depuis Activepieces : chaque action convertie, rendue comme poad la rend, puis envoyée par
// une émulation de la sortie (qui pose l'authentification du type) à un faux serveur HTTP local, doit produire la
// requête qu'enverrait le code d'Activepieces (méthode, chemin, paramètres d'URL, authentification, en-têtes, corps).
// L'attendu est calculé par le convertisseur, qui lit ce code sans l'exécuter (test/fixtures/activepieces/<id>.json).
// Aucune vraie clé : valeurs factices seulement.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { actionMajor, loadCatalog, modeTypes, resolveType } from '../scripts/lib/catalog.mjs';
import { coerceParams, egressSend, renderAction } from './lib/render.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(REPO, 'test', 'fixtures', 'activepieces');
const fixtures = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')))
  : [];

const { entries } = loadCatalog(REPO);
const byIdBase = new Map(entries.map((e) => [e.type.id, e]));
/** Type résolu d'une fixture : le connecteur du catalogue, ou la version comparée (compare/<id>.yaml). */
function typeOf(fx) {
  if (fx.file.startsWith('connecteurs/')) {
    // Type à plusieurs modes (schéma 4) : la pièce convertie est le mode dont les champs sont ceux de la fixture
    // (GitLab : la pièce est le mode OAuth)
    const raw = byIdBase.get(fx.id)?.type;
    for (const m of raw?.auth_modes ? modeTypes(raw) : []) {
      const keys = (m.fields ?? []).map((f) => f.key);
      if (keys.length && Object.keys(fx.fields).every((k) => keys.includes(k))) return resolveType(m.id, new Map([...byIdBase, [m.id, { type: m }]]));
    }
    return resolveType(fx.id, byIdBase);
  }
  const byId = new Map(byIdBase);
  byId.set(fx.id, { type: parseYaml(readFileSync(join(REPO, fx.file), 'utf8')) });
  return resolveType(fx.id, byId);
}

let server;
let target;
const received = [];
before(async () => {
  server = createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      const u = new URL(req.url, 'http://local');
      received.push({ method: req.method, path: decodeURIComponent(u.pathname), query: [...u.searchParams.entries()], headers: req.headers, body: data ? JSON.parse(data) : undefined });
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  target = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

async function send(t, fx, req) {
  received.length = 0;
  const res = await egressSend(t, req, { fields: fx.fields, token: fx.auth?.token, target });
  assert.equal(res.status, 200);
  assert.equal(received.length, 1, 'une requête reçue par le faux serveur');
  return received[0];
}

function compare(got, expected, t, fx) {
  const host = new URL(t.base_url).hostname;
  assert.equal(got.headers['x-hote-prevu'], host);
  assert.equal(got.method, expected.method, 'méthode');
  assert.equal(got.path, expected.path, 'chemin');
  let query = got.query;
  if (expected.auth.query) {
    const [k, v] = expected.auth.query;
    assert.ok(query.some(([a, b]) => a === k && b === v), `clé d’authentification ${k} dans l’adresse`);
    query = query.filter(([a, b]) => !(a === k && b === v));
  } else {
    assert.equal(got.headers[expected.auth.header], expected.auth.value, `en-tête d’authentification ${expected.auth.header}`);
  }
  const sort = (q) => [...q].sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  assert.deepEqual(sort(query), sort(expected.query), 'paramètres d’URL');
  for (const [k, v] of Object.entries(expected.headers ?? {})) assert.equal(got.headers[k], v, `en-tête ${k}`);
  assert.deepEqual(got.body, expected.body, 'corps');
  void fx;
}

describe('connecteurs convertis depuis Activepieces : faux serveur', () => {
  it('a des fixtures (au moins un paquet écrit)', () => assert.ok(fixtures.length > 0));

  for (const fx of fixtures) {
    describe(`${fx.id} (pièce ${fx.piece} ${fx.version})`, () => {
      it('type résolu sûr : hôte fixe déclaré, valeurs factices seulement', () => {
        const t = typeOf(fx);
        assert.ok(t, 'type résolu');
        assert.equal(t.base_url_editable, false);
        const host = new URL(t.base_url).hostname;
        assert.deepEqual(t.hosts, [host], 'hosts = l’hôte de l’adresse de base, et lui seul');
        assert.ok(!t.base_url.includes('{{'), 'adresse de base fixe');
        for (const [k, v] of Object.entries(fx.fields)) assert.match(String(v), /^faux-/, `valeur factice pour ${k}`);
        if (fx.auth?.token) assert.match(fx.auth.token, /^faux-/);
      });

      if (fx.test) {
        it('appel de test (« Tester »)', async () => {
          const t = typeOf(fx);
          const [path, qs] = t.test.path.split('?');
          const got = await send(t, fx, { method: t.test.method, path, query: [...new URLSearchParams(qs ?? '').entries()], headers: {}, ...(t.test.body ? { body: t.test.body } : {}) });
          compare(got, fx.test, t, fx);
        });
      }

      for (const a of fx.actions) {
        a.cases.forEach((c, i) => {
          it(`action ${a.id}${a.cases.length > 1 ? (i === 0 ? ' (tous les paramètres)' : ' (obligatoires seulement)') : ''}`, async () => {
            const t = typeOf(fx);
            const action = t.actions.find((x) => x.id === a.id && actionMajor(x) === 1);
            assert.ok(action, `action ${a.id} présente`);
            const req = renderAction(action, coerceParams(action, c.params));
            const got = await send(t, fx, req);
            compare(got, c.expected, t, fx);
          });
        });
      }
    });
  }
});
