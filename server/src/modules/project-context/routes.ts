import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AddContextFileBody,
  AgentContextLink,
  AttachContextBody,
  ContextDoc,
  ContextDocUsage,
  ContextFileContent,
  ContextIndexStatus,
  ReorderContextBody,
  SkillContextLink,
  UpdateContextFileBody,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';

/** `/context/files/:path` — `:path` is a URI-encoded relative file path. */
const FilePathParams = z.object({ path: z.string().min(1) });

/** `/context/index-status` optional `?repoId` query. */
const IndexStatusQuery = z.object({ repoId: z.string().uuid().optional() });

/** Doc ID in context link routes. */
const DocIdParams = z.object({ id: z.string().uuid(), docId: z.string().uuid() });

/**
 * Project context module routes.
 *
 * /context/* routes — file-list, preview, edit, usage, index-status (REQ-1..5, REQ-17)
 * /agents/:id/context/* — attach/detach/reorder (REQ-9, REQ-10, REQ-18)
 * /skills/:id/context/* — attach/detach/reorder (REQ-13, REQ-18)
 *
 * All routes are workspace-scoped via getContext(). Agent/skill existence is
 * verified before link operations (404 if not found).
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const contextRepo = app.container.projectContextRepo;
  const contextService = app.container.contextService;
  const agentContextRepo = app.container.agentContextRepo;
  const skillContextRepo = app.container.skillContextRepo;

  // =========================================================================
  // /context/* — file-list, preview, edit, usage, index-status
  // =========================================================================

  /**
   * GET /context/files
   * Scan `.devdigest/specs/` and merge with persisted manually-added files.
   * Returns ContextDoc[] ordered by folder then name.
   */
  app.get(
    '/context/files',
    {
      schema: {
        response: { 200: z.array(ContextDoc) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const cloneRoot = await contextRepo.resolveCloneRoot(workspaceId);
      return contextRepo.scanAndSync(workspaceId, cloneRoot);
    },
  );

  /**
   * POST /context/files
   * Register a manually-added file by relative path.
   * Returns 400 when the path traverses outside the clone root.
   */
  app.post(
    '/context/files',
    {
      schema: {
        body: AddContextFileBody,
        response: { 201: ContextDoc },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const cloneRoot = await contextRepo.resolveCloneRoot(workspaceId);
      const doc = await contextRepo.addManualDoc(workspaceId, req.body.path, cloneRoot);
      reply.status(201);
      return doc;
    },
  );

  /**
   * GET /context/files/:path/content
   * Return the raw markdown content of a registered context file.
   */
  app.get(
    '/context/files/:path/content',
    {
      schema: {
        params: FilePathParams,
        response: { 200: ContextFileContent },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const cloneRoot = await contextRepo.resolveCloneRoot(workspaceId);
      const content = await contextService.readFile(workspaceId, req.params.path, cloneRoot);
      return { content };
    },
  );

  /**
   * PUT /context/files/:path
   * Atomically overwrite a context file on disk.
   * Returns 400 on path traversal (REQ-17).
   */
  app.put(
    '/context/files/:path',
    {
      schema: {
        params: FilePathParams,
        body: UpdateContextFileBody,
        response: { 200: ContextFileContent },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const cloneRoot = await contextRepo.resolveCloneRoot(workspaceId);
      await contextService.writeFile(workspaceId, req.params.path, req.body.content, cloneRoot);
      // Update the size in context_docs if the file is registered.
      const byteLength = Buffer.byteLength(req.body.content, 'utf-8');
      await contextRepo.updateSizeByPath(workspaceId, req.params.path, byteLength);
      return { content: req.body.content };
    },
  );

  /**
   * GET /context/files/:path/usage
   * Returns how many agents have attached this document.
   */
  app.get(
    '/context/files/:path/usage',
    {
      schema: {
        params: FilePathParams,
        response: { 200: ContextDocUsage },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return contextRepo.getUsageByPath(workspaceId, req.params.path);
    },
  );

  /**
   * GET /context/index-status
   * Returns aggregated file/chunk counts and last-indexed timestamp.
   * Accepts optional `?repoId` to scope the index state to one repo.
   */
  app.get(
    '/context/index-status',
    {
      schema: {
        querystring: IndexStatusQuery,
        response: { 200: ContextIndexStatus },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const { repoId } = req.query as z.infer<typeof IndexStatusQuery>;
      return contextRepo.getIndexStatus(workspaceId, repoId);
    },
  );

  // =========================================================================
  // /agents/:id/context/* — attach/detach/reorder
  // =========================================================================

  /**
   * GET /agents/:id/context
   * List all context docs attached to an agent, ordered by `order`.
   */
  app.get(
    '/agents/:id/context',
    {
      schema: {
        params: IdParams,
        response: { 200: z.array(AgentContextLink) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const agent = await app.container.agentsRepo.getById(workspaceId, req.params.id);
      if (!agent) throw new NotFoundError('Agent not found');
      return agentContextRepo.listForAgent(req.params.id);
    },
  );

  /**
   * POST /agents/:id/context
   * Attach a context doc to an agent. Returns 422 when limit exceeded.
   */
  app.post(
    '/agents/:id/context',
    {
      schema: {
        params: IdParams,
        body: AttachContextBody,
        response: { 201: z.array(AgentContextLink) },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const agent = await app.container.agentsRepo.getById(workspaceId, req.params.id);
      if (!agent) throw new NotFoundError('Agent not found');

      // Verify the doc belongs to this workspace.
      const doc = await contextRepo.getById(workspaceId, req.body.doc_id);
      if (!doc) throw new NotFoundError('Context document not found');

      await agentContextRepo.attach(req.params.id, req.body.doc_id, req.body.order);
      reply.status(201);
      return agentContextRepo.listForAgent(req.params.id);
    },
  );

  /**
   * DELETE /agents/:id/context/:docId
   * Detach a context doc from an agent.
   */
  app.delete(
    '/agents/:id/context/:docId',
    {
      schema: {
        params: DocIdParams,
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const agent = await app.container.agentsRepo.getById(workspaceId, req.params.id);
      if (!agent) throw new NotFoundError('Agent not found');
      await agentContextRepo.detach(req.params.id, req.params.docId);
      return { ok: true };
    },
  );

  /**
   * PUT /agents/:id/context/reorder
   * Reorder attached context docs by submitting the full ordered ID list.
   */
  app.put(
    '/agents/:id/context/reorder',
    {
      schema: {
        params: IdParams,
        body: ReorderContextBody,
        response: { 200: z.array(AgentContextLink) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const agent = await app.container.agentsRepo.getById(workspaceId, req.params.id);
      if (!agent) throw new NotFoundError('Agent not found');
      await agentContextRepo.reorder(req.params.id, req.body.doc_ids);
      return agentContextRepo.listForAgent(req.params.id);
    },
  );

  // =========================================================================
  // /skills/:id/context/* — attach/detach/reorder (mirror of agent pattern)
  // =========================================================================

  /**
   * GET /skills/:id/context
   * List all context docs attached to a skill, ordered by `order`.
   */
  app.get(
    '/skills/:id/context',
    {
      schema: {
        params: IdParams,
        response: { 200: z.array(SkillContextLink) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await app.container.skillsRepo.getById(workspaceId, req.params.id);
      if (!skill) throw new NotFoundError('Skill not found');
      return skillContextRepo.listForSkill(req.params.id);
    },
  );

  /**
   * POST /skills/:id/context
   * Attach a context doc to a skill. Returns 422 when limit exceeded.
   */
  app.post(
    '/skills/:id/context',
    {
      schema: {
        params: IdParams,
        body: AttachContextBody,
        response: { 201: z.array(SkillContextLink) },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await app.container.skillsRepo.getById(workspaceId, req.params.id);
      if (!skill) throw new NotFoundError('Skill not found');

      const doc = await contextRepo.getById(workspaceId, req.body.doc_id);
      if (!doc) throw new NotFoundError('Context document not found');

      await skillContextRepo.attach(req.params.id, req.body.doc_id, req.body.order);
      reply.status(201);
      return skillContextRepo.listForSkill(req.params.id);
    },
  );

  /**
   * DELETE /skills/:id/context/:docId
   * Detach a context doc from a skill.
   */
  app.delete(
    '/skills/:id/context/:docId',
    {
      schema: {
        params: DocIdParams,
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await app.container.skillsRepo.getById(workspaceId, req.params.id);
      if (!skill) throw new NotFoundError('Skill not found');
      await skillContextRepo.detach(req.params.id, req.params.docId);
      return { ok: true };
    },
  );

  /**
   * PUT /skills/:id/context/reorder
   * Reorder attached context docs for a skill.
   */
  app.put(
    '/skills/:id/context/reorder',
    {
      schema: {
        params: IdParams,
        body: ReorderContextBody,
        response: { 200: z.array(SkillContextLink) },
      },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await app.container.skillsRepo.getById(workspaceId, req.params.id);
      if (!skill) throw new NotFoundError('Skill not found');
      await skillContextRepo.reorder(req.params.id, req.body.doc_ids);
      return skillContextRepo.listForSkill(req.params.id);
    },
  );
}
