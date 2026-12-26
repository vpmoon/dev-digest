/* ContextTab (SkillContextTab) — per-skill context document attachment,
   ordering, and SERIALIZES AS preview. REQ-12, REQ-13. */
"use client";

import React from "react";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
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
// Sortable row (attached docs only)
// ---------------------------------------------------------------------------

function SortableRow({
  doc,
  onToggle,
  onPreview,
}: {
  doc: ContextDoc;
  onToggle: () => void;
  onPreview: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: doc.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 16px",
    borderBottom: "1px solid var(--border)",
    background: isDragging ? "var(--bg-elevated)" : undefined,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <button
        type="button"
        aria-label={`Drag to reorder ${doc.name}`}
        {...attributes}
        {...listeners}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 20,
          height: 20,
          background: "none",
          border: "none",
          cursor: "grab",
          color: "var(--text-muted)",
          padding: 0,
          flexShrink: 0,
          touchAction: "none",
        }}
      >
        <Icon.Menu size={14} />
      </button>
      <input
        type="checkbox"
        id={`skill-ctx-doc-${doc.id}`}
        checked
        onChange={onToggle}
        aria-label={`Detach ${doc.name}`}
        style={{ flexShrink: 0 }}
      />
      <span style={{ flex: 1, fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {doc.name}
      </span>
      {doc.folder && (
        <span style={{ fontSize: 11, color: "var(--text-muted)", flexShrink: 0 }}>
          {doc.folder}
        </span>
      )}
      <button
        type="button"
        onClick={onPreview}
        aria-label={`Preview ${doc.name}`}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 4, background: "none", border: "1px solid var(--border)", borderRadius: 4, cursor: "pointer", color: "var(--text-muted)", flexShrink: 0 }}
      >
        <Icon.Eye size={12} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plain row (unattached docs)
// ---------------------------------------------------------------------------

function PlainRow({
  doc,
  onToggle,
  onPreview,
}: {
  doc: ContextDoc;
  onToggle: () => void;
  onPreview: () => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 16px", borderBottom: "1px solid var(--border)" }}>
      <div style={{ width: 20, height: 20, flexShrink: 0 }} />
      <input
        type="checkbox"
        id={`skill-ctx-doc-${doc.id}`}
        checked={false}
        onChange={onToggle}
        aria-label={`Attach ${doc.name}`}
        style={{ flexShrink: 0 }}
      />
      <span style={{ flex: 1, fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {doc.name}
      </span>
      {doc.folder && (
        <span style={{ fontSize: 11, color: "var(--text-muted)", flexShrink: 0 }}>
          {doc.folder}
        </span>
      )}
      <button
        type="button"
        onClick={onPreview}
        aria-label={`Preview ${doc.name}`}
        style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 4, background: "none", border: "1px solid var(--border)", borderRadius: 4, cursor: "pointer", color: "var(--text-muted)", flexShrink: 0 }}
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
      <pre style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 6, padding: "10px 14px", fontFamily: "var(--font-mono, monospace)", fontSize: 12, color: "var(--text-secondary)", margin: 0, whiteSpace: "pre-wrap" }}>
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

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sortedAttached = React.useMemo(
    () => (attachedLinks ?? []).slice().sort((a, b) => a.order - b.order),
    [attachedLinks],
  );

  const attachedIds = React.useMemo(
    () => new Set(sortedAttached.map((l) => l.id)),
    [sortedAttached],
  );

  const attachedDocs = React.useMemo(
    () =>
      sortedAttached
        .map((l) => (allDocs ?? []).find((d) => d.id === l.id))
        .filter((d): d is ContextDoc => !!d),
    [sortedAttached, allDocs],
  );

  const unattachedDocs = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (allDocs ?? [])
      .filter((d) => !attachedIds.has(d.id))
      .filter((d) => !q || d.name.toLowerCase().includes(q) || d.folder.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allDocs, attachedIds, filter]);

  const filteredAttached = React.useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return attachedDocs;
    return attachedDocs.filter(
      (d) => d.name.toLowerCase().includes(q) || d.folder.toLowerCase().includes(q),
    );
  }, [attachedDocs, filter]);

  const handleToggle = (doc: ContextDoc) => {
    if (attachedIds.has(doc.id)) {
      detach.mutate(doc.id, {
        onError: (err) => toast.error(`Failed to detach: ${err.message}`),
      });
    } else {
      attach.mutate(
        { doc_id: doc.id, order: sortedAttached.length },
        { onError: (err) => toast.error(`Failed to attach: ${err.message}`) },
      );
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = sortedAttached.findIndex((l) => l.id === active.id);
    const newIndex = sortedAttached.findIndex((l) => l.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const next = sortedAttached.map((l) => l.id);
    next.splice(oldIndex, 1);
    next.splice(newIndex, 0, active.id as string);

    reorder.mutate(
      { doc_ids: next },
      { onError: (err) => toast.error(`Failed to reorder: ${err.message}`) },
    );
  };

  const isLoading = docsLoading || linksLoading;
  const attachedCount = attachedLinks?.length ?? 0;

  return (
    <div>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 8, borderBottom: "1px solid var(--border)", marginBottom: 0 }}>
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
              style={{ paddingLeft: 26, paddingRight: 8, paddingTop: 6, paddingBottom: 6, border: "1px solid var(--border)", borderRadius: 6, fontSize: 12, background: "var(--bg-elevated)", color: "var(--text)", width: 180 }}
            />
          </div>
        </div>
      </div>

      {/* Subtitle */}
      <div style={{ padding: "10px 0", fontSize: 13, color: "var(--text-secondary)" }}>
        Any agent using this skill inherits these documents.
      </div>

      {/* Document list */}
      {isLoading ? (
        <Skeleton height={120} />
      ) : (filteredAttached.length === 0 && unattachedDocs.length === 0) ? (
        <div style={{ padding: "24px 0", fontSize: 13, color: "var(--text-muted)", textAlign: "center" }}>
          No context documents found. Add specs via the Project Context page.
        </div>
      ) : (
        <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={filteredAttached.map((d) => d.id)} strategy={verticalListSortingStrategy}>
              {filteredAttached.map((doc) => (
                <SortableRow
                  key={doc.id}
                  doc={doc}
                  onToggle={() => handleToggle(doc)}
                  onPreview={() => setPreviewPath({ path: doc.path, name: doc.name })}
                />
              ))}
            </SortableContext>
          </DndContext>
          {unattachedDocs.map((doc) => (
            <PlainRow
              key={doc.id}
              doc={doc}
              onToggle={() => handleToggle(doc)}
              onPreview={() => setPreviewPath({ path: doc.path, name: doc.name })}
            />
          ))}
        </div>
      )}

      <SerializesAsBlock links={sortedAttached} />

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
