/* ContextTab (SkillContextTab) — per-skill context document attachment,
   ordering, and SERIALIZES AS preview. REQ-12, REQ-13. */
"use client";

import React from "react";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import {
  useContextDocs,
  useSkillContext,
  useAttachSkillContextDoc,
  useDetachSkillContextDoc,
  useReorderSkillContext,
  type SkillContextLink,
  type ContextDoc,
} from "../../../../../../lib/hooks/project-context";
import { ContextDocPreviewModal } from "../../../../../../components/ContextDocPreviewModal/ContextDocPreviewModal";
import { useToast } from "../../../../../../lib/toast";

// ---------------------------------------------------------------------------
// Row component
// ---------------------------------------------------------------------------

function SkillContextRow({
  doc,
  isAttached,
  onToggle,
  onPreview,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: {
  doc: ContextDoc;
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
      {/* Drag handle (keyboard reorder) */}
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
        id={`skill-ctx-doc-${doc.id}`}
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
// SERIALIZES AS block
// ---------------------------------------------------------------------------

function SerializesAsBlock({ links }: { links: SkillContextLink[] }) {
  const sorted = links.slice().sort((a, b) => a.order - b.order);
  if (sorted.length === 0) return null;

  const text = ["## Project specifications", ...sorted.map((l) => `- ${l.path}`)].join("\n");

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
        Serializes as
      </div>
      <pre
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          padding: "10px 14px",
          fontFamily: "var(--font-mono, monospace)",
          fontSize: 12,
          color: "var(--text-secondary)",
          margin: 0,
          whiteSpace: "pre-wrap",
        }}
      >
        {text}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export function ContextTab({ skill }: { skill: Skill }) {
  const toast = useToast();
  const [filter, setFilter] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<{ path: string; name: string } | null>(null);

  const { data: allDocs, isLoading: docsLoading } = useContextDocs();
  const { data: attachedLinks, isLoading: linksLoading } = useSkillContext(skill.id);
  const attach = useAttachSkillContextDoc(skill.id);
  const detach = useDetachSkillContextDoc(skill.id);
  const reorder = useReorderSkillContext(skill.id);

  const attachedIds = React.useMemo(
    () => new Set((attachedLinks ?? []).map((l) => l.id)),
    [attachedLinks],
  );

  const sortedAttached = React.useMemo(
    () => (attachedLinks ?? []).slice().sort((a, b) => a.order - b.order),
    [attachedLinks],
  );

  const filteredDocs = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (allDocs ?? []).filter(
      (d) =>
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.folder.toLowerCase().includes(q),
    );
  }, [allDocs, filter]);

  const displayDocs = React.useMemo(() => {
    const attachedFiltered = sortedAttached
      .map((l) => (allDocs ?? []).find((d) => d.id === l.id))
      .filter((d): d is ContextDoc => !!d && filteredDocs.some((fd) => fd.id === d.id));
    const unattachedFiltered = filteredDocs
      .filter((d) => !attachedIds.has(d.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...attachedFiltered, ...unattachedFiltered];
  }, [sortedAttached, allDocs, filteredDocs, attachedIds]);

  const handleToggle = (doc: ContextDoc) => {
    if (attachedIds.has(doc.id)) {
      detach.mutate(doc.id, {
        onError: (err) => toast.error(`Failed to detach document: ${err.message}`),
      });
    } else {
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
  const attachedCount = attachedLinks?.length ?? 0;

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          paddingBottom: 8,
          borderBottom: "1px solid var(--border)",
          marginBottom: 0,
        }}
      >
        <span style={{ fontWeight: 600, fontSize: 14 }}>
          Project context {attachedCount} attached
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

      {/* Subtitle (AC-18) */}
      <div style={{ padding: "10px 0", fontSize: 13, color: "var(--text-secondary)" }}>
        Any agent using this skill inherits these documents.
      </div>

      {/* Document list */}
      {isLoading ? (
        <Skeleton height={120} />
      ) : displayDocs.length === 0 ? (
        <div style={{ padding: "24px 0", fontSize: 13, color: "var(--text-muted)", textAlign: "center" }}>
          No context documents found. Add specs via the Project Context page.
        </div>
      ) : (
        <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
          {displayDocs.map((doc) => {
            const isAttached = attachedIds.has(doc.id);
            const attachedIdx = sortedAttached.findIndex((l) => l.id === doc.id);
            return (
              <SkillContextRow
                key={doc.id}
                doc={doc}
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

      {/* SERIALIZES AS block — dynamic, updates on attachment/reorder (AC-19) */}
      <SerializesAsBlock links={sortedAttached} />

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
