/* hooks/blast.ts — React Query hook for the GET /pulls/:id/blast endpoint. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadius } from "@devdigest/shared";

/**
 * Fetches blast-radius data for a pull request.
 * Disabled when prId is null or undefined.
 */
export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["blast", prId],
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
