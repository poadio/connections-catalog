// Lecture du code TypeScript d'une pièce Activepieces, sans jamais l'exécuter.
//
// Le code est analysé par le compilateur TypeScript (ts.createSourceFile) puis parcouru par un petit interprète
// d'un sous-ensemble de JavaScript : constantes, objets, gabarits de texte, appels de fonctions de la pièce,
// conditions simples. Deux modes :
//   - « sym » : les paramètres de l'action (propsValue.x) et l'authentification restent des symboles ; on obtient la
//     requête sous forme de gabarit, d'où sort l'action du catalogue ;
//   - « concret » : les paramètres ont des valeurs d'essai et l'authentification des valeurs factices ; on obtient la
//     requête qu'enverrait Activepieces, attendue par le test du faux serveur.
// Tout ce qui sort de ce sous-ensemble lève Unsupported (code + détail) : la pièce ou l'action est alors écartée,
// jamais devinée. Aucun import de paquet npm n'est suivi, aucun code n'est chargé par Node.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const K = ts.SyntaxKind;

export class Unsupported extends Error {
  constructor(code, detail = '') {
    super(`${code}${detail ? ` : ${detail}` : ''}`);
    this.code = code;
    this.detail = detail;
  }
}
class ReturnSignal {
  constructor(value) {
    this.value = value;
  }
}
class BreakSignal {}
class ContinueSignal {}
export class ThrowSignal {
  constructor(value) {
    this.value = value;
  }
}

// --- Valeurs symboliques -----------------------------------------------------------------------------------------

/** Un paramètre de l'action : propsValue.<name>. `fallback` : valeur de `?? x` ; `encoded` : encodeURIComponent. */
export class Param {
  constructor(name, opts = {}) {
    this.name = name;
    this.fallback = opts.fallback;
    this.encoded = opts.encoded ?? false;
    this.stringified = opts.stringified ?? false; // passé par String(), toString() ou un gabarit `${…}`
    this.numeric = opts.numeric ?? false; // passé par Number()
  }
  with(opts) {
    return new Param(this.name, { fallback: this.fallback, encoded: this.encoded, stringified: this.stringified, numeric: this.numeric, ...opts });
  }
}
/** Une valeur de l'authentification : secret (SecretText), token (OAuth2), username/password (Basic), champ (Custom). */
export class AuthRef {
  constructor(name) {
    this.name = name;
  }
}
/** Une concaténation de textes et de symboles (gabarit `${…}`, « + »). */
export class Tpl {
  constructor(parts) {
    this.parts = parts;
  }
}
/** Buffer.from(x) puis .toString('base64'). */
export class BufferOf {
  constructor(of) {
    this.of = of;
  }
}
export class Base64 {
  constructor(of) {
    this.of = of;
  }
}
/** JSON.stringify(objet symbolique) : un corps JSON. */
export class JsonOf {
  constructor(of) {
    this.of = of;
  }
}
/** Réponse d'une requête, et la valeur à un chemin de son corps. */
export class Resp {
  constructor(index) {
    this.index = index;
  }
}
export class RespBody {
  constructor(index, path) {
    this.index = index;
    this.path = path;
  }
}
/** Un élément d'une liste de la réponse (fonction passée à .map) et la liste transformée. */
export class Item {
  constructor(path) {
    this.path = path;
  }
}
export class Mapped {
  constructor(list, value) {
    this.list = list;
    this.value = value;
  }
}
/** Une valeur opaque (sans effet sur la requête : contexte du serveur, journal…). */
export class Opaque {
  constructor(what) {
    this.what = what;
  }
}
/** Une condition sur un paramètre : truthy, falsy, notnil, nil. */
export class Cond {
  constructor(kind, param) {
    this.kind = kind;
    this.param = param;
  }
}
/** Une condition sur la réponse d'une requête (après la requête : sans effet sur elle). */
export class RespCond {
  constructor(neg = false) {
    this.neg = neg;
  }
}
/** Une fonction du code de la pièce, avec sa portée. */
export class Fn {
  constructor(node, scope, mod) {
    this.node = node;
    this.scope = scope;
    this.mod = mod;
  }
}
/** Un nom importé d'un paquet externe (@activepieces/…). */
export class Ext {
  constructor(name) {
    this.name = name;
  }
}
/** Une fonction intégrée de l'interprète. */
class Native {
  constructor(name, call) {
    this.name = name;
    this.call = call;
  }
}
/** L'objet d'authentification d'une variante (SecretText, CustomAuth, BasicAuth, OAuth2) ; `props` : sa vue props. */
export class AuthObj {
  constructor(variant, view = 'root') {
    this.variant = variant;
    this.view = view;
  }
}
/** Une erreur créée par `new Error(...)`. */
class ErrorObj {
  constructor(message) {
    this.message = message;
  }
}

const isSym = (v) =>
  v instanceof Param || v instanceof AuthRef || v instanceof Tpl || v instanceof Base64 || v instanceof BufferOf || v instanceof JsonOf || v instanceof AuthObj || v instanceof Resp || v instanceof RespBody || v instanceof Item || v instanceof Mapped || v instanceof Opaque || v instanceof Cond;
const isPlainObj = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
/** Valeur concrète vue comme texte dans un objet factice d'authentification (ancien code : `${auth}`). */
export const AS_TEXT = Symbol('texte');

// Énumérations connues des paquets @activepieces : leur membre vaut son nom
const ENUMS = new Set(['PieceCategory', 'HttpMethod', 'AuthenticationType', 'AppConnectionType', 'OAuth2AuthorizationMethod', 'OAuth2GrantType', 'TriggerStrategy', 'PropertyType', 'MarkdownVariant', 'StoreScope', 'TriggerTestStrategy', 'WebhookHandshakeStrategy', 'ExecutionType', 'HttpStatusCode']);
const FACTORIES = new Set(['createPiece', 'createAction', 'createTrigger', 'createCustomApiCallAction']);

// --- Modules ----------------------------------------------------------------------------------------------------

class Module {
  constructor(file, text) {
    this.file = file;
    this.sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    this.decls = new Map(); // nom → nœud de déclaration
    this.imports = new Map(); // nom local → { spec, name }
    this.exports = new Map(); // nom exporté → nom local
    this.reexports = []; // { spec, names: Map|null }
    this.values = new Map(); // nom local → valeur (cache)
    this.evaluating = new Set();
    for (const st of this.sf.statements) this.index(st);
  }
  index(st) {
    const exported = st.modifiers?.some((m) => m.kind === K.ExportKeyword);
    const isDefault = st.modifiers?.some((m) => m.kind === K.DefaultKeyword);
    if (ts.isImportDeclaration(st)) {
      const spec = st.moduleSpecifier.text;
      const c = st.importClause;
      if (!c || c.isTypeOnly) return;
      if (c.name) this.imports.set(c.name.text, { spec, name: 'default' });
      const nb = c.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) this.imports.set(nb.name.text, { spec, name: '*' });
      if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) if (!e.isTypeOnly) this.imports.set(e.name.text, { spec, name: (e.propertyName ?? e.name).text });
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) {
          this.decls.set(d.name.text, d);
          if (exported) this.exports.set(d.name.text, d.name.text);
        } else {
          for (const n of bindingNames(d.name)) {
            this.decls.set(n, d);
            if (exported) this.exports.set(n, n);
          }
        }
      }
    } else if (ts.isFunctionDeclaration(st) || ts.isEnumDeclaration(st) || ts.isClassDeclaration(st)) {
      if (!st.name) {
        if (isDefault) this.decls.set('default', st);
        if (isDefault) this.exports.set('default', 'default');
        return;
      }
      this.decls.set(st.name.text, st);
      if (exported) this.exports.set(isDefault ? 'default' : st.name.text, st.name.text);
    } else if (ts.isExportDeclaration(st)) {
      if (st.isTypeOnly) return;
      if (st.moduleSpecifier) {
        const names = st.exportClause && ts.isNamedExports(st.exportClause) ? new Map(st.exportClause.elements.map((e) => [e.name.text, (e.propertyName ?? e.name).text])) : null;
        this.reexports.push({ spec: st.moduleSpecifier.text, names });
      } else if (st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const e of st.exportClause.elements) this.exports.set(e.name.text, (e.propertyName ?? e.name).text);
      }
    } else if (ts.isExportAssignment(st)) {
      this.decls.set('default', st);
      this.exports.set('default', 'default');
    }
  }
}

