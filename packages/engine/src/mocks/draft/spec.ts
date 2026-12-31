// Reads one test file of the front end and finds the answers its tests swap in
// (docs/ARCHITECTURE.md, 18.2). The file is parsed, never run: what only running it would tell
// is reported with its line and a reason, and is not guessed.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type ts from 'typescript';
import { CODE_PLACE } from '../answer.js';
import { CODES, MESSAGES, ROUTES, type ConstantGroup, type FrontEndConstants } from '../constants.js';
import { PLAIN_NAME, type CodeText, type MockApi } from '../model.js';
import { bare, keyName, lineIn, memberOf, parseSource, plainText, typescript } from '../typescript.js';

/** The helper of the team's tests that sets the response code of an answer. */
export const CODE_HELPER = 'overrideResponseCodeAndMessage';
/** The option of the team's set-up functions that takes the answers. */
export const OVERRIDE_OPTION = 'override';

/** What changes the list, map or object it is called on. */
const CHANGING = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin', 'set', 'delete', 'clear', 'add']);

export interface SpecMock {
  apis: MockApi[];
  /** The test it comes from: file relative to the e2e folder, line, title. */
  file: string;
  line: number;
  title: string;
}

export interface NotDrafted {
  file: string;
  line: number;
  title: string;
  why: string;
}

export interface SpecResult {
  /** False for a file with no tests in it, such as a set-up helper. */
  isTest: boolean;
  mocks: SpecMock[];
  notDrafted: NotDrafted[];
}

type Answer = Pick<MockApi, 'file' | 'code' | 'description'>;
type Read<T> = { ok: true; value: T } | { ok: false; why: string };

const no = (why: string): { ok: false; why: string } => ({ ok: false, why });

