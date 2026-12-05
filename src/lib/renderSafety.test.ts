import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import {
  getListingRemainingDays,
  getNextListingExpiryDelayMs,
  isListingExpired,
  isListingExpiringSoon,
} from './listingQuotas';
import {
  formatDateOnly,
  formatDateTime,
  formatRelativeTimeAgo,
  isValidDate,
  toDate,
} from './utils';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild') as {
  transformSync: (
    input: string,
    options: { loader: 'ts' | 'tsx'; jsx?: 'automatic'; format?: 'esm' }
  ) => { code: string };
};
const acorn = require('acorn') as {
  parse: (
    code: string,
    options: { ecmaVersion: 'latest'; sourceType: 'module'; locations: boolean }
  ) => AstNode;
};

interface AstNode {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number; column: number } };
  [key: string]: unknown;
}

const SYNC_CALLBACK_METHODS = new Set([
  'filter',
  'map',
  'find',
  'findIndex',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'sort',
  'forEach',
  'flatMap',
]);

const SYNC_REACT_HOOKS = new Set(['useMemo']);

function collectSrcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSrcFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function collectPatternNames(node: AstNode | null | undefined, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  switch (node.type) {
    case 'Identifier':
      out.push(String(node.name));
      break;
    case 'ObjectPattern':
      for (const prop of (node.properties as AstNode[]) || []) {
        collectPatternNames((prop.value as AstNode) || (prop.argument as AstNode), out);
      }
      break;
    case 'ArrayPattern':
      for (const el of (node.elements as Array<AstNode | null>) || []) {
        if (el) collectPatternNames(el, out);
      }
      break;
    case 'AssignmentPattern':
      collectPatternNames(node.left as AstNode, out);
      break;
    case 'RestElement':
      collectPatternNames(node.argument as AstNode, out);
      break;
  }
  return out;
}

function isAstNode(val: unknown): val is AstNode {
  return Boolean(val && typeof val === 'object' && typeof (val as AstNode).type === 'string');
}

function isSynchronousCallback(fnNode: AstNode, parent: AstNode | null): boolean {
  if (!parent || parent.type !== 'CallExpression') return false;
  const args = (parent.arguments as AstNode[]) || [];
  if (!args.includes(fnNode)) return false;
  const callee = parent.callee as AstNode;
  if (callee.type === 'Identifier' && SYNC_REACT_HOOKS.has(String(callee.name))) {
    return true;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    isAstNode(callee.property) &&
    callee.property.type === 'Identifier' &&
    SYNC_CALLBACK_METHODS.has(String(callee.property.name))
  ) {
    return true;
  }
  return false;
}

