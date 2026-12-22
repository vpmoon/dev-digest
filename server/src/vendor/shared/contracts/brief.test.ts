import { describe, it, expect } from 'vitest';
import {
  Intent,
  IntentConfidence,
  PrIntentRecord,
  SmartDiffRole,
  RawRisk,
  RawReviewFocusItem,
  PrBriefLlmOutput,
  StrictRisk,
  ReviewFocusItem,
  PrBriefRecord,
} from '../index.js';

describe('Intent schema', () => {
  it('parses with summary and all new optional fields (REQ-4)', () => {
    const result = Intent.parse({
      summary: 'Add authentication middleware',
      in_scope: ['server/middleware.ts'],
      out_of_scope: ['client/'],
      in_scope_paths: ['server/**'],
      out_of_scope_paths: ['client/**'],
      change_type: 'feat',
      acceptance_criteria: ['JWT tokens are validated', 'Expired tokens return 401'],
      confidence: 'high',
      confidence_reasoning: 'PR body is detailed and matches the diff',
      sparse: false,
    });
    expect(result.summary).toBe('Add authentication middleware');
    expect(result.confidence).toBe('high');
    expect(result.sparse).toBe(false);
    expect(result.change_type).toBe('feat');
    expect(result.acceptance_criteria).toHaveLength(2);
    expect(result.in_scope_paths).toEqual(['server/**']);
    expect(result.out_of_scope_paths).toEqual(['client/**']);
  });

  it('parses a minimal Intent (all new fields absent — backward compat)', () => {
    const result = Intent.parse({
      summary: 'Fix typo',
      in_scope: [],
      out_of_scope: [],
    });
    expect(result.summary).toBe('Fix typo');
    expect(result.confidence).toBeUndefined();
    expect(result.change_type).toBeUndefined();
    expect(result.sparse).toBeUndefined();
    expect(result.acceptance_criteria).toBeUndefined();
    expect(result.confidence_reasoning).toBeUndefined();
  });

  it('rejects old field name `intent` (renamed to `summary`)', () => {
    // The old `intent` field is no longer valid
    const result = Intent.safeParse({
      intent: 'Old format',
      in_scope: [],
      out_of_scope: [],
    });
    // fails because `summary` is required
    expect(result.success).toBe(false);
  });

  it('parses Intent with sparse:true and low confidence', () => {
    const result = Intent.parse({
      summary: 'Unknown intent',
      in_scope: [],
      out_of_scope: [],
      sparse: true,
      confidence: 'low',
      acceptance_criteria: [],
      confidence_reasoning: 'PR body is missing',
    });
    expect(result.sparse).toBe(true);
    expect(result.confidence).toBe('low');
    expect(result.acceptance_criteria).toHaveLength(0);
  });

  it('rejects Intent with an invalid confidence value', () => {
    expect(() =>
      Intent.parse({
        summary: 'x',
        in_scope: [],
        out_of_scope: [],
        confidence: 'very-high', // invalid
      }),
    ).toThrow();
  });
});

describe('IntentConfidence enum', () => {
  it('accepts high, medium, low', () => {
    expect(IntentConfidence.parse('high')).toBe('high');
    expect(IntentConfidence.parse('medium')).toBe('medium');
    expect(IntentConfidence.parse('low')).toBe('low');
  });

  it('rejects unknown values', () => {
    expect(() => IntentConfidence.parse('critical')).toThrow();
  });
});

describe('PrIntentRecord', () => {
  it('extends Intent with pr_id', () => {
    const result = PrIntentRecord.parse({
      pr_id: 'abc-123',
      summary: 'Add feature',
      in_scope: ['src/'],
      out_of_scope: [],
      confidence: 'medium',
    });
    expect(result.pr_id).toBe('abc-123');
    expect(result.summary).toBe('Add feature');
    expect(result.confidence).toBe('medium');
  });

  it('requires pr_id', () => {
    expect(() =>
      PrIntentRecord.parse({
        summary: 'x',
        in_scope: [],
        out_of_scope: [],
      }),
    ).toThrow();
  });
});

describe('SmartDiffRole enum (REQ-1)', () => {
  it('accepts new role: tests', () => {
    expect(SmartDiffRole.parse('tests')).toBe('tests');
  });

  it('accepts new role: docs', () => {
    expect(SmartDiffRole.parse('docs')).toBe('docs');
  });

  it('accepts existing roles: core, wiring, boilerplate', () => {
    expect(SmartDiffRole.parse('core')).toBe('core');
    expect(SmartDiffRole.parse('wiring')).toBe('wiring');
    expect(SmartDiffRole.parse('boilerplate')).toBe('boilerplate');
  });

  it('rejects unknown role', () => {
    expect(SmartDiffRole.safeParse('unknown').success).toBe(false);
  });
});

// ---- PR Brief LLM schemas (S1 / REQ-4) ----

