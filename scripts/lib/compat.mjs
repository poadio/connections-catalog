// Compatibilité des actions entre deux versions du catalogue (modèle n8n).
// Une étape de flow garde la majeure de son action (`action_version`) ; tant que la majeure ne change pas, la nouvelle
// version doit accepter les mêmes paramètres. Sont refusés sans montée de majeure : un paramètre retiré, un type de
// paramètre changé, un paramètre obligatoire ajouté (ou devenu obligatoire) sans défaut, une majeure retirée.

import { actionMajor, actionVersion, compareVersions } from './catalog.mjs';

const declared = (type) => (Array.isArray(type?.actions) ? type.actions : []);
const required = (p) => p?.required === true && p.default === undefined && p.default_from === undefined;

/**
 * Compare les types publiés (`before`) aux types actuels (`after`), deux Map id → { type, file }.
 * Renvoie la liste des incompatibilités : { file, path, message }.
 */
export function compareCatalogs(before, after) {
  const problems = [];
  for (const [id, old] of before) {
    const cur = after.get(id);
    const oldActions = declared(old.type);
    if (!cur) {
      if (oldActions.length) {
        problems.push({ file: old.file, path: '/', message: `type « ${id} » retiré : ses actions publiées (${oldActions.map((a) => `${a.id}@${actionMajor(a)}`).join(', ')}) disparaîtraient des flows qui s’en servent` });
      }
      continue;
    }
    const file = cur.file;
    const byKey = new Map(declared(cur.type).map((a, i) => [`${a?.id}@${actionMajor(a)}`, { a, i }]));
    for (const oa of oldActions) {
      const key = `${oa.id}@${actionMajor(oa)}`;
      const found = byKey.get(key);
      if (!found) {
        problems.push({ file, path: '/actions', message: `action « ${oa.id} », majeure ${actionMajor(oa)} retirée : une majeure publiée reste au catalogue (ajouter la nouvelle à côté, « version: ${actionMajor(oa) + 1}.0.0 »)` });
        continue;
      }
      const { a, i } = found;
      const at = `/actions/${i}`;
      if (compareVersions(actionVersion(a), actionVersion(oa)) < 0) {
        problems.push({ file, path: `${at}/version`, message: `version « ${actionVersion(a)} » antérieure à la version publiée « ${actionVersion(oa)} »` });
      }
      const bump = `monter la majeure (nouvelle action « ${oa.id} » en « version: ${actionMajor(oa) + 1}.0.0 », l’ancienne gardée)`;
      const newParams = new Map((a.params ?? []).map((p, j) => [p.key, { p, j }]));
      const oldParams = new Map((oa.params ?? []).map((p) => [p.key, p]));
      for (const [key, op] of oldParams) {
        const np = newParams.get(key);
        if (!np) {
          problems.push({ file, path: `${at}/params`, message: `action « ${oa.id} » : paramètre « ${key} » retiré sans ${bump}` });
          continue;
        }
        if (np.p.type !== op.type || (np.p.items ?? null) !== (op.items ?? null)) {
          problems.push({ file, path: `${at}/params/${np.j}/type`, message: `action « ${oa.id} » : type du paramètre « ${key} » changé (${op.type}${op.items ? `/${op.items}` : ''} → ${np.p.type}${np.p.items ? `/${np.p.items}` : ''}) sans ${bump}` });
        }
        if (required(np.p) && !required(op)) {
          problems.push({ file, path: `${at}/params/${np.j}/required`, message: `action « ${oa.id} » : paramètre « ${key} » devenu obligatoire sans défaut, sans ${bump}` });
        }
      }
      for (const [key, { p, j }] of newParams) {
        if (!oldParams.has(key) && required(p)) {
          problems.push({ file, path: `${at}/params/${j}`, message: `action « ${oa.id} » : paramètre obligatoire « ${key} » ajouté sans défaut, sans ${bump}` });
        }
      }
    }
  }
  return problems;
}