function scanLexicalScopeForTdz(
  scopeNode: AstNode,
  statements: AstNode[],
  relPath: string,
  violations: string[]
) {
  const lexicalDecls = new Map<string, { declStart: number; initEnd: number; line: number }>();

  for (const stmt of statements) {
    if (stmt.type === 'VariableDeclaration' && (stmt.kind === 'const' || stmt.kind === 'let')) {
      for (const decl of (stmt.declarations as AstNode[]) || []) {
        const names = collectPatternNames(decl.id as AstNode);
        for (const name of names) {
          if (!lexicalDecls.has(name)) {
            lexicalDecls.set(name, {
              declStart: decl.start,
              initEnd: decl.end,
              line: decl.loc?.start.line ?? 0,
            });
          }
        }
      }
    } else if (stmt.type === 'ClassDeclaration' && isAstNode(stmt.id)) {
      const name = String(stmt.id.name);
      if (!lexicalDecls.has(name)) {
        lexicalDecls.set(name, {
          declStart: stmt.start,
          initEnd: stmt.end,
          line: stmt.loc?.start.line ?? 0,
        });
      }
    } else if (
      stmt.type === 'ExportNamedDeclaration' &&
      isAstNode(stmt.declaration) &&
      stmt.declaration.type === 'VariableDeclaration' &&
      (stmt.declaration.kind === 'const' || stmt.declaration.kind === 'let')
    ) {
      for (const decl of (stmt.declaration.declarations as AstNode[]) || []) {
        const names = collectPatternNames(decl.id as AstNode);
        for (const name of names) {
          if (!lexicalDecls.has(name)) {
            lexicalDecls.set(name, {
              declStart: decl.start,
              initEnd: decl.end,
              line: decl.loc?.start.line ?? 0,
            });
          }
        }
      }
    }
  }

  function visitSync(node: AstNode, parent: AstNode | null, shadowed: Set<string>) {
    if (!isAstNode(node)) return;

    // Skip TypeScript-only / non-evaluated nodes and nested deferred function bodies
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      if (!isSynchronousCallback(node, parent)) {
        return;
      }
      const nextShadowed = new Set(shadowed);
      for (const param of (node.params as AstNode[]) || []) {
        for (const name of collectPatternNames(param)) nextShadowed.add(name);
      }
      if (isAstNode(node.body)) {
        visitSync(node.body, node, nextShadowed);
      }
      return;
    }

    if (node.type === 'BlockStatement' && node !== scopeNode) {
      const innerShadowed = new Set(shadowed);
      for (const stmt of (node.body as AstNode[]) || []) {
        if (stmt.type === 'VariableDeclaration' && (stmt.kind === 'const' || stmt.kind === 'let')) {
          for (const decl of (stmt.declarations as AstNode[]) || []) {
            for (const name of collectPatternNames(decl.id as AstNode)) innerShadowed.add(name);
          }
        }
      }
      for (const stmt of (node.body as AstNode[]) || []) {
        visitSync(stmt, node, innerShadowed);
      }
      return;
    }

    if (node.type === 'Identifier') {
      const name = String(node.name);
      if (shadowed.has(name)) return;

      // Ignore property keys, member property names (non-computed), and declaration target LHS
      if (parent) {
        if (parent.type === 'MemberExpression' && !parent.computed && parent.property === node) {
          return;
        }
        if (parent.type === 'Property' && !parent.computed && parent.key === node) {
          return;
        }
        if (parent.type === 'VariableDeclarator' && parent.id === node) {
          return;
        }
        if (parent.type === 'ImportSpecifier' || parent.type === 'ImportDefaultSpecifier') {
          return;
        }
        if (
          parent.type === 'UpdateExpression' ||
          (parent.type === 'AssignmentExpression' && parent.left === node)
        ) {
          // Even assigning to a variable in TDZ throws ReferenceError
        }
      }

      const decl = lexicalDecls.get(name);
      if (decl && node.start < decl.initEnd && node.start < decl.declStart) {
        violations.push(
          `${relPath}: '${name}' read synchronously at JS line ${node.loc?.start.line ?? '?'} before declaration at JS line ${decl.line}`
        );
      }
      return;
    }

    for (const [key, val] of Object.entries(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (isAstNode(item)) visitSync(item, node, shadowed);
        }
      } else if (isAstNode(val)) {
        visitSync(val, node, shadowed);
      }
    }
  }

  for (const stmt of statements) {
    visitSync(stmt, scopeNode, new Set());
  }
}

function walkAllScopes(root: AstNode, relPath: string, violations: string[]) {
  if (!isAstNode(root)) return;
  if (root.type === 'Program' || root.type === 'BlockStatement') {
    const body = (root.body as AstNode[]) || [];
    scanLexicalScopeForTdz(root, body, relPath, violations);
  }
  for (const [key, val] of Object.entries(root)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (isAstNode(item)) walkAllScopes(item, relPath, violations);
      }
    } else if (isAstNode(val)) {
      walkAllScopes(val, relPath, violations);
    }
  }
}

