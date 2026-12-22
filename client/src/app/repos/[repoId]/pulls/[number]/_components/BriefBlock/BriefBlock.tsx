/* BriefBlock — PR Brief block for the Overview tab (S7, REQ-7, REQ-9, REQ-10).
   Renders empty state with "Generate Brief" button, or generated brief with
   summary + review_focus links. risk_areas are NOT rendered here — passed to
   parent (OverviewTab) for IntentCard or RiskAreasBlock. */
"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import { usePrBrief, useGenerateBrief } from "../../../../../../../lib/hooks/reviews";
import { ApiError } from "../../../../../../../lib/api";

// ---- Styles ----
const styles = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies React.CSSProperties,

  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  } satisfies React.CSSProperties,

  headerLabel: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "var(--text-muted)",
    textTransform: "uppercase" as const,
    display: "flex",
    alignItems: "center",
    gap: 6,
    flex: 1,
  } satisfies React.CSSProperties,

  iconBtn: {
    background: "transparent",
    border: "none",
    cursor: "pointer",
    color: "var(--text-muted)",
    display: "inline-flex",
    alignItems: "center",
    padding: 4,
    borderRadius: 4,
  } satisfies React.CSSProperties,

  emptyText: {
    fontSize: 13,
    color: "var(--text-secondary)",
    margin: 0,
  } satisfies React.CSSProperties,

  generateBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 12px",
    fontSize: 13,
    fontWeight: 500,
    background: "var(--accent, #6366f1)",
    color: "var(--accent-fg, #fff)",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
  } satisfies React.CSSProperties,

  summary: {
    fontStyle: "italic",
    fontSize: 14,
    lineHeight: 1.6,
    color: "var(--text-primary)",
    borderLeft: "3px solid var(--border-strong)",
    paddingLeft: 12,
    margin: 0,
  } satisfies React.CSSProperties,

  missingNotice: {
    fontSize: 12,
    color: "var(--text-muted)",
    padding: "6px 10px",
    background: "var(--bg-sunken, rgba(0,0,0,0.04))",
    borderRadius: 6,
    margin: 0,
  } satisfies React.CSSProperties,

  errorText: {
    fontSize: 12,
    color: "var(--crit, #ef4444)",
    margin: 0,
  } satisfies React.CSSProperties,
};

const MISSING_LABEL: Record<string, string> = {
  intent: "PR intent",
  blast: "Blast radius",
  context_docs: "Project context docs",
};

function missingLabel(key: string): string {
  return MISSING_LABEL[key] ?? key;
}

interface BriefBlockProps {
  prId: string;
  repoId: string;
}

export function BriefBlock({ prId, repoId: _repoId }: BriefBlockProps) {
  const { data: brief, isLoading } = usePrBrief(prId);
  const generate = useGenerateBrief(prId);

  const errorMessage =
    generate.isError && generate.error instanceof ApiError
      ? generate.error.message
      : generate.isError
        ? "Brief generation failed. Check server logs."
        : null;

  if (isLoading) {
    // Render nothing during initial load — avoids layout shift
    return null;
  }

  return (
    <div style={styles.card} role="region" aria-label="PR Brief">
      {/* Header */}
      <div style={styles.header}>
        <span style={styles.headerLabel}>
          <Icon.FileText size={13} />
          PR BRIEF
        </span>

        {brief && (
          <button
            type="button"
            style={{
              ...styles.iconBtn,
              opacity: generate.isPending ? 0.5 : 1,
            }}
            disabled={generate.isPending}
            onClick={() => generate.mutate()}
            aria-label="Regenerate PR brief"
            title="Regenerate brief"
          >
            <Icon.RefreshCw
              size={14}
              style={generate.isPending ? { animation: "spin 1s linear infinite" } : undefined}
            />
          </button>
        )}
      </div>

      {/* Status region — polite live region for dynamic changes */}
      <div aria-live="polite">
        {/* Empty state */}
        {!brief && (
          <>
            <p
              id={`brief-empty-${prId}`}
              style={styles.emptyText}
            >
              not generated yet
            </p>
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                style={{ ...styles.generateBtn, opacity: generate.isPending ? 0.6 : 1 }}
                disabled={generate.isPending}
                onClick={() => generate.mutate()}
                aria-describedby={`brief-empty-${prId}`}
              >
                {generate.isPending ? (
                  <>
                    <Icon.RefreshCw
                      size={13}
                      style={{ animation: "spin 1s linear infinite" }}
                    />
                    Generating…
                  </>
                ) : (
                  <>
                    <Icon.Zap size={13} />
                    Generate Brief
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {/* Generated state */}
        {brief && (
          <>
            {/* Summary */}
            <blockquote style={styles.summary}>&ldquo;{brief.summary}&rdquo;</blockquote>

            {/* Missing data notice */}
            {brief.missing && brief.missing.length > 0 && (
              <p style={styles.missingNotice}>
                Some data was unavailable during brief generation:{" "}
                {brief.missing.map(missingLabel).join(", ")}.
              </p>
            )}
          </>
        )}

        {/* Error from mutation */}
        {errorMessage && <p style={styles.errorText}>{errorMessage}</p>}
      </div>
    </div>
  );
}
