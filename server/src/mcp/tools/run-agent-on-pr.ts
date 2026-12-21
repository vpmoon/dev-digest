import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGet, apiPost, ApiClientError } from '../client.js';

export const RunAgentOnPrInput = z.object({
  repoId: z.string().uuid().describe('UUID of the repository'),
  prNumber: z.number().int().positive().describe('Pull request number (e.g. 11)'),
  agentId: z.string().min(1).describe('UUID of the agent to run'),
});

const PrListItem = z.object({ id: z.string(), number: z.number() });

const RunReviewResponse = z.object({
  pr_id: z.string(),
  runs: z.array(z.any()),
  reviews: z.array(z.any()),
});

const RunAgentOnPrOutputSchema = z.object({
  pr_id: z.string(),
  runs: z.array(z.any()),
  reviews: z.array(z.any()),
});

export function registerRunAgentOnPr(server: McpServer): void {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run Agent on PR',
      description:
        'Start an AI review of a pull request. Requires repoId (repo UUID), prNumber (PR number), and agentId (agent UUID). Use list_agents first to get a valid agentId. Returns run results when complete.',
      inputSchema: RunAgentOnPrInput.shape,
      outputSchema: RunAgentOnPrOutputSchema.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        const pulls = await apiGet(`/repos/${input.repoId}/pulls`, z.array(PrListItem));
        const pr = pulls.find((p) => p.number === input.prNumber);
        if (!pr) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: `PR #${input.prNumber} not found in repo ${input.repoId}` }],
          };
        }

        const result = await apiPost(
          `/pulls/${pr.id}/review`,
          { agentId: input.agentId },
          RunReviewResponse,
        );
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text' as const, text: message }],
        };
      }
    },
  );
}
