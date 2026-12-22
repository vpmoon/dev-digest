import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { AppError } from '../../platform/errors.js';
import type { AgentContextLink, ContextDocCategory } from '@devdigest/shared';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Maximum number of context docs that may be attached to a single agent (REQ-18). */
const MAX_ATTACHED = 20;

/**
 * AgentContextRepository — link table operations for `agent_context`.
 * Mirrors the `agent_skills` repository pattern exactly, with an added
 * max-20 constraint check that surfaces as 422 `context_limit_exceeded`.
 */
export class AgentContextRepository {
  constructor(private db: Db) {}

  /**
   * All context docs attached to an agent, ordered by `order` ascending.
   * Joins `context_docs` to populate the DTO fields.
   */
  async listForAgent(agentId: string): Promise<AgentContextLink[]> {
    const rows = await this.db
      .select({
        doc: t.contextDocs,
        order: t.agentContext.order,
      })
      .from(t.agentContext)
      .innerJoin(t.contextDocs, eq(t.agentContext.contextDocId, t.contextDocs.id))
      .where(eq(t.agentContext.agentId, agentId))
      .orderBy(asc(t.agentContext.order));

    return rows.map(({ doc, order }) => ({
      id: doc.id,
      path: doc.path,
      name: doc.name,
      folder: doc.folder,
      category: doc.category as ContextDocCategory,
      order,
      enabled: true,
      charCount: doc.size,
    }));
  }

  /**
   * Attach a context doc to an agent. Upserts the link; on insert, verifies
   * the total would not exceed `MAX_ATTACHED` (throws 422 on violation).
   * `order` defaults to `nextOrder` (current max + 1) when not supplied.
   */
  async attach(agentId: string, docId: string, order?: number): Promise<void> {
    // Check current count BEFORE insert (enforcement at API layer, CHECK at DB).
    const [result] = await this.db
      .select({ cnt: count() })
      .from(t.agentContext)
      .where(eq(t.agentContext.agentId, agentId));

    const current = Number(result?.cnt ?? 0);

    // Check if already attached (upsert is idempotent).
    const [existing] = await this.db
      .select({ order: t.agentContext.order })
      .from(t.agentContext)
      .where(and(eq(t.agentContext.agentId, agentId), eq(t.agentContext.contextDocId, docId)));

    if (!existing && current >= MAX_ATTACHED) {
      throw new AppError(
        'context_limit_exceeded',
        `Cannot attach more than ${MAX_ATTACHED} context documents per agent`,
        422,
      );
    }

    const resolvedOrder = order ?? (existing ? existing.order : current);

    await this.db
      .insert(t.agentContext)
      .values({ agentId, contextDocId: docId, order: resolvedOrder })
      .onConflictDoUpdate({
        target: [t.agentContext.agentId, t.agentContext.contextDocId],
        set: { order: resolvedOrder },
      });
  }

  /** Remove a context doc link from an agent. No-op if not attached. */
  async detach(agentId: string, docId: string): Promise<void> {
    await this.db
      .delete(t.agentContext)
      .where(and(eq(t.agentContext.agentId, agentId), eq(t.agentContext.contextDocId, docId)));
  }

  /**
   * Replace the ordering of attached docs. `docIds` must be a permutation of
   * the agent's currently-attached doc IDs — any submitted ID that does NOT
   * belong to this agent is silently ignored (prevents reordering other
   * agents' docs — REQ red-flag check).
   *
   * Implementation: delete all current links, re-insert with new order sequence.
   */
  async reorder(agentId: string, docIds: string[]): Promise<void> {
    // Load current links to verify ownership.
    const current = await this.db
      .select({ contextDocId: t.agentContext.contextDocId })
      .from(t.agentContext)
      .where(eq(t.agentContext.agentId, agentId));

    const ownedIds = new Set(current.map((r) => r.contextDocId));

    // Filter to only doc IDs that belong to this agent.
    const validIds = docIds.filter((id) => ownedIds.has(id));
    if (validIds.length === 0) return;
    if (validIds.length < ownedIds.size) {
      throw new AppError('reorder_incomplete', 'doc_ids must include all currently-attached documents', 422);
    }

    await this.db.transaction(async (tx) => {
      await tx.delete(t.agentContext).where(eq(t.agentContext.agentId, agentId));
      if (validIds.length > 0) {
        await tx
          .insert(t.agentContext)
          .values(validIds.map((contextDocId, i) => ({ agentId, contextDocId, order: i })));
      }
    });
  }

  /**
   * All context docs attached to an agent (for the run executor), joined with
   * the doc path. Returns rows ordered by `order` ascending.
   * Does NOT load file content — that happens in collectContextDocs.
   */
  async listPathsForAgent(agentId: string): Promise<{ docId: string; path: string; order: number }[]> {
    const rows = await this.db
      .select({
        docId: t.contextDocs.id,
        path: t.contextDocs.path,
        order: t.agentContext.order,
      })
      .from(t.agentContext)
      .innerJoin(t.contextDocs, eq(t.agentContext.contextDocId, t.contextDocs.id))
      .where(eq(t.agentContext.agentId, agentId))
      .orderBy(asc(t.agentContext.order));
    return rows;
  }
}
