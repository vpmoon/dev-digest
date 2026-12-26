import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { ProjectContextService } from './service.js';

/**
 * Unit tests for ProjectContextService — file read/write, atomic write, path
 * traversal guard, and 200 KB truncation.
 *
 * Uses vi.mock to avoid real filesystem access.
 */

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn(),
    writeFile: vi.fn(),
    rename: vi.fn(),
    mkdir: vi.fn(),
    stat: vi.fn(),
  },
}));

// Pull the mock after vi.mock is processed.
const fsMock = (await import('node:fs/promises')).default as unknown as {
  readFile: ReturnType<typeof vi.fn>;
  writeFile: ReturnType<typeof vi.fn>;
  rename: ReturnType<typeof vi.fn>;
  mkdir: ReturnType<typeof vi.fn>;
  stat: ReturnType<typeof vi.fn>;
};

describe('ProjectContextService', () => {
  let service: ProjectContextService;
  const CLONE_ROOT = '/tmp/clones/owner/repo';

  beforeEach(() => {
    service = new ProjectContextService();
    vi.clearAllMocks();
    fsMock.mkdir.mockResolvedValue(undefined);
    fsMock.writeFile.mockResolvedValue(undefined);
    fsMock.rename.mockResolvedValue(undefined);
  });

  // ---- writeFile: atomic write ---------------------------------------------

  it('writeFile: writes to .tmp then renames (atomic write)', async () => {
    const relativePath = '.devdigest/specs/api.md';
    const resolved = path.resolve(CLONE_ROOT, relativePath);
    const tmp = resolved + '.tmp';
    const content = '# API spec';

    await service.writeFile('ws-1', relativePath, content, CLONE_ROOT);

    expect(fsMock.writeFile).toHaveBeenCalledWith(tmp, content, 'utf-8');
    expect(fsMock.rename).toHaveBeenCalledWith(tmp, resolved);
    // Ensure writeFile is called BEFORE rename.
    const writeOrder = fsMock.writeFile.mock.invocationCallOrder[0];
    const renameOrder = fsMock.rename.mock.invocationCallOrder[0];
    expect(writeOrder).toBeLessThan(renameOrder!);
  });

  it('writeFile: returns 400 for path traversal (../ escape)', async () => {
    await expect(
      service.writeFile('ws-1', '../../etc/passwd', 'evil', CLONE_ROOT),
    ).rejects.toMatchObject({ code: 'path_traversal', statusCode: 400 });

    // No disk writes should have occurred.
    expect(fsMock.writeFile).not.toHaveBeenCalled();
    expect(fsMock.rename).not.toHaveBeenCalled();
  });

  it('writeFile: returns 400 for absolute path traversal', async () => {
    await expect(
      service.writeFile('ws-1', '/etc/passwd', 'evil', CLONE_ROOT),
    ).rejects.toMatchObject({ code: 'path_traversal', statusCode: 400 });
  });

  // ---- readFileForRun: skip on ENOENT without throwing ---------------------

  it('readFileForRun: returns null on ENOENT without throwing', async () => {
    const enoentError = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    fsMock.readFile.mockRejectedValue(enoentError);

    const result = await service.readFileForRun('.devdigest/specs/missing.md', CLONE_ROOT);

    expect(result).toBeNull();
  });

  it('readFileForRun: returns null on path traversal', async () => {
    const result = await service.readFileForRun('../../etc/passwd', CLONE_ROOT);
    expect(result).toBeNull();
  });

  it('readFileForRun: returns null for empty file', async () => {
    fsMock.readFile.mockResolvedValue('   \n  ');

    const result = await service.readFileForRun('.devdigest/specs/empty.md', CLONE_ROOT);
    expect(result).toBeNull();
  });

  it('readFileForRun: returns content and charCount for valid file', async () => {
    const content = '# My spec\n\nThis is the content.';
    fsMock.readFile.mockResolvedValue(content);

    const result = await service.readFileForRun('.devdigest/specs/api.md', CLONE_ROOT);

    expect(result).not.toBeNull();
    expect(result!.content).toBe(content);
    expect(result!.charCount).toBe(content.length);
  });

  // ---- truncateForInjection: 200 KB cap ------------------------------------

  it('truncateForInjection: returns unchanged content under 200 KB', () => {
    const small = 'a'.repeat(100);
    expect(service.truncateForInjection(small)).toBe(small);
  });

  it('truncateForInjection: truncates at 200 KB and appends note', () => {
    const oversized = 'x'.repeat(201 * 1024);
    const result = service.truncateForInjection(oversized);

    // Must end with the truncation note.
    expect(result).toContain('[…truncated to 200 KB]');

    // The byte length of the result (before the note) should be ≤ 200 KB.
    const noteBytes = Buffer.byteLength('\n[…truncated to 200 KB]', 'utf-8');
    const bodyBytes = Buffer.byteLength(result, 'utf-8') - noteBytes;
    expect(bodyBytes).toBeLessThanOrEqual(200 * 1024);
  });
});
