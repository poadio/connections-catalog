// Validateur minimal du sous-ensemble de JSON Schema (draft 2020-12) utilisé par le catalogue :
// type, required, properties, additionalProperties, enum, pattern, items, minItems, minLength,
// maxLength, oneOf (simple) et $ref local (#/$defs/…). Aucune dépendance.

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(expected, value) {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  return actual === expected;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) throw new Error(`référence non prise en charge : ${ref}`);
  let node = root;
  for (const part of ref.slice(2).split('/')) {
    node = node?.[part];
    if (node === undefined) throw new Error(`référence introuvable : ${ref}`);
  }
  return node;
}

function pointer(path) {
  return path.length === 0 ? '/' : path.map((p) => `/${p}`).join('');
}

const NAMES = {
  string: 'une chaîne',
  number: 'un nombre',
  integer: 'un entier',
  boolean: 'un booléen',
  object: 'un objet',
  array: 'une liste',
  null: 'null',
};

/**
 * Valide `value` contre `schema` ; renvoie une liste d'erreurs { path, message }.
 */
export function validateSchema(schema, value, root = schema, path = []) {
  const errors = [];
  const at = (message) => errors.push({ path: pointer(path), message });

  if (schema.$ref) {
    return validateSchema(resolveRef(root, schema.$ref), value, root, path);
  }

  if (schema.oneOf) {
    const passing = schema.oneOf.filter((s) => validateSchema(s, value, root, path).length === 0);
    if (passing.length !== 1) {
      at(passing.length === 0 ? 'ne correspond à aucune des formes permises' : 'correspond à plusieurs formes à la fois');
    }
    return errors;
  }

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(t, value))) {
      at(`doit être ${types.map((t) => NAMES[t] ?? t).join(' ou ')} (reçu : ${NAMES[typeOf(value)] ?? typeOf(value)})`);
      return errors;
    }
  }

  if (schema.enum && !schema.enum.some((e) => e === value)) {
    at(`valeur « ${String(value)} » non permise (attendu : ${schema.enum.join(', ')})`);
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      at(`trop court (au moins ${schema.minLength} caractère${schema.minLength > 1 ? 's' : ''})`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      at(`trop long (au plus ${schema.maxLength} caractères, reçu ${value.length})`);
    }
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) {
      at(`« ${value} » ne respecte pas le motif ${schema.pattern}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      at(`doit contenir au moins ${schema.minItems} élément${schema.minItems > 1 ? 's' : ''}`);
    }
    if (schema.items) {
      value.forEach((item, i) => errors.push(...validateSchema(schema.items, item, root, [...path, i])));
    }
  }

  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) {
      if (!(key in value)) at(`clé obligatoire absente : « ${key} »`);
    }
    const props = schema.properties ?? {};
    for (const [key, child] of Object.entries(value)) {
      if (key in props) {
        errors.push(...validateSchema(props[key], child, root, [...path, key]));
      } else if (schema.additionalProperties === false) {
        errors.push({ path: pointer([...path, key]), message: `clé inconnue : « ${key} »` });
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        errors.push(...validateSchema(schema.additionalProperties, child, root, [...path, key]));
      }
    }
  }

  return errors;
}