function bindingNames(pattern) {
  const out = [];
  for (const el of pattern.elements) {
    if (ts.isOmittedExpression(el)) continue;
    if (ts.isIdentifier(el.name)) out.push(el.name.text);
    else out.push(...bindingNames(el.name));
  }
  return out;
}

// --- Portées ----------------------------------------------------------------------------------------------------

class Scope {
  constructor(parent, mod) {
    this.parent = parent;
    this.mod = mod ?? parent?.mod;
    this.vars = new Map();
  }
  lookup(name) {
    for (let s = this; s; s = s.parent) if (s.vars.has(name)) return { scope: s };
    return null;
  }
}

// --- Interprète -------------------------------------------------------------------------------------------------

export class Interpreter {
  /** `root` : dossier de la pièce (src/ dedans) ; aucun fichier hors de `root` n'est lu. */
  constructor(root) {
    this.root = resolve(root);
    this.modules = new Map();
    this.mode = 'sym';
    this.requests = [];
    this.guards = [];
    this.lenient = false; // listes dynamiques et appel de test : les gardes « paramètre absent » sont supposées fausses
    this.depth = 0;
    this.steps = 0;
  }

  // Modules ---------------------------------------------------------------------------------------------------
  load(file) {
    const abs = resolve(file);
    if (this.modules.has(abs)) return this.modules.get(abs);
    if (relative(this.root, abs).startsWith('..')) throw new Unsupported('import_hors_piece', relative(this.root, abs));
    const mod = new Module(abs, readFileSync(abs, 'utf8'));
    this.modules.set(abs, mod);
    return mod;
  }
  resolveSpec(spec, fromFile) {
    if (!spec.startsWith('.')) return null;
    const base = resolve(dirname(fromFile), spec);
    for (const cand of [`${base}.ts`, join(base, 'index.ts'), base]) {
      if (existsSync(cand) && statSync(cand).isFile() && cand.endsWith('.ts')) return cand;
    }
    if (existsSync(`${base}.json`)) return `${base}.json`;
    throw new Unsupported('import_introuvable', spec);
  }
  /** Valeur exportée `name` du module `mod`. */
  exportOf(mod, name, seen = new Set()) {
    if (seen.has(mod.file)) throw new Unsupported('export_introuvable', name);
    seen.add(mod.file);
    if (mod.exports.has(name)) return this.moduleValue(mod, mod.exports.get(name));
    for (const r of mod.reexports) {
      if (r.names && !r.names.has(name)) continue;
      const target = this.resolveSpec(r.spec, mod.file);
      if (!target) return new Ext(r.names ? r.names.get(name) : name);
      const m = this.load(target);
      const inner = r.names ? r.names.get(name) : name;
      if (!r.names) {
        try {
          return this.exportOf(m, inner, seen);
        } catch (e) {
          if (e instanceof Unsupported && e.code === 'export_introuvable') continue;
          throw e;
        }
      }
      return this.exportOf(m, inner, seen);
    }
    throw new Unsupported('export_introuvable', `${name} (${relative(this.root, mod.file)})`);
  }
  /** Valeur d'un nom de premier niveau d'un module (déclaration ou import). */
  moduleValue(mod, name) {
    if (mod.values.has(name)) return mod.values.get(name);
    if (mod.imports.has(name)) {
      const { spec, name: imported } = mod.imports.get(name);
      const target = this.resolveSpec(spec, mod.file);
      let v;
      if (!target) v = spec.startsWith('@activepieces/') ? new Ext(imported === '*' ? spec : imported) : new Ext(`npm:${spec}:${imported}`);
      else if (target.endsWith('.json')) v = JSON.parse(readFileSync(target, 'utf8'));
      else if (imported === '*') v = this.namespaceOf(this.load(target));
      else v = this.exportOf(this.load(target), imported);
      mod.values.set(name, v);
      return v;
    }
    const decl = mod.decls.get(name);
    if (!decl) return undefined;
    if (mod.evaluating.has(name)) throw new Unsupported('reference_circulaire', name);
    mod.evaluating.add(name);
    try {
      const scope = this.moduleScope(mod);
      let v;
      if (ts.isFunctionDeclaration(decl)) v = new Fn(decl, scope, mod);
      else if (ts.isEnumDeclaration(decl)) v = this.evalEnum(decl, scope);
      else if (ts.isClassDeclaration(decl)) throw new Unsupported('classe', name);
      else if (ts.isExportAssignment(decl)) v = this.eval(decl.expression, scope);
      else if (ts.isVariableDeclaration(decl)) {
        if (!decl.initializer) v = undefined;
        else if (ts.isIdentifier(decl.name)) v = this.eval(decl.initializer, scope);
        else {
          const tmp = new Scope(scope);
          this.bindPattern(decl.name, this.eval(decl.initializer, scope), tmp);
          v = tmp.vars.get(name);
        }
      }
      mod.values.set(name, v);
      return v;
    } finally {
      mod.evaluating.delete(name);
    }
  }
  namespaceOf(mod) {
    const ns = {};
    for (const name of mod.exports.keys()) Object.defineProperty(ns, name, { enumerable: true, get: () => this.exportOf(mod, name) });
    return ns;
  }
  moduleScope(mod) {
    if (!mod.scope) {
      mod.scope = new Scope(null, mod);
      mod.scope.isModule = true;
    }
    return mod.scope;
  }
  evalEnum(decl, scope) {
    const out = {};
    let next = 0;
    for (const m of decl.members) {
      const key = m.name.text ?? m.name.getText();
      if (m.initializer) {
        const v = this.eval(m.initializer, scope);
        out[key] = v;
        if (typeof v === 'number') next = v + 1;
      } else out[key] = next++;
    }
    return out;
  }

  // Noms ------------------------------------------------------------------------------------------------------
  lookup(name, scope) {
    for (let s = scope; s; s = s.parent) {
      if (s.vars.has(name)) return s.vars.get(name);
      if (s.isModule) {
        if (s.mod.decls.has(name) || s.mod.imports.has(name)) return this.moduleValue(s.mod, name);
      }
    }
    if (name === 'undefined') return undefined;
    if (name === 'NaN') return NaN;
    const g = GLOBALS[name];
    if (g) return g;
    throw new Unsupported('nom_inconnu', name);
  }
  assignName(name, value, scope) {
    for (let s = scope; s; s = s.parent) {
      if (s.vars.has(name)) {
        if (this.guards.length && this.mode === 'sym') {
          const cur = s.vars.get(name);
          if (cur !== undefined) throw new Unsupported('affectation_conditionnelle', name);
          this.checkGuarded(value, name);
        }
        s.vars.set(name, value);
        return;
      }
      if (s.isModule) throw new Unsupported('affectation_module', name);
    }
    throw new Unsupported('nom_inconnu', name);
  }

