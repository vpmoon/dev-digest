import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { AppError } from '../../platform/errors.js';
import type { ContextDocCategory, SkillContextLink } from '@devdigest/shared';

/** Maximum number of context docs that may be attached to a single skill (REQ-18). */
const MAX_ATTACHED = 20;

/**
 * SkillContextRepository — link table operations for `skill_context`.
 * Identical pattern to AgentContextRepository but keyed by skillId.
 */
export class SkillContextRepository {
  constructor(private db: Db) {}

  /**
   * All context docs attached to a skill, ordered by `order` ascending.
   * Joins `context_docs` to populate the DTO fields.
   */
  async listForSkill(skillId: string): Promise<SkillContextLink[]> {
    const rows = await this.db
      .select({
        doc: t.contextDocs,
        order: t.skillContext.order,
      })
      .from(t.skillContext)
      .innerJoin(t.contextDocs, eq(t.skillContext.contextDocId, t.contextDocs.id))
      .where(eq(t.skillContext.skillId, skillId))
      .orderBy(asc(t.skillContext.order));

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
   * Attach a context doc to a skill. Upserts the link; on insert, verifies
   * the total would not exceed `MAX_ATTACHED` (throws 422 on violation).
   * `order` defaults to current max + 1 when not supplied.
   */
  async attach(skillId: string, docId: string, order?: number): Promise<void> {
    const [result] = await this.db
      .select({ cnt: count() })
      .from(t.skillContext)
      .where(eq(t.skillContext.skillId, skillId));

    const current = Number(result?.cnt ?? 0);

    const [existing] = await this.db
      .select({ order: t.skillContext.order })
      .from(t.skillContext)
      .where(and(eq(t.skillContext.skillId, skillId), eq(t.skillContext.contextDocId, docId)));

    if (!existing && current >= MAX_ATTACHED) {
      throw new AppError(
        'context_limit_exceeded',
        `Cannot attach more than ${MAX_ATTACHED} context documents per skill`,
        422,
      );
    }

    const resolvedOrder = order ?? (existing ? existing.order : current);

    await this.db
      .insert(t.skillContext)
      .values({ skillId, contextDocId: docId, order: resolvedOrder })
      .onConflictDoUpdate({
        target: [t.skillContext.skillId, t.skillContext.contextDocId],
        set: { order: resolvedOrder },
      });
  }

  /** Remove a context doc link from a skill. No-op if not attached. */
  async detach(skillId: string, docId: string): Promise<void> {
    await this.db
      .delete(t.skillContext)
      .where(and(eq(t.skillContext.skillId, skillId), eq(t.skillContext.contextDocId, docId)));
  }

  /**
   * Replace the ordering of attached docs for a skill. Filters to only
   * doc IDs that belong to this skill (workspace isolation guard).
   */
  async reorder(skillId: string, docIds: string[]): Promise<void> {
    const current = await this.db
      .select({ contextDocId: t.skillContext.contextDocId })
      .from(t.skillContext)
      .where(eq(t.skillContext.skillId, skillId));

    const ownedIds = new Set(current.map((r) => r.contextDocId));
    const validIds = docIds.filter((id) => ownedIds.has(id));
    if (validIds.length === 0) return;
    if (validIds.length < ownedIds.size) {
      throw new AppError('reorder_incomplete', 'doc_ids must include all currently-attached documents', 422);
    }

    await this.db.transaction(async (tx) => {
      await tx.delete(t.skillContext).where(eq(t.skillContext.skillId, skillId));
      if (validIds.length > 0) {
        await tx
          .insert(t.skillContext)
          .values(validIds.map((contextDocId, i) => ({ skillId, contextDocId, order: i })));
      }
    });
  }

  /**
   * All context docs attached to a skill with their paths — for the run executor
   * (collectContextDocs). Ordered by `order` ascending.
   */
  async listPathsForSkill(skillId: string): Promise<{ docId: string; path: string; order: number }[]> {
    const rows = await this.db
      .select({
        docId: t.contextDocs.id,
        path: t.contextDocs.path,
        order: t.skillContext.order,
      })
      .from(t.skillContext)
      .innerJoin(t.contextDocs, eq(t.skillContext.contextDocId, t.contextDocs.id))
      .where(eq(t.skillContext.skillId, skillId))
      .orderBy(asc(t.skillContext.order));
    return rows;
  }
}
