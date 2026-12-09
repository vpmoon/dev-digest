/**
 * Blast service — thin orchestration layer.
 *
 * Resolves a PR → repo → file paths from the DB, then delegates to
 * container.repoIntel for the blast computation, and maps the result via
 * the pure mapper. No adapter imports — all I/O goes through the container.
 */

import { and, eq } from 'drizzle-orm';
import type { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import * as t from '../../db/schema.js';
import { mapBlastResult } from './mapper.js';

export class BlastService {
  constructor(private container: Container) {}

  async getBlastRadius(prId: string, workspaceId: string): Promise<BlastRadius> {
    // 1. Resolve PR (workspace-scoped)
    const [pr] = await this.container.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));

    if (!pr) {
      throw new NotFoundError('Pull request not found');
    }

    // 2. Collect changed file paths
    const files = await this.container.db
      .select({ path: t.prFiles.path })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));

    const filePaths = files.map((f) => f.path);

    // 3. Ask repo-intel for the blast result (degrades gracefully when unindexed)
    const blastResult = await this.container.repoIntel.getBlastRadius(pr.repoId, filePaths);

    // 4. Map to the shared DTO
    return mapBlastResult(blastResult);
  }
}