  // Expressions -----------------------------------------------------------------------------------------------
  tick(node) {
    if (++this.steps > 200000) throw new Unsupported('trop_long', 'trop d’étapes');
    this.last = node;
    return node;
  }
  /** Où en était la lecture : fichier:ligne du dernier nœud lu (pour le rapport). */
  where() {
    const n = this.last;
    if (!n) return '';
    const sf = n.getSourceFile();
    const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
    return `${relative(this.root, sf.fileName)}:${line + 1}`;
  }
  eval(node, scope) {
    this.tick(node);
    switch (node.kind) {
      case K.StringLiteral:
      case K.NoSubstitutionTemplateLiteral:
        return node.text;
      case K.NumericLiteral:
        return Number(node.text);
      case K.TrueKeyword:
        return true;
      case K.FalseKeyword:
        return false;
      case K.NullKeyword:
        return null;
      case K.UndefinedKeyword:
        return undefined;
      case K.RegularExpressionLiteral: {
        const m = /^\/(.*)\/([a-z]*)$/s.exec(node.text);
        return new RegExp(m[1], m[2]);
      }
      case K.Identifier:
        return this.lookup(node.text, scope);
      case K.ThisKeyword:
        throw new Unsupported('this');
      case K.ParenthesizedExpression:
      case K.AsExpression:
      case K.TypeAssertionExpression:
      case K.NonNullExpression:
      case K.SatisfiesExpression:
        return this.eval(node.expression, scope);
      case K.AwaitExpression:
        return this.eval(node.expression, scope);
      case K.TemplateExpression: {
        let acc = node.head.text;
        for (const span of node.templateSpans) {
          acc = concat(concat(acc, toText(this.eval(span.expression, scope))), span.literal.text);
        }
        return acc;
      }
      case K.ObjectLiteralExpression:
        return this.evalObject(node, scope);
      case K.ArrayLiteralExpression: {
        const out = [];
        for (const el of node.elements) {
          if (ts.isSpreadElement(el)) {
            const v = this.eval(el.expression, scope);
            if (!Array.isArray(v)) throw new Unsupported('etalement', 'liste symbolique');
            out.push(...v);
          } else if (ts.isOmittedExpression(el)) out.push(undefined);
          else out.push(this.eval(el, scope));
        }
        return out;
      }
      case K.ArrowFunction:
      case K.FunctionExpression:
        return new Fn(node, scope, scope.mod);
      case K.PropertyAccessExpression:
      case K.ElementAccessExpression:
        return this.evalAccess(node, scope).value;
      case K.CallExpression:
        return this.evalCall(node, scope);
      case K.NewExpression:
        return this.evalNew(node, scope);
      case K.ConditionalExpression:
        return this.evalConditional(node, scope);
      case K.BinaryExpression:
        return this.evalBinary(node, scope);
      case K.PrefixUnaryExpression:
        return this.evalPrefix(node, scope);
      case K.TypeOfExpression: {
        const v = this.eval(node.expression, scope);
        if (isSym(v)) throw new Unsupported('typeof_symbolique');
        return v instanceof Fn || v instanceof Native ? 'function' : v === null ? 'object' : typeof v;
      }
      case K.VoidExpression:
        return undefined;
      default:
        throw new Unsupported('syntaxe', K[node.kind]);
    }
  }