test('zero synchronous TDZ reads before declaration across all src/**/*.ts(x)', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const files = collectSrcFiles(srcRoot);
  assert.ok(files.length > 10, 'Expected source files under src/');

  const violations: string[] = [];
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const loader = filePath.endsWith('.tsx') ? 'tsx' : 'ts';
    const transformed = esbuild.transformSync(raw, {
      loader,
      jsx: 'automatic',
      format: 'esm',
    });
    const ast = acorn.parse(transformed.code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true,
    });
    const relPath = path.relative(process.cwd(), filePath);
    walkAllScopes(ast, relPath, violations);
  }

  assert.deepEqual(violations, []);
});

test('toDate and date formatters never throw on Invalid Date or malformed inputs', () => {
  const invalid = new Date('invalid-date');
  assert.equal(isValidDate(invalid), false);
  assert.equal(isValidDate(new Date()), true);

  // toDate fallbacks always return valid Date
  assert.equal(isValidDate(toDate(invalid)), true);
  assert.equal(isValidDate(toDate(null)), true);
  assert.equal(isValidDate(toDate(undefined)), true);
  assert.equal(isValidDate(toDate('not-a-date')), true);
  assert.equal(
    isValidDate(
      toDate({
        toDate: () => new Date(Number.NaN),
      })
    ),
    true
  );
  assert.equal(
    isValidDate(
      toDate({
        toDate: () => {
          throw new Error('corrupt timestamp');
        },
      })
    ),
    true
  );

  // Valid timestamp still preserves exact instant
  const exact = new Date('2026-11-20T12:30:00Z');
  assert.equal(toDate(exact).getTime(), exact.getTime());
  assert.equal(toDate({ toDate: () => exact }).getTime(), exact.getTime());

  // Formatters do not throw RangeError on Invalid Date
  assert.equal(formatDateTime(invalid, 'ar'), 'غير محدد');
  assert.equal(formatDateTime(invalid, 'en'), 'N/A');
  assert.equal(formatDateOnly(invalid, 'ar'), 'غير محدد');
  assert.equal(formatDateOnly(invalid, 'en'), 'N/A');
  assert.equal(formatRelativeTimeAgo(invalid, 'ar'), 'الآن');
  assert.equal(formatRelativeTimeAgo(invalid, 'en', Number.NaN), 'Just now');
});

test('listing expiry helpers handle active, expired, and Invalid Date expires_at safely', (t) => {
  const nowMs = Date.UTC(2026, 10, 26, 12, 0, 0);
  t.mock.timers.enable({ apis: ['Date'], now: nowMs });
  const future = new Date(nowMs + 3 * 86_400_000);
  const past = new Date(nowMs - 60_000);
  const soon = new Date(nowMs + 2 * 3_600_000);
  const invalidDate = new Date('bad');

  assert.equal(isListingExpired({ expires_at: future }, nowMs), false);
  assert.equal(isListingExpired({ expires_at: past }, nowMs), true);
  assert.equal(isListingExpired({ expires_at: invalidDate }, nowMs), false);
  assert.equal(isListingExpired({ expires_at: future }, Number.NaN), false);

  assert.equal(getListingRemainingDays({ expires_at: invalidDate }, nowMs), null);
  assert.equal(getListingRemainingDays({ expires_at: future }, nowMs), 3);
  assert.equal(getListingRemainingDays({ expires_at: past }, nowMs), 0);

  assert.equal(
    isListingExpiringSoon(
      { listing_tier: 'monthly', duration_days: 30, expires_at: invalidDate },
      nowMs
    ),
    false
  );
  assert.equal(
    isListingExpiringSoon(
      { listing_tier: 'monthly', duration_days: 30, expires_at: future },
      nowMs
    ),
    true
  );

  const delay = getNextListingExpiryDelayMs(
    [
      { status: 'active', expires_at: invalidDate },
      { status: 'active', expires_at: soon },
    ],
    nowMs
  );
  assert.ok(typeof delay === 'number' && delay > 0);
});
