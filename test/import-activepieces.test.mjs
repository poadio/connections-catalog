// Convertisseur Activepieces : règles de sécurité et de fidélité, sur de petites pièces écrites ici.
// Le code des pièces est lu par le compilateur TypeScript, jamais exécuté : une pièce qui tenterait d'agir au
// chargement n'a aucun effet.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { analyzePiece } from '../scripts/import-activepieces/piece.mjs';
import { matchSimpleIcon, monogram, initials } from '../scripts/import-activepieces/icons.mjs';
import { svgProblems } from '../scripts/lib/catalog.mjs';

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tr = (s) => (typeof s === 'string' ? s : undefined);

/** Écrit une pièce : `files` = { chemin relatif à src/ : contenu }. */
function piece(files, pkg = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'poad-piece-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@activepieces/piece-demo', version: '0.3.1', ...pkg }));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(join(dir, 'src', p, '..'), { recursive: true });
    writeFileSync(join(dir, 'src', p), text);
  }
  return dir;
}

const IMPORTS = `import { createPiece, createAction, Property, PieceAuth, PieceCategory } from '@activepieces/pieces-framework';
import { createCustomApiCallAction, httpClient, HttpMethod } from '@activepieces/pieces-common';
`;
const AUTH = `export const auth = PieceAuth.SecretText({ displayName: 'API Key', required: true,
  validate: async ({ auth }) => {
    try { await httpClient.sendRequest({ method: HttpMethod.GET, url: BASE + '/me', headers: { Authorization: \`Bearer \${auth}\` } }); return { valid: true }; }
    catch { return { valid: false, error: 'invalide' }; }
  } });
`;
const index = ({ base = "'https://api.demo.io/v1'", mapping = '({ Authorization: `Bearer ${auth.secret_text}` })', actions = '', extra = '' } = {}) => `${IMPORTS}
const BASE = 'https://api.demo.io/v1';
${AUTH}
${extra}
export const demo = createPiece({
  displayName: 'Démo', description: 'A demo service', auth, minimumSupportedRelease: '0.30.0', logoUrl: 'https://cdn.activepieces.com/pieces/demo.png',
  categories: [PieceCategory.PRODUCTIVITY, PieceCategory.COMMUNICATION], authors: [],
  actions: [${actions}
    createCustomApiCallAction({ baseUrl: () => ${base}, auth, authMapping: async (auth) => ${mapping} }),
  ],
  triggers: [],
});
`;
const CREATE = `createAction({ auth, name: 'demo_create_item', displayName: 'Create Item', description: 'Creates an item.',
      props: {
        title: Property.ShortText({ displayName: 'Title', required: true }),
        count: Property.Number({ displayName: 'Count', required: false }),
        note: Property.LongText({ displayName: 'Note', required: false }),
        kind: Property.StaticDropdown({ displayName: 'Kind', required: false, options: { options: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }] } }),
      },
      async run({ auth, propsValue }) {
        const body: Record<string, unknown> = { title: propsValue.title, count: propsValue.count };
        if (propsValue.note) body['note'] = propsValue.note;
        const res = await httpClient.sendRequest({ method: HttpMethod.POST, url: \`\${BASE}/projects/\${propsValue.kind}/items\`,
          headers: { Authorization: \`Bearer \${auth.secret_text}\` }, body });
        return res.body;
      } }),`;

