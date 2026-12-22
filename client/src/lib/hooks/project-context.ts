/* hooks/project-context.ts — TanStack Query hooks for the Project Context
   feature (REQ-1, REQ-4, REQ-5, REQ-7, REQ-9, REQ-10, REQ-12, REQ-13). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { ContextDoc, AgentContextLink, SkillContextLink, ContextDocUsage, ContextIndexStatus, ContextFileContent } from "@devdigest/shared";

export type { ContextDoc, AgentContextLink, SkillContextLink, ContextDocUsage, ContextIndexStatus, ContextFileContent };

// ---------------------------------------------------------------------------
// Local-only request body types (not part of the shared contract export).
// ---------------------------------------------------------------------------

export interface AttachContextBody {
  doc_id: string;
  order?: number;
}

export interface ReorderContextBody {
  doc_ids: string[];
}

// ---------------------------------------------------------------------------
// Context Docs — file list, index status, file content, file usage
// ---------------------------------------------------------------------------

export function useContextDocs() {
  return useQuery<ContextDoc[]>({
    queryKey: ["context", "docs"],
    queryFn: () => api.get<ContextDoc[]>("/context/files"),
  });
}

export function useContextIndexStatus() {
  return useQuery<ContextIndexStatus>({
    queryKey: ["context", "index-status"],
    queryFn: () => api.get<ContextIndexStatus>("/context/index-status"),
  });
}

export function useContextFileContent(path: string | null | undefined) {
  return useQuery<ContextFileContent>({
    queryKey: ["context", "file-content", path],
    queryFn: () => api.get<ContextFileContent>(`/context/files/content?path=${encodeURIComponent(path!)}`),
    enabled: !!path,
  });
}

export function useContextFileUsage(path: string | null | undefined) {
  return useQuery<ContextDocUsage>({
    queryKey: ["context", "file-usage", path],
    queryFn: () => api.get<ContextDocUsage>(`/context/files/usage?path=${encodeURIComponent(path!)}`),
    enabled: !!path,
  });
}

// ---------------------------------------------------------------------------
// Context Docs — mutations
// ---------------------------------------------------------------------------

export function useUpdateContextFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, content }: { path: string; content: string }) =>
      api.put<void>(`/context/files?path=${encodeURIComponent(path)}`, { content }),
    onSuccess: (_data, { path }) => {
      void qc.invalidateQueries({ queryKey: ["context", "file-content", path] });
      void qc.invalidateQueries({ queryKey: ["context", "docs"] });
    },
  });
}

export function useAddContextFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path }: { path: string }) =>
      api.post<ContextDoc>("/context/files", { path }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["context", "docs"] });
    },
  });
}

// ---------------------------------------------------------------------------
// Agent Context — queries and mutations
// ---------------------------------------------------------------------------

export function useAgentContext(agentId: string | null | undefined) {
  return useQuery<AgentContextLink[]>({
    queryKey: ["agent", agentId, "context"],
    queryFn: () => api.get<AgentContextLink[]>(`/agents/${agentId}/context`),
    enabled: !!agentId,
  });
}

export function useAttachContextDoc(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AttachContextBody) =>
      api.post<AgentContextLink>(`/agents/${agentId}/context`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agent", agentId, "context"] });
    },
  });
}

export function useDetachContextDoc(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (docId: string) =>
      api.del<void>(`/agents/${agentId}/context/${docId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agent", agentId, "context"] });
    },
  });
}

export function useReorderAgentContext(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ReorderContextBody) =>
      api.put<void>(`/agents/${agentId}/context/reorder`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["agent", agentId, "context"] });
    },
  });
}

// ---------------------------------------------------------------------------
// Skill Context — queries and mutations
// ---------------------------------------------------------------------------

export function useSkillContext(skillId: string | null | undefined) {
  return useQuery<SkillContextLink[]>({
    queryKey: ["skill", skillId, "context"],
    queryFn: () => api.get<SkillContextLink[]>(`/skills/${skillId}/context`),
    enabled: !!skillId,
  });
}

export function useAttachSkillContextDoc(skillId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AttachContextBody) =>
      api.post<SkillContextLink>(`/skills/${skillId}/context`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["skill", skillId, "context"] });
    },
  });
}

export function useDetachSkillContextDoc(skillId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (docId: string) =>
      api.del<void>(`/skills/${skillId}/context/${docId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["skill", skillId, "context"] });
    },
  });
}

export function useReorderSkillContext(skillId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ReorderContextBody) =>
      api.put<void>(`/skills/${skillId}/context/reorder`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["skill", skillId, "context"] });
    },
  });
}
