import { z } from 'zod';

export const ContextDocCategory = z.enum(['spec', 'docs', 'insights']);
export type ContextDocCategory = z.infer<typeof ContextDocCategory>;

export const ContextDoc = z.object({
  id: z.string().uuid(),
  path: z.string(),            // relative path under repo clone root
  name: z.string(),            // display name (filename without extension)
  folder: z.string(),          // folder portion for grouping
  size: z.number().int(),      // bytes
  category: ContextDocCategory,
  isManual: z.boolean(),       // true = manually added, false = auto-scanned
  createdAt: z.string(),
});
export type ContextDoc = z.infer<typeof ContextDoc>;

export const ContextDocUsage = z.object({
  agent_count: z.number().int(),
});
export type ContextDocUsage = z.infer<typeof ContextDocUsage>;

export const ContextIndexStatus = z.object({
  files_count: z.number().int(),
  chunks_count: z.number().int(),
  last_indexed_at: z.string().nullable(),  // ISO string or null
});
export type ContextIndexStatus = z.infer<typeof ContextIndexStatus>;

export const AgentContextLink = z.object({
  id: z.string().uuid(),           // context_doc.id
  path: z.string(),
  name: z.string(),
  folder: z.string(),
  category: ContextDocCategory,
  order: z.number().int(),
  enabled: z.boolean(),            // attached = true
  charCount: z.number().int(),
});
export type AgentContextLink = z.infer<typeof AgentContextLink>;

export const SkillContextLink = z.object({
  id: z.string().uuid(),
  path: z.string(),
  name: z.string(),
  folder: z.string(),
  category: ContextDocCategory,
  order: z.number().int(),
  enabled: z.boolean(),
  charCount: z.number().int(),
});
export type SkillContextLink = z.infer<typeof SkillContextLink>;

export const AttachContextBody = z.object({
  doc_id: z.string().uuid(),
  order: z.number().int().optional(),
});

export const ReorderContextBody = z.object({
  doc_ids: z.array(z.string().uuid()).max(20),
});

export const AddContextFileBody = z.object({
  path: z.string().min(1),  // relative path; server validates under clone root
});

export const UpdateContextFileBody = z.object({
  content: z.string(),
});

export const ContextFileContent = z.object({
  content: z.string(),
});
export type ContextFileContent = z.infer<typeof ContextFileContent>;
