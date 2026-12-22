import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { AppError } from '../../platform/errors.js';
import type { ContextDoc, ContextDocCategory, ContextIndexStatus } from '@devdigest/shared';

/**
 * ProjectContextRepository — data-access for the `context_docs` table and
 * related metadata queries. Workspace-scoped throughout.
 *
 * Owns: scanAndSync, listDocs, addManualDoc, getUsage, getIndexStatus.
 * Agent/skill link operations live in agent-context.repo.ts and
 * skill-context.repo.ts (mirror of agent_skills pattern).
 */

export type ContextDocRow = typeof t.contextDocs.$inferSelect;

/** Map a DB row to the public ContextDoc DTO. */
function toContextDocDto(row: ContextDocRow): ContextDoc {
  return {
    id: row.id,
    path: row.path,
    name: row.name,
    folder: row.folder,
    size: row.size,
    category: row.category as ContextDocCategory,
    isManual: row.isManual,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Infer a ContextDocCategory from a file path.
 * - `insights` → filename contains "INSIGHT" (case-insensitive)
 * - `docs`     → parent folder contains "docs" (case-insensitive)
 * - `spec`     → everything else (default)
 */
function inferCategory(filePath: string): ContextDocCategory {
  const basename = path.basename(filePath).toLowerCase();
  if (basename.includes('insight')) return 'insights';
  const dir = path.dirname(filePath).toLowerCase();
  if (dir.includes('docs')) return 'docs';
  return 'spec';
}

export class ProjectContextRepository {
  constructor(
    private db: Db,
    private cloneDir: string,
  ) {}

  /**
   * Resolve the filesystem root that context files live under.
   *
   * Priority:
   * 1. If `repoId` is supplied — return the clone path of that specific repo.
   * 2. Fall back to the first repo in the workspace that has a clone path.
   * 3. If no repos are cloned yet — return the platform-level `cloneDir`
   *    (dev-mode fallback).
   */
  async resolveCloneRoot(workspaceId: string, repoId?: string): Promise<string> {
    if (repoId) {
      const [repo] = await this.db
        .select({ clonePath: t.repos.clonePath })
        .from(t.repos)
        .where(and(eq(t.repos.id, repoId), eq(t.repos.workspaceId, workspaceId)));
      if (repo?.clonePath) return repo.clonePath;
    }
    // Fallback: pick first cloned repo in workspace.
    const [first] = await this.db
      .select({ clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(eq(t.repos.workspaceId, workspaceId))
      .limit(1);
    if (first?.clonePath) return first.clonePath;
    // No repos cloned — use the platform cloneDir as root (dev mode).
    return this.cloneDir;
  }

  /**
   * Walk `.devdigest/specs/` under `cloneRoot`, upsert each `.md` file into
   * `context_docs` (is_manual = false), then return the full merged list for
   * the workspace (auto-scanned + manually added) ordered by folder, name.
   */
  async scanAndSync(workspaceId: string, cloneRoot: string): Promise<ContextDoc[]> {
    const specsDir = path.join(cloneRoot, '.devdigest', 'specs');

    // Walk the directory; silently skip when it does not exist.
    const discovered: { filePath: string; relativePath: string }[] = [];
    try {
      const entries = await fs.readdir(specsDir, { recursive: true, withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!entry.name.endsWith('.md')) continue;
        // Build the absolute and relative paths.
        const dir = entry.parentPath ?? (entry as unknown as { path: string }).path;
        const absPath = path.join(dir, entry.name);
        const relativePath = path.relative(cloneRoot, absPath);
        discovered.push({ filePath: absPath, relativePath });
      }
    } catch {
      // Directory does not exist — nothing to scan.
    }

    // Upsert each discovered file.
    for (const { filePath, relativePath } of discovered) {
      let size = 0;
      try {
        const stat = await fs.stat(filePath);
        size = stat.size;
      } catch {
        // File disappeared between readdir and stat; skip.
        continue;
      }

      const name = path.basename(relativePath, '.md');
      const folder = path.dirname(relativePath) === '.' ? '' : path.dirname(relativePath);
      const category = inferCategory(relativePath);

      await this.db
        .insert(t.contextDocs)
        .values({
          workspaceId,
          path: relativePath,
          name,
          folder,
          size,
          category,
          isManual: false,
        })
        .onConflictDoUpdate({
          target: [t.contextDocs.workspaceId, t.contextDocs.path],
          set: { name, folder, size, category },
        });
    }

    return this.listDocs(workspaceId);
  }

  /** All context docs for a workspace, ordered by folder then name. */
  async listDocs(workspaceId: string): Promise<ContextDoc[]> {
    const rows = await this.db
      .select()
      .from(t.contextDocs)
      .where(eq(t.contextDocs.workspaceId, workspaceId))
      .orderBy(asc(t.contextDocs.folder), asc(t.contextDocs.name));
    return rows.map(toContextDocDto);
  }

  /**
   * Add a manually-specified document path. Validates that the resolved
   * absolute path stays within `cloneRoot` (path traversal guard — REQ-17).
   * Throws 400 `path_traversal` when the path escapes the clone root.
   */
  async addManualDoc(
    workspaceId: string,
    relativePath: string,
    cloneRoot: string,
  ): Promise<ContextDoc> {
    // Security: resolve and check containment BEFORE any disk or DB operation.
    const resolved = path.resolve(cloneRoot, relativePath);
    if (!resolved.startsWith(cloneRoot + path.sep) && resolved !== cloneRoot) {
      throw new AppError('path_traversal', 'Path escapes the repository root', 400);
    }

    // Stat the file to get its current size (and confirm it exists).
    let size = 0;
    try {
      const stat = await fs.stat(resolved);
      size = stat.size;
    } catch {
      // File does not exist yet — that is allowed for pre-registration.
      size = 0;
    }

    const name = path.basename(relativePath, '.md');
    const folder = path.dirname(relativePath) === '.' ? '' : path.dirname(relativePath);
    const category = inferCategory(relativePath);

    const [row] = await this.db
      .insert(t.contextDocs)
      .values({
        workspaceId,
        path: relativePath,
        name,
        folder,
        size,
        category,
        isManual: true,
      })
      .onConflictDoUpdate({
        target: [t.contextDocs.workspaceId, t.contextDocs.path],
        set: { name, folder, size, category, isManual: true },
      })
      .returning();

    return toContextDocDto(row!);
  }

  /**
   * Count how many agents have attached this document.
   * Returns `{ agent_count: N }`.
   */
  async getUsage(workspaceId: string, docId: string): Promise<{ agent_count: number }> {
    // Verify the doc belongs to this workspace first.
    const [doc] = await this.db
      .select({ id: t.contextDocs.id })
      .from(t.contextDocs)
      .where(and(eq(t.contextDocs.id, docId), eq(t.contextDocs.workspaceId, workspaceId)));

    if (!doc) return { agent_count: 0 };

    const [result] = await this.db
      .select({ cnt: count() })
      .from(t.agentContext)
      .where(eq(t.agentContext.contextDocId, docId));

    return { agent_count: Number(result?.cnt ?? 0) };
  }

  /**
   * Aggregate index status for the workspace.
   * Counts context_docs rows + code_chunks rows with source IN ('docs','spec').
   * `last_indexed_at` is taken from the most-recently-updated `repoIndexState` row
   * for the given repoId (optional). When no repoId is supplied, returns the
   * most recent updatedAt across all repos in the workspace.
   */
  async getIndexStatus(workspaceId: string, repoId?: string): Promise<ContextIndexStatus> {
    // Count context_docs rows in this workspace.
    const [docsResult] = await this.db
      .select({ cnt: count() })
      .from(t.contextDocs)
      .where(eq(t.contextDocs.workspaceId, workspaceId));

    const filesCount = Number(docsResult?.cnt ?? 0);

    // Count code_chunks with source in ('docs','spec') for this workspace.
    const [chunksResult] = await this.db
      .select({ cnt: count() })
      .from(t.codeChunks)
      .where(
        and(
          eq(t.codeChunks.workspaceId, workspaceId),
          inArray(t.codeChunks.source, ['docs', 'spec']),
        ),
      );

    const chunksCount = Number(chunksResult?.cnt ?? 0);

    // Last indexed: from repoIndexState for the given repo, or aggregate.
    let lastIndexedAt: string | null = null;

    if (repoId) {
      const [state] = await this.db
        .select({ updatedAt: t.repoIndexState.updatedAt })
        .from(t.repoIndexState)
        .where(eq(t.repoIndexState.repoId, repoId));
      lastIndexedAt = state?.updatedAt?.toISOString() ?? null;
    } else {
      // Aggregate: pick the most recent across all repos in the workspace
      // by joining repos → repoIndexState.
      const [latest] = await this.db
        .select({ updatedAt: t.repoIndexState.updatedAt })
        .from(t.repoIndexState)
        .innerJoin(t.repos, eq(t.repoIndexState.repoId, t.repos.id))
        .where(eq(t.repos.workspaceId, workspaceId))
        .orderBy(sql`${t.repoIndexState.updatedAt} DESC`)
        .limit(1);
      lastIndexedAt = latest?.updatedAt?.toISOString() ?? null;
    }

    return { files_count: filesCount, chunks_count: chunksCount, last_indexed_at: lastIndexedAt };
  }

  /**
   * Look up a single context_doc by id within the workspace.
   * Returns undefined if not found or belongs to a different workspace.
   */
  async getById(workspaceId: string, docId: string): Promise<ContextDocRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.contextDocs)
      .where(and(eq(t.contextDocs.id, docId), eq(t.contextDocs.workspaceId, workspaceId)));
    return row;
  }

  /** Update the size column after a file write. */
  async updateSize(docId: string, size: number): Promise<void> {
    await this.db
      .update(t.contextDocs)
      .set({ size })
      .where(eq(t.contextDocs.id, docId));
  }

  /**
   * Look up a context_doc by its relative path within the workspace, then
   * update its size column. No-op when the path is not registered.
   */
  async updateSizeByPath(workspaceId: string, filePath: string, size: number): Promise<void> {
    const [row] = await this.db
      .select({ id: t.contextDocs.id })
      .from(t.contextDocs)
      .where(
        and(
          eq(t.contextDocs.workspaceId, workspaceId),
          eq(t.contextDocs.path, filePath),
        ),
      );
    if (row) {
      await this.updateSize(row.id, size);
    }
  }

  /**
   * Look up a context_doc by its relative path within the workspace, then
   * return usage counts. Returns `{ agent_count: 0 }` when not found.
   */
  async getUsageByPath(workspaceId: string, filePath: string): Promise<{ agent_count: number }> {
    const [row] = await this.db
      .select({ id: t.contextDocs.id })
      .from(t.contextDocs)
      .where(
        and(
          eq(t.contextDocs.workspaceId, workspaceId),
          eq(t.contextDocs.path, filePath),
        ),
      );
    if (!row) return { agent_count: 0 };
    return this.getUsage(workspaceId, row.id);
  }
}
