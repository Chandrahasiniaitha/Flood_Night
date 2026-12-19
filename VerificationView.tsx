import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, MapPinOff, Scale } from 'lucide-react';
import type { ContradictionItem, FloodReport, FloodSeverity } from '../types';

interface VerificationViewProps {
  reports: FloodReport[];
  contradictions: ContradictionItem[];
  neighbourhoodCenters: Record<string, { lat: number; lng: number }>;
  onVerifyReport: (
    reportId: string,
    payload: {
      neighbourhood: string;
      latitude?: number;
      longitude?: number;
      useNeighbourhoodPin?: boolean;
      severity?: FloodSeverity;
      affectedPeople?: number;
    }
  ) => Promise<void>;
  onResolveContradiction: (
    contradictionId: string,
    payload: { resolutionNote: string; winningReportId?: string }
  ) => Promise<void>;
}

function formatAge(minutes: number): string {
  if (minutes < 60) return `${minutes}m old`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m old`;
}

export function VerificationView({
  reports,
  contradictions,
  neighbourhoodCenters,
  onVerifyReport,
  onResolveContradiction,
}: VerificationViewProps) {
  const missingQueue = reports.filter(
    (r) =>
      r.isMissingLocation ||
      r.isMissingCoordinates ||
      r.verificationStatus === 'Needs Location' ||
      r.verificationStatus === 'Pending Verification'
  );
  const lateReports = reports.filter((r) => r.isLate);

  const [selectedAreaById, setSelectedAreaById] = useState<Record<string, string>>({});
  const [customCoordsById, setCustomCoordsById] = useState<
    Record<string, { lat: string; lng: string; attachPin: boolean }>
  >({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [errorById, setErrorById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAssignAndVerify = async (report: FloodReport) => {
    const chosenArea =
      selectedAreaById[report.id] || report.neighbourhood || 'Uppal';
    const coordState = customCoordsById[report.id];
    const latText = coordState?.lat?.trim() ?? '';
    const lngText = coordState?.lng?.trim() ?? '';
    const parsedLat = latText ? Number(latText) : undefined;
    const parsedLng = lngText ? Number(lngText) : undefined;

    if (Boolean(latText) !== Boolean(lngText)) {
      setErrorById((prev) => ({
        ...prev,
        [report.id]: 'Enter both latitude and longitude, or leave both blank to use the synthetic neighbourhood center pin.',
      }));
      return;
    }

    if (
      (latText && !Number.isFinite(parsedLat)) ||
      (lngText && !Number.isFinite(parsedLng))
    ) {
      setErrorById((prev) => ({
        ...prev,
        [report.id]: 'Latitude and longitude must be valid numbers.',
      }));
      return;
    }

    setErrorById((prev) => {
      const next = { ...prev };
      delete next[report.id];
      return next;
    });

    setBusyId(report.id);
    try {
      await onVerifyReport(report.id, {
        neighbourhood: chosenArea,
        latitude: parsedLat !== undefined ? parsedLat : report.latitude ?? undefined,
        longitude: parsedLng !== undefined ? parsedLng : report.longitude ?? undefined,
        useNeighbourhoodPin: coordState?.attachPin ?? true,
      });
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [report.id]:
          err instanceof Error ? err.message : 'Failed to verify report location.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (c: ContradictionItem, winningReportId?: string) => {
    setBusyId(c.id);
    try {
      await onResolveContradiction(c.id, {
        resolutionNote:
          resolutionNotes[c.id]?.trim() ||
          (winningReportId
            ? `Officer verified ${winningReportId} after cross-checking ground status.`
            : 'Reviewed and reconciled by command officer.'),
        winningReportId,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Missing Location & Unverified Reports Queue */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <MapPinOff className="w-4 h-4 text-amber-400" />
            Missing Information & Verification Queue ({missingQueue.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Reports lacking verified locations or coordinates remain quarantined here. Coordinates are never guessed automatically and are only added when confirmed by an authorized officer.
          </p>
        </div>

        {missingQueue.length === 0 ? (
          <div className="text-xs text-emerald-300 bg-[#081224] border border-[#1E3A5F] rounded-lg p-4">
            All reports have verified locations and coordinates.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {missingQueue.map((r) => {
              const defaultArea = selectedAreaById[r.id] ?? r.neighbourhood ?? 'Uppal';
              const coordState = customCoordsById[r.id] ?? {
                lat: r.latitude !== null ? String(r.latitude) : '',
                lng: r.longitude !== null ? String(r.longitude) : '',
                attachPin: true,
              };
              const missingList =
                r.missingFields.length > 0
                  ? r.missingFields
                  : [r.verificationStatus === 'Pending Verification' ? 'Officer confirmation' : 'Location check'];

              const locationCategory = r.isMissingLocation
                ? 'Completely missing location'
                : r.isMissingCoordinates
                  ? 'Known neighbourhood, missing coordinates'
                  : 'Location awaiting officer verification';

              return (
                <div
                  key={r.id}
                  className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-100 tabular-nums">
                      {r.id} · {r.channel} · {formatAge(r.ageMinutes)}
                    </span>
                    <span className="text-amber-300 font-medium">
                      {r.verificationStatus}
                    </span>
                  </div>

                  <div className="text-xs text-slate-300 bg-[#0D1B2E] border border-[#1E3A5F]/70 rounded p-2.5">
                    <div className="text-[11px] text-slate-400 mb-0.5">Original Message</div>
                    <p>{r.message}</p>
                  </div>

                  <div className="text-[11px] text-amber-300 space-y-0.5">
                    <div>
                      Category: <span className="font-semibold">{locationCategory}</span>
                    </div>
                    <div>
                      Missing / Pending Fields: {missingList.join(' · ')}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                    <span>People: {r.affectedPeople ?? 'Unknown'}</span>
                    <span>·</span>
                    <span>Severity: {r.severity}</span>
                    <span>·</span>
                    <span>Reliability: {r.reliabilityScore}/100 ({r.reliabilityCategory})</span>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#1E3A5F]">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={defaultArea}
                        onChange={(e) =>
                          setSelectedAreaById((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
                      >
                        {Object.keys(neighbourhoodCenters).map((area) => (
                          <option key={area} value={area}>
                            Area: {area}
                          </option>
                        ))}
                        {r.neighbourhood &&
                          !Object.prototype.hasOwnProperty.call(
                            neighbourhoodCenters,
                            r.neighbourhood
                          ) && (
                            <option value={r.neighbourhood}>
                              Area: {r.neighbourhood} (no center pin)
                            </option>
                          )}
                      </select>
                      <input
                        type="text"
                        value={coordState.lat}
                        onChange={(e) =>
                          setCustomCoordsById((prev) => ({
                            ...prev,
                            [r.id]: { ...coordState, lat: e.target.value },
                          }))
                        }
                        placeholder="Verified Lat (opt)"
                        className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="text"
                        value={coordState.lng}
                        onChange={(e) =>
                          setCustomCoordsById((prev) => ({
                            ...prev,
                            [r.id]: { ...coordState, lng: e.target.value },
                          }))
                        }
                        placeholder="Verified Lng (opt)"
                        className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                      />
                    </div>

                    {(() => {
                      const matchedCenterEntry = Object.entries(neighbourhoodCenters).find(
                        ([k]) => k.toLowerCase() === defaultArea.toLowerCase()
                      );
                      return (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                              <input
                                type="checkbox"
                                checked={coordState.attachPin}
                                onChange={(e) =>
                                  setCustomCoordsById((prev) => ({
                                    ...prev,
                                    [r.id]: { ...coordState, attachPin: e.target.checked },
                                  }))
                                }
                                className="rounded border-[#1E3A5F] bg-[#0D1B2E]"
                              />
                              Use verified neighbourhood center pin if exact GPS blank
                            </label>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => handleAssignAndVerify(r)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {busyId === r.id ? 'Verifying...' : 'Confirm Location & Verify'}
                            </button>
                          </div>
                          {coordState.attachPin &&
                            !coordState.lat.trim() &&
                            !coordState.lng.trim() && (
                              <div
                                className={`text-[11px] font-mono tabular-nums ${
                                  matchedCenterEntry ? 'text-sky-300' : 'text-amber-300'
                                }`}
                              >
                                {matchedCenterEntry
                                  ? `Synthetic center pin ready for ${matchedCenterEntry[0]}: ${matchedCenterEntry[1].lat.toFixed(4)}, ${matchedCenterEntry[1].lng.toFixed(4)}`
                                  : `No predefined synthetic center pin for "${defaultArea}". Enter verified GPS coordinates.`}
                              </div>
                            )}
                          {errorById[r.id] && (
                            <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-1.5">
                              {errorById[r.id]}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Contradictory Information Side-by-Side */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Scale className="w-4 h-4 text-amber-400" />
            Contradictory Information Side-by-Side ({contradictions.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Conflicting reports for the same neighbourhood are compared side by side with source, timestamp, severity, and reliability score, marking the area as requiring verification.
          </p>
        </div>

        {contradictions.length === 0 ? (
          <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-4">
            No contradictory flood claims currently detected.
          </div>
        ) : (
          <div className="space-y-4">
            {contradictions.map((c) => (
              <div
                key={c.id}
                className="bg-[#081224] border border-[#1E3A5F] rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-100">
                    {c.neighbourhood} · Conflict Pair ({c.reportAId} vs {c.reportBId})
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      c.resolved ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {c.resolved ? 'Resolved by Officer' : 'Incident Marked: Requires Verification'}
                  </span>
                </div>

                <p className="text-xs text-amber-200/90">{c.reason}</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-[#0D1B2E] border border-[#1E3A5F] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-100">
                        {c.reportAId} · {c.reportAChannel}
                      </span>
                      <span className="text-red-400 font-medium">
                        {c.reportASeverity} Severity
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>
                        Time: {new Date(c.reportATimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span>Reliability: {c.reportAReliability}/100</span>
                    </div>
                    <p className="text-xs text-slate-300">{c.reportASummary}</p>
                  </div>

                  <div className="p-3 rounded-lg bg-[#0D1B2E] border border-[#1E3A5F] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-100">
                        {c.reportBId} · {c.reportBChannel}
                      </span>
                      <span className="text-yellow-400 font-medium">
                        {c.reportBSeverity} Severity
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>
                        Time: {new Date(c.reportBTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span>Reliability: {c.reportBReliability}/100</span>
                    </div>
                    <p className="text-xs text-slate-300">{c.reportBSummary}</p>
                  </div>
                </div>

                <div className="text-xs text-slate-400">
                  Verification Guidance: <span className="text-slate-200">{c.verificationGuidance}</span>
                </div>

                {!c.resolved ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E3A5F]">
                    <input
                      type="text"
                      value={resolutionNotes[c.id] ?? ''}
                      onChange={(e) =>
                        setResolutionNotes((prev) => ({
                          ...prev,
                          [c.id]: e.target.value,
                        }))
                      }
                      placeholder="Officer verification note (e.g. confirmed severe flooding at underpass)..."
                      className="flex-1 min-w-[220px] bg-[#0D1B2E] border border-[#1E3A5F] rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleResolve(c, c.reportAId)}
                      className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Verify {c.reportAId}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleResolve(c, c.reportBId)}
                      className="px-3 py-1.5 text-xs font-medium bg-[#132642] hover:bg-[#193256] text-slate-200 border border-[#1E3A5F] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Verify {c.reportBId}
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-emerald-300 pt-1">
                    Resolution Note: {c.resolutionNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Late / Delayed Information */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-400" />
            Late / Outdated Reports ({lateReports.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Reports older than 35 minutes remain visible to officers while receiving reduced freshness points in reliability scoring.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {lateReports.map((r) => {
            const freshFactor = r.reliabilityBreakdown.find(
              (f) => f.factor === 'Information Freshness'
            );
            return (
              <div
                key={r.id}
                className="p-3 rounded-lg bg-[#081224] border border-[#1E3A5F] flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-xs font-mono font-semibold text-slate-200 tabular-nums">
                    {r.id} · {r.neighbourhood ?? 'Unlocated'} · {r.channel}
                  </div>
                  <p className="text-xs text-slate-300">{r.message}</p>
                  {freshFactor && (
                    <div className="text-[11px] text-amber-300/90">
                      Freshness Impact: +{freshFactor.points}/{freshFactor.maxPoints} pts ({freshFactor.detail})
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div className="text-xs font-semibold text-amber-300 flex items-center justify-end gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {formatAge(r.ageMinutes)}
                  </div>
                  <div className="text-[11px] text-slate-400">Rel: {r.reliabilityScore}/100</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
