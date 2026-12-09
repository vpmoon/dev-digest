/* BlastRadiusBlock — Tree/Graph view of blast-radius data for a PR. */
"use client";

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

const BlastRadiusGraph = React.lazy(() =>
  import("./BlastRadiusGraph").then((m) => ({ default: m.BlastRadiusGraph })),
);

function LoadingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading blast radius" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {[80, 60, 70].map((w) => (
        <div key={w} style={{ height: 16, width: `${w}%`, background: "var(--bg-sunken, rgba(99,102,241,.10))", borderRadius: 4 }} />
      ))}
    </div>
  );
}

function DegradedBanner({ reason }: { reason: string | undefined }) {
  return (
    <div role="alert" style={{ background: "var(--warn-muted, rgba(234,179,8,.12))", border: "1px solid var(--warn, #ca8a04)", borderRadius: 6, padding: "8px 12px", fontSize: 13, color: "var(--warn, #ca8a04)" }}>
      {reason ?? "Blast radius results may be incomplete."}
    </div>
  );
}

function StatItem({ icon, label, value }: { icon: string; label: string; value: number }) {
  return (
    <span style={{ display: "inline-flex", gap: 5, alignItems: "center", fontSize: 13, color: "var(--text-secondary)" }}>
      <span style={{ color: "var(--accent, #6366f1)", fontSize: 12, fontFamily: "monospace" }}>{icon}</span>
      <strong style={{ fontSize: 14, color: "var(--text-primary, inherit)" }}>{value}</strong>
      {label}
    </span>
  );
}

function DownstreamEntry({ entry, repoFullName, headSha }: { entry: DownstreamImpact; repoFullName: string; headSha: string }) {
  const [open, setOpen] = React.useState(true);

  return (
    <div style={{ marginBottom: 6, borderRadius: 6, background: "var(--bg-sunken, rgba(0,0,0,.18))", overflow: "hidden" }}>
      {/* Symbol row */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left" }}
      >
        <span style={{ fontSize: 11, color: "var(--text-muted)", flexShrink: 0, width: 10 }}>{open ? "▼" : "▶"}</span>
        <span style={{ fontSize: 13, color: "var(--accent, #6366f1)", flexShrink: 0 }}>{"<>"}</span>
        <code style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary, inherit)", flex: 1 }}>{entry.symbol}</code>
        <span style={{ fontSize: 12, color: "var(--text-muted)", flexShrink: 0 }}>
          {entry.callers.length} caller{entry.callers.length !== 1 ? "s" : ""}
        </span>
      </button>

      {/* Callers + badges */}
      {open && (
        <div style={{ padding: "0 12px 10px 32px" }}>
          <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {entry.callers.map((caller, i) => {
              const isLast = i === entry.callers.length - 1;
              const href = githubBlobUrl(repoFullName, headSha, caller.file, caller.line);
              return (
                <li key={`${caller.file}:${caller.line}`} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3, fontSize: 13 }}>
                  <span style={{ color: "var(--text-muted)", fontFamily: "monospace", fontSize: 12, flexShrink: 0 }}>{isLast ? "└─" : "├─"}</span>
                  <span style={{ color: "var(--text-muted)", fontSize: 12, flexShrink: 0 }}>↳</span>
                  <a href={href} target="_blank" rel="noreferrer" style={{ color: "var(--text-secondary)", textDecoration: "none", fontFamily: "monospace", fontSize: 12 }}>
                    {caller.file}:{caller.line}
                  </a>
                </li>
              );
            })}
          </ul>
          {(entry.endpoints_affected.length > 0 || entry.crons_affected.length > 0) && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {entry.endpoints_affected.map((ep) => (
                <span key={ep} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, background: "rgba(99,102,241,.18)", color: "var(--accent, #6366f1)", border: "1px solid rgba(99,102,241,.35)", borderRadius: 4, padding: "3px 8px", fontFamily: "monospace" }}>
                  <span>⊕</span> {ep}
                </span>
              ))}
              {entry.crons_affected.map((cr) => (
                <span key={cr} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, background: "rgba(234,179,8,.15)", color: "#d97706", border: "1px solid rgba(234,179,8,.35)", borderRadius: 4, padding: "3px 8px", fontFamily: "monospace" }}>
                  <span>⊙</span> {cr}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function BlastRadiusBlock({ prId, repoFullName, headSha }: BlastRadiusBlockProps) {
  const t = useTranslations("blast");
  const { data, isLoading } = useBlastRadius(prId);
  const [view, setView] = React.useState<ViewMode>("tree");

  if (isLoading) return <LoadingSkeleton />;
  if (!data) return null;

  const totalCallers = data.downstream.reduce((s, d) => s + d.callers.length, 0);
  const totalEndpoints = data.downstream.reduce((s, d) => s + d.endpoints_affected.length, 0);
  const totalCrons = data.downstream.reduce((s, d) => s + d.crons_affected.length, 0);

  return (
    <section style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)", padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Card title */}
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ color: "var(--text-muted)", flexShrink: 0 }}>
          <circle cx="2.5" cy="8" r="1.5" fill="currentColor" />
          <circle cx="13.5" cy="3" r="1.5" fill="currentColor" />
          <circle cx="13.5" cy="13" r="1.5" fill="currentColor" />
          <line x1="4" y1="8" x2="12" y2="3.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="4" y1="8" x2="12" y2="12.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", color: "var(--text-muted)", textTransform: "uppercase" }}>Blast Radius</span>
      </div>

      {data.degraded && <DegradedBanner reason={data.degraded_reason} />}

      {/* Stats bar + toggle */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <StatItem icon="<>" label={t("stat.symbols")} value={data.changed_symbols.length} />
        <StatItem icon="↳" label={t("stat.callers")} value={totalCallers} />
        <StatItem icon="⊕" label={t("stat.endpoints")} value={totalEndpoints} />
        <StatItem icon="⊙" label={t("stat.crons")} value={totalCrons} />
        <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
          {(["tree", "graph"] as ViewMode[]).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} style={{ fontSize: 12, padding: "3px 12px", borderRadius: 4, border: "1px solid var(--border)", background: "transparent", color: view === v ? "var(--text-primary, inherit)" : "var(--text-muted)", fontWeight: view === v ? 600 : 400, cursor: "pointer", outline: view === v ? "1px solid var(--border)" : "none" }}>
              {v === "tree" ? t("view.tree") : t("view.graph")}
            </button>
          ))}
        </div>
      </div>

      {/* Tree view */}
      {view === "tree" && (
        <div>
          {data.downstream.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>
              {t("noDownstream", { count: data.changed_symbols.length })}
            </p>
          ) : (
            data.downstream.map((entry) => (
              <DownstreamEntry key={entry.symbol} entry={entry} repoFullName={repoFullName} headSha={headSha} />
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
      <details style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--text-muted)", listStyle: "none", userSelect: "none" }}>
          Prior PRs touching these files
        </summary>
        <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "6px 0 0 12px" }}>No data yet.</p>
      </details>
    </section>
  );
}
