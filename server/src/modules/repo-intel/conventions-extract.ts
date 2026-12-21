/**
 * conventions-extract — pure, in-memory extraction helpers.
 *
 * Each function accepts the raw DB rows returned by getConventionsSummaryRows
 * and returns an array of human-readable observation strings. No I/O, no DB
 * imports, no side effects — only regex pattern-counting over name/path fields.
 */
import type { FullSymbolRow } from './repository.js';

export interface ConventionInput {
  symbols: FullSymbolRow[];
  filePaths: string[];
  endpointCount: number;
}

// ---------------------------------------------------------------------------
// Naming patterns
// ---------------------------------------------------------------------------

/**
 * Counts:
 * - React hook names (`use[A-Z]...` prefix, camelCase)
 * - PascalCase symbol names (components, classes, types)
 * - kebab-case file paths (e.g. `my-component.tsx`)
 */
export function extractNamingPatterns(input: ConventionInput): string[] {
  const { symbols, filePaths } = input;
  if (symbols.length === 0 && filePaths.length === 0) return [];

  const observations: string[] = [];

  const hookCount = symbols.filter((s) => /^use[A-Z]/.test(s.name)).length;
  if (hookCount > 0) {
    observations.push(`React hooks use camelCase (useXxx): ${hookCount} found`);
  }

  const pascalCount = symbols.filter((s) => /^[A-Z][a-z]/.test(s.name)).length;
  if (pascalCount > 0) {
    observations.push(`PascalCase symbols (components/classes): ${pascalCount} found`);
  }

  const kebabCount = filePaths.filter((p) => {
    const basename = p.split('/').pop() ?? p;
    return /^[a-z][a-z0-9]*(-[a-z0-9]+)+\.(ts|tsx|js|jsx|mts|cts)$/.test(basename);
  }).length;
  if (kebabCount > 0) {
    observations.push(`kebab-case file names: ${kebabCount} found`);
  }

  return observations;
}

// ---------------------------------------------------------------------------
// File structure patterns
// ---------------------------------------------------------------------------

/**
 * Counts:
 * - `index.ts` / `index.tsx` barrel files
 * - colocated test files (`.test.` / `.spec.` in file paths)
 * - `_components/` folders (Next.js-style private component dirs)
 */
export function extractFileStructurePatterns(input: ConventionInput): string[] {
  const { filePaths } = input;
  if (filePaths.length === 0) return [];

  const observations: string[] = [];

  const barrelCount = filePaths.filter((p) => {
    const basename = p.split('/').pop() ?? p;
    return basename === 'index.ts' || basename === 'index.tsx' || basename === 'index.js';
  }).length;
  if (barrelCount > 0) {
    observations.push(`index.ts barrel files: ${barrelCount} found`);
  }

  const testCount = filePaths.filter((p) => /\.test\.|\.spec\./.test(p)).length;
  if (testCount > 0) {
    observations.push(`colocated test files (.test./.spec.): ${testCount} found`);
  }

  const componentFolderCount = filePaths.filter((p) => p.includes('/_components/')).length;
  if (componentFolderCount > 0) {
    observations.push(`_components/ folders (private component dirs): ${componentFolderCount} files inside`);
  }

  return observations;
}

// ---------------------------------------------------------------------------
// Import patterns
// ---------------------------------------------------------------------------

/**
 * Counts:
 * - `.ts` vs `.tsx` file distribution
 * - presence of path-alias-style paths (paths that start with `@` or `~`)
 */
export function extractImportPatterns(input: ConventionInput): string[] {
  const { filePaths } = input;
  if (filePaths.length === 0) return [];

  const observations: string[] = [];

  const tsCount = filePaths.filter((p) => p.endsWith('.ts') && !p.endsWith('.d.ts')).length;
  const tsxCount = filePaths.filter((p) => p.endsWith('.tsx')).length;

  if (tsCount > 0 || tsxCount > 0) {
    observations.push(
      `TypeScript file distribution: ${tsCount} .ts files, ${tsxCount} .tsx files`,
    );
  }

  // A path alias in an import path would appear as `@something/...` or `~/...`.
  // We detect it via symbol paths that start with these prefixes (they come from
  // import-graph edges where the path was canonicalised from an alias).
  const aliasCount = filePaths.filter((p) => /^(@|~\/|~[a-z])/.test(p)).length;
  if (aliasCount > 0) {
    observations.push(`Path aliases in imports: ${aliasCount} aliased paths detected`);
  }

  return observations;
}

// ---------------------------------------------------------------------------
// Test file patterns
// ---------------------------------------------------------------------------

/**
 * Counts:
 * - `.test.ts` files
 * - `.test.tsx` files
 * - `.spec.ts` / `.spec.tsx` files
 * - files inside `__tests__/` directories
 */
export function extractTestFilePatterns(input: ConventionInput): string[] {
  const { filePaths } = input;
  if (filePaths.length === 0) return [];

  const observations: string[] = [];

  const dotTestTs = filePaths.filter((p) => /\.test\.ts$/.test(p)).length;
  if (dotTestTs > 0) {
    observations.push(`.test.ts files: ${dotTestTs} found`);
  }

  const dotTestTsx = filePaths.filter((p) => /\.test\.tsx$/.test(p)).length;
  if (dotTestTsx > 0) {
    observations.push(`.test.tsx files: ${dotTestTsx} found`);
  }

  const specCount = filePaths.filter((p) => /\.spec\.(ts|tsx)$/.test(p)).length;
  if (specCount > 0) {
    observations.push(`.spec.ts(x) files: ${specCount} found`);
  }

  const testsDir = filePaths.filter((p) => p.includes('/__tests__/')).length;
  if (testsDir > 0) {
    observations.push(`__tests__/ directory pattern: ${testsDir} files found`);
  }

  return observations;
}

// ---------------------------------------------------------------------------
// Error handling patterns
// ---------------------------------------------------------------------------

/**
 * Counts exported symbols whose names end in `Error` or `Exception`, or whose
 * names are exactly `Error`-like identifiers. Signals intentional error class
 * conventions.
 */
export function extractErrorHandlingPatterns(input: ConventionInput): string[] {
  const { symbols } = input;
  if (symbols.length === 0) return [];

  const observations: string[] = [];

  const errorClassCount = symbols.filter(
    (s) => s.exported && (/Error$/.test(s.name) || /Exception$/.test(s.name)),
  ).length;
  if (errorClassCount > 0) {
    observations.push(
      `Exported error classes (*Error / *Exception): ${errorClassCount} found`,
    );
  }

  // Symbols named exactly `Error` are likely re-exports or base classes.
  const namedError = symbols.filter((s) => s.name === 'Error').length;
  if (namedError > 0) {
    observations.push(`Re-exported Error symbol: ${namedError} found`);
  }

  return observations;
}