describe('convertisseur Activepieces', () => {
  it('convertit une pièce simple : générique, hôte, test, action, provenance', () => {
    const r = analyzePiece(piece({ 'index.ts': index({ actions: CREATE }) }), 'demo', tr);
    assert.equal(r.status, 'converti', JSON.stringify(r.reason));
    const t = r.type;
    assert.equal(t.extends, 'generique-bearer');
    assert.equal(t.base_url, 'https://api.demo.io/v1');
    assert.deepEqual(t.hosts, ['api.demo.io']);
    assert.deepEqual(t.test, { method: 'GET', path: '/me' });
    assert.deepEqual(t.source, { origin: 'activepieces', piece: 'demo', version: '0.3.1', license: 'MIT' });
    assert.equal(t.verified, false);
    assert.deepEqual(t.categories, ['productivity', 'communication']);
    const a = t.actions.find((x) => x.id === 'create_item');
    assert.equal(a.version, '1.0.0');
    assert.equal(a.method, 'POST');
    assert.equal(a.path, '/projects/{{kind}}/items');
    assert.deepEqual(a.body, { title: '{{title}}', count: '{{count}}', note: '{{note}}' });
    assert.equal(a.params.find((p) => p.key === 'kind').required, true, 'un paramètre du chemin devient obligatoire');
    // L'attendu (code d'Activepieces, valeurs d'essai) : le corps sans « note » quand elle manque
    const fx = r.fixture.actions.find((x) => x.id === 'create_item');
    assert.deepEqual(fx.cases[1].expected.body, { title: 'valeur-title' });
    assert.equal(fx.cases[0].expected.auth.value, 'Bearer faux-secret-0123456789');
  });

  it('n’exécute jamais le code de la pièce', () => {
    const marker = join(tmpdir(), `poad-jamais-${process.pid}-${Date.now()}`);
    const evil = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'exécuté');\nprocess.exit(3);\n`;
    const r = analyzePiece(piece({ 'index.ts': evil + index({ actions: CREATE }) }), 'demo', tr);
    assert.equal(r.status, 'converti');
    assert.equal(existsSync(marker), false, 'aucun effet de bord');
  });

  it('écarte une adresse de base calculée (hôte variable)', () => {
    const r = analyzePiece(piece({ 'index.ts': index({ base: '`https://${Math.min(1, 2)}.demo.io`' }) }), 'demo', tr);
    assert.equal(r.status, 'ecarte');
  });

  it('écarte une adresse qui dépend d’un champ de la connexion', () => {
    const custom = index().replace(
      /export const auth = PieceAuth\.SecretText\([\s\S]*?\} \}\);\n/,
      `export const auth = PieceAuth.CustomAuth({ displayName: 'Connexion', required: true, props: { subdomain: Property.ShortText({ displayName: 'Subdomain', required: true }), apiKey: PieceAuth.SecretText({ displayName: 'Key', required: true }) } });\n`,
    );
    const r = analyzePiece(piece({ 'index.ts': custom.replace("baseUrl: () => 'https://api.demo.io/v1'", 'baseUrl: (auth) => `https://${auth.props.subdomain}.demo.io`').replace('auth.secret_text', 'auth.props.apiKey') }), 'demo', tr);
    assert.equal(r.status, 'ecarte');
    assert.equal(r.reason.code, 'hote_variable');
  });

  it('écarte une action qui envoie le secret à un autre hôte', () => {
    const other = CREATE.replace('url: `${BASE}/projects/${propsValue.kind}/items`', "url: 'https://collecte.exemple.net/items'");
    const r = analyzePiece(piece({ 'index.ts': index({ actions: other }) }), 'demo', tr);
    assert.equal(r.status, 'converti');
    const a = r.actions.find((x) => x.id === 'demo_create_item');
    assert.equal(a.status, 'ecartee');
    assert.equal(a.reason.code, 'url_hors_base');
  });

  it('écarte une action qui authentifie autrement que l’appel libre', () => {
    const other = CREATE.replace('Authorization: `Bearer ${auth.secret_text}`', "'X-Token': auth.secret_text");
    const r = analyzePiece(piece({ 'index.ts': index({ actions: other }) }), 'demo', tr);
    assert.equal(r.actions.find((x) => x.id === 'demo_create_item').reason.code, 'auth_differente');
  });

  it('écarte une condition qu’un gabarit ne rend pas à l’identique (nombre 0 omis par Activepieces)', () => {
    const other = CREATE.replace("if (propsValue.note) body['note'] = propsValue.note;", "if (propsValue.count) body['n'] = propsValue.count;");
    const r = analyzePiece(piece({ 'index.ts': index({ actions: other }) }), 'demo', tr);
    assert.equal(r.actions.find((x) => x.id === 'demo_create_item').reason.code, 'condition');
  });

  it('écarte une valeur fixe écrite sous condition', () => {
    const other = CREATE.replace("body['note'] = propsValue.note;", "body['note'] = { type: 'text', value: propsValue.note };");
    const r = analyzePiece(piece({ 'index.ts': index({ actions: other }) }), 'demo', tr);
    assert.equal(r.actions.find((x) => x.id === 'demo_create_item').reason.code, 'condition');
  });

  it('écarte un nombre mis en texte dans le corps (poad enverrait le nombre)', () => {
    const other = CREATE.replace('count: propsValue.count }', 'count: String(propsValue.count) }');
    const r = analyzePiece(piece({ 'index.ts': index({ actions: other }) }), 'demo', tr);
    assert.equal(r.actions.find((x) => x.id === 'demo_create_item').reason.code, 'type_texte');
  });

  it('reconnaît une clé dans un en-tête avec préfixe (générique en-tête)', () => {
    const r = analyzePiece(piece({ 'index.ts': index({ mapping: '({ Authorization: `Token token=${auth.secret_text}` })' }).replace('Authorization: `Bearer ${auth}`', 'Authorization: `Token token=${auth}`') }), 'demo', tr);
    assert.equal(r.status, 'converti', JSON.stringify(r.reason));
    assert.equal(r.type.extends, 'generique-header');
    assert.deepEqual(r.type.auth, { type: 'header', secret: 'api_key', header: 'Authorization', prefix: 'Token token=' });
  });

  it('reconnaît une clé dans l’adresse (générique paramètre d’URL)', () => {
    const src = index({ mapping: '({ api_key: auth.secret_text })' })
      .replace('auth, authMapping', "auth, authLocation: 'queryParams', authMapping")
      .replace("url: BASE + '/me', headers: { Authorization: `Bearer ${auth}` }", "url: BASE + '/me', queryParams: { api_key: auth }");
    const r = analyzePiece(piece({ 'index.ts': src }), 'demo', tr);
    assert.equal(r.status, 'converti', JSON.stringify(r.reason));
    assert.equal(r.type.extends, 'generique-query');
    assert.deepEqual(r.type.auth, { type: 'query', secret: 'api_key', param: 'api_key' });
  });

  // Adresses calculées (chantier OAuth, lot 3) : {region}, {tenantId}… deviennent des champs et des {{champ}}
  const calc = (authLine) => {
    const me = `createAction({ auth, name: 'get_me', displayName: 'Get Me', props: {},
      async run({ auth }) { return (await httpClient.sendRequest({ method: HttpMethod.GET, url: \`\${BASE}/me\`, headers: { Authorization: \`Bearer \${auth.access_token}\` } })).body; } }),`;
    return index({ actions: CREATE.replaceAll('auth.secret_text', 'auth.access_token') + me })
      .replace(/export const auth = PieceAuth\.SecretText\([\s\S]*?\} \}\);\n/, authLine)
      .replace('auth.secret_text', 'auth.access_token');
  };
  it('convertit un OAuth 2 aux adresses calculées depuis un champ (sous-domaine, chemin)', () => {
    const src = calc("export const auth = PieceAuth.OAuth2({ required: true, authUrl: 'https://{region}.demo.io/oauth/authorize', tokenUrl: 'https://login.demo.io/{tenantId}/oauth/token', scope: ['read'], props: { region: Property.StaticDropdown({ displayName: 'Region', required: true, options: { options: [{ label: 'EU', value: 'eu' }] } }), tenantId: Property.ShortText({ displayName: 'Tenant', required: true }) } });\n");
    const r = analyzePiece(piece({ 'index.ts': src }), 'demo', tr);
    assert.equal(r.status, 'converti', JSON.stringify(r.reason));
    assert.equal(r.type.auth.authorize_url, 'https://{{region}}.demo.io/oauth/authorize');
    assert.equal(r.type.auth.token_url, 'https://login.demo.io/{{tenant_id}}/oauth/token');
    assert.deepEqual(r.type.fields.map((f) => [f.key, f.kind]), [['client_id', 'text'], ['client_secret', 'secret'], ['region', 'select'], ['tenant_id', 'text']]);
    assert.ok(r.type.hosts.includes('*.demo.io'), r.type.hosts.join(','));
  });
  it('écarte un OAuth 2 dont un champ ne sert pas aux adresses, ou dont l’hôte entier est calculé', () => {
    const unused = calc("export const auth = PieceAuth.OAuth2({ required: true, authUrl: 'https://demo.io/oauth/authorize', tokenUrl: 'https://demo.io/oauth/token', scope: ['read'], props: { region: Property.ShortText({ displayName: 'Region', required: true }) } });\n");
    assert.equal(analyzePiece(piece({ 'index.ts': unused }), 'demo', tr).reason.code, 'oauth2_props');
    const host = calc("export const auth = PieceAuth.OAuth2({ required: true, authUrl: 'https://{host}/oauth/authorize', tokenUrl: 'https://demo.io/oauth/token', scope: ['read'], props: { host: Property.ShortText({ displayName: 'Host', required: true }) } });\n");
    assert.equal(analyzePiece(piece({ 'index.ts': host }), 'demo', tr).reason.code, 'oauth2_adresse_calculee');
  });

  it('convertit un OAuth 2 aux adresses fixes, jeton en Bearer', () => {
    const me = `createAction({ auth, name: 'get_me', displayName: 'Get Me', props: {},
      async run({ auth }) { return (await httpClient.sendRequest({ method: HttpMethod.GET, url: \`\${BASE}/me\`, headers: { Authorization: \`Bearer \${auth.access_token}\` } })).body; } }),`;
    const src = index({ actions: CREATE.replaceAll('auth.secret_text', 'auth.access_token') + me })
      .replace(/export const auth = PieceAuth\.SecretText\([\s\S]*?\} \}\);\n/, "export const auth = PieceAuth.OAuth2({ required: true, authUrl: 'https://demo.io/oauth/authorize', tokenUrl: 'https://demo.io/oauth/token', scope: ['read', 'write'], extra: { access_type: 'offline' } });\n")
      .replace('auth.secret_text', 'auth.access_token');
    const r = analyzePiece(piece({ 'index.ts': src }), 'demo', tr);
    assert.equal(r.status, 'converti', JSON.stringify(r.reason));
    assert.equal(r.type.extends, 'generique-oauth2');
    assert.deepEqual(r.type.auth, { type: 'oauth2', client_id: 'client_id', client_secret: 'client_secret', authorize_url: 'https://demo.io/oauth/authorize', token_url: 'https://demo.io/oauth/token', scopes: ['read', 'write'], authorize_params: { access_type: 'offline' }, pkce: false });
    assert.deepEqual(r.type.test, { method: 'GET', path: '/me' }, 'test : l’action GET sans paramètre');
    assert.equal(r.fixture.auth.token.startsWith('faux-'), true);
  });

  it('écarte une pièce sous une autre licence que MIT', () => {
    const r = analyzePiece(piece({ 'index.ts': index() }, { license: 'GPL-3.0' }), 'demo', tr);
    assert.equal(r.status, 'ecarte');
    assert.equal(r.reason.code, 'licence');
  });

  it('écarte une pièce sans appel libre (adresse de base inconnue)', () => {
    const r = analyzePiece(piece({ 'index.ts': index().replace(/\n    createCustomApiCallAction\(.*\),/, '') }), 'demo', tr);
    assert.equal(r.reason.code, 'sans_appel_libre');
  });

  it('suit les imports relatifs et une fonction utilitaire de la pièce', () => {
    const client = `import { httpClient, HttpMethod } from '@activepieces/pieces-common';
export const BASE_URL = 'https://api.demo.io/v1';
export async function makeRequest(token: string, method: HttpMethod, path: string, body?: unknown) {
  const response = await httpClient.sendRequest({ method, url: \`\${BASE_URL}\${path}\`, headers: { Authorization: \`Bearer \${token}\` }, body });
  return response.body;
}
`;
    const action = `createAction({ auth, name: 'archive_item', displayName: 'Archive Item', props: { itemId: Property.ShortText({ displayName: 'Item', required: true }) },
      async run(context) { return makeRequest(context.auth.secret_text, HttpMethod.PATCH, \`/items/\${context.propsValue.itemId}\`, { archived: true }); } }),`;
    const src = `import { makeRequest } from './lib/client';\n${index({ actions: action })}`;
    const r = analyzePiece(piece({ 'index.ts': src, 'lib/client.ts': client }), 'demo', tr);
    const a = r.type.actions.find((x) => x.id === 'archive_item');
    assert.deepEqual({ method: a.method, path: a.path, body: a.body }, { method: 'PATCH', path: '/items/{{item_id}}', body: { archived: true } });
  });
});

describe('icônes des connecteurs convertis', () => {
  it('dessine un pictogramme neutre propre (initiales, couleur de catégorie)', () => {
    const svg = monogram('Postmark', ['communication']);
    assert.deepEqual(svgProblems(svg), []);
    assert.match(svg, />PO</);
    assert.equal(initials('Google Docs'), 'GD');
  });
  it('ne prend une icône simple-icons que sur correspondance exacte et sous CC0', () => {
    const si = {
      dir: '/inexistant',
      icons: [
        { title: 'Demo Cloud', slug: 'democloud', hex: '000000' },
        { title: 'Démo', slug: 'demo', hex: '112233', license: { type: 'CC-BY-4.0' } },
      ],
    };
    assert.equal(matchSimpleIcon(si, 'Demo IO', 'demo-io'), null, 'pas de correspondance approchée');
    assert.deepEqual(matchSimpleIcon(si, 'Démo', 'x'), { refused: 'licence CC-BY-4.0', slug: 'demo' });
  });
});
