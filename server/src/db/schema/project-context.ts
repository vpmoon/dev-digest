import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  primaryKey,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { now } from './_shared';
import { workspaces } from './core';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project Context

/**
 * `context_docs` — one row per known markdown document in the workspace.
 *
 * Documents come from two sources:
 *   1. Auto-scanned from `.devdigest/specs/` (is_manual = false)
 *   2. Manually added by the user via `POST /context/files` (is_manual = true)
 *
 * `path` is a relative path under the repo clone root (validated server-side
 * against path traversal before every read/write operation).
 */
export const contextDocs = pgTable(
  'context_docs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    name: text('name').notNull(),
    folder: text('folder').notNull().default(''),
    size: integer('size').notNull().default(0),
    category: text('category', { enum: ['spec', 'docs', 'insights'] })
      .notNull()
      .default('spec'),
    isManual: boolean('is_manual').notNull().default(false),
    createdAt: now(),
  },
  (t) => ({
    wsIdx: index('context_docs_ws_idx').on(t.workspaceId),
    // Unique constraint on (workspace_id, path) for ON CONFLICT upsert.
    wsPathUq: uniqueIndex('context_docs_ws_path_uq').on(t.workspaceId, t.path),
  }),
);

/**
 * `agent_context` — link table between agents and context_docs.
 *
 * Mirrors the `agent_skills` pattern exactly:
 *   - Composite PK (agent_id, context_doc_id)
 *   - `order` column for user-defined ordering (drag-and-drop)
 *   - CHECK constraint enforces max 20 docs per agent at the DB level (REQ-18)
 */
export const agentContext = pgTable(
  'agent_context',
  {
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    contextDocId: uuid('context_doc_id')
      .notNull()
      .references(() => contextDocs.id, { onDelete: 'cascade' }),
    order: integer('order').notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.contextDocId] }),
    orderCheck: check('agent_context_order_check', sql`${t.order} >= 0 AND ${t.order} < 20`),
    agentIdx: index('agent_context_agent_idx').on(t.agentId),
  }),
);

/**
 * `skill_context` — link table between skills and context_docs.
 *
 * Same pattern as `agent_context` but keyed by skill_id.
 * CHECK constraint enforces max 20 docs per skill at the DB level (REQ-18).
 */
export const skillContext = pgTable(
  'skill_context',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    contextDocId: uuid('context_doc_id')
      .notNull()
      .references(() => contextDocs.id, { onDelete: 'cascade' }),
    order: integer('order').notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.contextDocId] }),
    orderCheck: check('skill_context_order_check', sql`${t.order} >= 0 AND ${t.order} < 20`),
    skillIdx: index('skill_context_skill_idx').on(t.skillId),
  }),
);
