/* ProjectContextPage — two-column layout: file-list (left) + selected-file
   panel with Preview/Edit tabs (right). Index status footer. REQ-1–6. */
"use client";

import React from "react";
import { Button, Icon, Badge, Skeleton, EmptyState } from "@devdigest/ui";
import {
  useContextDocs,
  useContextIndexStatus,
  useContextFileContent,
  useContextFileUsage,
  useUpdateContextFile,
  useAddContextFile,
  type ContextDoc,
} from "../../../../lib/hooks/project-context";
import { useToast } from "../../../../lib/toast";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function groupByFolder(docs: ContextDoc[]): Map<string, ContextDoc[]> {
  const map = new Map<string, ContextDoc[]>();
  for (const doc of docs) {
    const key = doc.folder || "(root)";
    const existing = map.get(key) ?? [];
    existing.push(doc);
    map.set(key, existing);
  }
  return map;
}

function formatLastIndexed(isoStr: string | null): string {
  if (!isoStr) return "never";
  const delta = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(delta / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// File-list panel
// ---------------------------------------------------------------------------

function FileListPanel({
  docs,
  selectedPath,
  onSelect,
}: {
  docs: ContextDoc[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const groups = groupByFolder(docs);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
      {Array.from(groups.entries()).map(([folder, files]) => (
        <div key={folder}>
          <div
            style={{
              padding: "8px 16px 4px",
              fontSize: 11,
              fontWeight: 600,
              color: "var(--text-muted)",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            {folder}
          </div>
          {files.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelect(f.path)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: "7px 16px",
                background: selectedPath === f.path ? "var(--bg-active, var(--accent-bg))" : "transparent",
                border: "none",
                cursor: "pointer",
                textAlign: "left",
                borderRadius: 0,
              }}
            >
              <Icon.FileText size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              <span style={{ flex: 1, fontSize: 13, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {f.name}
              </span>
              {f.isManual && (
                <Badge color="var(--text-muted)" bg="var(--bg-elevated)">
                  manual
                </Badge>
              )}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// File detail panel: Preview / Edit tabs
// ---------------------------------------------------------------------------

function FileDetailPanel({ path }: { path: string }) {
  const [tab, setTab] = React.useState<"preview" | "edit">("preview");
  const [editContent, setEditContent] = React.useState<string | null>(null);
  const toast = useToast();

  const { data: contentData, isLoading: contentLoading } = useContextFileContent(path);
  const { data: usage } = useContextFileUsage(path);
  const updateFile = useUpdateContextFile();

  // Sync edit textarea from loaded content when path changes
  React.useEffect(() => {
    if (contentData?.content != null) {
      setEditContent(contentData.content);
    }
  }, [path, contentData?.content]);

  const rawContent = contentData?.content ?? "";
  const isLargeFile = rawContent.length > 200 * 1024; // >200 KB

  const handleSave = () => {
    if (editContent == null) return;
    updateFile.mutate(
      { path, content: editContent },
      {
        onError: (err) => toast.error(`Save failed: ${err.message}`),
      },
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Tab header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 24px",
          borderBottom: "1px solid var(--border)",
          flexShrink: 0,
        }}
      >
        {/* Tabs - accessible tablist */}
        <div role="tablist" style={{ display: "flex", gap: 0 }}>
          {(["preview", "edit"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              type="button"
              onClick={() => setTab(t)}
              style={{
                padding: "12px 16px",
                background: "none",
                border: "none",
                borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent",
                fontSize: 13,
                fontWeight: tab === t ? 600 : 400,
                color: tab === t ? "var(--text)" : "var(--text-muted)",
                cursor: "pointer",
                textTransform: "capitalize",
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {usage != null && (
            <Badge color="var(--text-muted)">
              Used by {usage.agent_count} {usage.agent_count === 1 ? "agent" : "agents"}
            </Badge>
          )}
        </div>
      </div>

      {/* Tab body */}
      <div style={{ flex: 1, overflow: "auto", padding: 24 }}>
        {contentLoading ? (
          <Skeleton height={200} />
        ) : tab === "preview" ? (
          <pre
            style={{
              fontFamily: "var(--font-mono, monospace)",
              fontSize: 13,
              lineHeight: 1.6,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              color: "var(--text)",
            }}
          >
            {rawContent || "—"}
          </pre>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%" }}>
            {isLargeFile && (
              <div
                style={{
                  padding: "8px 12px",
                  background: "var(--warn-bg, #fff7ed)",
                  border: "1px solid var(--warn, #f97316)",
                  borderRadius: 6,
                  fontSize: 12,
                  color: "var(--warn-text, #9a3412)",
                }}
              >
                Large file (&gt;200 KB) — editing may be slow. Files larger than 200 KB are
                truncated when injected into the prompt.
              </div>
            )}
            <textarea
              value={editContent ?? rawContent}
              onChange={(e) => setEditContent(e.target.value)}
              aria-label="File content"
              style={{
                flex: 1,
                minHeight: 400,
                fontFamily: "var(--font-mono, monospace)",
                fontSize: 13,
                lineHeight: 1.6,
                padding: 12,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                resize: "vertical",
                color: "var(--text)",
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button
                kind="primary"
                size="sm"
                onClick={handleSave}
                disabled={updateFile.isPending}
              >
                {updateFile.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add File dialog (simple text input)
// ---------------------------------------------------------------------------

function AddFileDialog({ onClose }: { onClose: () => void }) {
  const [path, setPath] = React.useState("");
  const addFile = useAddContextFile();
  const toast = useToast();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!path.trim()) return;
    addFile.mutate(
      { path: path.trim() },
      {
        onSuccess: () => {
          toast.success("File added");
          onClose();
        },
        onError: (err) => toast.error(`Failed to add file: ${err.message}`),
      },
    );
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", zIndex: 50, padding: 28 }}
    >
      <div
        onClick={onClose}
        style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)" }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add file"
        style={{
          position: "relative",
          width: 480,
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          borderRadius: 14,
          padding: 24,
        }}
      >
        <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 16 }}>Add file by path</h2>
        <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 16 }}>
          Enter a relative path to a markdown file within your repository. The path is validated
          server-side to stay within the repository root.
        </p>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            type="text"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="e.g. docs/architecture.md"
            aria-label="File path"
            style={{
              padding: "8px 12px",
              border: "1px solid var(--border)",
              borderRadius: 6,
              fontSize: 13,
              background: "var(--bg-elevated)",
              color: "var(--text)",
            }}
            autoFocus
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button kind="secondary" size="sm" onClick={onClose} type="button">
              Cancel
            </Button>
            <Button kind="primary" size="sm" type="submit" disabled={addFile.isPending || !path.trim()}>
              {addFile.isPending ? "Adding…" : "Add file"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Index status footer
// ---------------------------------------------------------------------------

function IndexStatusFooter() {
  const { data: status } = useContextIndexStatus();

  if (!status) return null;

  return (
    <div
      style={{
        padding: "8px 16px",
        borderTop: "1px solid var(--border)",
        fontSize: 12,
        color: "var(--text-muted)",
        display: "flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      <Icon.Database size={12} />
      <span>
        Indexed: {status.files_count} {status.files_count === 1 ? "file" : "files"}
        {" · "}
        {status.chunks_count} {status.chunks_count === 1 ? "chunk" : "chunks"}
        {" · "}
        last {formatLastIndexed(status.last_indexed_at)}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function ProjectContextPage() {
  const { data: docs, isLoading, isError, refetch } = useContextDocs();
  const [selectedPath, setSelectedPath] = React.useState<string | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);

  const handleRefresh = () => {
    void refetch();
  };

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      {/* Left: file list */}
      <div
        style={{
          width: 280,
          flexShrink: 0,
          borderRight: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-surface)",
          minHeight: 0,
        }}
      >
        {/* Toolbar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
            flexShrink: 0,
          }}
        >
          <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>Files</span>
          <Button
            kind="ghost"
            size="sm"
            icon="Plus"
            aria-label="Add file"
            onClick={() => setAddOpen(true)}
          />
          <Button
            kind="ghost"
            size="sm"
            icon="RefreshCw"
            aria-label="Refresh files"
            onClick={handleRefresh}
          />
        </div>

        {/* File list */}
        <div style={{ flex: 1, overflow: "auto" }}>
          {isLoading ? (
            <div style={{ padding: 16 }}>
              <Skeleton height={40} />
              <Skeleton height={40} />
              <Skeleton height={40} />
            </div>
          ) : isError ? (
            <div style={{ padding: 16, fontSize: 13, color: "var(--error)" }}>
              Couldn't load specs
            </div>
          ) : !docs || docs.length === 0 ? (
            <EmptyState
              title="No spec files yet"
              body="Drop your PRDs, tech specs, and acceptance criteria under .devdigest/specs/."
            />
          ) : (
            <FileListPanel
              docs={docs}
              selectedPath={selectedPath}
              onSelect={setSelectedPath}
            />
          )}
        </div>

        {/* Index status footer */}
        <IndexStatusFooter />
      </div>

      {/* Right: file detail */}
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {selectedPath ? (
          <FileDetailPanel path={selectedPath} />
        ) : (
          <div
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-muted)",
              fontSize: 14,
            }}
          >
            Select a file to preview or edit
          </div>
        )}
      </div>

      {/* Add file dialog */}
      {addOpen && <AddFileDialog onClose={() => setAddOpen(false)} />}
    </div>
  );
}
