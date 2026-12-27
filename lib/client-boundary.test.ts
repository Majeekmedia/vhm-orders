import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The client-boundary guard.
 *
 * ## The incident this exists for (2026-12-27)
 *
 * The console layout (a server component) called `bottomNavIcon()`, a helper exported
 * from `bottom-nav.tsx`, which is a `'use client'` module. In Next, **every export of a
 * client module is a client reference** - the server cannot call it, only render it as
 * a component or pass it as a prop. So every `/console/*` page returned HTTP 500 with
 * "Attempted to call bottomNavIcon() from the server but bottomNavIcon is on the client".
 *
 * The cruel part: `tsc` was clean, the unit suite was green and `next build` **succeeded**
 * - the error only happens when a request renders the page. The site was down on the
 * next deploy and the first anyone knew was a user reloading the page.
 *
 * Since the compiler cannot catch it, this test walks `app/` and catches it statically:
 * for every server module that imports a named function from a client module, the
 * function must be rendered (<Foo />) or passed as a prop - never called as `foo(...)`.
 */

const APP_ROOT = join(process.cwd(), 'app');

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (/\.(tsx|ts)$/.test(entry)) found.push(full);
  }
  return found;
}

function isClientModule(source: string): boolean {
  // The directive must be in the leading directive prologue (first few non-empty lines).
  const head = source.split('\n').slice(0, 5).join('\n');
  return /^\s*['"]use client['"]\s*;?\s*$/m.test(head);
}

/** Strip comments so a call mentioned in prose does not read as a call in code. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** Named function/const exports of a module (what a client reference would cover). */
function namedExports(source: string): Set<string> {
  const names = new Set<string>();
  const matches = source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm);
  for (const match of matches) names.add(match[1]!);
  return names;
}

/** Named imports in a source file, resolved to absolute module paths. */
function namedImports(source: string, filePath: string): { modulePath: string; names: string[] }[] {
  const result: { modulePath: string; names: string[] }[] = [];
  const importPattern = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g;

  for (const match of source.matchAll(importPattern)) {
    const clause = match[1]!;
    const specifier = match[2]!;
    // `import type { ... }` is erased at compile time and is never a runtime reference.
    if (/^import\s+type\s/.test(match[0])) continue;

    const names: string[] = [];
    for (const piece of clause.split(',')) {
      const trimmed = piece.trim();
      if (trimmed === '' || trimmed.startsWith('type ')) continue;
      // `foo as bar` -> the imported name is `foo`
      names.push(trimmed.split(/\s+as\s+/)[0]!.trim());
    }
    if (names.length === 0) continue;

    if (!specifier.startsWith('.')) continue; // alias or package: not a client-module path we resolve here

    let resolved = resolve(dirname(filePath), specifier);
    if (!existsSync(resolved)) {
      for (const candidate of [`${resolved}.tsx`, `${resolved}.ts`, join(resolved, 'index.tsx'), join(resolved, 'index.ts')]) {
        if (existsSync(candidate)) {
          resolved = candidate;
          break;
        }
      }
    }
    result.push({ modulePath: resolved, names });
  }

  return result;
}

describe('server components must not CALL a function exported from a client module', () => {
  const files = walk(APP_ROOT);
  const clientModules = new Map<string, Set<string>>();

  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (isClientModule(source)) {
      clientModules.set(resolve(file), namedExports(source));
    }
  }

  it('found some client modules to check (the walk is not silently empty)', () => {
    expect(clientModules.size).toBeGreaterThan(10);
  });

  it('no server module calls a client-exported function', () => {
    const violations: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      if (isClientModule(source)) continue; // a client module may freely call its own helpers

      const body = stripComments(source);
      // Remove import statements so the imported name in the clause is not read as a call.
      const bodyWithoutImports = body.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?$/gm, '');

      for (const { modulePath, names } of namedImports(body, file)) {
        const exported = clientModules.get(resolve(modulePath));
        if (!exported) continue;

        for (const name of names) {
          if (!exported.has(name)) continue;

          /*
           * A client export may be RENDERED (`<Foo />`) or passed as a prop. What it must
           * never be is CALLED: `foo(`, `await foo(`, `foo?.(` - anything where the name
           * starts a call expression.
           *
           * The negative lookbehind for `<` keeps the JSX form `<Foo` out, and requiring
           * an opening paren right after the name keeps a prop reference `foo={...}` out.
           */
          const callPattern = new RegExp(`(?<![<\\w.$])${name}\\s*\\(`);
          if (callPattern.test(bodyWithoutImports)) {
            violations.push(
              `${relative(process.cwd(), file)} calls ${name}() which is a client export of ${relative(process.cwd(), modulePath)}`,
            );
          }
        }
      }
    }

    expect(
      violations,
      `A server component called a function exported from a 'use client' module. That compiles and builds, but 500s every request. Move the function into a shared non-client module, or compute the value inside the client component:\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