  evalObject(node, scope) {
    const out = {};
    for (const p of node.properties) {
      if (ts.isPropertyAssignment(p)) {
        const key = this.propKey(p.name, scope);
        if (key instanceof Param) {
          if (out[`{{${key.name}}}`] !== undefined) throw new Unsupported('cle_double');
          Object.defineProperty(out, `{{${key.name}}}`, { value: this.eval(p.initializer, scope), enumerable: true, writable: true, configurable: true });
          markKeyParam(out, `{{${key.name}}}`, key);
          continue;
        }
        out[key] = this.eval(p.initializer, scope);
      } else if (ts.isShorthandPropertyAssignment(p)) {
        out[p.name.text] = this.lookup(p.name.text, scope);
      } else if (ts.isSpreadAssignment(p)) {
        const v = this.eval(p.expression, scope);
        if (v === undefined || v === null || v === false) continue;
        if (v instanceof Param) {
          if (out['...'] !== undefined) throw new Unsupported('etalement', 'deux paramètres étalés');
          out['...'] = v;
        } else if (v instanceof AuthObj) throw new Unsupported('etalement', 'authentification');
        else if (isSym(v)) throw new Unsupported('etalement', v.constructor.name);
        else if (typeof v === 'object') Object.assign(out, v);
        else if (typeof v === 'string') Object.assign(out, { ...v });
      } else if (ts.isMethodDeclaration(p) || ts.isGetAccessorDeclaration(p)) {
        const key = this.propKey(p.name, scope);
        if (ts.isGetAccessorDeclaration(p)) throw new Unsupported('accesseur');
        out[key] = new Fn(p, scope, scope.mod);
      } else throw new Unsupported('syntaxe_objet', K[p.kind]);
    }
    return out;
  }
  propKey(name, scope) {
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
    if (ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
    if (ts.isComputedPropertyName(name)) {
      const v = this.eval(name.expression, scope);
      if (v instanceof Param) return v;
      if (isSym(v)) throw new Unsupported('cle_symbolique');
      return String(v);
    }
    throw new Unsupported('cle', K[name.kind]);
  }

  /** Accès a.b / a[b] (avec ?.) : { value, obj, key }. */
  evalAccess(node, scope) {
    const obj = this.eval(node.expression, scope);
    let key;
    if (ts.isPropertyAccessExpression(node)) key = node.name.text;
    else {
      key = this.eval(node.argumentExpression, scope);
      if (key instanceof Param || isSym(key)) throw new Unsupported('index_symbolique');
    }
    if ((obj === undefined || obj === null) && node.questionDotToken) return { value: undefined, obj, key };
    if ((obj === undefined || obj === null) && isOptionalChain(node)) return { value: undefined, obj, key };
    return { value: this.member(obj, key), obj, key };
  }

  member(obj, key) {
    if (obj === undefined || obj === null) throw new Unsupported('acces_indefini', String(key));
    if (obj instanceof Ext) {
      if (ENUMS.has(obj.name)) return key;
      return new Ext(`${obj.name}.${key}`);
    }
    if (obj instanceof AuthObj) return this.authMember(obj, key);
    if (obj instanceof Param) {
      if (['trim', 'trimStart', 'trimEnd', 'valueOf'].includes(key)) return new Native(`param.${key}`, () => obj);
      if (key === 'toString') return new Native('param.toString', () => obj.with({ stringified: true }));
      throw new Unsupported('valeur_composee', `${obj.name}.${key}`);
    }
    if (obj instanceof AuthRef) {
      if (['trim', 'toString'].includes(key)) return new Native(`auth.${key}`, () => obj);
      throw new Unsupported('auth_composee', `${obj.name}.${key}`);
    }
    if (obj instanceof Tpl) {
      if (['trim', 'toString'].includes(key)) return new Native(`tpl.${key}`, () => obj);
      throw new Unsupported('texte_symbolique', key);
    }
    if (obj instanceof BufferOf) {
      if (key === 'toString') return new Native('buffer.toString', (enc) => {
        if (enc !== 'base64') throw new Unsupported('encodage', String(enc));
        return new Base64(obj.of);
      });
      throw new Unsupported('buffer', key);
    }
    if (obj instanceof Resp) {
      if (key === 'body' || key === 'data') return new RespBody(obj.index, []);
      return new Opaque(`reponse.${key}`);
    }
    if (obj instanceof RespBody) {
      if (key === 'map') return new Native('corps.map', (fn) => {
        if (!(fn instanceof Fn)) throw new Unsupported('map');
        return new Mapped(obj, this.callFn(fn, [new Item([])]));
      });
      return new RespBody(obj.index, [...obj.path, key]);
    }
    if (obj instanceof Item) return new Item([...obj.path, key]);
    if (obj instanceof Opaque) return new Opaque(`${obj.what}.${key}`);
    if (isSym(obj)) throw new Unsupported('acces_symbolique', `${obj.constructor.name}.${key}`);
    if (typeof obj === 'string') return stringMember(this, obj, key);
    if (Array.isArray(obj)) return arrayMember(this, obj, key);
    if (typeof obj === 'number') {
      if (key === 'toString') return new Native('n.toString', () => String(obj));
      if (key === 'toFixed') return new Native('n.toFixed', (d) => obj.toFixed(d));
      throw new Unsupported('nombre', key);
    }
    if (typeof obj === 'boolean') {
      if (key === 'toString') return new Native('b.toString', () => String(obj));
      throw new Unsupported('booleen', key);
    }
    if (obj instanceof Fn || obj instanceof Native) throw new Unsupported('membre_de_fonction', key);
    if (obj instanceof RegExp) throw new Unsupported('regexp', key);
    if (obj instanceof ErrorObj) return key === 'message' ? obj.message : undefined;
    if (typeof obj === 'object') {
      if (AS_TEXT in obj && !(key in obj)) return stringMember(this, obj[AS_TEXT], key);
      if (key in obj) return obj[key];
      if (key === 'hasOwnProperty') return new Native('hasOwnProperty', (k) => Object.prototype.hasOwnProperty.call(obj, k));
      return undefined;
    }
    throw new Unsupported('acces', String(key));
  }

  authMember(a, key) {
    const v = a.variant;
    if (key === 'type') return v.connectionType;
    if (a.view === 'root') {
      if (v.kind === 'SecretText') {
        if (key === 'secret_text') return new AuthRef('secret');
        if (['trim', 'toString'].includes(key)) return new Native('auth.trim', () => new AuthRef('secret'));
      }
      if (v.kind === 'OAuth2') {
        if (key === 'access_token') return new AuthRef('token');
        if (key === 'data' || key === 'props') throw new Unsupported('oauth2_donnees', key);
      }
      if (v.kind === 'BasicAuth' && (key === 'username' || key === 'password')) return new AuthRef(key);
      if (v.kind === 'CustomAuth') {
        if (key === 'props') return new AuthObj(v, 'props');
        if (v.fields.includes(key)) return new AuthRef(key);
      }
      throw new Unsupported('auth_membre', `${v.kind}.${key}`);
    }
    if (v.fields.includes(key)) return new AuthRef(key);
    throw new Unsupported('auth_membre', `${v.kind}.props.${key}`);
  }

  evalCall(node, scope) {
    const callee = node.expression;
    let fn;
    let self;
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      const r = this.evalAccess(callee, scope);
      if (r.value === undefined && (callee.questionDotToken || node.questionDotToken)) return undefined;
      fn = r.value;
      self = r.obj;
    } else fn = this.eval(callee, scope);
    if ((fn === undefined || fn === null) && node.questionDotToken) return undefined;
    const args = [];
    for (const a of node.arguments) {
      if (ts.isSpreadElement(a)) {
        const v = this.eval(a.expression, scope);
        if (!Array.isArray(v)) throw new Unsupported('etalement_arguments');
        args.push(...v);
      } else args.push(this.eval(a, scope));
    }
    return this.apply(fn, args, self);
  }

  apply(fn, args, self) {
    if (fn instanceof Native) return fn.call(...args);
    if (fn instanceof Fn) return this.callFn(fn, args);
    if (fn instanceof Ext) return this.callExt(fn.name, args, self);
    throw new Unsupported('appel', fn === undefined ? 'fonction absente' : typeof fn);
  }

  callExt(name, args) {
    const short = name.split('.').pop();
    const head = name.split('.')[0];
    if (FACTORIES.has(name)) return { [`__${name}`]: true, ...(args[0] ?? {}) };
    if (head === 'Property' || head === 'PieceAuth') {
      const o = args[0] ?? {};
      return head === 'Property' ? { __prop: short, ...o } : { __auth: short, ...o };
    }
    if (name === 'httpClient.sendRequest') return this.onRequest(args[0]);
    if (name === 'isNil') return this.nilTest(args[0], true);
    if (name === 'isNotNil' || name === 'isNotUndefined') return this.nilTest(args[0], false);
    if (name === 'isEmpty') {
      const v = args[0];
      if (v instanceof Param) return new Cond('falsy', v);
      if (isSym(v)) throw new Unsupported('isEmpty_symbolique');
      return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (isPlainObj(v) && Object.keys(v).length === 0);
    }
    if (head === 'propsValidation' || name === 'assertNotNullOrUndefined' || name === 'validateZod') return undefined;
    if (name.startsWith('npm:')) throw new Unsupported('paquet_externe', name.split(':')[1]);
    throw new Unsupported('appel_externe', name);
  }

  nilTest(v, wantNil) {
    if (v instanceof Param) return new Cond(wantNil ? 'nil' : 'notnil', v);
    if (isSym(v)) {
      if (v instanceof AuthObj || v instanceof AuthRef || v instanceof Resp || v instanceof RespBody) return !wantNil;
      throw new Unsupported('test_symbolique');
    }
    return wantNil ? v === undefined || v === null : !(v === undefined || v === null);
  }

  evalNew(node, scope) {
    const ctor = this.eval(node.expression, scope);
    const args = (node.arguments ?? []).map((a) => this.eval(a, scope));
    if (ctor === GLOBALS.Error || (ctor instanceof Ext && /Error$/.test(ctor.name))) return new ErrorObj(args[0]);
    if (ctor === GLOBALS.Date && this.mode === 'concrete' && args.length === 1 && !isSym(args[0])) return new Opaque('date');
    throw new Unsupported('new', ctor instanceof Ext ? ctor.name : ctor instanceof Native ? ctor.name : 'constructeur');
  }

  evalConditional(node, scope) {
    const c = this.evalCond(node.condition, scope);
    if (typeof c === 'boolean') return c ? this.eval(node.whenTrue, scope) : this.eval(node.whenFalse, scope);
    if (c instanceof RespCond) return new Opaque('reponse transformée');
    // c ? x : (undefined | {} | []) : équivaut à x quand x ne dépend que du paramètre testé (vide → retiré)
    const elseVal = this.eval(node.whenFalse, scope);
    const empty = elseVal === undefined || (isPlainObj(elseVal) && Object.keys(elseVal).length === 0);
    if (!empty || !POSITIVE.includes(c.kind)) {
      // `p ? p : défaut` / `p ?? défaut`
      if (POSITIVE.includes(c.kind) && !isSym(elseVal)) {
        const thenVal = this.eval(node.whenTrue, scope);
        if (thenVal instanceof Param && thenVal.name === c.param.name) return thenVal.with({ fallback: elseVal });
      }
      throw new Unsupported('condition', 'ternaire');
    }
    this.guards.push(c);
    try {
      const v = this.eval(node.whenTrue, scope);
      this.checkGuarded(v, 'ternaire');
      return v;
    } finally {
      this.guards.pop();
    }
  }

