/**
 * Hermetic tests for BriefExtractor (S3 / REQ-2,3,6,11).
 * No DB, no network — all external I/O is mocked.
 */
import { describe, it, expect, vi, type MockedFunction } from 'vitest';
import { BriefExtractor, type BriefExtractorInput, type FocusCandidate } from './brief-extractor.js';
import { INJECTION_GUARD } from '../../prompts/injection-guard.js';
import type { PrBriefLlmOutput } from '@devdigest/shared';

// --- Minimal container mock ---
function makeContainer(llmFixture: unknown): BriefExtractorInput['container'] {
  const mockLlm = {
    completeStructured: vi.fn().mockResolvedValue({
      data: llmFixture,
      model: 'gpt-4o',
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(llmFixture),
      attempts: 1,
    }),
  };
  return {
    llm: vi.fn().mockResolvedValue(mockLlm),
    projectContextRepo: {
      resolveCloneRoot: vi.fn().mockResolvedValue('/tmp/nonexistent'),
    },
  } as unknown as BriefExtractorInput['container'];
}

const BASE_INPUT: Omit<BriefExtractorInput, 'container'> = {
  workspaceId: 'ws-test-123',
  pull: {
    id: 'pr-test-123',
    title: 'Add rate limiting',
    body: 'Closes #471.',
    additions: 5,
    deletions: 2,
    filesCount: 2,
  },
  prFiles: [
    { path: 'src/config.ts', additions: 3, deletions: 1, patch: '@@ -10,3 +10,4 @@\n+  stripeKey: "sk_live_xxx",' },
    { path: 'src/auth.ts', additions: 2, deletions: 1, patch: '@@ -1,3 +1,4 @@\n+const token = "hard",' },
  ],
  intent: { summary: 'Add rate limiting', in_scope: ['server/'], out_of_scope: ['client/'] },
  blastRadius: {
    summary: 'Auth service is affected.',
    downstream: [
      { symbol: 'authCheck', callers: [{ file: 'src/middleware.ts', line: 15 }] },
    ],
  },
  focusCandidates: [
    { file: 'src/config.ts', line: 11, source: 'smart_diff_core' },
    { file: 'src/auth.ts', line: 2, source: 'blast_caller' },
  ],
  riskCandidates: [
    { kind: 'security', title: 'Hardcoded secret', file_refs: ['src/config.ts'] },
  ],
  contextDocs: [],
  model: 'gpt-4o',
  provider: 'openai',
};

const VALID_LLM_OUTPUT: PrBriefLlmOutput = {
  summary: 'This PR adds rate limiting to the API.',
  risk_areas: [
    {
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live Stripe key committed in plaintext.',
      severity: 'high',
      file_refs: ['src/config.ts'],
    },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 11, reason: 'Live Stripe key committed in plaintext' },
    { file: 'src/auth.ts', line: 2, reason: 'Token validation missing' },
  ],
};

describe('BriefExtractor', () => {
  it('(a) strips item with unknown path from review_focus', async () => {
    const llmOutput: PrBriefLlmOutput = {
      ...VALID_LLM_OUTPUT,
      review_focus: [
        { file: 'src/config.ts', line: 11, reason: 'Valid' },
        { file: 'src/unknown-file.ts', line: 5, reason: 'Should be stripped' },
      ],
    };
    const container = makeContainer(llmOutput);
    const extractor = new BriefExtractor();
    const result = await extractor.extract({ ...BASE_INPUT, container });

    expect(result.record).not.toBeNull();
    const focusPaths = result.record!.review_focus.map((f) => f.file);
    expect(focusPaths).toContain('src/config.ts');
    expect(focusPaths).not.toContain('src/unknown-file.ts');
  });

  it('(b) strips risk item with empty file_refs from risk_areas', async () => {
    const llmOutput: PrBriefLlmOutput = {
      ...VALID_LLM_OUTPUT,
      risk_areas: [
        {
          kind: 'security',
          title: 'Valid risk',
          explanation: 'Has file_refs.',
          severity: 'high',
          file_refs: ['src/config.ts'],
        },
        {
          kind: 'perf',
          title: 'Empty refs risk',
          explanation: 'No file_refs.',
          severity: 'low',
          file_refs: [],
        },
      ],
    };
    const container = makeContainer(llmOutput);
    const extractor = new BriefExtractor();
    const result = await extractor.extract({ ...BASE_INPUT, container });

    expect(result.record).not.toBeNull();
    expect(result.record!.risk_areas).toHaveLength(1);
    expect(result.record!.risk_areas[0]!.title).toBe('Valid risk');
  });

  it('(c) keeps blast caller path not in PR diff for review_focus', async () => {
    // src/middleware.ts is a blast caller path, not in PR diff files
    const llmOutput: PrBriefLlmOutput = {
      ...VALID_LLM_OUTPUT,
      review_focus: [
        { file: 'src/middleware.ts', line: 15, reason: 'Blast caller affected' },
      ],
    };
    const container = makeContainer(llmOutput);
    const inputWithBlastCaller = {
      ...BASE_INPUT,
      focusCandidates: [
        ...BASE_INPUT.focusCandidates,
        { file: 'src/middleware.ts', line: 15, source: 'blast_caller' as const },
      ] as FocusCandidate[],
    };
    const extractor = new BriefExtractor();
    const result = await extractor.extract({ ...inputWithBlastCaller, container });

    expect(result.record).not.toBeNull();
    const focusPaths = result.record!.review_focus.map((f) => f.file);
    expect(focusPaths).toContain('src/middleware.ts');
  });

  it('(d) missing contains "intent" when intent is null', async () => {
    const container = makeContainer(VALID_LLM_OUTPUT);
    const extractor = new BriefExtractor();
    const result = await extractor.extract({
      ...BASE_INPUT,
      intent: null,
      container,
    });

    expect(result.record).not.toBeNull();
    expect(result.record!.missing).toContain('intent');
  });

  it('(e) INJECTION_GUARD is present in system prompt sent to LLM', async () => {
    const container = makeContainer(VALID_LLM_OUTPUT);
    const mockLlm = await (container.llm as MockedFunction<BriefExtractorInput['container']['llm']>)('openai');
    const extractor = new BriefExtractor();
    await extractor.extract({ ...BASE_INPUT, container });

    const calls = (mockLlm.completeStructured as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const req = calls[0]![0] as { messages: { role: string; content: string }[] };
    const systemMessage = req.messages.find((m) => m.role === 'system');
    expect(systemMessage).toBeDefined();
    expect(systemMessage!.content).toContain(INJECTION_GUARD.slice(0, 50));
  });

  it('(f) Zod failure returns { record: null, error: "extraction_failed" }', async () => {
    const container = makeContainer(null); // null will fail the PrBriefLlmOutput schema
    // Override to throw instead
    const mockLlm = await (container.llm as MockedFunction<BriefExtractorInput['container']['llm']>)('openai');
    (mockLlm.completeStructured as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Schema validation failed'),
    );

    const extractor = new BriefExtractor();
    const result = await extractor.extract({ ...BASE_INPUT, container });

    expect(result.record).toBeNull();
    expect(result.error).toBe('extraction_failed');
  });
});
