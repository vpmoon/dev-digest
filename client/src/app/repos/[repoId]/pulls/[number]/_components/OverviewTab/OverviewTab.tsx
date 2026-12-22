"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { usePrIntent, usePrBrief } from "../../../../../../../lib/hooks/reviews";
import { IntentCard, IntentEmptyState, type IntentCardData } from "../IntentCard";
import { BlastRadiusBlock } from "../../../../../../../components/blast-radius/BlastRadiusBlock";
import { BriefBlock } from "../BriefBlock/BriefBlock";
import { ReviewFocusBlock } from "../ReviewFocusBlock/ReviewFocusBlock";
import { RiskAreasBlock } from "../RiskAreasBlock/RiskAreasBlock";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string;
  repoId: string;
  repoFullName: string;
  headSha: string;
}

export function OverviewTab({ prBody, prId, repoId, repoFullName, headSha }: OverviewTabProps) {
  const { data: intent, isLoading } = usePrIntent(prId);
  const { data: brief } = usePrBrief(prId);

  // risk_areas from brief — shown inside IntentCard when intent present,
  // as standalone RiskAreasBlock when intent absent (REQ-8).
  const riskAreas = brief?.risk_areas ?? [];

  return (
    <>
      {/* PR Brief block — full-width, above the two-column grid (REQ-7, S9) */}
      {prId && <BriefBlock prId={prId} repoId={repoId} />}

      {prId && isLoading && (
        <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "8px 0" }}>
          Checking for intent…
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
        <div style={{ minWidth: 0 }}>
          {prId && !isLoading && intent && (
            <IntentCard
              intent={intent as unknown as IntentCardData}
              prId={prId}
              riskAreas={riskAreas.length > 0 ? riskAreas : undefined}
            />
          )}
          {prId && !isLoading && !intent && (
            <>
              <IntentEmptyState prId={prId} />
              {/* Standalone risk areas when intent absent (REQ-8) */}
              {riskAreas.length > 0 && <RiskAreasBlock riskAreas={riskAreas} />}
            </>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          {prId && repoFullName && headSha && (
            <BlastRadiusBlock prId={prId} repoFullName={repoFullName} headSha={headSha} />
          )}
        </div>
      </div>

      {/* Review Focus block — full-width, below Intent + Blast Radius grid */}
      {prId && <ReviewFocusBlock items={brief?.review_focus ?? []} />}

      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
