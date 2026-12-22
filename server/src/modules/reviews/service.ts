import type { Container } from '../../platform/container.js';
import type { FindingActionKind, PrBriefRecord, RunEventKind, RunTrace } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import { ReviewRepository } from './repository.js';
import { type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { reviewToDto } from './helpers.js';
import { BriefExtractor, type FocusCandidate, type RiskCandidate } from './brief-extractor.js';
import { classifyFile } from './smart-diff/classifier.js';
import { BlastService } from '../blast/service.js';
import { resolveFeatureModel } from '../settings/feature-models.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over container.runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
export class ReviewService {
  private repo: ReviewRepository;
  private agents: Container['agentsRepo'];
  private executor: ReviewRunExecutor;

  constructor(private container: Container) {
    this.repo = new ReviewRepository(container.db);
    this.agents = container.agentsRepo;
    this.executor = new ReviewRunExecutor(container, this.repo, this.agents);
  }

  // ===========================================================================
  // Run a review for one or all enabled agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents to run. `all` → all enabled agents; else a single agent.
   */
  async resolveTargets(
    workspaceId: string,
    opts: { agentId?: string; all?: boolean },
  ): Promise<AgentRow[]> {
    if (opts.all) return this.agents.listEnabled(workspaceId);
    if (opts.agentId) {
      const agent = await this.agents.getById(workspaceId, opts.agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      return [agent];
    }
    throw new AppError('invalid_run_request', 'Provide agentId or all:true', 400);
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    return this.repo.deleteAgentRun(workspaceId, runId);
  }

  /**
   * Cancel an in-flight run. Signals a live runner to stop at its next
   * checkpoint AND marks the DB row cancelled + completes the bus immediately —
   * so cancel also works for ORPHANED runs (whose background process died on a
   * server restart) where signalling alone would do nothing.
   */
  async cancelRun(runId: string): Promise<void> {
    this.publish(runId, 'info', 'Cancellation requested — stopping…');
    this.container.runBus.cancel(runId);
    await this.repo.cancelRunIfRunning(runId);
    this.container.runBus.complete(runId);
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Run a review for each target agent. Each agent gets its own runId
   * (= agent_runs.id) created up-front so the SSE route can be subscribed
   * before/while the run progresses. A partial failure in one agent does not
   * abort the others.
   */
  async runReview(
    workspaceId: string,
    prId: string,
    targets: AgentRow[],
    logger?: Logger,
  ): Promise<{ runs: { run_id: string; agent_id: string; agent_name: string }[]; reviews: ReviewDto[] }> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    // Create the agent_run rows up front so a runId is available IMMEDIATELY —
    // the client persists these in global state and subscribes to the SSE
    // stream. The actual (slow) review runs in the background below.
    const runs: { run_id: string; agent_id: string; agent_name: string }[] = [];
    const jobs: { agent: AgentRow; runId: string }[] = [];
    for (const agent of targets) {
      const runId = await this.repo.createAgentRun({
        workspaceId,
        agentId: agent.id,
        prId,
        provider: agent.provider,
        model: agent.model,
      });
      runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
      jobs.push({ agent, runId });
    }

    // Fire-and-forget: the HTTP response returns now with the runIds; reviews
    // are persisted as each agent finishes and the client refetches on SSE done.
    void this.executor.executeRuns(workspaceId, pull, repo, jobs, logger).catch((err) => {
      logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
    });

    return { runs, reviews: [] };
  }

  private publish(runId: string, kind: RunEventKind, msg: string, data?: unknown) {
    return this.container.runBus.publish(runId, kind, msg, data);
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    return rows.map(({ review, findings }) =>
      reviewToDto(review, findings, review.agentId ? names.get(review.agentId) : null),
    );
  }

  async getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return this.repo.getRunTrace(runId);
  }

  // ===========================================================================
  // Intent reads (used by routes — avoids exposing repo directly)
  // ===========================================================================

  async getIntent(prId: string) {
    return this.repo.getIntent(prId);
  }

  async upsertIntent(
    prId: string,
    intent: import('@devdigest/shared').Intent,
    meta: import('./repository.js').IntentMeta,
  ) {
    return this.repo.upsertIntent(prId, intent, meta);
  }

  async getPull(workspaceId: string, prId: string) {
    return this.repo.getPull(workspaceId, prId);
  }

  async getPrFiles(prId: string) {
    return this.repo.getPrFiles(prId);
  }

  async getPrCommits(prId: string) {
    return this.repo.getPrCommits(prId);
  }

  // ===========================================================================
  // PR Brief
  // ===========================================================================

  async getBrief(prId: string): Promise<PrBriefRecord | undefined> {
    return this.repo.getBrief(prId);
  }

  /**
   * Generate (or regenerate) a PR brief via LLM. Upserts and returns the record.
   * Throws AppError('extraction_failed', ..., 503) if the LLM extraction fails.
   */
  async generateBrief(
    workspaceId: string,
    prId: string,
    log: Logger | undefined,
  ): Promise<PrBriefRecord> {
    // 1. Load pull (workspace-scoped)
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // 2. Load PR files and intent (nullable)
    const prFiles = await this.repo.getPrFiles(prId);
    const intent = await this.repo.getIntent(prId);

    // 3. Try to load blast radius (nullable — degrades gracefully)
    let blastRadius: import('@devdigest/shared').BlastRadius | null = null;
    try {
      const blastSvc = new BlastService(this.container);
      blastRadius = await blastSvc.getBlastRadius(prId, workspaceId);
    } catch {
      // Blast radius not available — skip (not fatal)
      log?.info?.('brief: blast radius unavailable, continuing without it');
    }

    // 4. Compute focusCandidates — ranked by SmartDiff role (core first) → blast callers → lines changed
    const ROLE_PRIORITY: Record<string, number> = { core: 0, wiring: 1, tests: 2, docs: 3, boilerplate: 4 };
    const focusCandidates: FocusCandidate[] = prFiles
      .map((f) => {
        const role = classifyFile(f.path);
        const priority = ROLE_PRIORITY[role] ?? 99;
        // Derive line from first @@ hunk header
        const lineMatch = f.patch?.match(/@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        const line = lineMatch ? parseInt(lineMatch[1]!, 10) : 1;
        return {
          file: f.path,
          line,
          source: 'smart_diff_core' as const,
          priority,
          linesChanged: (f.additions ?? 0) + (f.deletions ?? 0),
        };
      })
      .sort((a, b) => a.priority - b.priority || b.linesChanged - a.linesChanged)
      .map(({ file, line, source }): FocusCandidate => ({ file, line, source }));

    // Add blast caller paths as focus candidates
    if (blastRadius) {
      for (const downstream of blastRadius.downstream) {
        for (const caller of downstream.callers) {
          if (!focusCandidates.some((c) => c.file === caller.file)) {
            focusCandidates.push({ file: caller.file, line: caller.line, source: 'blast_caller' });
          }
        }
      }
    }

    // 5. Compute riskCandidates from blast downstream, out-of-scope paths, and new deps
    const riskCandidates: RiskCandidate[] = [];

    // High blast-radius items
    if (blastRadius && blastRadius.downstream.length > 0) {
      const highImpactFiles = blastRadius.downstream
        .flatMap((d) => d.callers.map((c) => c.file))
        .filter((f, i, arr) => arr.indexOf(f) === i)
        .slice(0, 5);
      if (highImpactFiles.length > 0) {
        riskCandidates.push({
          kind: 'blast_radius',
          title: 'High blast-radius changes',
          file_refs: highImpactFiles,
        });
      }
    }

    // Out-of-scope files (from intent)
    if (intent?.out_of_scope_paths && intent.out_of_scope_paths.length > 0) {
      const outOfScopeFiles = prFiles
        .filter((f) => intent.out_of_scope_paths!.some((p) => f.path.includes(p.replace('**', '').replace('*', ''))))
        .map((f) => f.path);
      if (outOfScopeFiles.length > 0) {
        riskCandidates.push({
          kind: 'out_of_scope',
          title: 'Files outside declared scope',
          file_refs: outOfScopeFiles,
        });
      }
    }

    // 6. Load context docs
    let contextDocs: import('@devdigest/shared').ContextDoc[] = [];
    try {
      contextDocs = await this.container.projectContextRepo.listDocs(workspaceId);
    } catch {
      // Context docs unavailable — skip
    }

    // 7. Resolve feature model
    const featureModel = await resolveFeatureModel(this.container, workspaceId, 'risk_brief');

    // 8. Call BriefExtractor
    const extractor = new BriefExtractor();
    const extractResult = await extractor.extract({
      workspaceId,
      pull: {
        id: pull.id,
        title: pull.title,
        body: pull.body,
        additions: pull.additions,
        deletions: pull.deletions,
        filesCount: pull.filesCount,
      },
      prFiles,
      intent: intent ?? null,
      blastRadius,
      focusCandidates,
      riskCandidates,
      contextDocs,
      model: featureModel.model,
      provider: featureModel.provider,
      container: this.container,
    });

    if (!extractResult.record) {
      throw new AppError('extraction_failed', 'PR Brief extraction failed', 503);
    }

    // 9. Persist and return
    await this.repo.upsertBrief(prId, extractResult.record);
    return extractResult.record;
  }
}
