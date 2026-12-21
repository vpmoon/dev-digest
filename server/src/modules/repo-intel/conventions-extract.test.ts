import { describe, it, expect } from 'vitest';
import {
  extractNamingPatterns,
  extractFileStructurePatterns,
  extractImportPatterns,
  extractTestFilePatterns,
  extractErrorHandlingPatterns,
  type ConventionInput,
} from './conventions-extract.js';
import type { FullSymbolRow } from './repository.js';

function makeSymbol(overrides: Partial<FullSymbolRow>): FullSymbolRow {
  return {
    path: 'src/foo.ts',
    name: 'foo',
    kind: 'function',
    line: 1,
    endLine: 10,
    exported: true,
    signature: null,
    ...overrides,
  };
}

const EMPTY_INPUT: ConventionInput = { symbols: [], filePaths: [], endpointCount: 0 };

// ---------------------------------------------------------------------------
// extractNamingPatterns
// ---------------------------------------------------------------------------
describe('extractNamingPatterns', () => {
  it('returns empty array for empty input', () => {
    expect(extractNamingPatterns(EMPTY_INPUT)).toEqual([]);
  });

  it('detects React hook names (useXxx)', () => {
    const input: ConventionInput = {
      symbols: [
        makeSymbol({ name: 'useAuth' }),
        makeSymbol({ name: 'useRepo' }),
        makeSymbol({ name: 'fetchData' }),
      ],
      filePaths: [],
      endpointCount: 0,
    };
    const result = extractNamingPatterns(input);
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((s) => s.includes('React hooks') && s.includes('2'))).toBe(true);
  });

  it('detects PascalCase symbols', () => {
    const input: ConventionInput = {
      symbols: [makeSymbol({ name: 'UserService' }), makeSymbol({ name: 'PrList' })],
      filePaths: [],
      endpointCount: 0,
    };
    const result = extractNamingPatterns(input);
    expect(result.some((s) => s.includes('PascalCase') && s.includes('2'))).toBe(true);
  });

  it('detects kebab-case file names', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/my-component.tsx', 'src/user-list.ts', 'src/fooBar.ts'],
      endpointCount: 0,
    };
    const result = extractNamingPatterns(input);
    expect(result.some((s) => s.includes('kebab-case') && s.includes('2'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// extractFileStructurePatterns
// ---------------------------------------------------------------------------
describe('extractFileStructurePatterns', () => {
  it('returns empty array for empty input', () => {
    expect(extractFileStructurePatterns(EMPTY_INPUT)).toEqual([]);
  });

  it('detects barrel index files', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/components/index.ts', 'src/lib/index.ts', 'src/app.ts'],
      endpointCount: 0,
    };
    const result = extractFileStructurePatterns(input);
    expect(result.some((s) => s.includes('barrel') && s.includes('2'))).toBe(true);
  });

  it('detects colocated test files', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/foo.ts', 'src/foo.test.ts', 'src/bar.spec.ts'],
      endpointCount: 0,
    };
    const result = extractFileStructurePatterns(input);
    expect(result.some((s) => s.includes('test files') && s.includes('2'))).toBe(true);
  });

  it('detects _components/ folders', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/app/_components/Header.tsx', 'src/app/_components/Footer.tsx'],
      endpointCount: 0,
    };
    const result = extractFileStructurePatterns(input);
    expect(result.some((s) => s.includes('_components'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// extractImportPatterns
// ---------------------------------------------------------------------------
describe('extractImportPatterns', () => {
  it('returns empty array for empty input', () => {
    expect(extractImportPatterns(EMPTY_INPUT)).toEqual([]);
  });

  it('reports .ts and .tsx file distribution', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/a.ts', 'src/b.ts', 'src/c.tsx'],
      endpointCount: 0,
    };
    const result = extractImportPatterns(input);
    expect(result.some((s) => s.includes('.ts files') && s.includes('.tsx files'))).toBe(true);
    expect(result.some((s) => s.includes('2 .ts'))).toBe(true);
    expect(result.some((s) => s.includes('1 .tsx'))).toBe(true);
  });

  it('detects path aliases starting with @', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['@devdigest/shared/index', 'src/app.ts'],
      endpointCount: 0,
    };
    const result = extractImportPatterns(input);
    expect(result.some((s) => s.includes('Path aliases') && s.includes('1'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// extractTestFilePatterns
// ---------------------------------------------------------------------------
describe('extractTestFilePatterns', () => {
  it('returns empty array for empty input', () => {
    expect(extractTestFilePatterns(EMPTY_INPUT)).toEqual([]);
  });

  it('detects .test.ts files', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/foo.test.ts', 'src/bar.test.ts'],
      endpointCount: 0,
    };
    const result = extractTestFilePatterns(input);
    expect(result.some((s) => s.includes('.test.ts') && s.includes('2'))).toBe(true);
  });

  it('detects .test.tsx files', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/Foo.test.tsx'],
      endpointCount: 0,
    };
    const result = extractTestFilePatterns(input);
    expect(result.some((s) => s.includes('.test.tsx') && s.includes('1'))).toBe(true);
  });

  it('detects .spec.ts files', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/foo.spec.ts', 'src/bar.spec.tsx'],
      endpointCount: 0,
    };
    const result = extractTestFilePatterns(input);
    expect(result.some((s) => s.includes('.spec.ts') && s.includes('2'))).toBe(true);
  });

  it('detects __tests__/ directory pattern', () => {
    const input: ConventionInput = {
      symbols: [],
      filePaths: ['src/__tests__/foo.ts', 'src/__tests__/bar.ts'],
      endpointCount: 0,
    };
    const result = extractTestFilePatterns(input);
    expect(result.some((s) => s.includes('__tests__') && s.includes('2'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// extractErrorHandlingPatterns
// ---------------------------------------------------------------------------
describe('extractErrorHandlingPatterns', () => {
  it('returns empty array for empty input', () => {
    expect(extractErrorHandlingPatterns(EMPTY_INPUT)).toEqual([]);
  });

  it('detects exported symbols ending in Error', () => {
    const input: ConventionInput = {
      symbols: [
        makeSymbol({ name: 'NotFoundError', exported: true }),
        makeSymbol({ name: 'ValidationError', exported: true }),
        makeSymbol({ name: 'fetchData', exported: false }),
      ],
      filePaths: [],
      endpointCount: 0,
    };
    const result = extractErrorHandlingPatterns(input);
    expect(result.some((s) => s.includes('*Error') && s.includes('2'))).toBe(true);
  });

  it('detects exported symbols ending in Exception', () => {
    const input: ConventionInput = {
      symbols: [makeSymbol({ name: 'NetworkException', exported: true })],
      filePaths: [],
      endpointCount: 0,
    };
    const result = extractErrorHandlingPatterns(input);
    expect(result.some((s) => s.includes('*Exception') || s.includes('*Error'))).toBe(true);
  });

  it('does not count unexported error symbols', () => {
    const input: ConventionInput = {
      symbols: [makeSymbol({ name: 'InternalError', exported: false })],
      filePaths: [],
      endpointCount: 0,
    };
    const result = extractErrorHandlingPatterns(input);
    // The unexported symbol should not appear in results.
    expect(result.every((s) => !s.includes('1'))).toBe(true);
  });
});
