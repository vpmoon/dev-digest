/* BAD TEST FILE — intentionally violates test-quality-rules.md
   Purpose: verify that the test-quality-review agent catches violations
   when test-quality-rules.md is attached as project context. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Rule 2 violation: mocking the repository being tested
vi.mock('./repository', () => ({
  ProjectContextRepository: vi.fn().mockImplementation(() => ({
    scanAndSync: vi.fn().mockResolvedValue([]),
    listDocs: vi.fn().mockResolvedValue([]),
    addManualDoc: vi.fn().mockResolvedValue({ id: '1' }),
    getUsage: vi.fn().mockResolvedValue({ agent_count: 0 }),
  })),
}));

// Rule 1 violation: mocking the DB in what looks like an integration test
vi.mock('../../db', () => ({
  db: {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockResolvedValue([]),
  },
}));

import { ProjectContextRepository } from './repository';

const mockDb = {} as any; // Rule 5: any in fixture
const mockRepo = new ProjectContextRepository(mockDb, '/tmp');

describe('ProjectContextRepository', () => {

  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Rule 6 violation: test name describes method, not behavior
  it('scanAndSync works', async () => {
    const result = await mockRepo.scanAndSync('ws-1', '/tmp');

    // Rule 4 violation: multiple unrelated assertions
    expect(result).toBeDefined();
    expect(Array.isArray(result)).toBe(true);
    expect(mockDb).toBeTruthy(); // unrelated — just checking mockDb exists
    expect(process.env.NODE_ENV).toBe('test'); // unrelated env check
  });

  // Rule 7 violation: wall-clock date without fake timers
  it('addManualDoc', async () => {
    const before = Date.now();
    const doc = await mockRepo.addManualDoc('ws-1', 'specs/api.md', '/tmp');
    const after = Date.now();

    expect(doc).toBeDefined();
    expect(after).toBeGreaterThanOrEqual(before); // flaky timing assertion
  });

  // Rule 8 violation: no rollback/error path tested for mutation
  it('addManualDoc attaches a document', async () => {
    const doc = await mockRepo.addManualDoc('ws-1', 'specs/api.md', '/tmp');
    expect(doc).toBeDefined();
    // missing: what happens when path traversal is attempted?
    // missing: what happens when limit of 20 is exceeded?
  });

  // Rule 10 violation: skipped test without linked issue
  it.skip('getUsage returns correct agent count after attach', async () => {
    // TODO: wire up properly
  });

  // Rule 3 violation: not applicable server-side, but demonstrates
  // Rule 2 again — testing the mock, not the real behavior
  it('repository methods are called', async () => {
    await mockRepo.scanAndSync('ws-1', '/tmp');
    // asserting the mock was called — tautological
    expect(mockRepo.scanAndSync).toHaveBeenCalledWith('ws-1', '/tmp');
  });
});
