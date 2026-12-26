/* AgentContextTab — per-agent context document attachment, ordering, and
   token estimate. REQ-7, REQ-8, REQ-9, REQ-10, REQ-11. */
"use client";

import React from "react";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import {
  useContextDocs,
  useAgentContext,
  useAttachContextDoc,
  useDetachContextDoc,
  useReorderAgentContext,
  type AgentContextLink,
  type ContextDoc,
} from "../../../../../lib/hooks/project-context";
import { estimateTokens } from "../../../../../lib/token-estimate";
import { ContextDocPreviewModal } from "../../../../../components/ContextDocPreviewModal/ContextDocPreviewModal";
import { useToast } from "../../../../../lib/toast";

// ---------------------------------------------------------------------------
// Row component
// ---------------------------------------------------------------------------

function AgentContextRow({
  doc,
  link,
  isAttached,
  onToggle,
  onPreview,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: {
  doc: ContextDoc;
  link: AgentContextLink | undefined;
  isAttached: boolean;
  onToggle: () => void;
  onPreview: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  // Keyboard reorder on drag handle: Arrow Up / Down (NFR-7)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (canMoveUp) onMoveUp();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (canMoveDown) onMoveDown();
    }
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "7px 16px",
        borderBottom: "1px solid var(--border)",
      }}
    >
      {/* Drag handle (keyboard-reorder via arrow keys) */}
      <button
        type="button"
        aria-label={`Reorder ${doc.name} — use arrow keys`}
        onKeyDown={handleKeyDown}
        disabled={!isAttached}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 20,
          height: 20,
          background: "none",
          border: "none",
          cursor: isAttached ? "grab" : "default",
          color: isAttached ? "var(--text-muted)" : "var(--border)",
          padding: 0,
          flexShrink: 0,
        }}
      >
        <Icon.Menu size={14} />
      </button>

      {/* Attach / detach checkbox */}
      <input
        type="checkbox"
        id={`ctx-doc-${doc.id}`}
        checked={isAttached}
        onChange={onToggle}
        aria-label={`${isAttached ? "Detach" : "Attach"} ${doc.name}`}
        style={{ flexShrink: 0 }}
      />

      {/* Filename */}
      <span style={{ flex: 1, fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {doc.name}
      </span>

      {/* Folder tag */}
      {doc.folder && (
        <span style={{ fontSize: 11, color: "var(--text-muted)", flexShrink: 0 }}>
          {doc.folder}
        </span>
      )}

      {/* Category badge */}
      <Badge color="var(--text-muted)" bg="var(--bg-elevated)">
        {doc.category}
      </Badge>

      {/* Preview button */}
      <button
        type="button"
        onClick={onPreview}
        aria-label={`Preview ${doc.name}`}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 4,
          background: "none",
          border: "1px solid var(--border)",
          borderRadius: 4,
          cursor: "pointer",
          color: "var(--text-muted)",
          flexShrink: 0,
        }}
      >
        <Icon.Eye size={12} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export function AgentContextTab({ agent }: { agent: Agent }) {
  const toast = useToast();
  const [filter, setFilter] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<{ path: string; name: string } | null>(null);

  const { data: allDocs, isLoading: docsLoading } = useContextDocs();
  const { data: attachedLinks, isLoading: linksLoading } = useAgentContext(agent.id);
  const attach = useAttachContextDoc(agent.id);
  const detach = useDetachContextDoc(agent.id);
  const reorder = useReorderAgentContext(agent.id);

  // Set of attached doc IDs for quick lookup
  const attachedIds = React.useMemo(
    () => new Set((attachedLinks ?? []).map((l) => l.id)),
    [attachedLinks],
  );

  // Ordered attached links (by order field)
  const sortedAttached = React.useMemo(
    () => (attachedLinks ?? []).slice().sort((a, b) => a.order - b.order),
    [attachedLinks],
  );

  // All docs, filtered by search
  const filteredDocs = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (allDocs ?? []).filter(
      (d) =>
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.folder.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q),
    );
  }, [allDocs, filter]);

  // Attached docs come first (in order), unattached follow alpha-sorted
  const displayDocs = React.useMemo(() => {
    const attachedFiltered = sortedAttached
      .map((l) => (allDocs ?? []).find((d) => d.id === l.id))
      .filter((d): d is ContextDoc => !!d && filteredDocs.some((fd) => fd.id === d.id));
    const unattachedFiltered = filteredDocs
      .filter((d) => !attachedIds.has(d.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...attachedFiltered, ...unattachedFiltered];
  }, [sortedAttached, allDocs, filteredDocs, attachedIds]);

  // Token estimate (synchronous computation during render — NFR-3)
  const tokenEstimate = estimateTokens(
    sortedAttached
      .map((l) => ({ charCount: l.charCount }))
      .filter((x) => x.charCount > 0),
  );

  const handleToggle = (doc: ContextDoc) => {
    if (attachedIds.has(doc.id)) {
      // Optimistic detach
      detach.mutate(doc.id, {
        onError: (err) => toast.error(`Failed to detach document: ${err.message}`),
      });
    } else {
      // Optimistic attach — append at the end
      attach.mutate(
        { doc_id: doc.id, order: sortedAttached.length },
        {
          onError: (err) => toast.error(`Failed to attach document: ${err.message}`),
        },
      );
    }
  };

  const handleMove = (docId: string, direction: -1 | 1) => {
    const idx = sortedAttached.findIndex((l) => l.id === docId);
    if (idx === -1) return;
    const next = sortedAttached.map((l) => l.id);
    const target = idx + direction;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    reorder.mutate(
      { doc_ids: next },
      {
        onError: (err) => toast.error(`Failed to reorder documents: ${err.message}`),
      },
    );
  };

  const isLoading = docsLoading || linksLoading;

  const totalDocs = allDocs?.length ?? 0;
  const attachedCount = attachedLinks?.length ?? 0;

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 0 8px 0",
          borderBottom: "1px solid var(--border)",
          marginBottom: 0,
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 14 }}>
          Project context {attachedCount} of {totalDocs} attached
        </span>
        <div style={{ marginLeft: "auto" }}>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <Icon.Search size={12} style={{ position: "absolute", left: 8, color: "var(--text-muted)" }} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter documents…"
              aria-label="Filter context documents"
              style={{
                paddingLeft: 26,
                paddingRight: 8,
                paddingTop: 6,
                paddingBottom: 6,
                border: "1px solid var(--border)",
                borderRadius: 6,
                fontSize: 12,
                background: "var(--bg-elevated)",
                color: "var(--text)",
                width: 180,
              }}
            />
          </div>
        </div>
      </div>

      {/* Subtitle */}
      <div style={{ padding: "10px 0", fontSize: 13, color: "var(--text-secondary)" }}>
        Attached documents are injected into the prompt at runtime. Order matters — earlier documents appear first.
      </div>

      {/* Document list */}
      {isLoading ? (
        <Skeleton height={120} />
      ) : displayDocs.length === 0 ? (
        <div style={{ padding: "24px 0", fontSize: 13, color: "var(--text-muted)", textAlign: "center" }}>
          No context documents found. Add specs to .devdigest/specs/ or via the Project Context page.
        </div>
      ) : (
        <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
          {displayDocs.map((doc) => {
            const link = sortedAttached.find((l) => l.id === doc.id);
            const isAttached = attachedIds.has(doc.id);
            const attachedIdx = sortedAttached.findIndex((l) => l.id === doc.id);
            return (
              <AgentContextRow
                key={doc.id}
                doc={doc}
                link={link}
                isAttached={isAttached}
                onToggle={() => handleToggle(doc)}
                onPreview={() => setPreviewPath({ path: doc.path, name: doc.name })}
                onMoveUp={() => handleMove(doc.id, -1)}
                onMoveDown={() => handleMove(doc.id, 1)}
                canMoveUp={isAttached && attachedIdx > 0}
                canMoveDown={isAttached && attachedIdx < sortedAttached.length - 1}
              />
            );
          })}
        </div>
      )}

      {/* Token estimate footer */}
      <div style={{ padding: "10px 0 4px", fontSize: 12, color: "var(--text-muted)" }}>
        ≈ {tokenEstimate.toLocaleString()} tokens
      </div>

      {/* Footer note */}
      <div style={{ padding: "4px 0 8px", fontSize: 11, color: "var(--text-muted)" }}>
        Token estimate is approximate (ceil(chars/4)). Documents over 200 KB are truncated at injection.
      </div>

      {/* Preview modal */}
      {previewPath && (
        <ContextDocPreviewModal
          path={previewPath.path}
          name={previewPath.name}
          onClose={() => setPreviewPath(null)}
        />
      )}
    </div>
  );
}
