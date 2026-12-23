// Title, lobby and Game Master screens must not download Three.js (~600 kB): nothing App imports statically may use it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const file = (base: string) =>
  [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => existsSync(p) && statSync(p).isFile());

test('the first load does not reach three through a static import', () => {
  const seen = new Set<string>();
  const offenders: string[] = [];
  const walk = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    // Static imports and re-exports only: `import type` is erased, and import() is its own chunk.
    for (const [, spec] of readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;'"]*?\bfrom\s+)?['"]([^'"]+)['"]/gm)) {
      if (spec === 'three' || spec.startsWith('three/')) offenders.push(path.replace(`${process.cwd()}/`, ''));
      else if (spec.startsWith('.') && !spec.endsWith('.css')) {
        const next = file(resolve(dirname(path), spec));
        if (next) walk(next);
      }
    }
  };
  walk(resolve('src/App.tsx'));
  assert.ok(seen.size > 30, `walked only ${seen.size} files`);
  assert.deepEqual(offenders, []);
});
