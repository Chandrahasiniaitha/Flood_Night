import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Anchor,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  AllocationRecommendation,
  DashboardSnapshot,
  DataValidationReport,
  NeighbourhoodPriority,
  ResourcePool,
} from '../types';

interface ResourceAllocationViewProps {
  resources: ResourcePool;
  neighbourhoods: NeighbourhoodPriority[];
  recommendations: AllocationRecommendation[];
  summary?: DashboardSnapshot['summary'];
  validation?: DataValidationReport;
  onGenerateAreaBrief: (neighbourhood: string) => Promise<void>;
  onNavigateToApprovals: () => void;
}

export function ResourceAllocationView({
  resources,
  neighbourhoods,
  recommendations,
  summary,
  validation,
  onGenerateAreaBrief,
  onNavigateToApprovals,
}: ResourceAllocationViewProps) {
  const [loadingArea, setLoadingArea] = useState<string | null>(null);

  const pendingRecs = recommendations.filter((r) => r.status === 'Pending approval');
  const approvedRecs = recommendations.filter((r) => r.status === 'Approved');
  const rejectedRecs = recommendations.filter((r) => r.status === 'Rejected');
  const criticalAreasCount = neighbourhoods.filter(
    (n) => n.priorityLevel === 'Critical'
  ).length;
  const criticalRuleText =
    summary?.criticalPriorityRule ??
    'Critical: Score ≥ 75 OR (High severity AND ≥ 25 est. people) · High: Score ≥ 55 OR High severity · Medium: Score ≥ 35 · Low: Score < 35';

  const proposedBoats = pendingRecs.reduce((sum, r) => sum + r.suggestedBoats, 0);
  const proposedTeams = pendingRecs.reduce((sum, r) => sum + r.suggestedTeams, 0);
  const approvedBoats = approvedRecs.reduce((sum, r) => sum + r.suggestedBoats, 0);
  const approvedTeams = approvedRecs.reduce((sum, r) => sum + r.suggestedTeams, 0);

  const remainingBoatsAfterPending = Math.max(0, resources.availableBoats - proposedBoats);
  const remainingTeamsAfterPending = Math.max(0, resources.availableTeams - proposedTeams);

  const totalShortageBoats = pendingRecs.reduce((sum, r) => sum + r.shortageBoats, 0);
  const totalShortageTeams = pendingRecs.reduce((sum, r) => sum + r.shortageTeams, 0);
  const underResourcedAreas = pendingRecs.filter(
    (r) => r.shortageBoats > 0 || r.shortageTeams > 0
  );

  const hasNegativeOrPoolIssue = Boolean(
    validation?.issues.some(
      (i) =>
        i.code === 'NEGATIVE_RESOURCE_AVAILABILITY' ||
        i.code === 'ALLOCATION_EXCEEDS_POOL' ||
        i.code === 'INCORRECT_SHORTAGE_CALCULATION'
    )
  );

  const handleBrief = async (area: string) => {
    setLoadingArea(area);
    try {
      await onGenerateAreaBrief(area);
    } finally {
      setLoadingArea(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cross-Module Report & Incident Reconciliation Strip */}
      {summary && (
        <section className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300 font-mono tabular-nums">
            <span>
              Total Reports: <strong className="text-slate-100">{summary.totalReports}</strong>
            </span>
            <span>
              Unique Incidents: <strong className="text-sky-300">{summary.uniqueIncidents}</strong>
            </span>
            <span>
              Duplicates Excluded:{' '}
              <strong className="text-emerald-300">{summary.duplicateReports}</strong>
            </span>
            <span>
              Est. Affected: <strong className="text-slate-100">{summary.totalAffectedPeople}</strong>
            </span>
            <span>
              Officer-Confirmed:{' '}
              <strong className="text-emerald-400">{summary.confirmedAffectedPeople}</strong>
            </span>
            <span>
              Unmapped: <strong className="text-amber-300">{summary.unmappedReports}</strong>
            </span>
            <span>
              Critical Areas: <strong className="text-red-400">{criticalAreasCount}</strong>
            </span>
            <span>
              Decisions:{' '}
              <strong className="text-amber-300">{pendingRecs.length} Pending</strong> /{' '}
              <strong className="text-emerald-400">{approvedRecs.length} Approved</strong> /{' '}
              <strong className="text-red-400">{rejectedRecs.length} Rejected</strong>
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${
              hasNegativeOrPoolIssue ? 'text-red-300' : 'text-emerald-400'
            }`}
          >
            {hasNegativeOrPoolIssue ? (
              <>
                <ShieldAlert className="w-3.5 h-3.5" />
                Validation Issue Detected
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Counts & Pool Validated · Officer Approval Required
              </>
            )}
          </span>
        </section>
      )}

      {/* Separate Available / Proposed (Pending) / Approved / Remaining Resource Pools */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Rescue Boats Pool */}
        <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Anchor className="w-4 h-4 text-sky-400" />
              Rescue Boats Pool
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Total Fleet: {resources.totalBoats}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-slate-400">Available</div>
              <div className="text-lg font-bold text-slate-100 mt-0.5">
                {resources.availableBoats}
              </div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-amber-300">Proposed</div>
              <div className="text-lg font-bold text-amber-300 mt-0.5">{proposedBoats}</div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-emerald-400">Approved</div>
              <div className="text-lg font-bold text-emerald-400 mt-0.5">{approvedBoats}</div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-sky-300">Remaining</div>
              <div className="text-lg font-bold text-sky-300 mt-0.5">
                {remainingBoatsAfterPending}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 tabular-nums">
            Pending proposals ({proposedBoats}) are not counted as approved or dispatched. Shortfall across unmet demand: {totalShortageBoats} boat(s).
          </p>
        </div>

        {/* Rescue Teams Pool */}
        <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-400" />
              Rescue Teams Pool
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              Total Fleet: {resources.totalTeams}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-slate-400">Available</div>
              <div className="text-lg font-bold text-slate-100 mt-0.5">
                {resources.availableTeams}
              </div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-amber-300">Proposed</div>
              <div className="text-lg font-bold text-amber-300 mt-0.5">{proposedTeams}</div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-emerald-400">Approved</div>
              <div className="text-lg font-bold text-emerald-400 mt-0.5">{approvedTeams}</div>
            </div>
            <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-2.5">
              <div className="text-[11px] font-sans text-sky-300">Remaining</div>
              <div className="text-lg font-bold text-sky-300 mt-0.5">
                {remainingTeamsAfterPending}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 tabular-nums">
            Pending proposals ({proposedTeams}) are not counted as approved or dispatched. Shortfall across unmet demand: {totalShortageTeams} team(s).
          </p>
        </div>
      </div>

      {/* Insufficient Resource Warnings */}
      {underResourcedAreas.length > 0 && (
        <section className="bg-amber-950/35 border border-amber-700/60 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Insufficient Resources Warning ({underResourcedAreas.length} neighbourhood(s))
            </h3>
            <span className="text-xs font-mono tabular-nums text-amber-200">
              Total Fleet Shortage: {totalShortageBoats} Boat(s) · {totalShortageTeams} Team(s)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {underResourcedAreas.map((rec) => (
              <div
                key={rec.id}
                className="bg-[#081224]/90 border border-amber-700/40 rounded-lg px-3 py-2 text-xs space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{rec.neighbourhood}</span>
                  <span className="text-amber-300 font-mono tabular-nums">
                    {rec.priorityLevel} ({rec.priorityScore}/100)
                  </span>
                </div>
                <div className="text-amber-200 font-mono tabular-nums text-[11px]">
                  {rec.shortageBoats > 0 && `Short ${rec.shortageBoats} boat(s) (${rec.suggestedBoats}/${rec.neededBoats ?? rec.suggestedBoats + rec.shortageBoats})`}
                  {rec.shortageBoats > 0 && rec.shortageTeams > 0 && ' · '}
                  {rec.shortageTeams > 0 && `Short ${rec.shortageTeams} team(s) (${rec.suggestedTeams}/${rec.neededTeams ?? rec.suggestedTeams + rec.shortageTeams})`}
                </div>
                {rec.hasCoordinates === false && (
                  <div className="text-[11px] text-orange-300">
                    Unverified location — confirm coordinates before dispatch
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Allocation Table */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Suggested Fair Resource Allocation Plan
            </h2>
            <p className="text-xs text-slate-400">
              Distributes limited boats & teams across multiple affected neighbourhoods without double allocation · Never auto-dispatched
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToApprovals}
            className="px-3.5 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Review in Officer Approvals
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E3A5F] text-slate-400 bg-[#081224]/70">
                <th className="py-2.5 px-4 font-medium">Neighbourhood</th>
                <th className="py-2.5 px-3 font-medium">Priority & Severity</th>
                <th className="py-2.5 px-3 font-medium text-right">Est. / Conf. People</th>
                <th className="py-2.5 px-3 font-medium text-right">Boats (Prop. / Need)</th>
                <th className="py-2.5 px-3 font-medium text-right">Teams (Prop. / Need)</th>
                <th className="py-2.5 px-3 font-medium">Incidents & Reports</th>
                <th className="py-2.5 px-4 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E3A5F]/60">
              {recommendations.map((rec) => {
                const needBoats = rec.neededBoats ?? rec.suggestedBoats + rec.shortageBoats;
                const needTeams = rec.neededTeams ?? rec.suggestedTeams + rec.shortageTeams;
                return (
                  <tr key={rec.id} className="hover:bg-[#132642]/50 align-top">
                    <td className="py-3 px-4 font-semibold text-slate-100 whitespace-nowrap">
                      <div>{rec.neighbourhood}</div>
                      <div
                        className={`text-[11px] font-medium mt-0.5 ${
                          rec.status === 'Approved'
                            ? 'text-emerald-400'
                            : rec.status === 'Rejected'
                              ? 'text-red-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {rec.status}
                      </div>
                      {rec.hasCoordinates === false && (
                        <div className="text-[10px] text-orange-300 mt-0.5">
                          Unverified Location
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          rec.priorityLevel === 'Critical'
                            ? 'text-red-400'
                            : rec.priorityLevel === 'High'
                              ? 'text-orange-400'
                              : 'text-sky-300'
                        }`}
                      >
                        {rec.priorityLevel} ({rec.priorityScore}/100)
                      </div>
                      <div className="text-[11px] text-slate-400">{rec.maxSeverity} severity</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-100 font-semibold">{rec.peopleAffected} est.</div>
                      <div className="text-[11px] text-emerald-400">
                        {rec.confirmedPeopleAffected ?? 0} conf.
                      </div>
                      {(rec.unmappedPeopleAffected ?? 0) > 0 && rec.hasCoordinates !== false && (
                        <div className="text-[10px] text-amber-300">
                          {rec.unmappedPeopleAffected} unmapped
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-100 font-semibold">
                        {rec.suggestedBoats} / {needBoats}
                      </div>
                      {rec.shortageBoats > 0 && (
                        <div className="text-[11px] text-amber-300 inline-flex items-center justify-end gap-1">
                          <AlertCircle className="w-3 h-3" />
                          -{rec.shortageBoats} short
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-100 font-semibold">
                        {rec.suggestedTeams} / {needTeams}
                      </div>
                      {rec.shortageTeams > 0 && (
                        <div className="text-[11px] text-amber-300 inline-flex items-center justify-end gap-1">
                          <AlertCircle className="w-3 h-3" />
                          -{rec.shortageTeams} short
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-300 min-w-[165px]">
                      {rec.incidentIds && rec.incidentIds.length > 0 && (
                        <div className="font-mono text-[11px] text-sky-300">
                          {rec.incidentIds.join(', ')}
                        </div>
                      )}
                      <div className="font-mono text-[11px] text-slate-200">
                        {rec.supportingReportIds.join(', ')}
                      </div>
                      {rec.unmappedReportIds && rec.unmappedReportIds.length > 0 && (
                        <div className="font-mono text-[10px] text-amber-300 mt-0.5">
                          Off map: {rec.unmappedReportIds.join(', ')}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        Avg Reliability: {rec.averageReliability}/100
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 max-w-md">{rec.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Priority Neighbourhood Explainability + Gemini Area Synthesis */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-100">
            Explainable Priority Calculation by Neighbourhood · Critical: {criticalAreasCount}
          </h3>
          <p className="text-xs text-slate-400">
            Transparent deterministic scoring using the same underlying reports & unique incidents — unverified high-risk reports retain visibility and are never hidden
          </p>
          <p className="text-[11px] text-slate-500 mt-1">{criticalRuleText}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {neighbourhoods.map((area) => (
            <div
              key={area.neighbourhood}
              className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold text-slate-100">
                    {area.neighbourhood}
                  </span>
                  <span className="text-xs text-slate-400 ml-2 font-mono tabular-nums">
                    Score {area.priorityScore}/100 · {area.priorityLevel} · {area.maxSeverity}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={loadingArea === area.neighbourhood}
                  onClick={() => handleBrief(area.neighbourhood)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#132642] hover:bg-[#193256] text-sky-300 border border-[#1E3A5F] rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {loadingArea === area.neighbourhood ? 'Summarizing...' : 'Gemini Area Summary'}
                </button>
              </div>

              <ul className="text-xs text-slate-300 space-y-1 list-disc list-inside">
                {area.explanation.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>

              {area.aiNeighbourhoodBrief && (
                <div className="p-2.5 rounded-md bg-[#0D1B2E] border border-sky-500/30 text-xs text-sky-200">
                  <span className="font-semibold text-sky-300">Gemini Multi-Report Summary: </span>
                  {area.aiNeighbourhoodBrief}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