  /** Une condition : booléen concret ou Cond sur un paramètre. */
  evalCond(node, scope) {
    if (ts.isParenthesizedExpression(node)) return this.evalCond(node.expression, scope);
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken) {
      const c = this.evalCond(node.operand, scope);
      if (typeof c === 'boolean') return !c;
      if (c instanceof RespCond) return new RespCond(!c.neg);
      return negate(c);
    }
    if (ts.isBinaryExpression(node) && [K.AmpersandAmpersandToken, K.BarBarToken].includes(node.operatorToken.kind)) {
      const and = node.operatorToken.kind === K.AmpersandAmpersandToken;
      const l = this.evalCond(node.left, scope);
      if (typeof l === 'boolean') {
        if (and && !l) return false;
        if (!and && l) return true;
        return this.evalCond(node.right, scope);
      }
      if (l instanceof RespCond) return l;
      const r = this.evalCond(node.right, scope);
      if (r instanceof RespCond) throw new Unsupported('condition', 'paramètre et réponse');
      if (typeof r === 'boolean') {
        if (and) return r ? l : false;
        return r ? true : l;
      }
      // p && p.trim() / p !== undefined && p !== null && p !== '' : même paramètre, conditions qui se resserrent
      if (and && l.param.name === r.param.name && POSITIVE.includes(l.kind) && POSITIVE.includes(r.kind)) return new Cond(combine(l.kind, r.kind), l.param);
      // !p || p === '' : même paramètre, « absent »
      if (!and && l.param.name === r.param.name && NEGATIVE.includes(l.kind) && NEGATIVE.includes(r.kind)) return negate(new Cond(combine(negate(l).kind, negate(r).kind), l.param));
      throw new Unsupported('condition', 'plusieurs paramètres');
    }
    if (ts.isBinaryExpression(node) && [K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(node.operatorToken.kind)) {
      const l = this.eval(node.left, scope);
      const r = this.eval(node.right, scope);
      const neg = [K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken].includes(node.operatorToken.kind);
      const loose = [K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(node.operatorToken.kind);
      if (l instanceof RespBody || r instanceof RespBody || l instanceof Item || r instanceof Item) return new RespCond();
      const p = l instanceof Param ? l : r instanceof Param ? r : null;
      if (p) {
        const other = p === l ? r : l;
        if (other instanceof Param || isSym(other)) throw new Unsupported('condition', 'comparaison de symboles');
        if (other === undefined || (loose && other === null)) return new Cond(neg ? 'notnil' : 'nil', p);
        if (other === null) return new Cond(neg ? 'notnil' : 'nil', p);
        if (other === '' && neg) return new Cond('notempty', p);
        throw new Unsupported('condition', `comparaison de ${p.name} à une valeur`);
      }
      return this.compare(l, r, node.operatorToken.kind);
    }
    const v = this.eval(node, scope);
    return this.truth(v);
  }
  truth(v) {
    if (v instanceof Cond || v instanceof RespCond) return v;
    if (v instanceof RespBody || v instanceof Item || (v instanceof Opaque && v.what.startsWith('reponse'))) return new RespCond();
    if (v instanceof Param) return new Cond('truthy', v);
    if (v instanceof AuthObj || v instanceof AuthRef || v instanceof Resp || v instanceof Fn || v instanceof Native || v instanceof Ext) return true;
    if (v instanceof Tpl) return true;
    if (isSym(v)) throw new Unsupported('condition', v.constructor.name);
    if (v instanceof ErrorObj) return true;
    return Boolean(v);
  }
  compare(l, r, op) {
    if (isSym(l) || isSym(r)) throw new Unsupported('condition', 'comparaison symbolique');
    switch (op) {
      case K.EqualsEqualsEqualsToken:
        return l === r;
      case K.ExclamationEqualsEqualsToken:
        return l !== r;
      case K.EqualsEqualsToken:
        return l == r; // eslint-disable-line eqeqeq
      case K.ExclamationEqualsToken:
        return l != r; // eslint-disable-line eqeqeq
    }
    throw new Unsupported('comparaison');
  }

  evalBinary(node, scope) {
    const op = node.operatorToken.kind;
    if (op === K.EqualsToken) return this.assign(node.left, this.eval(node.right, scope), scope);
    if ([K.PlusEqualsToken].includes(op)) {
      const cur = this.eval(node.left, scope);
      return this.assign(node.left, plus(cur, this.eval(node.right, scope)), scope);
    }
    if (op === K.QuestionQuestionToken || op === K.BarBarToken) {
      const l = this.eval(node.left, scope);
      if (l instanceof Param) {
        const r = this.eval(node.right, scope);
        if (isSym(r) || typeof r === 'object' || typeof r === 'function') {
          if (r === undefined || r === null) return l;
          throw new Unsupported('defaut_symbolique', l.name);
        }
        if (op === K.BarBarToken && r === '') return l;
        return l.with({ fallback: r });
      }
      if (l instanceof AuthRef || l instanceof AuthObj || l instanceof Tpl || l instanceof RespBody || l instanceof Resp || l instanceof Item || l instanceof Opaque) return l;
      if (isSym(l)) throw new Unsupported('defaut_symbolique');
      if (op === K.QuestionQuestionToken) return l === undefined || l === null ? this.eval(node.right, scope) : l;
      return l ? l : this.eval(node.right, scope);
    }
    if (op === K.AmpersandAmpersandToken) {
      const c = this.evalCond(node.left, scope);
      if (typeof c === 'boolean') return c ? this.eval(node.right, scope) : this.eval(node.left, scope);
      // une condition composée sur un même paramètre (fonction « hasValue(x) ») : rendue telle quelle
      return this.evalCond(node, scope);
    }
    if ([K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(op)) return this.evalCond(node, scope);
    const l = this.eval(node.left, scope);
    const r = this.eval(node.right, scope);
    if (op === K.PlusToken) return plus(l, r);
    if (isSym(l) || isSym(r)) throw new Unsupported('operation_symbolique', K[op]);
    switch (op) {
      case K.MinusToken:
        return l - r;
      case K.AsteriskToken:
        return l * r;
      case K.SlashToken:
        return l / r;
      case K.PercentToken:
        return l % r;
      case K.LessThanToken:
        return l < r;
      case K.GreaterThanToken:
        return l > r;
      case K.LessThanEqualsToken:
        return l <= r;
      case K.GreaterThanEqualsToken:
        return l >= r;
      case K.InKeyword:
        return typeof r === 'object' && r !== null && l in r;
    }
    throw new Unsupported('operateur', K[op]);
  }
  evalPrefix(node, scope) {
    if (node.operator === K.ExclamationToken) {
      const c = this.evalCond(node.operand, scope);
      if (typeof c === 'boolean') return !c;
      return negate(c);
    }
    const v = this.eval(node.operand, scope);
    if (isSym(v)) throw new Unsupported('operation_symbolique', 'unaire');
    if (node.operator === K.MinusToken) return -v;
    if (node.operator === K.PlusToken) return +v;
    throw new Unsupported('operateur', K[node.operator]);
  }

  assign(target, value, scope) {
    if (ts.isIdentifier(target)) {
      this.assignName(target.text, value, scope);
      return value;
    }
    if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      const obj = this.eval(target.expression, scope);
      let key = ts.isPropertyAccessExpression(target) ? target.name.text : this.eval(target.argumentExpression, scope);
      if (key instanceof Param) {
        if (this.guards.length) throw new Unsupported('cle_symbolique_conditionnelle');
        const k = `{{${key.name}}}`;
        if (!isPlainObj(obj)) throw new Unsupported('affectation', 'cible');
        obj[k] = value;
        markKeyParam(obj, k, key);
        return value;
      }
      if (isSym(key)) throw new Unsupported('cle_symbolique');
      if (!isPlainObj(obj) && !Array.isArray(obj)) throw new Unsupported('affectation', 'cible non objet');
      if (this.guards.length && this.mode === 'sym') this.checkGuarded(value, String(key));
      obj[key] = value;
      return value;
    }
    if (ts.isObjectLiteralExpression(target) || ts.isArrayLiteralExpression(target)) throw new Unsupported('affectation_decomposee');
    throw new Unsupported('affectation', K[target.kind]);
  }

  /**
   * Une valeur écrite sous une garde « si p » : elle ne doit dépendre que de p, en entier (jamais dans un texte), sans
   * texte ni nombre fixe à côté — sinon poad, qui retire seulement les gabarits vides, n'enverrait pas la même chose.
   */
  checkGuarded(value, where) {
    if (this.lenient) return;
    const names = new Set(this.guards.map((g) => g.param.name));
    const g = this.guards.at(-1);
    const walk = (v) => {
      if (v instanceof Param) {
        if (!names.has(v.name)) throw new Unsupported('condition', `« ${where} » écrit sous une condition sur un autre paramètre`);
        return;
      }
      if (Array.isArray(v)) {
        if (v.length !== 1) throw new Unsupported('condition', `liste écrite sous condition (${where})`);
        return v.forEach(walk);
      }
      if (isPlainObj(v)) {
        if (Object.keys(v).length === 0) throw new Unsupported('condition', `objet vide écrit sous condition (${where})`);
        return Object.values(v).forEach(walk);
      }
      throw new Unsupported('condition', `valeur fixe ou texte écrit sous condition (${where})`);
    };
    walk(value);
    if (g && !POSITIVE.includes(g.kind)) throw new Unsupported('condition', `garde « ${g.kind} »`);
    this.guardedParams ??= [];
    for (const c of this.guards) this.guardedParams.push(c);
  }

  // Fonctions --------------------------------------------------------------------------------------------------
  callFn(fn, args) {
    if (++this.depth > 40) throw new Unsupported('trop_profond');
    try {
      const node = fn.node;
      const scope = new Scope(fn.scope, fn.mod);
      node.parameters.forEach((p, i) => {
        if (p.dotDotDotToken) {
          if (!ts.isIdentifier(p.name)) throw new Unsupported('parametre_reste');
          scope.vars.set(p.name.text, args.slice(i));
          return;
        }
        let v = args[i];
        if (v === undefined && p.initializer) v = this.eval(p.initializer, scope);
        this.bindPattern(p.name, v, scope);
      });
      if (!node.body) throw new Unsupported('fonction_sans_corps');
      if (!ts.isBlock(node.body)) return this.eval(node.body, scope);
      this.hoist(node.body.statements, scope);
      try {
        this.execList(node.body.statements, scope);
      } catch (e) {
        if (e instanceof ReturnSignal) return e.value;
        throw e;
      }
      return undefined;
    } finally {
      this.depth--;
    }
  }
  hoist(statements, scope) {
    for (const st of statements) if (ts.isFunctionDeclaration(st) && st.name) scope.vars.set(st.name.text, new Fn(st, scope, scope.mod));
  }
  bindPattern(name, value, scope) {
    if (ts.isIdentifier(name)) {
      scope.vars.set(name.text, value);
      return;
    }
    if (ts.isObjectBindingPattern(name)) {
      const used = [];
      for (const el of name.elements) {
        if (el.dotDotDotToken) {
          if (!isPlainObj(value)) throw new Unsupported('decomposition_reste');
          const rest = { ...value };
          for (const k of used) delete rest[k];
          this.bindPattern(el.name, rest, scope);
          continue;
        }
        const key = el.propertyName ? this.propKey(el.propertyName, scope) : el.name.text;
        used.push(key);
        let v = value === undefined || value === null ? undefined : this.member(value, key);
        if (el.initializer) {
          if (v instanceof Param) {
            const d = this.eval(el.initializer, scope);
            if (isSym(d) || (d !== null && typeof d === 'object')) throw new Unsupported('defaut_symbolique', v.name);
            v = v.with({ fallback: d });
          } else if (v === undefined) v = this.eval(el.initializer, scope);
        }
        this.bindPattern(el.name, v, scope);
      }
      return;
    }
    if (ts.isArrayBindingPattern(name)) {
      if (!Array.isArray(value)) throw new Unsupported('decomposition_liste');
      name.elements.forEach((el, i) => {
        if (ts.isOmittedExpression(el)) return;
        if (el.dotDotDotToken) return this.bindPattern(el.name, value.slice(i), scope);
        let v = value[i];
        if (v === undefined && el.initializer) v = this.eval(el.initializer, scope);
        this.bindPattern(el.name, v, scope);
      });
      return;
    }
    throw new Unsupported('decomposition');
  }

  // Instructions -----------------------------------------------------------------------------------------------
  execList(statements, scope) {
    for (const st of statements) this.exec(st, scope);
  }
  exec(st, scope) {
    this.tick(st);
    switch (st.kind) {
      case K.VariableStatement:
        for (const d of st.declarationList.declarations) {
          const v = d.initializer ? this.eval(d.initializer, scope) : undefined;
          this.bindPattern(d.name, v, scope);
        }
        return;
      case K.ExpressionStatement:
        this.eval(st.expression, scope);
        return;
      case K.ReturnStatement:
        if (this.guards.length && this.mode === 'sym' && !this.lenient) throw new Unsupported('condition', 'return sous condition');
        throw new ReturnSignal(st.expression ? this.eval(st.expression, scope) : undefined);
      case K.Block: {
        const inner = new Scope(scope);
        this.hoist(st.statements, inner);
        this.execList(st.statements, inner);
        return;
      }
      case K.IfStatement:
        return this.execIf(st, scope);
      case K.TryStatement: {
        try {
          this.exec(st.tryBlock, scope);
        } catch (e) {
          if (e instanceof ThrowSignal && st.catchClause) {
            const inner = new Scope(scope);
            if (st.catchClause.variableDeclaration) this.bindPattern(st.catchClause.variableDeclaration.name, e.value, inner);
            this.exec(st.catchClause.block, inner);
          } else throw e;
        } finally {
          if (st.finallyBlock) this.exec(st.finallyBlock, scope);
        }
        return;
      }
      case K.ThrowStatement: {
        if (this.mode === 'sym') throw new Unsupported('erreur_levee', 'throw atteint sans condition');
        throw new ThrowSignal(this.eval(st.expression, scope));
      }
      case K.ForOfStatement:
        return this.execForOf(st, scope);
      case K.SwitchStatement:
        return this.execSwitch(st, scope);
      case K.BreakStatement:
        throw new BreakSignal();
      case K.ContinueStatement:
        throw new ContinueSignal();
      case K.FunctionDeclaration:
        return; // hissée
      case K.EmptyStatement:
      case K.TypeAliasDeclaration:
      case K.InterfaceDeclaration:
        return;
      default:
        throw new Unsupported('instruction', K[st.kind]);
    }
  }
  execIf(st, scope) {
    const c = this.evalCond(st.expression, scope);
    if (typeof c === 'boolean') {
      if (c) this.exec(st.thenStatement, scope);
      else if (st.elseStatement) this.exec(st.elseStatement, scope);
      return;
    }
    if (c instanceof RespCond) {
      // Contrôle de la réponse (erreur levée si elle est mauvaise) : sans effet sur la requête déjà décrite
      if (!st.elseStatement && onlyThrowsOrReturns(st.thenStatement)) return;
      if (this.lenient) return;
      throw new Unsupported('condition', 'branche selon la réponse');
    }
    // Garde qui ne fait que lever une erreur (contrôle de saisie) : sans effet sur la requête
    if (!st.elseStatement && onlyThrows(st.thenStatement)) return;
    if (this.lenient) {
      // Listes dynamiques, appel de test : « paramètre absent » est supposé faux, « présent » vrai
      const positive = POSITIVE.includes(c.kind);
      if (positive) this.exec(st.thenStatement, scope);
      else if (st.elseStatement) this.exec(st.elseStatement, scope);
      return;
    }
    if (st.elseStatement) throw new Unsupported('condition', `if/else sur « ${c.param.name} »`);
    if (!POSITIVE.includes(c.kind)) throw new Unsupported('condition', `si « ${c.param.name} » absent`);
    this.guards.push(c);
    try {
      this.exec(st.thenStatement, scope);
    } finally {
      this.guards.pop();
    }
  }
  execForOf(st, scope) {
    const it = this.eval(st.expression, scope);
    if (!Array.isArray(it)) throw new Unsupported('boucle', it instanceof Param ? `sur le paramètre ${it.name}` : 'sur une valeur symbolique');
    if (this.guards.length && this.mode === 'sym') throw new Unsupported('boucle', 'sous condition');
    for (const item of it) {
      const inner = new Scope(scope);
      const decl = st.initializer;
      if (!ts.isVariableDeclarationList(decl)) throw new Unsupported('boucle');
      this.bindPattern(decl.declarations[0].name, item, inner);
      try {
        this.exec(st.statement, inner);
      } catch (e) {
        if (e instanceof BreakSignal) break;
        if (e instanceof ContinueSignal) continue;
        throw e;
      }
    }
  }
  execSwitch(st, scope) {
    const v = this.eval(st.expression, scope);
    if (isSym(v)) throw new Unsupported('switch_symbolique');
    let matched = false;
    try {
      for (const clause of st.caseBlock.clauses) {
        if (!matched) {
          if (ts.isDefaultClause(clause)) matched = true;
          else if (this.eval(clause.expression, scope) === v) matched = true;
        }
        if (matched) this.execList(clause.statements, scope);
      }
      if (!matched) {
        const def = st.caseBlock.clauses.find((c) => ts.isDefaultClause(c));
        if (def) this.execList(def.statements, scope);
      }
    } catch (e) {
      if (!(e instanceof BreakSignal)) throw e;
    }
  }

  // Requêtes ---------------------------------------------------------------------------------------------------
  onRequest(req) {
    if (!isPlainObj(req)) throw new Unsupported('requete', 'argument non objet');
    if (this.guards.length && this.mode === 'sym' && !this.lenient) throw new Unsupported('condition', 'requête sous condition');
    this.requests.push(req);
    return new Resp(this.requests.length - 1);
  }
}

function negate(c) {
  const kind = { truthy: 'falsy', falsy: 'truthy', nil: 'notnil', notnil: 'nil', notempty: 'empty', empty: 'notempty', present: 'absent', absent: 'present' }[c.kind];
  return new Cond(kind, c.param);
}
// Gardes « positives » : la valeur est là. present = ni undefined, ni null, ni '' : exactement l'« absent » de poad.
const POSITIVE = ['truthy', 'notnil', 'notempty', 'present'];
const NEGATIVE = ['falsy', 'nil', 'empty', 'absent'];
function combine(a, b) {
  if (a === 'truthy' || b === 'truthy') return 'truthy';
  const set = new Set([a, b]);
  if (set.has('present') || (set.has('notnil') && set.has('notempty'))) return 'present';
  return a;
}
function onlyThrowsOrReturns(st) {
  const ok = (s) => ts.isThrowStatement(s) || ts.isReturnStatement(s);
  if (ok(st)) return true;
  if (ts.isBlock(st)) return st.statements.length > 0 && st.statements.every((s) => ok(s) || (ts.isExpressionStatement(s) && ts.isCallExpression(s.expression) && /console/.test(s.expression.expression.getText())));
  return false;
}
function onlyThrows(st) {
  if (ts.isThrowStatement(st)) return true;
  if (ts.isBlock(st)) return st.statements.length > 0 && st.statements.every((s) => ts.isThrowStatement(s));
  return false;
}
function isOptionalChain(node) {
  for (let n = node; n && (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isCallExpression(n)); n = n.expression) {
    if (n.questionDotToken) return true;
  }
  return false;
}

const KEY_PARAMS = new WeakMap();
function markKeyParam(obj, key, param) {
  if (!KEY_PARAMS.has(obj)) KEY_PARAMS.set(obj, new Map());
  KEY_PARAMS.get(obj).set(key, param);
}
/** Paramètre porté par une clé gabarit `{{x}}` d'un objet (clé calculée `[x]: …`). */
export const keyParam = (obj, key) => KEY_PARAMS.get(obj)?.get(key);

// --- Texte ------------------------------------------------------------------------------------------------------

function toText(v) {
  if (v instanceof Param || v instanceof AuthRef || v instanceof Tpl || v instanceof Base64) return v;
  if (v instanceof AuthObj) {
    if (v.variant.kind === 'SecretText' && v.view === 'root') return new AuthRef('secret');
    throw new Unsupported('auth_en_texte');
  }
  if (isSym(v)) throw new Unsupported('texte_symbolique', v.constructor.name);
  if (v !== null && typeof v === 'object' && AS_TEXT in v) return v[AS_TEXT];
  if (isPlainObj(v) || Array.isArray(v)) {
    if (Array.isArray(v)) return v.map((x) => toText(x)).join(',');
    return '[object Object]';
  }
  return String(v);
}
function concat(a, b) {
  const parts = [];
  for (const x of [a, b]) {
    if (x instanceof Tpl) parts.push(...x.parts);
    else if (x !== '') parts.push(x);
  }
  if (parts.every((p) => typeof p === 'string')) return parts.join('');
  // `${p}` seul : le paramètre lui-même, mis en texte
  if (parts.length === 1 && parts[0] instanceof Param) return parts[0].with({ stringified: true });
  if (parts.length === 1 && parts[0] instanceof AuthRef) return parts[0];
  // fusion des textes voisins
  const out = [];
  for (const p of parts) {
    if (typeof p === 'string' && typeof out.at(-1) === 'string') out[out.length - 1] += p;
    else out.push(p);
  }
  return new Tpl(out);
}
function plus(l, r) {
  if (typeof l === 'number' && typeof r === 'number') return l + r;
  if (typeof l === 'string' || typeof r === 'string' || l instanceof Tpl || r instanceof Tpl) return concat(toText(l), toText(r));
  if (l instanceof Param || r instanceof Param || l instanceof AuthRef || r instanceof AuthRef) {
    if ((l instanceof Param || l instanceof AuthRef) && (r instanceof Param || r instanceof AuthRef)) return concat(l, r);
    throw new Unsupported('operation_symbolique', '+');
  }
  if (isSym(l) || isSym(r)) throw new Unsupported('operation_symbolique', '+');
  return l + r;
}

function stringMember(interp, s, key) {
  if (key === 'length') return s.length;
  const fns = {
    trim: () => s.trim(),
    trimStart: () => s.trimStart(),
    trimEnd: () => s.trimEnd(),
    toLowerCase: () => s.toLowerCase(),
    toUpperCase: () => s.toUpperCase(),
    toString: () => s,
    startsWith: (x) => s.startsWith(x),
    endsWith: (x) => s.endsWith(x),
    includes: (x) => s.includes(x),
    indexOf: (x) => s.indexOf(x),
    slice: (a, b) => s.slice(a, b),
    substring: (a, b) => s.substring(a, b),
    split: (x) => {
      if (isSym(x)) throw new Unsupported('split');
      return s.split(x);
    },
    replace: (a, b) => {
      if (isSym(a) || isSym(b) || b instanceof Fn) throw new Unsupported('replace');
      return s.replace(a, b);
    },
    replaceAll: (a, b) => {
      if (isSym(a) || isSym(b) || b instanceof Fn) throw new Unsupported('replace');
      return s.replaceAll(a, b);
    },
    concat: (...xs) => xs.reduce((acc, x) => concat(acc, toText(x)), s),
    padStart: (n, c) => s.padStart(n, c),
    charAt: (i) => s.charAt(i),
  };
  if (fns[key]) return new Native(`s.${key}`, fns[key]);
  if (/^\d+$/.test(String(key))) return s[key];
  throw new Unsupported('methode_texte', key);
}
function arrayMember(interp, a, key) {
  if (key === 'length') return a.length;
  if (/^\d+$/.test(String(key))) return a[Number(key)];
  const call = (fn, ...args) => interp.apply(fn, args);
  // Prédicat d'un filter/some/every/find : il doit donner un booléen connu (un paramètre testé est une perte silencieuse)
  const pred = (fn, x, i) => {
    const t = interp.truth(call(fn, x, i));
    if (typeof t !== 'boolean') throw new Unsupported('condition', 'prédicat de tableau sur un paramètre');
    return t;
  };
  const fns = {
    map: (fn) => a.map((x, i) => call(fn, x, i)),
    filter: (fn) => a.filter((x, i) => pred(fn, x, i)),
    forEach: (fn) => {
      a.forEach((x, i) => call(fn, x, i));
    },
    some: (fn) => a.some((x, i) => pred(fn, x, i)),
    every: (fn) => a.every((x, i) => pred(fn, x, i)),
    find: (fn) => a.find((x, i) => pred(fn, x, i)),
    includes: (x) => a.includes(x),
    indexOf: (x) => a.indexOf(x),
    join: (sep = ',') => a.reduce((acc, x, i) => concat(i ? concat(acc, sep) : acc, toText(x)), ''),
    push: (...xs) => {
      if (interp.guards.length && interp.mode === 'sym') xs.forEach((x) => interp.checkGuarded(x, 'push'));
      return a.push(...xs);
    },
    slice: (s, e) => a.slice(s, e),
    concat: (...xs) => a.concat(...xs),
    flat: () => a.flat(),
    reduce: () => {
      throw new Unsupported('reduce');
    },
  };
  if (fns[key]) return new Native(`a.${key}`, fns[key]);
  throw new Unsupported('methode_liste', key);
}

// --- Globaux ----------------------------------------------------------------------------------------------------

const objectFns = {
  keys: (o) => {
    if (isSym(o)) throw new Unsupported('Object.keys');
    return Object.keys(o ?? {});
  },
  values: (o) => {
    if (isSym(o)) throw new Unsupported('Object.values');
    return Object.values(o ?? {});
  },
  entries: (o) => {
    if (isSym(o)) throw new Unsupported('Object.entries');
    return Object.entries(o ?? {});
  },
  assign: (t, ...src) => {
    for (const s of src) {
      if (s instanceof Param) {
        if (t['...'] !== undefined) throw new Unsupported('etalement');
        t['...'] = s;
      } else if (isSym(s)) throw new Unsupported('Object.assign');
      else Object.assign(t, s);
    }
    return t;
  },
  fromEntries: (e) => {
    if (!Array.isArray(e)) throw new Unsupported('Object.fromEntries');
    return Object.fromEntries(e);
  },
};
const GLOBALS = {
  Object: { ...Object.fromEntries(Object.entries(objectFns).map(([k, f]) => [k, new Native(`Object.${k}`, f)])) },
  Array: { isArray: new Native('Array.isArray', (v) => {
    if (v instanceof Param) throw new Unsupported('Array.isArray');
    return Array.isArray(v);
  }) },
  JSON: {
    stringify: new Native('JSON.stringify', (v) => (containsSym(v) ? new JsonOf(v) : JSON.stringify(v))),
    parse: new Native('JSON.parse', (v) => {
      if (isSym(v)) throw new Unsupported('JSON.parse', 'valeur saisie analysée');
      return JSON.parse(v);
    }),
  },
  String: new Native('String', (v) => (v instanceof Param ? v.with({ stringified: true }) : v instanceof AuthRef || v instanceof Tpl ? v : isSym(v) ? (() => {
    throw new Unsupported('String');
  })() : toText(v))),
  Number: new Native('Number', (v) => {
    if (v instanceof Param) return v.with({ numeric: true });
    if (isSym(v)) throw new Unsupported('Number', 'conversion d’un paramètre');
    return Number(v);
  }),
  Boolean: new Native('Boolean', (v) => {
    if (isSym(v)) throw new Unsupported('Boolean');
    return Boolean(v);
  }),
  encodeURIComponent: new Native('encodeURIComponent', (v) => {
    if (v instanceof Param) return v.with({ encoded: true });
    if (isSym(v)) throw new Unsupported('encodeURIComponent');
    return encodeURIComponent(v);
  }),
  Buffer: { from: new Native('Buffer.from', (v) => (isSym(v) ? new BufferOf(v) : { [AS_TEXT]: String(v), toString: new Native('buf.toString', (enc) => Buffer.from(String(v)).toString(enc)) })) },
  Error: new Native('Error', (m) => new ErrorObj(m)),
  Date: new Native('Date', () => {
    throw new Unsupported('date');
  }),
  console: new Proxy({}, { get: () => new Native('console', () => undefined) }),
  Math: Object.fromEntries(
    ['min', 'max', 'floor', 'ceil', 'round', 'abs'].map((k) => [
      k,
      new Native(`Math.${k}`, (...a) => {
        // Un calcul sur un paramètre ne s'écrit pas en gabarit (et donnerait NaN)
        if (a.some((x) => typeof x !== 'number')) throw new Unsupported('calcul', `Math.${k} sur une valeur non numérique`);
        return Math[k](...a);
      }),
    ]),
  ),
  parseInt: new Native('parseInt', (v) => {
    if (isSym(v)) throw new Unsupported('parseInt');
    return parseInt(v, 10);
  }),
};
function containsSym(v) {
  if (isSym(v)) return true;
  if (Array.isArray(v)) return v.some(containsSym);
  if (isPlainObj(v)) return Object.values(v).some(containsSym) || Object.keys(v).some((k) => k.startsWith('{{'));
  return false;
}
