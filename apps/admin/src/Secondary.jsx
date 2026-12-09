import {pageLabel} from "./site-navigation";
import React from "react";
import {overviewRoster} from "../../../packages/domain/src/frontend-reporting";
import {operationallyActive} from "../../../packages/domain/src/admin";
import OverviewInsights from "./OverviewInsights";
import { Heading } from "./components";
export function Overview({ snapshot: s, overview, reporting, reportingTime, captureKey, ...details }) {
  const roster = overview || overviewRoster(s.people.filter(operationallyActive).map(p => [p.asYear,p.university,1]));
  return (
    <section className="wing-overview">
      <Heading title={pageLabel("Overview")} />
      <dl className="overview-roster" data-guide-target="wing-roster" aria-label="Active Wing roster">
        {Object.entries({activeCadets:"Active cadets",gmcCadets:"GMC",pocCadets:"POC",crosstowns:"Crosstowns",farCrosstowns:"Far crosstowns"}).map(([key,label]) =>
          <div key={key}><dt>{label}</dt><dd>{roster[key] ?? "—"}</dd></div>)}
      </dl>
      <OverviewInsights {...details} overview={overview} snapshot={s} reporting={reporting} reportingTime={reportingTime} captureKey={captureKey}/>
    </section>
  );
}
