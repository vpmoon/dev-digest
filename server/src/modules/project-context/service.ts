import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../platform/errors.js';

/**
 * ProjectContextService — file I/O for context documents.
 *
 * All operations validate the resolved path is contained within `cloneRoot`
 * before touching the filesystem (path traversal guard — REQ-17).
 *
 * Atomic write: writeFile writes to `${targetPath}.tmp` then renames to the
 * real path so a partial write never corrupts an in-use context document.
 */

const MAX_FILE_BYTES = 200 * 1024; // 200 KB truncation threshold
const TRUNCATION_NOTE = '\n[…truncated to 200 KB]';

/** Validate `relativePath` resolves within `cloneRoot`. Throws 400 on traversal. */
function validatePath(cloneRoot: string, relativePath: string): string {
  const resolved = path.resolve(cloneRoot, relativePath);
  // The resolved path must start with cloneRoot + separator (or equal it).
  const prefix = cloneRoot.endsWith(path.sep) ? cloneRoot : cloneRoot + path.sep;
  if (!resolved.startsWith(prefix) && resolved !== cloneRoot) {
    throw new AppError('path_traversal', 'Path escapes the repository root', 400);
  }
  return resolved;
}

export class ProjectContextService {
  /**
   * Read a context file and return its content as a string.
   * Throws 400 on path traversal, 404 when the file does not exist.
   */
  async readFile(
    _workspaceId: string,
    relativePath: string,
    cloneRoot: string,
  ): Promise<string> {
    const resolved = validatePath(cloneRoot, relativePath);
    return fs.readFile(resolved, 'utf-8');
  }

  /**
   * Atomically overwrite a context file. Writes to `.tmp` sibling first, then
   * uses `fs.rename` for an atomic swap. Throws 400 on path traversal.
   */
  async writeFile(
    _workspaceId: string,
    relativePath: string,
    content: string,
    cloneRoot: string,
  ): Promise<void> {
    const resolved = validatePath(cloneRoot, relativePath);
    const tmp = resolved + '.tmp';

    // Ensure the parent directory exists.
    await fs.mkdir(path.dirname(resolved), { recursive: true });

    // Write to .tmp, then atomically rename.
    await fs.writeFile(tmp, content, 'utf-8');
    await fs.rename(tmp, resolved);
  }

  /**
   * Read a context file for prompt injection.
   * Returns `null` when the file is unreadable, missing, or empty — callers
   * should skip null results without failing the run.
   * Applies 200 KB truncation via `truncateForInjection`.
   */
  async readFileForRun(
    relativePath: string,
    cloneRoot: string,
  ): Promise<{ content: string; charCount: number } | null> {
    let resolved: string;
    try {
      resolved = validatePath(cloneRoot, relativePath);
    } catch {
      return null;
    }

    let raw: string;
    try {
      raw = await fs.readFile(resolved, 'utf-8');
    } catch (err: unknown) {
      // ENOENT, EACCES, etc. — treat as skip.
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return null;
      return null;
    }

    if (raw.trim().length === 0) return null;

    const content = this.truncateForInjection(raw);
    return { content, charCount: content.length };
  }

  /**
   * Truncate `content` to 200 KB and append a truncation note when needed.
   * When content is within the limit it is returned unchanged.
   */
  truncateForInjection(content: string): string {
    // Encode to Buffer to count bytes, not JS chars.
    const encoded = Buffer.from(content, 'utf-8');
    if (encoded.byteLength <= MAX_FILE_BYTES) return content;
    // Slice to MAX_FILE_BYTES bytes, then decode back (safe UTF-8 slice).
    const sliced = encoded.subarray(0, MAX_FILE_BYTES).toString('utf-8');
    return sliced + TRUNCATION_NOTE;
  }
}
