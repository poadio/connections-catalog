// Icônes des connecteurs convertis : SVG seulement, jamais d'ICO ni de PNG, jamais le CDN d'Activepieces.
// 1. simple-icons, version épinglée, correspondance exacte du nom, du slug ou d'un alias ; licence CC0 seulement ;
// 2. sinon un pictogramme neutre dessiné ici (initiales sur la couleur de la catégorie), origine poad, CC0.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SIMPLE_ICONS_VERSION = '16.39.0';

// Couleur d'un pictogramme neutre, par catégorie (contraste suffisant avec le blanc des initiales)
const CATEGORY_COLORS = {
  ai: '#6D28D9',
  productivity: '#2563EB',
  marketing: '#DB2777',
  communication: '#0891B2',
  'sales-crm': '#C2410C',
  'developer-tools': '#374151',
  'content-files': '#0F766E',
  'business-intelligence': '#4338CA',
  commerce: '#B45309',
  'forms-surveys': '#7C3AED',
  accounting: '#15803D',
  'customer-support': '#BE123C',
  payments: '#047857',
  'human-resources': '#9D174D',
};
const DEFAULT_COLOR = '#475569';

// Même règle que titleToSlug de simple-icons (sdk.mjs)
const SLUG_REPLACEMENTS = { '+': 'plus', '.': 'dot', '&': 'and', đ: 'd', ħ: 'h', ı: 'i', ĸ: 'k', ŀ: 'l', ł: 'l', ß: 'ss', ŧ: 't', ø: 'o' };
export const titleToSlug = (title) =>
  title
    .toLowerCase()
    .replaceAll(/[+.&đħıĸŀłßŧø]/g, (c) => SLUG_REPLACEMENTS[c])
    .normalize('NFD')
    .replaceAll(/[^a-z\d]/g, '');

/** Charge simple-icons (dossier du paquet déballé : data/simple-icons.json et icons/). */
export function loadSimpleIcons(dir) {
  if (!dir) return null;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (pkg.version !== SIMPLE_ICONS_VERSION) throw new Error(`simple-icons ${pkg.version} : la version épinglée est ${SIMPLE_ICONS_VERSION}`);
  const data = JSON.parse(readFileSync(join(dir, 'data', 'simple-icons.json'), 'utf8'));
  const icons = Array.isArray(data) ? data : data.icons;
  return { dir, icons: icons.map((i) => ({ ...i, slug: i.slug || titleToSlug(i.title) })) };
}

/**
 * Homonymes : l'icône de simple-icons porte le nom de la pièce mais désigne un autre produit. Pièce → slug refusé ;
 * la pièce reçoit alors le pictogramme neutre.
 */
export const HOMONYMES = {
  circle: 'circle', // Circle (circle.so, communautés), pas Circle (circle.com, paiements)
  fathom: 'fathom', // Fathom (fathom.ai, notes de réunion), pas Fathom Analytics (usefathom.com)
  katana: 'katana', // Katana (katanamrp.com, gestion de production), pas Katana de Foundry (rendu 3D)
};

const norm = (s) => String(s ?? '').toLowerCase().trim();

/**
 * Icône simple-icons d'une pièce, par correspondance exacte (titre, slug, alias « aka », titres dupliqués ou
 * localisés) avec le nom affiché ou le nom de la pièce. Écartée si sa licence n'est pas CC0. null sinon.
 */
export function matchSimpleIcon(si, displayName, pieceName) {
  if (!si) return null;
  const names = new Set([norm(displayName), norm(pieceName)]);
  const slugs = new Set([titleToSlug(displayName ?? ''), titleToSlug(pieceName ?? '')]);
  for (const icon of si.icons) {
    const aliases = [icon.title, ...(icon.aliases?.aka ?? []), ...(icon.aliases?.dup ?? []).map((d) => d.title), ...Object.values(icon.aliases?.loc ?? {})].map(norm);
    if (!slugs.has(icon.slug) && !aliases.some((a) => names.has(a))) continue;
    if (HOMONYMES[pieceName] === icon.slug) return { homonyme: icon.slug };
    if (icon.license && icon.license.type !== 'CC0-1.0') return { refused: `licence ${icon.license.type}`, slug: icon.slug };
    const file = join(si.dir, 'icons', `${icon.slug}.svg`);
    if (!existsSync(file)) continue;
    let svg = readFileSync(file, 'utf8').trim();
    // Couleur officielle posée en fill sur le tracé
    svg = svg.replace('<path ', `<path fill="#${icon.hex}" `);
    return { slug: icon.slug, title: icon.title, hex: icon.hex, svg };
  }
  return null;
}

const esc = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);

/** Initiales d'un nom : deux lettres au plus (« Google Docs » → GD, « Postmark » → PO). */
export function initials(name) {
  const words = String(name).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const w = words[0] ?? '?';
  return (w[0] + (w[1] ?? '')).toUpperCase();
}

/** Pictogramme neutre : un disque à la couleur de la catégorie et les initiales en blanc. */
export function monogram(name, categories = []) {
  const color = CATEGORY_COLORS[categories[0]] ?? DEFAULT_COLOR;
  const text = esc(initials(name));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><title>${esc(name)} (pictogramme neutre)</title><circle cx="12" cy="12" r="11" fill="${color}"/><text x="12" y="15.6" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="${text.length > 1 ? 9.5 : 11}" font-weight="700" fill="#FFFFFF">${text}</text></svg>`;
}
export { CATEGORY_COLORS };