export function readSpec(file: string, e2eFolder: string, constants: FrontEndConstants): SpecResult {
  const compiler = typescript();
  const source = parseSource(file);
  const shown = path.relative(e2eFolder, file).split(path.sep).join('/');
  const result: SpecResult = { isTest: false, mocks: [], notDrafted: [] };

  const walk = (node: ts.Node, visit: (node: ts.Node) => void): void => {
    visit(node);
    compiler.forEachChild(node, (child) => walk(child, visit));
  };

  /** `test`, `it` or `describe` for `test(...)`, `test.only(...)`, `test.describe(...)`; undefined for other calls. */
  const testCall = (node: ts.Node): string | undefined => {
    if (!compiler.isCallExpression(node)) return undefined;
    const names: string[] = [];
    let callee: ts.Expression = node.expression;
    while (compiler.isPropertyAccessExpression(callee)) {
      names.unshift(callee.name.text);
      callee = callee.expression;
    }
    if (!compiler.isIdentifier(callee) || !['test', 'it', 'describe'].includes(callee.text)) return undefined;
    if (names.includes('describe')) return 'describe';
    return names.length === 0 || ['only', 'skip', 'fixme', 'fail', 'slow'].includes(names[names.length - 1] as string) ? callee.text : undefined;
  };

  /** The title of the test around a place in the file, or of the group it stands in. */
  const titleAt = (node: ts.Node): string => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (testCall(parent) === undefined) continue;
      const first = (parent as ts.CallExpression).arguments[0];
      if (first && (compiler.isStringLiteralLike(first) || compiler.isTemplateExpression(first))) {
        return compiler.isStringLiteralLike(first) ? first.text : first.getText(source).slice(1, -1);
      }
    }
    return '(outside any test)';
  };

  walk(source, (node) => {
    const call = testCall(node);
    if (call === 'test' || call === 'it') result.isTest = true;
  });
  if (!result.isTest) return result;

  // ---- What a name stands for ----

  /** Default, namespace and named imports, with the module they come from. */
  const imports = new Map<string, string>();
  for (const statement of source.statements) {
    if (!compiler.isImportDeclaration(statement) || !compiler.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name) imports.set(clause.name.text, from);
    const bindings = clause?.namedBindings;
    if (bindings && compiler.isNamespaceImport(bindings)) imports.set(bindings.name.text, from);
    if (bindings && compiler.isNamedImports(bindings)) for (const element of bindings.elements) imports.set(element.name.text, from);
  }

  const isJson = (from: string): boolean => /\.json$/i.test(from);

  /** The JSON file behind an import, relative to the e2e folder. */
  const jsonFile = (from: string): Read<Answer> => {
    const places = from.startsWith('.') ? [path.resolve(path.dirname(file), from)] : [path.resolve(e2eFolder, from), path.resolve(e2eFolder, '..', from)];
    const found = places.find((place) => existsSync(place)) ?? (from.startsWith('.') ? places[0] : undefined);
    if (found === undefined) return no(`"${from}" is not found from the e2e folder or the folder above it`);
    return { ok: true, value: { file: path.relative(e2eFolder, found).split(path.sep).join('/') } };
  };

  const isScope = (node: ts.Node): node is ts.Block | ts.SourceFile => compiler.isBlock(node) || compiler.isSourceFile(node);

  /** The declaration of a name seen from a place in the file, and the block it stands in. */
  const declarationOf = (name: string, from: ts.Node): { declaration: ts.VariableDeclaration; scope: ts.Node } | undefined => {
    for (let scope: ts.Node | undefined = from.parent; scope; scope = scope.parent) {
      if (!isScope(scope)) continue;
      for (const statement of scope.statements) {
        if (!compiler.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (compiler.isIdentifier(declaration.name) && declaration.name.text === name) return { declaration, scope };
        }
      }
    }
    return undefined;
  };

  /** The function around a place, or the whole file. */
  const functionAround = (node: ts.Node): ts.Node => {
    for (let parent = node.parent; parent; parent = parent.parent) if (compiler.isFunctionLike(parent)) return parent;
    return source;
  };

  /** `a.b['c']`: the name it starts from and the path after it. */
  const pathOf = (expression: ts.Expression): { root: string; path: string[] } | undefined => {
    const inner = bare(expression);
    if (compiler.isIdentifier(inner)) return { root: inner.text, path: [] };
    if (compiler.isPropertyAccessExpression(inner)) {
      const before = pathOf(inner.expression);
      return before && { root: before.root, path: [...before.path, inner.name.text] };
    }
    if (compiler.isElementAccessExpression(inner)) {
      const before = pathOf(inner.expression);
      return before && { root: before.root, path: [...before.path, plainText(inner.argumentExpression) ?? '*'] };
    }
    return undefined;
  };

  /** The name a value starts from: `x` in `x.items`, `x.items[0]` and `x.items.filter(...)`. */
  const startOf = (expression: ts.Expression): string | undefined => {
    let inner = bare(expression);
    while (compiler.isPropertyAccessExpression(inner) || compiler.isElementAccessExpression(inner) || (compiler.isCallExpression(inner) && !compiler.isIdentifier(bare(inner.expression)))) inner = bare(inner.expression);
    return compiler.isIdentifier(inner) ? inner.text : undefined;
  };

  /** The names a declaration or a parameter gives: `row`, or `a` and `b` of `{ a, b }`. */
  const namesIn = (binding: ts.BindingName): string[] =>
    compiler.isIdentifier(binding) ? [binding.text] : binding.elements.flatMap((element) => (compiler.isBindingElement(element) ? namesIn(element.name) : []));

  /** A name and the names that point into what it holds: `const rows = x.rows`, `for (const row of x.rows)`, `x.rows.map((row) => ...)`. */
  const aliasesOf = (name: string, within: ts.Node): ReadonlySet<string> => {
    const names = new Set([name]);
    const from = (value: ts.Expression | undefined): boolean => value !== undefined && names.has(startOf(value) ?? '');
    for (let size = 0; size !== names.size; ) {
      size = names.size;
      walk(within, (node) => {
        if (compiler.isVariableDeclaration(node)) {
          const loop = node.parent.parent;
          if (from(node.initializer) || (compiler.isForOfStatement(loop) && loop.initializer === node.parent && from(loop.expression))) for (const found of namesIn(node.name)) names.add(found);
        } else if (compiler.isCallExpression(node) && !compiler.isIdentifier(bare(node.expression)) && from(node.expression)) {
          for (const argument of node.arguments) if (compiler.isArrowFunction(argument) || compiler.isFunctionExpression(argument)) for (const parameter of argument.parameters) for (const found of namesIn(parameter.name)) names.add(found);
        }
      });
    }
    return names;
  };

  /**
   * The line where the code changes what a name holds, inside one part of the file: a value set
   * on it, something called on it, or a function it is handed to on a line of its own. A copy
   * made in the code is looked at more closely than an import: a copy is there to be changed.
   */
  const changedAt = (name: string, within: ts.Node, isCopy: boolean): number | undefined => {
    const names = aliasesOf(name, within);
    const isPart = (value: ts.Expression): boolean => names.has(startOf(value) ?? '');
    const isIt = (value: ts.Expression): boolean => (isCopy ? isPart(value) : compiler.isIdentifier(bare(value)) && (bare(value) as ts.Identifier).text === name);
    const changes = (node: ts.Node): boolean => {
      if (compiler.isBinaryExpression(node)) {
        const kind = node.operatorToken.kind;
        return kind >= compiler.SyntaxKind.FirstAssignment && kind <= compiler.SyntaxKind.LastAssignment && isPart(node.left);
      }
      if (compiler.isDeleteExpression(node)) return isPart(node.expression);
      if (compiler.isPrefixUnaryExpression(node) || compiler.isPostfixUnaryExpression(node)) {
        return (node.operator === compiler.SyntaxKind.PlusPlusToken || node.operator === compiler.SyntaxKind.MinusMinusToken) && isPart(node.operand);
      }
      if (!compiler.isCallExpression(node)) return false;
      const callee = bare(node.expression);
      const on = compiler.isPropertyAccessExpression(callee) ? callee : undefined;
      if (on && CHANGING.has(on.name.text) && isPart(on.expression)) return true;
      if (callee.getText(source) === 'Object.assign') return node.arguments[0] !== undefined && isPart(node.arguments[0]);
      let line: ts.Node = node.parent;
      while (compiler.isAwaitExpression(line) || compiler.isParenthesizedExpression(line)) line = line.parent;
      if (!compiler.isExpressionStatement(line)) return false;
      if (on && isPart(on.expression)) return true;
      // `expect(...).toEqual(x)` only looks at x.
      let first: ts.Expression = callee;
      while (compiler.isPropertyAccessExpression(first) || compiler.isCallExpression(first)) first = bare(first.expression);
      if (compiler.isIdentifier(first) && first.text === 'expect') return false;
      // The team's helper changes the answer it is given, also when its result is not kept.
      const isHelper = callee.getText(source) === CODE_HELPER;
      return node.arguments.some((argument) => {
        const given = bare(argument);
        return isIt(given) || (isHelper && compiler.isObjectLiteralExpression(given) && given.properties.some((property) => compiler.isPropertyAssignment(property) && isIt(property.initializer)));
      });
    };
    let line: number | undefined;
    walk(within, (node) => {
      if (line === undefined && changes(node)) line = lineIn(source, node);
    });
    return line;
  };

  // ---- What a value of an override stands for ----

  const codeOf = (expression: ts.Expression, group: string): Read<CodeText> => {
    const values: ConstantGroup = group === CODES ? constants.codes : constants.messages;
    const text = plainText(expression);
    if (text !== undefined) return { ok: true, value: { kind: 'text', value: text } };
    const inner = bare(expression);
    const name = memberOf(inner, group);
    if (name !== undefined) {
      const value = values.get(name);
      if (value?.kind === 'text') return { ok: true, value: PLAIN_NAME.test(name) ? { kind: 'name', value: name } : { kind: 'text', value: value.text } };
      if (value?.kind === 'list') return no(`${group}.${name} stands for ${value.texts.length} codes (${value.texts.join(', ')}): pick one and write the mock by hand`);
      return no(`${group}.${name} cannot be read from ${path.basename(constants.file)}`);
    }
    if (compiler.isElementAccessExpression(inner)) {
      const list = values.get(memberOf(inner.expression, group) ?? '');
      const at = bare(inner.argumentExpression);
      const picked = list?.kind === 'list' && compiler.isNumericLiteral(at) ? list.texts[Number(at.text)] : undefined;
      if (picked !== undefined) return { ok: true, value: { kind: 'text', value: picked } };
    }
    if (compiler.isIdentifier(inner)) {
      const found = declarationOf(inner.text, inner);
      if (found?.declaration.initializer && changedAt(inner.text, found.scope, false) === undefined) return codeOf(found.declaration.initializer, group);
    }
    return no(`the ${group === CODES ? 'response code' : 'response description'} is worked out in the code`);
  };

  /** Adds `responseCode` and `responseDescription` of an object to an answer. */
  const withCodes = (answer: Answer, properties: readonly ts.ObjectLiteralElementLike[], names: { code: string; description: string }): Read<Answer> => {
    const changed: Answer = { ...answer };
    for (const property of properties) {
      const key = property.name ? keyName(property.name) : undefined;
      const value = compiler.isPropertyAssignment(property) ? property.initializer : compiler.isShorthandPropertyAssignment(property) ? property.name : undefined;
      if (value === undefined || (key !== names.code && key !== names.description)) return no(`the code changes "${key ?? property.getText(source).slice(0, 40)}" of the answer`);
      const read = codeOf(value, key === names.code ? CODES : MESSAGES);
      if (!read.ok) return read;
      if (key === names.code) changed.code = read.value;
      else changed.description = read.value;
    }
    return { ok: true, value: changed };
  };

  /** The name at the start of `x.a.b`. */
  const rootOf = (expression: ts.Expression): ts.Expression => {
    let inner = bare(expression);
    while (compiler.isPropertyAccessExpression(inner) || compiler.isElementAccessExpression(inner)) inner = bare(inner.expression);
    return inner;
  };

  /** An object that spreads one imported file at every level and sets only the code and the description. */
  const spreadAnswer = (object: ts.ObjectLiteralExpression): Read<Answer> => {
    let current = object;
    let root: string | undefined;
    for (let depth = 0; ; depth += 1) {
      const [first, ...rest] = current.properties;
      const from = first && compiler.isSpreadAssignment(first) ? pathOf(first.expression) : undefined;
      if (!from || (root !== undefined && from.root !== root) || from.path.join('/') !== CODE_PLACE.slice(0, depth).join('/')) return no('the answer is an object put together in the code');
      root = from.root;
      if (depth === CODE_PLACE.length || rest.length === 0) {
        const base = answerOf(rootOf((first as ts.SpreadAssignment).expression));
        if (!base.ok || rest.length === 0) return base;
        return withCodes(base.value, rest, { code: 'responseCode', description: 'responseDescription' });
      }
      const [next, ...others] = rest;
      const key = next && next.name ? keyName(next.name) : undefined;
      const inner = next && compiler.isPropertyAssignment(next) ? bare(next.initializer) : undefined;
      if (others.length > 0 || key !== CODE_PLACE[depth] || !inner || !compiler.isObjectLiteralExpression(inner)) {
        const changed = [key, ...others.map((other) => (other.name ? keyName(other.name) : undefined))].filter((name): name is string => name !== undefined && name !== CODE_PLACE[depth]);
        return no(changed.length > 0 ? `the code changes "${changed[0]}" of the answer` : 'the answer is an object put together in the code');
      }
      current = inner;
    }
  };

  const answerOf = (expression: ts.Expression, depth = 0): Read<Answer> => {
    let inner = bare(expression);
    if (compiler.isAwaitExpression(inner)) inner = bare(inner.expression);
    if (depth > 10) return no('the answer is worked out in the code');
    if (compiler.isIdentifier(inner)) {
      const name = inner.text;
      const found = declarationOf(name, inner);
      const line = changedAt(name, found ? found.scope : functionAround(inner), found !== undefined);
      if (line !== undefined) return no(`the code changes "${name}" (line ${line})`);
      if (found) return found.declaration.initializer ? answerOf(found.declaration.initializer, depth + 1) : no(`"${name}" gets its value in the code`);
      const from = imports.get(name);
      if (from === undefined) return no(`it cannot be told what "${name}" is`);
      return isJson(from) ? jsonFile(from) : no(`"${name}" comes from another file, ${from}`);
    }
    if (compiler.isCallExpression(inner)) {
      const callee = inner.expression.getText(source);
      const first = inner.arguments[0];
      if (callee === 'require' && first) {
        const from = plainText(first);
        return from !== undefined && isJson(from) ? jsonFile(from) : no('it is loaded in the code');
      }
      if (callee === 'structuredClone' && first) return answerOf(first, depth + 1);
      if (callee === 'JSON.parse' && first) {
        const text = bare(first);
        if (compiler.isCallExpression(text) && text.expression.getText(source) === 'JSON.stringify' && text.arguments.length === 1) return answerOf(text.arguments[0] as ts.Expression, depth + 1);
      }
      if (callee === CODE_HELPER && first) {
        const options = bare(first);
        if (!compiler.isObjectLiteralExpression(options)) return no(`the options of ${CODE_HELPER} are worked out in the code`);
        const mock = options.properties.find((property) => property.name && keyName(property.name) === 'mock');
        const value = mock && compiler.isPropertyAssignment(mock) ? mock.initializer : mock && compiler.isShorthandPropertyAssignment(mock) ? mock.name : undefined;
        if (!mock || !value) return no(`${CODE_HELPER} is called without "mock"`);
        const base = answerOf(value, depth + 1);
        return base.ok ? withCodes(base.value, options.properties.filter((property) => property !== mock), { code: 'responseCode', description: 'responseDescription' }) : base;
      }
      return no(`the answer is made by a function, ${callee.length > 40 ? `${callee.slice(0, 40)}…` : callee}()`);
    }
    if (compiler.isObjectLiteralExpression(inner)) return spreadAnswer(inner);
    return no('the answer is worked out in the code');
  };

  // ---- The overrides of the file ----

  const apiKey = (property: ts.ObjectLiteralElementLike): string | undefined =>
    property.name && compiler.isComputedPropertyName(property.name) ? memberOf(property.name.expression, ROUTES) : undefined;
  const isOverride = (node: ts.Node): node is ts.ObjectLiteralExpression => compiler.isObjectLiteralExpression(node) && node.properties.some((property) => apiKey(property) !== undefined);

  /** The APIs of an override, those of the overrides it spreads first. */
  const apisOf = (object: ts.ObjectLiteralExpression, depth = 0): Read<MockApi[]> => {
    const apis = new Map<string, MockApi>();
    for (const property of object.properties) {
      if (compiler.isSpreadAssignment(property)) {
        const inner = bare(property.expression);
        const found = compiler.isIdentifier(inner) ? declarationOf(inner.text, inner) : undefined;
        const base = found?.declaration.initializer ? bare(found.declaration.initializer) : inner;
        if (depth > 5 || !compiler.isObjectLiteralExpression(base)) return no(`it adds to "${inner.getText(source).slice(0, 40)}", which cannot be read`);
        const read = apisOf(base, depth + 1);
        if (!read.ok) return read;
        for (const api of read.value) apis.set(api.api, api);
        continue;
      }
      const api = apiKey(property);
      if (api === undefined) return no(`an API is not named with ${ROUTES}: ${(property.name ?? property).getText(source).slice(0, 60)}`);
      if (constants.routes.get(api)?.kind !== 'text') return no(`${ROUTES}.${api} cannot be read from ${path.basename(constants.file)}`);
      if (!compiler.isPropertyAssignment(property)) return no(`${api}: the answer is worked out in the code`);
      const answer = answerOf(property.initializer);
      if (!answer.ok) return no(`${api}: ${answer.why}`);
      apis.delete(api);
      apis.set(api, { api, ...answer.value, line: lineIn(source, property) });
    }
    return { ok: true, value: Array.from(apis.values()) };
  };

  /** True for an override that other overrides only add to: it is part of theirs. */
  const onlySpread = (object: ts.ObjectLiteralExpression): boolean => {
    let holder: ts.Node = object.parent;
    while (compiler.isAsExpression(holder) || compiler.isParenthesizedExpression(holder) || compiler.isSatisfiesExpression(holder)) holder = holder.parent;
    if (!compiler.isVariableDeclaration(holder) || !compiler.isIdentifier(holder.name)) return false;
    const own = holder.name;
    let spread = 0;
    let other = 0;
    walk(source, (node) => {
      if (!compiler.isIdentifier(node) || node.text !== own.text || node === own) return;
      if (declarationOf(node.text, node)?.declaration !== holder) return;
      if (compiler.isSpreadAssignment(node.parent) && isOverride(node.parent.parent)) spread += 1;
      else if (!compiler.isPropertyAssignment(node.parent) || node.parent.name !== node) other += 1;
    });
    return spread > 0 && other === 0;
  };

  const skip = (node: ts.Node, why: string): void => {
    result.notDrafted.push({ file: shown, line: lineIn(source, node), title: titleAt(node), why });
  };

  walk(source, (node) => {
    if (isOverride(node)) {
      if (onlySpread(node)) return;
      const read = apisOf(node);
      if (read.ok) result.mocks.push({ apis: read.value, file: shown, line: lineIn(source, node), title: titleAt(node) });
      else skip(node, read.why);
      return;
    }
    // An `override:` whose object is not in this file, or names no API.
    const isOption =
      (compiler.isPropertyAssignment(node) || compiler.isShorthandPropertyAssignment(node)) && compiler.isObjectLiteralExpression(node.parent) && compiler.isCallExpression(node.parent.parent) && keyName(node.name) === OVERRIDE_OPTION;
    if (!isOption) return;
    const value = bare(compiler.isPropertyAssignment(node) ? node.initializer : (node as ts.ShorthandPropertyAssignment).name);
    let held: ts.Expression | undefined = value;
    if (compiler.isIdentifier(value)) held = declarationOf(value.text, value)?.declaration.initializer;
    const object = held ? bare(held) : undefined;
    if (object && isOverride(object)) return;
    if (object && compiler.isObjectLiteralExpression(object) && object.properties.length === 0) return;
    const from = compiler.isIdentifier(value) ? imports.get(value.text) : undefined;
    skip(node, from !== undefined ? `the answers come from another file, ${from}` : 'the answers are put together in the code');
  });
  return result;
}
