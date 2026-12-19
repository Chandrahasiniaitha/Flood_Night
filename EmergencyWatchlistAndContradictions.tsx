import { useState } from 'react';
import { AlertTriangle, CheckCircle2, MapPinOff, Scale, ShieldAlert } from 'lucide-react';
import type {
  AreaReconciliationSummary,
  ContradictionItem,
  LocationClassification,
  UnverifiedWatchlistItem,
} from '../types';

interface EmergencyWatchlistAndContradictionsProps {
  watchlist: UnverifiedWatchlistItem[];
  contradictions: ContradictionItem[];
  reconciliation: AreaReconciliationSummary;
  onNavigateToVerification: () => void;
}

const CATEGORIES: LocationClassification[] = [
  'Known neighbourhood, missing coordinates',
  'Completely missing location',
  'Location awaiting officer verification',
];

export function EmergencyWatchlistAndContradictions({
  watchlist,
  contradictions,
  reconciliation,
  onNavigateToVerification,
}: EmergencyWatchlistAndContradictionsProps) {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | LocationClassification>('ALL');

  const activeContradictions = contradictions.filter((c) => !c.resolved);

  const countByCategory = (cat: LocationClassification) =>
    watchlist.filter((w) => w.locationCategory === cat).length;

  const visibleWatchlist =
    categoryFilter === 'ALL'
      ? watchlist
      : watchlist.filter((w) => w.locationCategory === categoryFilter);

  return (
    <div className="space-y-4">
      {/* 4 Affected-People Metrics + Area-vs-Overall Reconciliation */}
      <section className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Affected People Metrics & Area-vs-Overall Reconciliation
            </h3>
            <p className="text-xs text-slate-400">
              Validated directly from deduplicated incident clusters · Synthetic simulation data
            </p>
          </div>
          {reconciliation.duplicatePreventedPeople > 0 && (
            <span className="text-xs font-mono tabular-nums text-emerald-300">
              {reconciliation.duplicatePreventedPeople} duplicate-reported people excluded from totals
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Officer-Confirmed Affected</div>
            <div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
              {reconciliation.officerConfirmedPeople}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Verified & mapped incidents only
            </div>
          </div>
          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Mapped Estimated Affected</div>
            <div className="text-xl font-bold font-mono tabular-nums text-sky-300 mt-1">
              {reconciliation.mappedAreaEstimatedPeople}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Area-level geo-located incidents
            </div>
          </div>
          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Unmapped Estimated Affected</div>
            <div className="text-xl font-bold font-mono tabular-nums text-amber-300 mt-1">
              {reconciliation.unmappedWatchlistEstimatedPeople}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Watchlist reports held off map
            </div>
          </div>
          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Total Estimated Affected</div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-100 mt-1">
              {reconciliation.totalEstimatedPeople}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              Mapped ({reconciliation.mappedAreaEstimatedPeople}) + Unmapped ({reconciliation.unmappedWatchlistEstimatedPeople})
            </div>
          </div>
        </div>

        <ul className="text-xs text-slate-300 space-y-1 list-disc list-inside bg-[#081224] border border-[#1E3A5F]/80 rounded-lg p-3">
          {reconciliation.explanationNotes.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      </section>

      {/* Unverified Emergency Watchlist + Active Contradictions Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Unverified Emergency Watchlist */}
        <section className="xl:col-span-2 bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden flex flex-col">
          <div className="p-4 border-b border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <MapPinOff className="w-4 h-4 text-amber-400" />
                Unverified Emergency Watchlist ({watchlist.length})
              </h3>
              <p className="text-xs text-slate-400">
                Reports with missing coordinates or unverified locations are kept here—never displayed as confirmed mapped incidents
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToVerification}
              className="px-2.5 py-1.5 text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30 rounded-lg hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              Verify Locations
            </button>
          </div>

          {/* 3-Bucket Location Classification Filter */}
          <div className="px-4 py-2.5 bg-[#081224]/70 border-b border-[#1E3A5F] flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                categoryFilter === 'ALL'
                  ? 'bg-sky-600 text-white'
                  : 'bg-[#0D1B2E] text-slate-300 border border-[#1E3A5F] hover:text-slate-100'
              }`}
            >
              All ({watchlist.length})
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-sky-600 text-white'
                    : 'bg-[#0D1B2E] text-slate-300 border border-[#1E3A5F] hover:text-slate-100'
                }`}
              >
                {cat} ({countByCategory(cat)})
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E3A5F] text-slate-400 bg-[#081224]/70">
                  <th className="py-2 px-4 font-medium">Report ID</th>
                  <th className="py-2 px-3 font-medium">Neighbourhood</th>
                  <th className="py-2 px-3 font-medium">Location Classification</th>
                  <th className="py-2 px-3 font-medium text-right">Est. People</th>
                  <th className="py-2 px-3 font-medium">Severity</th>
                  <th className="py-2 px-4 font-medium">Verification Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]/60">
                {visibleWatchlist.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-4 text-center text-slate-400">
                      No reports in this watchlist category.
                    </td>
                  </tr>
                ) : (
                  visibleWatchlist.map((item) => (
                    <tr key={item.reportId} className="hover:bg-[#132642]/50">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-200 whitespace-nowrap">
                        {item.reportId}
                        <div className="text-[11px] font-sans font-normal text-slate-400">
                          {item.channel}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-200 whitespace-nowrap">
                        {item.neighbourhood ?? (
                          <span className="text-amber-300">Not stated</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-medium ${
                            item.locationCategory === 'Completely missing location'
                              ? 'text-red-300'
                              : item.locationCategory === 'Known neighbourhood, missing coordinates'
                                ? 'text-amber-300'
                                : 'text-sky-300'
                          }`}
                        >
                          {item.locationCategory}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-100 font-semibold">
                        {item.estimatedPeopleAffected ?? 'Unknown'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            item.severity === 'High'
                              ? 'text-red-400'
                              : item.severity === 'Medium'
                                ? 'text-orange-400'
                                : 'text-yellow-400'
                          }`}
                        >
                          {item.severity}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-200">
                        <span
                          className={
                            item.verificationStatus === 'Needs Location'
                              ? 'text-orange-300'
                              : item.verificationStatus === 'Contradiction Flagged'
                                ? 'text-amber-300'
                                : 'text-sky-300'
                          }
                        >
                          {item.verificationStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Active Contradictions Displayed Separately */}
        <section className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-amber-400" />
                  Active Contradictions ({activeContradictions.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Separate conflicting claim pairs requiring officer resolution
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToVerification}
                className="text-xs text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
              >
                Resolve
              </button>
            </div>

            {activeContradictions.length === 0 ? (
              <div className="text-xs text-emerald-300 bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                No unresolved contradictions remain.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeContradictions.map((c) => (
                  <div
                    key={c.id}
                    className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">
                        {c.neighbourhood}
                      </span>
                      <span className="font-mono text-amber-300 font-semibold">
                        {c.reportAId} vs {c.reportBId}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">{c.reason}</p>
                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-[#1E3A5F]/60">
                      <div>
                        <div className="font-mono text-slate-200">
                          {c.reportAId} ({c.reportAChannel})
                        </div>
                        <div className="text-red-400 font-medium">
                          {c.reportASeverity} · Rel {c.reportAReliability}/100
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-slate-200">
                          {c.reportBId} ({c.reportBChannel})
                        </div>
                        <div className="text-yellow-400 font-medium">
                          {c.reportBSeverity} · Rel {c.reportBReliability}/100
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-400 pt-2 border-t border-[#1E3A5F] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            All contradictions remain flagged until confirmed by command officer.
          </div>
        </section>
      </div>
    </div>
  );
}
