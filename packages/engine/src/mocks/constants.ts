// The front end's constant.ts: the address pattern of each API and the response codes the
// team's tests use. Plain object literals, read as text (docs/ARCHITECTURE.md, 18.1).
import type ts from 'typescript';
import { SetupError } from '../core/index.js';
import { bare, keyName, lineIn, parseSource, plainText, typescript } from './typescript.js';

export const ROUTES = 'API_ROUTE';
export const CODES = 'RESPONSE_MAPPING';
export const MESSAGES = 'RESPONSE_MESSAGE';

/** The value of one entry: a text, several texts, or something that only running the file would tell. */
export type ConstantValue = { kind: 'text'; text: string; line: number } | { kind: 'list'; texts: string[]; line: number } | { kind: 'unreadable'; line: number };

export type ConstantGroup = ReadonlyMap<string, ConstantValue>;

export interface FrontEndConstants {
  file: string;
  routes: ConstantGroup;
  codes: ConstantGroup;
  messages: ConstantGroup;
}

/** The object literal behind `{...}`, `{...} as const` or `Object.freeze({...})`. */
function objectOf(expression: ts.Expression): ts.ObjectLiteralExpression | undefined {
  const compiler = typescript();
  const inner = bare(expression);
  if (compiler.isObjectLiteralExpression(inner)) return inner;
  if (compiler.isCallExpression(inner) && inner.arguments.length === 1 && inner.expression.getText() === 'Object.freeze') return objectOf(inner.arguments[0] as ts.Expression);
  return undefined;
}

/** Texts and plain names of the file put together: `BASE + "/x"`, `${BASE}/x`. */
function textOf(expression: ts.Expression, known: ReadonlyMap<string, ts.Expression>, depth = 0): string | undefined {
  const compiler = typescript();
  const plain = plainText(expression);
  if (plain !== undefined || depth > 5) return plain;
  const inner = bare(expression);
  if (compiler.isIdentifier(inner)) {
    const value = known.get(inner.text);
    return value ? textOf(value, known, depth + 1) : undefined;
  }
  if (compiler.isBinaryExpression(inner) && inner.operatorToken.kind === compiler.SyntaxKind.PlusToken) {
    const left = textOf(inner.left, known, depth + 1);
    const right = textOf(inner.right, known, depth + 1);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (compiler.isTemplateExpression(inner)) {
    let text = inner.head.text;
    for (const span of inner.templateSpans) {
      const value = textOf(span.expression, known, depth + 1);
      if (value === undefined) return undefined;
      text += value + span.literal.text;
    }
    return text;
  }
  return undefined;
}

export function readConstants(file: string): FrontEndConstants {
  const compiler = typescript();
  const source = parseSource(file);
  const known = new Map<string, ts.Expression>();
  const groups = new Map<string, Map<string, ConstantValue>>();
  for (const statement of source.statements) {
    if (!compiler.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (compiler.isIdentifier(declaration.name) && declaration.initializer) known.set(declaration.name.text, declaration.initializer);
    }
  }
  const valueOf = (expression: ts.Expression): ConstantValue => {
    const line = lineIn(source, expression);
    const text = textOf(expression, known);
    if (text !== undefined) return { kind: 'text', text, line };
    const inner = bare(expression);
    if (compiler.isArrayLiteralExpression(inner)) {
      const texts = inner.elements.map((element) => textOf(element, known));
      if (texts.every((entry): entry is string => entry !== undefined)) return { kind: 'list', texts, line };
    }
    return { kind: 'unreadable', line };
  };
  for (const name of [ROUTES, CODES, MESSAGES]) {
    const group = new Map<string, ConstantValue>();
    const object = known.has(name) ? objectOf(known.get(name) as ts.Expression) : undefined;
    for (const property of object?.properties ?? []) {
      if (!compiler.isPropertyAssignment(property)) continue;
      const key = keyName(property.name);
      if (key !== undefined) group.set(key, valueOf(property.initializer));
    }
    for (const statement of source.statements) {
      if (!compiler.isEnumDeclaration(statement) || statement.name.text !== name) continue;
      for (const member of statement.members) {
        const key = keyName(member.name);
        if (key !== undefined && member.initializer) group.set(key, valueOf(member.initializer));
      }
    }
    groups.set(name, group);
  }
  const routes = groups.get(ROUTES) as Map<string, ConstantValue>;
  if (routes.size === 0) {
    throw new SetupError(`No ${ROUTES} list was found in ${file}. It must be an object of names and address patterns, such as { CARD_DETAIL: "**/card/detail" }. Another file is named with "mocks: constants file:" in the config.`);
  }
  return { file, routes, codes: groups.get(CODES) as Map<string, ConstantValue>, messages: groups.get(MESSAGES) as Map<string, ConstantValue> };
}
