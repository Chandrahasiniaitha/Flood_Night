import { useState } from 'react';
import { Check, CheckCircle2, ShieldCheck, X, XCircle } from 'lucide-react';
import type { AllocationRecommendation, OfficerDecisionRecord } from '../types';

interface OfficerApprovalsViewProps {
  recommendations: AllocationRecommendation[];
  decisionHistory: OfficerDecisionRecord[];
  onDecision: (
    recommendationId: string,
    decision: 'Approved' | 'Rejected',
    officerNote: string
  ) => Promise<void>;
}

export function OfficerApprovalsView({
  recommendations,
  decisionHistory,
  onDecision,
}: OfficerApprovalsViewProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<'pending' | 'approved' | 'rejected'>('pending');

  const pending = recommendations.filter((r) => r.status === 'Pending approval');
  const approved = recommendations.filter((r) => r.status === 'Approved');
  const rejected = recommendations.filter((r) => r.status === 'Rejected');

  const handleAction = async (recId: string, decision: 'Approved' | 'Rejected') => {
    setBusyId(recId);
    setErrorMsg(null);
    try {
      await onDecision(recId, decision, notes[recId] ?? '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record officer decision');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              Officer Rescue Action Approvals
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mandatory human sign-off: pending, approved, and rejected actions are strictly separated. No action executes automatically.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#081224] border border-[#1E3A5F] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setStatusTab('pending')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                statusTab === 'pending'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Pending ({pending.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('approved')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                statusTab === 'approved'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Approved ({approved.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('rejected')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                statusTab === 'rejected'
                  ? 'bg-red-700 text-white'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Rejected ({rejected.length})
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="text-xs text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2">
            {errorMsg}
          </div>
        )}

        {statusTab === 'pending' && (
          <>
            {pending.length === 0 ? (
              <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-6 text-center">
                No pending recommendations remaining.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {pending.map((rec) => (
                  <div
                    key={rec.id}
                    className="bg-[#081224] border border-[#1E3A5F] rounded-xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-base font-semibold text-slate-100">
                            {rec.neighbourhood}
                          </h3>
                          <div className="text-[11px] text-amber-300 font-medium">
                            Status: {rec.status}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            rec.priorityLevel === 'Critical'
                              ? 'text-red-400'
                              : rec.priorityLevel === 'High'
                                ? 'text-orange-400'
                                : 'text-sky-300'
                          }`}
                        >
                          {rec.priorityLevel} Priority · {rec.priorityScore}/100
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-[#0D1B2E] border border-[#1E3A5F] text-xs font-mono tabular-nums">
                        <div>
                          <div className="text-slate-400 text-[11px] font-sans">Suggested Boats</div>
                          <div className="text-sm font-bold text-slate-100">{rec.suggestedBoats}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[11px] font-sans">Suggested Teams</div>
                          <div className="text-sm font-bold text-slate-100">{rec.suggestedTeams}</div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[11px] font-sans">People Affected</div>
                          <div className="text-sm font-bold text-slate-100">{rec.peopleAffected}</div>
                          <div className="text-[10px] text-emerald-400">
                            {rec.confirmedPeopleAffected ?? 0} conf.
                            {(rec.unmappedPeopleAffected ?? 0) > 0 && rec.hasCoordinates !== false
                              ? ` · ${rec.unmappedPeopleAffected} off map`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{rec.reason}</p>

                      {rec.priorityExplanation && rec.priorityExplanation.length > 0 && (
                        <ul className="text-[11px] text-slate-400 list-disc list-inside space-y-0.5">
                          {rec.priorityExplanation.map((line, idx) => (
                            <li key={idx}>{line}</li>
                          ))}
                        </ul>
                      )}

                      <div className="text-[11px] text-slate-400 space-y-1">
                        {rec.incidentIds && rec.incidentIds.length > 0 && (
                          <div>
                            Unique Incidents ({rec.uniqueIncidentCount ?? rec.incidentIds.length}):{' '}
                            <span className="font-mono text-sky-300">
                              {rec.incidentIds.join(', ')}
                            </span>
                          </div>
                        )}
                        <div>
                          Supporting Reports:{' '}
                          <span className="font-mono text-slate-200">
                            {rec.supportingReportIds.join(', ')}
                          </span>
                        </div>
                        {rec.unmappedReportIds && rec.unmappedReportIds.length > 0 && (
                          <div className="text-amber-300">
                            Off-Map (No Coordinates):{' '}
                            <span className="font-mono">{rec.unmappedReportIds.join(', ')}</span>
                          </div>
                        )}
                        <div>
                          Reliability:{' '}
                          <span className="font-mono text-slate-200">
                            {rec.averageReliability}/100
                          </span>{' '}
                          · {rec.reliabilityNote}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-3 border-t border-[#1E3A5F]">
                      <input
                        type="text"
                        value={notes[rec.id] ?? ''}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [rec.id]: e.target.value }))
                        }
                        placeholder="Officer decision note (optional)..."
                        className="w-full bg-[#0D1B2E] border border-[#1E3A5F] rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === rec.id}
                          onClick={() => handleAction(rec.id, 'Approved')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
                        >
                          <Check className="w-4 h-4" />
                          Approve Allocation
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rec.id}
                          onClick={() => handleAction(rec.id, 'Rejected')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#132642] hover:bg-red-950/60 text-red-300 border border-red-800/60 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <X className="w-4 h-4" />
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {statusTab === 'approved' && (
          <div className="space-y-3">
            {approved.length === 0 ? (
              <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-6 text-center">
                No rescue allocations approved yet.
              </div>
            ) : (
              approved.map((rec) => (
                <div
                  key={rec.id}
                  className="bg-[#081224] border border-emerald-700/50 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{rec.neighbourhood} — Approved</span>
                    </div>
                    <div className="text-slate-300">
                      Dispatched: <span className="font-mono">{rec.suggestedBoats}</span> Boat(s),{' '}
                      <span className="font-mono">{rec.suggestedTeams}</span> Team(s) ·{' '}
                      {rec.peopleAffected} estimated affected
                    </div>
                    <div className="text-slate-400">Officer Note: {rec.officerNote}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-slate-400">
                    {rec.decisionTimestamp
                      ? new Date(rec.decisionTimestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {statusTab === 'rejected' && (
          <div className="space-y-3">
            {rejected.length === 0 ? (
              <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-6 text-center">
                No rescue allocations rejected.
              </div>
            ) : (
              rejected.map((rec) => (
                <div
                  key={rec.id}
                  className="bg-[#081224] border border-red-800/50 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-red-300">
                      <XCircle className="w-4 h-4" />
                      <span>{rec.neighbourhood} — Rejected</span>
                    </div>
                    <div className="text-slate-300">
                      Proposed: <span className="font-mono">{rec.suggestedBoats}</span> Boat(s),{' '}
                      <span className="font-mono">{rec.suggestedTeams}</span> Team(s) (resources returned to pool)
                    </div>
                    <div className="text-slate-400">Officer Note: {rec.officerNote}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums text-slate-400">
                    {rec.decisionTimestamp
                      ? new Date(rec.decisionTimestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Reviewed Decisions Audit History */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#1E3A5F]">
          <h3 className="text-base font-semibold text-slate-100">
            Officer Decision Audit Log ({decisionHistory.length})
          </h3>
          <p className="text-xs text-slate-400">
            Recorded approvals, rejections, timestamps, and allocated resource counts
          </p>
        </div>

        {decisionHistory.length === 0 ? (
          <div className="p-6 text-xs text-slate-400 text-center">
            No decisions recorded yet. Approve or reject a recommendation above to log an official action.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E3A5F] text-slate-400 bg-[#081224]/70">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-3 font-medium">Neighbourhood</th>
                  <th className="py-2.5 px-3 font-medium">Decision</th>
                  <th className="py-2.5 px-3 font-medium text-right">Boats</th>
                  <th className="py-2.5 px-3 font-medium text-right">Teams</th>
                  <th className="py-2.5 px-4 font-medium">Officer Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]/60">
                {decisionHistory.map((d) => (
                  <tr key={d.id} className="hover:bg-[#132642]/50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {new Date(d.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-100">
                      {d.neighbourhood}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          d.decision === 'Approved'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-red-400 font-semibold'
                        }
                      >
                        {d.decision}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {d.boatsAllocated}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {d.teamsAllocated}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">{d.officerNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
