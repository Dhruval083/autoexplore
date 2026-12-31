// The TypeScript parser, loaded only when a file of the front end has to be read. Files are
// parsed as text: nothing in them is ever run (docs/ARCHITECTURE.md, 18.1).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type ts from 'typescript';

export type TypeScript = typeof ts;

let loaded: TypeScript | undefined;

export function typescript(): TypeScript {
  loaded ??= createRequire(import.meta.url)('typescript') as TypeScript;
  return loaded;
}

export function parseSource(file: string): ts.SourceFile {
  const compiler = typescript();
  const kind = /\.[cm]?jsx?$/i.test(file) ? compiler.ScriptKind.JSX : /\.tsx$/i.test(file) ? compiler.ScriptKind.TSX : compiler.ScriptKind.TS;
  return compiler.createSourceFile(file, readFileSync(file, 'utf8'), compiler.ScriptTarget.Latest, true, kind);
}

export function lineIn(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

/** The expression inside brackets, `as const`, `satisfies` and `!`. */
export function bare(expression: ts.Expression): ts.Expression {
  const compiler = typescript();
  let current = expression;
  while (
    compiler.isParenthesizedExpression(current) ||
    compiler.isAsExpression(current) ||
    compiler.isSatisfiesExpression(current) ||
    compiler.isNonNullExpression(current) ||
    compiler.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** The text of a plain string, or undefined for anything that has to be worked out. */
export function plainText(expression: ts.Expression): string | undefined {
  const inner = bare(expression);
  return typescript().isStringLiteralLike(inner) ? inner.text : undefined;
}

/** The name of an object's key, when it is written out. */
export function keyName(name: ts.PropertyName): string | undefined {
  const compiler = typescript();
  if (compiler.isIdentifier(name) || compiler.isStringLiteralLike(name) || compiler.isNumericLiteral(name)) return name.text;
  return undefined;
}

/** `GROUP.NAME` or `GROUP['NAME']`: the NAME. */
export function memberOf(expression: ts.Expression, group: string): string | undefined {
  const compiler = typescript();
  const inner = bare(expression);
  if (compiler.isPropertyAccessExpression(inner) && compiler.isIdentifier(inner.expression) && inner.expression.text === group) return inner.name.text;
  if (compiler.isElementAccessExpression(inner) && compiler.isIdentifier(inner.expression) && inner.expression.text === group) return plainText(inner.argumentExpression);
  return undefined;
}
