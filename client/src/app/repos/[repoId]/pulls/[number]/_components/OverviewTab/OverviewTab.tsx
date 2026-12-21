"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { usePrIntent } from "../../../../../../../lib/hooks/reviews";
import { IntentCard, IntentEmptyState, type IntentCardData } from "../IntentCard";
import { BlastRadiusBlock } from "../../../../../../../components/blast-radius/BlastRadiusBlock";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string;
  repoFullName: string;
  headSha: string;
}

export function OverviewTab({ prBody, prId, repoFullName, headSha }: OverviewTabProps) {
  const { data: intent, isLoading } = usePrIntent(prId);

  return (
    <>
      {prId && isLoading && (
        <div style={{ fontSize: 13, color: "var(--text-muted)", padding: "8px 0" }}>
          Checking for intent…
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
        <div style={{ minWidth: 0 }}>
          {prId && !isLoading && intent && (
            <IntentCard intent={intent as unknown as IntentCardData} prId={prId} />
          )}
          {prId && !isLoading && !intent && <IntentEmptyState prId={prId} />}
        </div>
        <div style={{ minWidth: 0 }}>
          {prId && repoFullName && headSha && (
            <BlastRadiusBlock prId={prId} repoFullName={repoFullName} headSha={headSha} />
          )}
        </div>
      </div>

      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
