/* /context — Project Context page (REQ-1–6).
   Thin route entry — the layout and feature logic are colocated under _components/. */
import React from "react";
import { AppShell } from "../../components/app-shell";
import { ProjectContextPage } from "./_components/ProjectContextPage/ProjectContextPage";

const CRUMB = [{ label: "Project Context" }];

export default function ContextPage() {
  return (
    <AppShell crumb={CRUMB}>
      <div style={{ height: "calc(100vh - 52px)", display: "flex", flexDirection: "column" }}>
        <ProjectContextPage />
      </div>
    </AppShell>
  );
}
