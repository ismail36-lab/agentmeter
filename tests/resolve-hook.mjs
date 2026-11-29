import { existsSync, statSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import esbuild from 'esbuild';

const projectRoot = path.resolve(fileURLToPath(import.meta.url), '../../');

function findCandidate(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    basePath + '.js',
    basePath + '.mjs',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  for (const cand of candidates) {
    if (existsSync(cand) && !statSync(cand).isDirectory()) {
      return pathToFileURL(cand).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') {
    return {
      format: 'module',
      shortCircuit: true,
      url: 'data:text/javascript,export default {};',
    };
  }

  if (specifier === 'next/headers') {
    const mockCode = `
      export async function cookies() {
        return {
          get: () => undefined,
          getAll: () => [],
          set: () => {},
          has: () => false,
          delete: () => {},
        };
      }
      export async function headers() {
        return new Headers();
      }
    `;
    return {
      format: 'module',
      shortCircuit: true,
      url: 'data:text/javascript,' + encodeURIComponent(mockCode),
    };
  }

  let target = specifier;

  if (specifier.startsWith('@/')) {
    const rel = specifier.slice(2);
    const basePath = path.join(projectRoot, rel);
    const found = findCandidate(basePath);
    if (found) return nextResolve(found, context);
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    if (context.parentURL) {
      const parentPath = fileURLToPath(context.parentURL);
      const basePath = path.resolve(path.dirname(parentPath), specifier);
      const found = findCandidate(basePath);
      if (found) return nextResolve(found, context);
    }
  } else {
    // Bare specifier or package subpath (e.g. 'next/server')
    const nodeModulesPath = path.join(projectRoot, 'node_modules', specifier);
    const found = findCandidate(nodeModulesPath);
    if (found) return nextResolve(found, context);
  }

  return nextResolve(target, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && (url.endsWith('.tsx') || url.endsWith('.ts'))) {
    const filePath = fileURLToPath(url);
    const rawSource = readFileSync(filePath, 'utf8');
    const { code } = esbuild.transformSync(rawSource, {
      loader: url.endsWith('.tsx') ? 'tsx' : 'ts',
      format: 'esm',
      target: 'es2022',
      jsx: 'automatic',
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: code,
    };
  }
  return nextLoad(url, context);
}
