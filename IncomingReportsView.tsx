import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Send,
  Sparkles,
  Split,
} from 'lucide-react';
import type {
  FloodReport,
  FloodSeverity,
  IncidentCluster,
  ReportChannel,
} from '../types';

interface IncomingReportsViewProps {
  reports: FloodReport[];
  incidents: IncidentCluster[];
  neighbourhoodCenters: Record<string, { lat: number; lng: number }>;
  latestSubmittedReport: FloodReport | null;
  onSubmitReport: (payload: {
    channel: ReportChannel;
    message: string;
    neighbourhood?: string | null;
    locationDetail?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    affectedPeople?: number | null;
    severity?: FloodSeverity;
  }) => Promise<FloodReport | null>;
  onReviewDuplicate: (reportId: string, action: 'confirm' | 'separate') => Promise<void>;
}

const CHANNELS: ReportChannel[] = [
  'WhatsApp',
  'Phone Call',
  'Volunteer',
  'Emergency Control Room',
];

function formatAge(minutes: number): string {
  if (minutes < 60) return `${minutes}m old`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m old`;
}

export function IncomingReportsView({
  reports,
  incidents,
  neighbourhoodCenters,
  latestSubmittedReport,
  onSubmitReport,
  onReviewDuplicate,
}: IncomingReportsViewProps) {
  const [channel, setChannel] = useState<ReportChannel>('WhatsApp');
  const [message, setMessage] = useState('');
  const [neighbourhood, setNeighbourhood] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [affectedPeople, setAffectedPeople] = useState('');
  const [severity, setSeverity] = useState<FloodSeverity>('Unknown');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [inspectedReportId, setInspectedReportId] = useState<string | null>(null);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (latestSubmittedReport) {
      setInspectedReportId(latestSubmittedReport.id);
    }
  }, [latestSubmittedReport]);

  const inspectedReport = useMemo(() => {
    if (inspectedReportId) {
      const found = reports.find((r) => r.id === inspectedReportId);
      if (found) return found;
    }
    if (latestSubmittedReport) {
      return reports.find((r) => r.id === latestSubmittedReport.id) ?? latestSubmittedReport;
    }
    return reports.find((r) => r.geminiAnalysis) ?? null;
  }, [inspectedReportId, latestSubmittedReport, reports]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (channelFilter !== 'ALL' && r.channel !== channelFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const hay = `${r.id} ${r.message} ${r.neighbourhood ?? ''} ${r.channel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, channelFilter, searchTerm]);

  const duplicateCandidates = useMemo(() => {
    return reports.filter(
      (r) => r.duplicateOfId !== null || r.duplicateReviewStatus === 'Kept Separate'
    );
  }, [reports]);

  const handlePreset = (preset: 'uppal' | 'missing' | 'contradiction') => {
    if (preset === 'uppal') {
      setChannel('WhatsApp');
      setMessage(
        'Water is entering houses near Uppal bus stop. Around 20 people are stuck. Please send help immediately.'
      );
      setNeighbourhood('');
      setLatitude('');
      setLongitude('');
      setAffectedPeople('');
      setSeverity('Unknown');
    } else if (preset === 'missing') {
      setChannel('Phone Call');
      setMessage(
        'Caller crying, says water reached waist height near railway gate, 11 people trapped on terrace, unknown neighbourhood.'
      );
      setNeighbourhood('');
      setLatitude('');
      setLongitude('');
      setAffectedPeople('');
      setSeverity('Unknown');
    } else {
      setChannel('WhatsApp');
      setMessage(
        'Dilsukhnagar main metro road looks mostly clear now, low water levels and buses moving.'
      );
      setNeighbourhood('Dilsukhnagar');
      setLatitude('17.3688');
      setLongitude('78.5247');
      setAffectedPeople('0');
      setSeverity('Low');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await onSubmitReport({
        channel,
        message: message.trim(),
        neighbourhood: neighbourhood.trim() || null,
        latitude: latitude.trim() ? Number(latitude) : null,
        longitude: longitude.trim() ? Number(longitude) : null,
        affectedPeople: affectedPeople.trim() ? Number(affectedPeople) : null,
        severity,
      });
      if (created) {
        setInspectedReportId(created.id);
        setExpandedId(created.id);
        setMessage('');
        setNeighbourhood('');
        setLatitude('');
        setLongitude('');
        setAffectedPeople('');
        setSeverity('Unknown');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDupReview = async (reportId: string, action: 'confirm' | 'separate') => {
    setReviewBusyId(reportId);
    try {
      await onReviewDuplicate(reportId, action);
    } finally {
      setReviewBusyId(null);
    }
  };

  const structuredExtractionJson = inspectedReport
    ? {
        reportId: inspectedReport.id,
        extractedLocation:
          inspectedReport.geminiAnalysis?.extractedLocation ??
          inspectedReport.locationDetail ??
          null,
        matchedNeighbourhood:
          inspectedReport.geminiAnalysis?.matchedNeighbourhood ??
          inspectedReport.neighbourhood ??
          null,
        peopleAffected:
          inspectedReport.geminiAnalysis?.peopleAffected ??
          inspectedReport.affectedPeople ??
          null,
        floodSeverity:
          inspectedReport.geminiAnalysis?.severity ?? inspectedReport.severity,
        emergencyStatus:
          inspectedReport.geminiAnalysis?.emergencyStatus ??
          'Officer assessment required',
        missingInformation:
          inspectedReport.geminiAnalysis?.missingInformation ??
          inspectedReport.missingFields,
      }
    : null;

  return (
    <div className="space-y-6">
      {/* Manual Report Submission + Gemini AI Extraction Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-3 bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Submit Incoming Flood Report
              </h2>
              <p className="text-xs text-slate-400">
                Leave optional fields blank to test Gemini AI structured JSON extraction without inventing missing facts
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handlePreset('uppal')}
                className="px-2.5 py-1 text-xs font-medium bg-[#132642] text-sky-300 border border-[#1E3A5F] rounded-md hover:bg-[#193256] transition-colors whitespace-nowrap shrink-0"
              >
                Sample: Uppal Unstructured
              </button>
              <button
                type="button"
                onClick={() => handlePreset('missing')}
                className="px-2.5 py-1 text-xs font-medium bg-[#132642] text-amber-300 border border-[#1E3A5F] rounded-md hover:bg-[#193256] transition-colors whitespace-nowrap shrink-0"
              >
                Sample: Missing Location
              </button>
              <button
                type="button"
                onClick={() => handlePreset('contradiction')}
                className="px-2.5 py-1 text-xs font-medium bg-[#132642] text-slate-300 border border-[#1E3A5F] rounded-md hover:bg-[#193256] transition-colors whitespace-nowrap shrink-0"
              >
                Sample: Contradiction
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Source / Channel
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ReportChannel)}
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400"
              >
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Neighbourhood (optional — Gemini extracts if blank)
              </label>
              <select
                value={neighbourhood}
                onChange={(e) => setNeighbourhood(e.target.value)}
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400"
              >
                <option value="">Auto-detect from message</option>
                {Object.keys(neighbourhoodCenters).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Unstructured Report Message
            </label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder='e.g. "Water is entering houses near Uppal bus stop. Around 20 people are stuck. Please send help immediately."'
              className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                People Affected
              </label>
              <input
                type="number"
                min={0}
                value={affectedPeople}
                onChange={(e) => setAffectedPeople(e.target.value)}
                placeholder="Optional"
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Severity
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as FloodSeverity)}
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400"
              >
                <option value="Unknown">Let Gemini infer</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Latitude (optional)
              </label>
              <input
                type="text"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="e.g. 17.4058"
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Longitude (optional)
              </label>
              <input
                type="text"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="e.g. 78.5591"
                className="w-full bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 font-mono tabular-nums"
              />
            </div>
          </div>

          {submitError && (
            <div className="text-xs text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2">
              Submission Error: {submitError}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              Pipeline: Gemini AI Extraction → Duplicate Check → Reliability Score → Verification
            </span>
            <button
              type="submit"
              disabled={submitting || !message.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Analyzing with Gemini...' : 'Submit & Analyze Report'}
            </button>
          </div>
        </form>

        {/* Gemini Extraction Inspector */}
        <div className="xl:col-span-2 bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-400" />
                Gemini Extraction Inspector
              </h3>

              {submitting ? (
                <span className="text-xs text-sky-300 font-medium">
                  Calling Gemini API...
                </span>
              ) : submitError ? (
                <span className="text-xs text-red-400 font-medium">API Request Failed</span>
              ) : inspectedReport?.geminiAnalysis ? (
                <span
                  className={`text-xs font-medium ${
                    inspectedReport.geminiAnalysis.analyzedByGemini
                      ? 'text-emerald-400'
                      : 'text-amber-300'
                  }`}
                >
                  {inspectedReport.geminiAnalysis.analyzedByGemini
                    ? 'Live Gemini AI Response'
                    : 'Fallback Demo Response'}
                </span>
              ) : (
                <span className="text-xs text-slate-400">Ready</span>
              )}
            </div>

            {submitting ? (
              <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-2 text-xs text-sky-200">
                <div>Sending unstructured message to server-side Gemini Interactions API...</div>
                <div className="h-3 w-3/4 bg-[#132642] rounded animate-pulse" />
                <div className="h-3 w-1/2 bg-[#132642] rounded animate-pulse" />
              </div>
            ) : !inspectedReport ? (
              <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-2">
                <p>
                  Submit a new report on the left or click <strong className="text-slate-200">Inspect</strong> on any submitted report below to compare the original message alongside the extracted structured JSON.
                </p>
                <p className="text-slate-500">
                  Missing locations, coordinates, or headcounts remain null and are never fabricated.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {/* Original Message */}
                <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono text-slate-200">
                      Original Message · {inspectedReport.id} ({inspectedReport.channel})
                    </span>
                    <span>{formatAge(inspectedReport.ageMinutes)}</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{inspectedReport.message}</p>
                </div>

                {/* Extracted Structured Fields */}
                <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-slate-400">Extracted Location:</span>{' '}
                      <span className="text-slate-100 font-medium">
                        {structuredExtractionJson?.extractedLocation || 'Not stated'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">People Affected:</span>{' '}
                      <span className="text-slate-100 font-mono tabular-nums font-medium">
                        {structuredExtractionJson?.peopleAffected ?? 'Unknown (null)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">Flood Severity:</span>{' '}
                      <span className="text-slate-100 font-medium">
                        {structuredExtractionJson?.floodSeverity}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">Emergency Status:</span>{' '}
                      <span className="text-slate-100 font-medium">
                        {structuredExtractionJson?.emergencyStatus}
                      </span>
                    </div>
                  </div>

                  {structuredExtractionJson &&
                    structuredExtractionJson.missingInformation.length > 0 && (
                      <div className="text-amber-300 pt-1 border-t border-[#1E3A5F]/60">
                        Missing Information: {structuredExtractionJson.missingInformation.join(', ')}
                      </div>
                    )}

                  {inspectedReport.geminiAnalysis?.aiError && (
                    <div className="text-amber-300/90 pt-1 border-t border-[#1E3A5F]/60">
                      Fallback Reason: {inspectedReport.geminiAnalysis.aiError}
                    </div>
                  )}

                  {/* Raw Structured JSON Output */}
                  <div className="pt-1.5 border-t border-[#1E3A5F]/60">
                    <div className="text-[11px] text-slate-400 mb-1">
                      Structured JSON Output
                    </div>
                    <pre className="bg-[#050C18] border border-[#1E3A5F] rounded p-2 text-[11px] font-mono text-sky-200 overflow-x-auto max-h-36">
                      {JSON.stringify(structuredExtractionJson, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-500 pt-2 border-t border-[#1E3A5F]">
            AI output is treated as an advisory suggestion, never verified ground truth.
          </div>
        </div>
      </div>

      {/* Duplicate Review & Incident Clusters */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              Duplicate Review & Unique Incident Clusters ({incidents.length} Unique ·{' '}
              {duplicateCandidates.filter((d) => d.duplicateOfId !== null).length} Linked Duplicates)
            </h3>
            <p className="text-xs text-slate-400">
              Possible duplicates are grouped without deleting original IDs and never double-counted in affected people totals. Confirm duplicates or keep them separate.
            </p>
          </div>
        </div>

        {/* Interactive Duplicate Review List */}
        {duplicateCandidates.length > 0 && (
          <div className="space-y-2.5">
            {duplicateCandidates.map((dup) => {
              const primary = dup.duplicateOfId
                ? reports.find((r) => r.id === dup.duplicateOfId)
                : null;
              return (
                <div
                  key={dup.id}
                  className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-100">
                        {dup.id} ({dup.channel})
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-sky-300 font-medium">
                        {dup.duplicateOfId
                          ? `Possible duplicate of ${dup.duplicateOfId} (${primary?.channel ?? 'Primary'}) in ${dup.incidentId}`
                          : `Kept separate as ${dup.incidentId}`}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-amber-300 font-medium">{dup.duplicateReviewStatus}</span>
                    </div>
                    {dup.duplicateMatchReason && (
                      <div className="text-xs text-slate-300">
                        Match Reason: <span className="text-slate-100">{dup.duplicateMatchReason}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-slate-400">
                      <div className="bg-[#0D1B2E] border border-[#1E3A5F]/70 rounded p-2">
                        <span className="text-slate-200 font-mono">{dup.id}:</span> {dup.message}
                      </div>
                      {primary && (
                        <div className="bg-[#0D1B2E] border border-[#1E3A5F]/70 rounded p-2">
                          <span className="text-slate-200 font-mono">{primary.id}:</span> {primary.message}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={
                        reviewBusyId === dup.id ||
                        dup.duplicateReviewStatus === 'Confirmed Duplicate'
                      }
                      onClick={() => handleDupReview(dup.id, 'confirm')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Confirm Duplicate
                    </button>
                    <button
                      type="button"
                      disabled={
                        reviewBusyId === dup.id ||
                        dup.duplicateReviewStatus === 'Kept Separate'
                      }
                      onClick={() => handleDupReview(dup.id, 'separate')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#132642] hover:bg-[#193256] disabled:opacity-50 text-slate-200 border border-[#1E3A5F] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Split className="w-3.5 h-3.5" />
                      Keep Separate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Cluster Summary Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pt-2">
          {incidents.map((inc) => (
            <div
              key={inc.incidentId}
              className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-sky-300 tabular-nums">
                  {inc.incidentId} · {inc.neighbourhood ?? 'Unlocated Area'}
                </span>
                <span
                  className={`font-medium ${
                    inc.isMapped ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {inc.isMapped ? 'Mapped Incident' : 'Unverified Watchlist (Off Map)'}
                </span>
              </div>
              <p className="text-xs text-slate-300 line-clamp-2">{inc.summary}</p>
              {inc.hasCoordinates && inc.latitude !== null && inc.longitude !== null && (
                <div className="text-[10px] font-mono text-sky-300/90 tabular-nums">
                  Coords: {inc.latitude.toFixed(4)}, {inc.longitude.toFixed(4)}
                  {reports.some(
                    (rep) =>
                      rep.incidentId === inc.incidentId &&
                      rep.coordinateSource === 'synthetic_center'
                  )
                    ? ' · Synthetic center pin'
                    : ''}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-[#1E3A5F]/70 tabular-nums">
                <span>
                  IDs: <span className="font-mono text-slate-200">{inc.reportIds.join(', ')}</span>
                </span>
                <span>
                  {inc.maxSeverity} · {inc.duplicateCount} dup · {inc.confirmedPeopleAffected} confirmed / {inc.estimatedPeopleAffected} est.
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Full Incoming Reports Table with Reliability Factor Breakdown */}
      <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              All Incoming Flood Reports ({filteredReports.length})
            </h3>
            <p className="text-xs text-slate-400">
              Click any row to inspect the transparent 5-factor reliability breakdown and freshness score
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search ID, area, message..."
              className="bg-[#081224] border border-[#1E3A5F] rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="bg-[#081224] border border-[#1E3A5F] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
            >
              <option value="ALL">All Channels</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E3A5F] text-slate-400 bg-[#081224]/70">
                <th className="py-2.5 px-4 font-medium">Report ID</th>
                <th className="py-2.5 px-3 font-medium">Channel</th>
                <th className="py-2.5 px-3 font-medium">Neighbourhood</th>
                <th className="py-2.5 px-3 font-medium">Message</th>
                <th className="py-2.5 px-3 font-medium text-right">People</th>
                <th className="py-2.5 px-3 font-medium">Severity</th>
                <th className="py-2.5 px-3 font-medium text-right">Age</th>
                <th className="py-2.5 px-3 font-medium text-right">Reliability</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E3A5F]/60">
              {filteredReports.map((r) => {
                const isOpen = expandedId === r.id;
                return (
                  <tr
                    key={r.id}
                    onClick={() => setExpandedId(isOpen ? null : r.id)}
                    className="hover:bg-[#132642]/55 cursor-pointer transition-colors align-top"
                  >
                    <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap tabular-nums">
                      <div className="flex items-center gap-1.5">
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 text-sky-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        <span>{r.id}</span>
                      </div>
                      <div className="text-[11px] text-sky-400/90 mt-0.5">{r.incidentId}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-300 whitespace-nowrap">{r.channel}</td>
                    <td className="py-3 px-3 text-slate-200 whitespace-nowrap">
                      {r.neighbourhood ?? (
                        <span className="text-amber-300">Missing Location</span>
                      )}
                      {r.duplicateOfId && (
                        <div className="text-[11px] text-slate-400">
                          Dup of {r.duplicateOfId}
                        </div>
                      )}
                      {r.latitude !== null && r.longitude !== null ? (
                        <div
                          className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                            r.coordinateSource === 'synthetic_center'
                              ? 'text-sky-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {r.coordinateSource === 'synthetic_center'
                            ? `Synthetic center (${r.latitude.toFixed(4)}, ${r.longitude.toFixed(4)})`
                            : `${r.latitude.toFixed(4)}, ${r.longitude.toFixed(4)}`}
                        </div>
                      ) : (
                        <div className="text-[10px] text-amber-300 mt-0.5">No GPS Pin</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-300 max-w-md">
                      <p className={isOpen ? '' : 'line-clamp-2'}>{r.message}</p>
                      {isOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-3 p-3 rounded-lg bg-[#081224] border border-[#1E3A5F] space-y-2.5 text-[11px]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100">
                              Reliability Score Breakdown: {r.reliabilityScore}/100 ({r.reliabilityCategory})
                            </span>
                            <button
                              type="button"
                              onClick={() => setInspectedReportId(r.id)}
                              className="text-sky-400 hover:text-sky-300 font-medium"
                            >
                              Open in Extraction Inspector
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {r.reliabilityBreakdown.map((factor) => (
                              <div
                                key={factor.factor}
                                className="flex items-start justify-between gap-3 py-1 border-b border-[#1E3A5F]/50 last:border-b-0"
                              >
                                <div>
                                  <div className="text-slate-200 font-medium">{factor.factor}</div>
                                  <div className="text-slate-400">{factor.detail}</div>
                                </div>
                                <div className="font-mono tabular-nums font-semibold text-slate-100 shrink-0">
                                  {factor.points >= 0 ? `+${factor.points}` : factor.points} / {factor.maxPoints}
                                </div>
                              </div>
                            ))}
                          </div>

                          {r.affectedPeopleHistory && r.affectedPeopleHistory.length > 0 && (
                            <div className="pt-2 border-t border-[#1E3A5F]/60 space-y-1">
                              <div className="font-semibold text-amber-300">
                                Officer Affected-People Corrections (Original: {r.originalAffectedPeople ?? 'Unknown'})
                              </div>
                              {r.affectedPeopleHistory.map((entry, idx) => (
                                <div key={idx} className="text-slate-300 font-mono tabular-nums">
                                  {entry.previousValue ?? 'Unknown'} → {entry.newValue ?? 'Unknown'} · {entry.editedBy} · {entry.reason}
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="text-slate-400 pt-1">
                            Heuristic rule-based score (not a scientific probability). Missing details lower completeness points but do not prove a report false.
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      <div>{r.affectedPeople ?? '—'}</div>
                      {r.originalAffectedPeople !== undefined &&
                        r.originalAffectedPeople !== r.affectedPeople && (
                          <div className="text-[10px] text-amber-300">
                            Orig: {r.originalAffectedPeople ?? '—'}
                          </div>
                        )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          r.severity === 'High'
                            ? 'text-red-400'
                            : r.severity === 'Medium'
                              ? 'text-orange-400'
                              : r.severity === 'Low'
                                ? 'text-yellow-400'
                                : 'text-slate-400'
                        }`}
                      >
                        {r.severity}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          r.isLate ? 'text-amber-300 inline-flex items-center gap-1' : 'text-slate-300'
                        }
                      >
                        {r.isLate && <Clock className="w-3 h-3" />}
                        {formatAge(r.ageMinutes)}
                      </span>
                      {r.isLate && <div className="text-[10px] text-amber-300/80">Outdated</div>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          r.reliabilityScore >= 70
                            ? 'text-emerald-400'
                            : r.reliabilityScore >= 45
                              ? 'text-sky-300'
                              : 'text-amber-400'
                        }`}
                      >
                        {r.reliabilityScore}/100
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.reliabilityCategory.replace(' Reliability', '')}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-200">
                      <span
                        className={
                          r.verificationStatus === 'Verified'
                            ? 'text-emerald-400'
                            : r.verificationStatus === 'Contradiction Flagged'
                              ? 'text-amber-400'
                              : r.verificationStatus === 'Needs Location'
                                ? 'text-orange-400'
                                : 'text-sky-300'
                        }
                      >
                        {r.verificationStatus}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