describe('RawRisk — lenient schema', () => {
  it('accepts RawRisk with file_refs present', () => {
    const result = RawRisk.parse({
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live key committed.',
      severity: 'high',
      file_refs: ['src/config.ts'],
    });
    expect(result.file_refs).toEqual(['src/config.ts']);
  });

  it('accepts RawRisk with empty file_refs array (lenient)', () => {
    const result = RawRisk.parse({
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live key committed.',
      severity: 'high',
      file_refs: [],
    });
    expect(result.file_refs).toEqual([]);
  });

  it('accepts RawRisk without file_refs (lenient)', () => {
    const result = RawRisk.parse({
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live key committed.',
      severity: 'high',
    });
    expect(result.file_refs).toBeUndefined();
  });
});

describe('RawReviewFocusItem — lenient schema', () => {
  it('accepts item with file and line', () => {
    const result = RawReviewFocusItem.parse({
      file: 'src/auth.ts',
      line: 42,
      reason: 'Missing token validation',
    });
    expect(result.file).toBe('src/auth.ts');
    expect(result.line).toBe(42);
  });

  it('accepts item without file (lenient)', () => {
    const result = RawReviewFocusItem.parse({
      reason: 'Review this carefully',
    });
    expect(result.file).toBeUndefined();
    expect(result.line).toBeUndefined();
  });

  it('accepts item without line (lenient)', () => {
    const result = RawReviewFocusItem.parse({
      file: 'src/auth.ts',
      reason: 'Review this carefully',
    });
    expect(result.file).toBe('src/auth.ts');
    expect(result.line).toBeUndefined();
  });
});

describe('StrictRisk — strict schema', () => {
  it('accepts StrictRisk with non-empty file_refs', () => {
    const result = StrictRisk.parse({
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live key committed.',
      severity: 'high',
      file_refs: ['src/config.ts'],
    });
    expect(result.file_refs).toHaveLength(1);
  });

  it('rejects StrictRisk with empty file_refs', () => {
    expect(() =>
      StrictRisk.parse({
        kind: 'security',
        title: 'Hardcoded secret',
        explanation: 'Live key committed.',
        severity: 'high',
        file_refs: [],
      }),
    ).toThrow();
  });
});

describe('ReviewFocusItem — strict schema', () => {
  it('accepts item with file and line', () => {
    const result = ReviewFocusItem.parse({
      file: 'src/auth.ts',
      line: 42,
      reason: 'Missing token validation',
    });
    expect(result.file).toBe('src/auth.ts');
    expect(result.line).toBe(42);
  });

  it('rejects item without file', () => {
    expect(() =>
      ReviewFocusItem.parse({
        line: 42,
        reason: 'Missing token validation',
      }),
    ).toThrow();
  });
});

describe('PrBriefLlmOutput — lenient schema', () => {
  it('parses valid LLM output', () => {
    const result = PrBriefLlmOutput.parse({
      summary: 'This PR adds rate limiting.',
      risk_areas: [
        { kind: 'security', title: 'Secret', explanation: 'x', severity: 'high' },
      ],
      review_focus: [
        { reason: 'Look here' },
      ],
    });
    expect(result.summary).toBe('This PR adds rate limiting.');
    expect(result.risk_areas).toHaveLength(1);
    expect(result.review_focus).toHaveLength(1);
  });
});

describe('PrBriefRecord — strict persisted record', () => {
  it('parses a full record', () => {
    const result = PrBriefRecord.parse({
      pr_id: 'pr-123',
      summary: 'This PR adds rate limiting.',
      risk_areas: [
        { kind: 'security', title: 'Secret', explanation: 'x', severity: 'high', file_refs: ['src/config.ts'] },
      ],
      review_focus: [
        { file: 'src/auth.ts', line: 42, reason: 'Missing token validation' },
      ],
      model: 'gpt-4o',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    expect(result.pr_id).toBe('pr-123');
    expect(result.missing).toBeUndefined();
  });

  it('parses record with missing array (REQ-5)', () => {
    const result = PrBriefRecord.parse({
      pr_id: 'pr-123',
      summary: 'This PR adds rate limiting.',
      risk_areas: [],
      review_focus: [],
      model: 'gpt-4o',
      created_at: '2026-01-01T00:00:00.000Z',
      missing: ['intent'],
    });
    expect(result.missing).toEqual(['intent']);
  });

  it('uses StrictRisk — requires non-empty file_refs (red-flag check)', () => {
    expect(() =>
      PrBriefRecord.parse({
        pr_id: 'pr-123',
        summary: 'x',
        risk_areas: [
          { kind: 'security', title: 'Secret', explanation: 'x', severity: 'high', file_refs: [] },
        ],
        review_focus: [],
        model: 'gpt-4o',
        created_at: '2026-01-01T00:00:00.000Z',
      }),
    ).toThrow();
  });
});
