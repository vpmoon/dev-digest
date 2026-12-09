/* BlastRadiusBlock — Tree/Graph view of blast-radius data for a PR.
   Rendered on the PR Overview tab after IntentCard/IntentEmptyState. */
"use client"; // needs useState for view toggle + useBlastRadius (data fetching hook)

import React from "react";
import { useTranslations } from "next-intl";
import { useBlastRadius } from "../../lib/hooks/blast";
import { githubBlobUrl } from "../../lib/github-urls";
import type { DownstreamImpact } from "@devdigest/shared";

interface BlastRadiusBlockProps {
  prId: string;
  repoFullName: string;
  headSha: string;
}

type ViewMode = "tree" | "graph";

// ---- Lazy-loaded graph component to avoid importing mermaid in this module ----
const BlastRadiusGraph = React.lazy(() =>
  import("./BlastRadiusGraph").then((m) => ({ default: m.BlastRadiusGraph })),
);

// ---- Sub-components ----

function LoadingSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading blast radius"
      style={{ display: "flex", flexDirection: "column", gap: 8 }}
    >
      {[80, 60, 70].map((w) => (
        <div
          key={w}
          style={{
            height: 16,
            width: `${w}%`,
            background: "var(--bg-sunken, rgba(99,102,241,.10))",
            borderRadius: 4,
          }}
        />
      ))}
    </div>
  );
}

function DegradedBanner({ reason }: { reason: string | undefined }) {
  return (
    <div
      role="alert"
      style={{
        background: "var(--warn-muted, rgba(234,179,8,.12))",
        border: "1px solid var(--warn, #ca8a04)",
        borderRadius: 6,
        padding: "8px 12px",
        fontSize: 13,
        color: "var(--warn, #ca8a04)",
      }}
    >
      {reason ?? "Blast radius results may be incomplete."}
    </div>
  );
}

function StatItem({ label, value }: { label: string; value: number }) {
  return (
    <span
      style={{
        display: "inline-flex",
        gap: 4,
        alignItems: "baseline",
        fontSize: 13,
        color: "var(--text-secondary)",
      }}
    >
      <strong style={{ fontSize: 15, color: "var(--text-primary, inherit)" }}>{value}</strong>
      {label}
    </span>
  );
}

function DownstreamEntry({
  entry,
  repoFullName,
  headSha,
}: {
  entry: DownstreamImpact;
  repoFullName: string;
  headSha: string;
}) {
  return (
    <details style={{ marginBottom: 8 }}>
      <summary
        style={{
          cursor: "pointer",
          fontSize: 13,
          fontWeight: 500,
          color: "var(--text-primary, inherit)",
          listStyle: "none",
          display: "flex",
          gap: 8,
          alignItems: "center",
          padding: "4px 0",
        }}
      >
        <code>{entry.symbol}</code>
        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
          {entry.callers.length} caller{entry.callers.length !== 1 ? "s" : ""}
        </span>
        {entry.endpoints_affected.map((ep) => (
          <span
            key={ep}
            style={{
              fontSize: 11,
              background: "var(--bg-sunken, rgba(99,102,241,.10))",
              color: "var(--accent, #6366f1)",
              borderRadius: 3,
              padding: "1px 5px",
            }}
          >
            {ep}
          </span>
        ))}
        {entry.crons_affected.map((cr) => (
          <span
            key={cr}
            style={{
              fontSize: 11,
              background: "rgba(234,179,8,.12)",
              color: "var(--warn, #ca8a04)",
              borderRadius: 3,
              padding: "1px 5px",
            }}
          >
            {cr}
          </span>
        ))}
      </summary>
      <ul style={{ margin: "6px 0 0 16px", padding: 0, listStyle: "none", fontSize: 13 }}>
        {entry.callers.map((caller) => {
          const href = githubBlobUrl(repoFullName, headSha, caller.file, caller.line);
          return (
            <li key={`${caller.file}:${caller.line}`} style={{ marginBottom: 3 }}>
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                style={{ color: "var(--accent, #6366f1)", textDecoration: "none" }}
              >
                {caller.file}:{caller.line}
              </a>
              {caller.name !== entry.symbol && (
                <span style={{ color: "var(--text-muted)", marginLeft: 6 }}>{caller.name}</span>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

// ---- Main component ----

export function BlastRadiusBlock({ prId, repoFullName, headSha }: BlastRadiusBlockProps) {
  const t = useTranslations("blast");
  const { data, isLoading } = useBlastRadius(prId);
  const [view, setView] = React.useState<ViewMode>("tree");

  if (isLoading) {
    return <LoadingSkeleton />;
  }

  if (!data) return null;

  const totalCallers = data.downstream.reduce((s, d) => s + d.callers.length, 0);
  const totalEndpoints = data.downstream.reduce(
    (s, d) => s + d.endpoints_affected.length,
    0,
  );
  const totalCrons = data.downstream.reduce((s, d) => s + d.crons_affected.length, 0);

  return (
    <section
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: "var(--bg-elevated)",
        padding: 18,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {/* Degraded warning banner */}
      {data.degraded && <DegradedBanner reason={data.degraded_reason} />}

      {/* Stats bar */}
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
        <StatItem label={t("stat.symbols")} value={data.changed_symbols.length} />
        <StatItem label={t("stat.callers")} value={totalCallers} />
        <StatItem label={t("stat.endpoints")} value={totalEndpoints} />
        <StatItem label={t("stat.crons")} value={totalCrons} />
      </div>

      {/* Tree / Graph toggle */}
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          onClick={() => setView("tree")}
          style={{
            fontSize: 12,
            padding: "3px 10px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: view === "tree" ? "var(--accent, #6366f1)" : "transparent",
            color: view === "tree" ? "#fff" : "var(--text-secondary)",
            cursor: "pointer",
          }}
        >
          {t("view.tree")}
        </button>
        <button
          type="button"
          onClick={() => setView("graph")}
          style={{
            fontSize: 12,
            padding: "3px 10px",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: view === "graph" ? "var(--accent, #6366f1)" : "transparent",
            color: view === "graph" ? "#fff" : "var(--text-secondary)",
            cursor: "pointer",
          }}
        >
          {t("view.graph")}
        </button>
      </div>

      {/* Tree view */}
      {view === "tree" && (
        <div>
          {data.downstream.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--text-muted)" }}>
              {t("noDownstream", { count: data.changed_symbols.length })}
            </p>
          ) : (
            data.downstream.map((entry) => (
              <DownstreamEntry
                key={entry.symbol}
                entry={entry}
                repoFullName={repoFullName}
                headSha={headSha}
              />
            ))
          )}
        </div>
      )}

      {/* Graph view */}
      {view === "graph" && (
        <React.Suspense fallback={<LoadingSkeleton />}>
          <BlastRadiusGraph data={data} ariaLabel={t("graph.ariaLabel")} />
        </React.Suspense>
      )}

      {/* Prior PRs placeholder */}
      <details style={{ marginTop: 4 }}>
        <summary
          style={{
            cursor: "pointer",
            fontSize: 12,
            color: "var(--text-muted)",
            listStyle: "none",
            userSelect: "none",
          }}
        >
          Prior PRs touching these files
        </summary>
        <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "6px 0 0 12px" }}>
          TODO: no data source yet.
        </p>
      </details>
    </section>
  );
}
