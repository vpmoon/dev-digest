import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiPost, ApiClientError } from '../client.js';

export const RunAgentOnPrInput = z.object({
  pullId: z.string().min(1).describe('UUID of the pull request to review'),
  agentId: z.string().min(1).describe('UUID of the agent to run'),
});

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
        'Start an AI review of a pull request. Requires pullId (PR UUID) and agentId (agent UUID). Use list_agents first to get a valid agentId. Returns run results when complete.',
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
        const result = await apiPost(
          `/pulls/${input.pullId}/review`,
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
