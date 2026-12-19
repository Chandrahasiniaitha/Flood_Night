import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  ClipboardCheck,
  FileWarning,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { EmergencyWatchlistAndContradictions } from './components/EmergencyWatchlistAndContradictions';
import { FloodCharts } from './components/FloodCharts';
import { FloodMap } from './components/FloodMap';
import { IncomingReportsView } from './components/IncomingReportsView';
import { OfficerApprovalsView } from './components/OfficerApprovalsView';
import { ResourceAllocationView } from './components/ResourceAllocationView';
import { VerificationView } from './components/VerificationView';
import {
  fetchDashboard,
  generateNeighbourhoodAiBrief,
  refreshOfficerSituationBrief,
  resetDemoScenario,
  resolveContradiction,
  reviewDuplicateReport,
  simulateIncomingReport,
  submitManualReport,
  submitOfficerDecision,
  verifyReportLocation,
} from './services/api';
import type {
  DashboardSnapshot,
  FloodReport,
  FloodSeverity,
  ReportChannel,
} from './types';

type NavTab =
  | 'dashboard'
  | 'reports'
  | 'map'
  | 'verification'
  | 'allocation'
  | 'approvals';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'reports', label: 'Incoming Reports', icon: Radio },
  { id: 'map', label: 'Flood Map', icon: MapIcon },
  { id: 'verification', label: 'Report Verification', icon: FileWarning },
  { id: 'allocation', label: 'Resource Allocation', icon: Anchor },
  { id: 'approvals', label: 'Officer Approvals', icon: ClipboardCheck },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [latestSubmittedReport, setLatestSubmittedReport] = useState<FloodReport | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const data = await fetchDashboard();
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSimulateReport = async () => {
    setActionBusy('simulate');
    setBannerNotice(null);
    try {
      const res = await simulateIncomingReport();
      setSnapshot(res.snapshot);
      setLatestSubmittedReport(res.createdReport);
      setBannerNotice(
        `Simulated report ${res.createdReport.id} ingested via ${res.createdReport.channel} (${
          res.createdReport.neighbourhood ?? 'Missing location'
        }).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate incoming report');
    } finally {
      setActionBusy(null);
    }
  };

  const [briefError, setBriefError] = useState<string | null>(null);

  const handleRefreshBrief = async () => {
    setActionBusy('brief');
    setBriefError(null);
    try {
      const res = await refreshOfficerSituationBrief();
      setSnapshot(res.snapshot);
      if (res.error) {
        setBriefError(res.error);
      }
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Failed to refresh situation brief');
    } finally {
      setActionBusy(null);
    }
  };

  const handleResetDemo = async () => {
    setConfirmResetOpen(false);
    setActionBusy('reset');
    setBannerNotice(null);
    try {
      const next = await resetDemoScenario();
      setSnapshot(next);
      setBannerNotice('Authorized scenario reset completed: 13 baseline synthetic reports restored.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset scenario');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSubmitReport = async (payload: {
    channel: ReportChannel;
    message: string;
    neighbourhood?: string | null;
    locationDetail?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    affectedPeople?: number | null;
    severity?: FloodSeverity;
  }): Promise<FloodReport | null> => {
    const res = await submitManualReport(payload);
    setSnapshot(res.snapshot);
    setLatestSubmittedReport(res.createdReport);
    setBannerNotice(`Report ${res.createdReport.id} analyzed and added to command state.`);
    return res.createdReport;
  };

  const handleReviewDuplicate = async (
    reportId: string,
    action: 'confirm' | 'separate'
  ) => {
    const next = await reviewDuplicateReport(reportId, action);
    setSnapshot(next);
    setBannerNotice(
      action === 'confirm'
        ? `Confirmed ${reportId} as a linked duplicate report.`
        : `Kept ${reportId} as a separate unique incident.`
    );
  };

  const handleVerifyReport = async (
    reportId: string,
    payload: {
      neighbourhood: string;
      latitude?: number;
      longitude?: number;
      useNeighbourhoodPin?: boolean;
      severity?: FloodSeverity;
      affectedPeople?: number;
    }
  ) => {
    const next = await verifyReportLocation(reportId, payload);
    setSnapshot(next);
    const updatedReport = next.reports.find((r) => r.id === reportId);
    const coordLabel =
      updatedReport && updatedReport.latitude !== null && updatedReport.longitude !== null
        ? updatedReport.coordinateSource === 'synthetic_center'
          ? ` using synthetic center pin (${updatedReport.latitude.toFixed(4)}, ${updatedReport.longitude.toFixed(4)})`
          : ` at (${updatedReport.latitude.toFixed(4)}, ${updatedReport.longitude.toFixed(4)})`
        : '';
    setBannerNotice(
      `Report ${reportId} verified and mapped to ${updatedReport?.neighbourhood ?? payload.neighbourhood}${coordLabel}.`
    );
  };

  const handleResolveContradiction = async (
    contradictionId: string,
    payload: { resolutionNote: string; winningReportId?: string }
  ) => {
    const next = await resolveContradiction(contradictionId, payload);
    setSnapshot(next);
    setBannerNotice(`Contradiction ${contradictionId} reconciled by officer.`);
  };

  const handleGenerateAreaBrief = async (neighbourhood: string) => {
    const res = await generateNeighbourhoodAiBrief(neighbourhood);
    setSnapshot(res.snapshot);
  };

  const handleOfficerDecision = async (
    recommendationId: string,
    decision: 'Approved' | 'Rejected',
    officerNote: string
  ) => {
    const next = await submitOfficerDecision(recommendationId, {
      decision,
      officerNote,
    });
    setSnapshot(next);
    setBannerNotice(`Officer decision recorded: ${decision} (${recommendationId}).`);
  };

  const pendingApprovalsCount =
    snapshot?.summary.pendingDecisions ??
    snapshot?.recommendations.filter((r) => r.status === 'Pending approval').length ??
    0;
  const approvedDecisionsCount =
    snapshot?.summary.approvedDecisions ??
    snapshot?.recommendations.filter((r) => r.status === 'Approved').length ??
    0;
  const rejectedDecisionsCount =
    snapshot?.summary.rejectedDecisions ??
    snapshot?.recommendations.filter((r) => r.status === 'Rejected').length ??
    0;
  const latestDecision = snapshot?.decisionHistory[0] ?? null;
  const criticalPriorityRule =
    snapshot?.summary.criticalPriorityRule ??
    'Critical: Score ≥ 75 OR (High severity AND ≥ 25 est. people) · High: Score ≥ 55 OR High severity · Medium: Score ≥ 35 · Low: Score < 35';

  return (
    <div className="min-h-screen bg-[#07101F] text-slate-100 flex">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0A1628] border-r border-[#1E3A5F] flex flex-col justify-between transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="px-5 py-5 border-b border-[#1E3A5F] flex items-center justify-between">
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-100 font-display">
                FLOOD NIGHT
              </div>
              <div className="text-xs text-sky-400 font-medium mt-0.5">
                Who Gets Help First?
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-400 hover:text-slate-100 p-1"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const badgeCount =
                item.id === 'verification'
                  ? snapshot?.summary.reportsRequiringVerification ?? 0
                  : item.id === 'approvals'
                    ? pendingApprovalsCount
                    : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-sky-600/20 text-sky-300 border border-sky-500/40'
                      : 'text-slate-300 hover:bg-[#132642] hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {badgeCount !== null && badgeCount > 0 && (
                    <span className="text-xs font-mono tabular-nums text-amber-300">
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#1E3A5F] space-y-2 text-xs text-slate-400">
          <div className="font-semibold text-slate-200">Academic Prototype Notice</div>
          <p className="leading-relaxed">
            Uses synthetic midnight flood data for demonstration. Not connected to real emergency services.
          </p>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 bg-[#07101F]/95 backdrop-blur border-b border-[#1E3A5F] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#0D1B2E] border border-[#1E3A5F] text-slate-200"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base lg:text-lg font-bold text-slate-100 truncate">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Dashboard'}
              </h1>
              <div className="text-xs text-slate-400 truncate">
                Simulated Midnight Flood Exercise · Officer Decision-Support Console
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={handleSimulateReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Radio className="w-3.5 h-3.5" />
              {actionBusy === 'simulate' ? 'Ingesting...' : 'Simulate Incoming Report'}
            </button>
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => setConfirmResetOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0D1B2E] hover:bg-[#132642] text-slate-200 border border-[#1E3A5F] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 space-y-6 max-w-[1440px] w-full mx-auto">
          {confirmResetOpen && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-950/40 border border-amber-700/60 rounded-lg px-4 py-3 text-xs text-amber-200">
              <span>
                Authorized action required: Resetting removes all newly submitted reports and restores the 13 baseline synthetic reports.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={handleResetDemo}
                  className="px-3 py-1.5 font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-md transition-colors"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="px-3 py-1.5 font-medium bg-[#0D1B2E] hover:bg-[#132642] text-slate-200 border border-[#1E3A5F] rounded-md transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {snapshot?.validation && !snapshot.validation.isValid && (
            <div className="bg-red-950/50 border border-red-700/70 rounded-lg px-4 py-3 text-xs text-red-200 space-y-1">
              <div className="font-semibold flex items-center gap-2 text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Data Consistency Validation Warning ({snapshot.validation.issues.length} issue(s))
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-red-200/90">
                {snapshot.validation.issues.map((issue, idx) => (
                  <li key={idx}>
                    [{issue.code}] {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {bannerNotice && (
            <div className="flex items-center justify-between gap-3 bg-[#0D1B2E] border border-sky-500/40 rounded-lg px-4 py-2.5 text-xs text-sky-200">
              <span>{bannerNotice}</span>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                className="text-slate-400 hover:text-slate-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {error && (
            <div className="bg-red-950/50 border border-red-800/70 rounded-lg px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadData()}
                className="px-2.5 py-1 bg-red-900/60 rounded text-red-100 hover:bg-red-900"
              >
                Retry
              </button>
            </div>
          )}

          {loading || !snapshot ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-[#0D1B2E] border border-[#1E3A5F] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* Summary Metrics Strip */}
              <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
                <SummaryCard label="Total Reports" value={snapshot.summary.totalReports} />
                <SummaryCard label="Unique Incidents" value={snapshot.summary.uniqueIncidents} />
                <SummaryCard label="Duplicate Reports" value={snapshot.summary.duplicateReports} />
                <SummaryCard
                  label="People Affected (Est.)"
                  value={snapshot.summary.totalAffectedPeople}
                  subtext={`Confirmed: ${snapshot.summary.confirmedAffectedPeople}`}
                />
                <SummaryCard
                  label="Needs Verification"
                  value={snapshot.summary.reportsRequiringVerification}
                  subtext={`Unmapped: ${snapshot.summary.unmappedReports}`}
                  highlight={snapshot.summary.reportsRequiringVerification > 0 ? 'amber' : undefined}
                  onClick={() => setActiveTab('verification')}
                />
                <SummaryCard
                  label="Critical Areas"
                  value={snapshot.summary.criticalNeighbourhoods}
                  subtext="Score ≥ 75 or High ≥ 25"
                  highlight={snapshot.summary.criticalNeighbourhoods > 0 ? 'red' : undefined}
                  onClick={() => setActiveTab('allocation')}
                />
                <SummaryCard
                  label="Available Boats"
                  value={`${snapshot.summary.availableBoats}/${snapshot.resources.totalBoats}`}
                  icon={<Anchor className="w-3.5 h-3.5 text-sky-400" />}
                  onClick={() => setActiveTab('allocation')}
                />
                <SummaryCard
                  label="Available Teams"
                  value={`${snapshot.summary.availableTeams}/${snapshot.resources.totalTeams}`}
                  icon={<Users className="w-3.5 h-3.5 text-sky-400" />}
                  onClick={() => setActiveTab('allocation')}
                />
              </section>

              {activeTab === 'dashboard' && (
                <div className="space-y-6">
                  {/* Officer Decision Summary (shared state across Dashboard, Allocation & Approvals) */}
                  <section className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                        <ClipboardCheck className="w-4 h-4 text-sky-400 shrink-0" />
                        Officer Decision Summary
                      </h2>
                      <p className="text-xs text-slate-400">
                        {latestDecision ? (
                          <>
                            Latest:{' '}
                            <span
                              className={
                                latestDecision.decision === 'Approved'
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-red-400 font-semibold'
                              }
                            >
                              {latestDecision.decision}
                            </span>{' '}
                            — <span className="text-slate-200 font-medium">{latestDecision.neighbourhood}</span>{' '}
                            <span className="font-mono tabular-nums text-slate-300">
                              ({new Date(latestDecision.timestamp).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })})
                            </span>
                          </>
                        ) : (
                          'No officer approvals or rejections recorded yet · Mandatory human sign-off active'
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-center">
                        <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg px-3.5 py-2 min-w-[78px]">
                          <div className="text-[11px] font-sans text-amber-300">Pending</div>
                          <div className="text-lg font-bold text-amber-300 leading-tight">
                            {pendingApprovalsCount}
                          </div>
                        </div>
                        <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg px-3.5 py-2 min-w-[78px]">
                          <div className="text-[11px] font-sans text-emerald-400">Approved</div>
                          <div className="text-lg font-bold text-emerald-400 leading-tight">
                            {approvedDecisionsCount}
                          </div>
                        </div>
                        <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg px-3.5 py-2 min-w-[78px]">
                          <div className="text-[11px] font-sans text-red-400">Rejected</div>
                          <div className="text-lg font-bold text-red-400 leading-tight">
                            {rejectedDecisionsCount}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('approvals')}
                        className="px-3 py-2 text-xs font-semibold bg-[#132642] hover:bg-[#193256] text-sky-300 border border-[#1E3A5F] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Review Approvals
                      </button>
                    </div>
                  </section>

                  {/* Gemini AI Situation Brief */}
                  <section className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-sky-400" />
                          Gemini Officer Situation Brief
                        </h2>
                        <p className="text-xs text-slate-400">
                          {actionBusy === 'brief'
                            ? 'Contacting Google Gemini API for live situation synthesis...'
                            : snapshot.situationBrief?.source === 'gemini'
                              ? `Live Gemini AI synthesis (${snapshot.situationBrief.modelUsed ?? 'Gemini'}) · Updated ${new Date(
                                  snapshot.situationBrief.generatedAt
                                ).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })} · Advisory only`
                              : 'Gemini API request failed — see error details below'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={actionBusy === 'brief'}
                        onClick={handleRefreshBrief}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#132642] hover:bg-[#193256] disabled:opacity-50 text-sky-300 border border-[#1E3A5F] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${actionBusy === 'brief' ? 'animate-spin' : ''}`}
                        />
                        {actionBusy === 'brief' ? 'Generating...' : 'Refresh Brief'}
                      </button>
                    </div>

                    {actionBusy === 'brief' ? (
                      <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-2.5 text-xs text-sky-200">
                        <div>Sending live flood telemetry, reliability scores, and resource counts to Gemini...</div>
                        <div className="h-3 w-4/5 bg-[#132642] rounded animate-pulse" />
                        <div className="h-3 w-2/3 bg-[#132642] rounded animate-pulse" />
                      </div>
                    ) : snapshot.situationBrief?.source === 'error' || briefError ? (
                      <div className="bg-red-950/40 border border-red-800/70 rounded-lg p-4 space-y-2 text-xs">
                        <div className="font-semibold text-red-300 flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          Gemini Situation Brief Unavailable
                        </div>
                        <p className="text-red-200/90">
                          {briefError ||
                            snapshot.situationBrief?.errorMessage ||
                            'Unable to obtain a live Gemini response.'}
                        </p>
                      </div>
                    ) : snapshot.situationBrief ? (
                      <div className="space-y-3">
                        <p className="text-sm text-slate-200 leading-relaxed">
                          {snapshot.situationBrief.summaryText}
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-1.5">
                            <div className="font-semibold text-slate-200">Key Priority Risks</div>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {snapshot.situationBrief.keyRisks.map((risk, idx) => (
                                <li key={idx}>{risk}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-1.5">
                            <div className="font-semibold text-amber-300">
                              Verification Alerts
                            </div>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {snapshot.situationBrief.verificationPriorities.map((item, idx) => (
                                <li key={idx}>{item}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="bg-[#081224] border border-[#1E3A5F] rounded-lg p-3 space-y-1.5">
                            <div className="font-semibold text-sky-300">
                              Recommended Attention Areas
                            </div>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {(snapshot.situationBrief.recommendedAttentionAreas ?? []).map(
                                (area, idx) => (
                                  <li key={idx}>{area}</li>
                                )
                              )}
                            </ul>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </section>

                  {/* Interactive Flood Map */}
                  <FloodMap
                    neighbourhoods={snapshot.neighbourhoods}
                    reports={snapshot.reports}
                    incidents={snapshot.incidents}
                    compact
                    onInspectVerification={() => setActiveTab('verification')}
                  />

                  {/* Affected People Breakdown, Reconciliation, Unverified Watchlist & Contradictions */}
                  <EmergencyWatchlistAndContradictions
                    watchlist={snapshot.unverifiedWatchlist}
                    contradictions={snapshot.contradictions}
                    reconciliation={snapshot.validation.reconciliation}
                    onNavigateToVerification={() => setActiveTab('verification')}
                  />

                  {/* Charts */}
                  <FloodCharts
                    neighbourhoods={snapshot.neighbourhoods}
                    reports={snapshot.reports}
                  />

                  {/* Priority Neighbourhood List + Resource Allocation Preview */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-100">
                            Priority Neighbourhood List · Critical: {snapshot.summary.criticalNeighbourhoods}
                          </h3>
                          <p className="text-xs text-slate-400 tabular-nums">
                            Mapped areas total {snapshot.summary.mappedEstimatedPeople} est. ({snapshot.summary.confirmedAffectedPeople} confirmed) vs {snapshot.summary.totalAffectedPeople} overall incl. unmapped watchlist
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {criticalPriorityRule}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('allocation')}
                          className="text-xs text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
                        >
                          Full Breakdown
                        </button>
                      </div>

                      <div className="space-y-2">
                        {snapshot.neighbourhoods.map((area) => (
                          <div
                            key={area.neighbourhood}
                            className="p-3 rounded-lg bg-[#081224] border border-[#1E3A5F] flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                                <span>{area.neighbourhood}</span>
                                {!area.hasCoordinates && (
                                  <span className="text-[11px] font-medium text-amber-300">
                                    · Unverified Watchlist (Off Map)
                                  </span>
                                )}
                                {area.hasContradiction && (
                                  <span className="text-[11px] font-medium text-amber-300 inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" />
                                    Contradiction
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                                {area.totalAffectedPeople} est. ({area.confirmedAffectedPeople} confirmed
                                {(area.unmappedEstimatedPeople ?? 0) > 0 && area.hasCoordinates
                                  ? ` · ${area.mappedEstimatedPeople ?? 0} mapped / ${area.unmappedEstimatedPeople} unmapped`
                                  : ''}
                                ) · {area.uniqueIncidentCount} unique inc. ·{' '}
                                <span className="font-mono text-slate-300">
                                  {area.supportingReportIds.join(', ')}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div
                                className={`text-xs font-bold ${
                                  area.priorityLevel === 'Critical'
                                    ? 'text-red-400'
                                    : area.priorityLevel === 'High'
                                      ? 'text-orange-400'
                                      : area.priorityLevel === 'Medium'
                                        ? 'text-yellow-400'
                                        : 'text-emerald-400'
                                }`}
                              >
                                {area.priorityLevel}
                              </div>
                              <div className="text-xs font-mono tabular-nums text-slate-300">
                                {area.priorityScore}/100
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Resource Allocation Recommendations + Officer Approval Quick Access */}
                    <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-100">
                            Resource Allocation & Approval Queue
                          </h3>
                          <p className="text-xs text-slate-400">
                            Limited fleet split across multiple areas · Awaiting officer approval
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('approvals')}
                          className="px-2.5 py-1 text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white rounded-md transition-colors whitespace-nowrap"
                        >
                          Approve Actions ({pendingApprovalsCount})
                        </button>
                      </div>

                      <div className="space-y-2">
                        {snapshot.recommendations.slice(0, 5).map((rec) => (
                          <div
                            key={rec.id}
                            className="p-3 rounded-lg bg-[#081224] border border-[#1E3A5F] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-100">
                                {rec.neighbourhood} · {rec.priorityLevel}
                              </span>
                              <span
                                className={`font-medium ${
                                  rec.status === 'Approved'
                                    ? 'text-emerald-400'
                                    : rec.status === 'Rejected'
                                      ? 'text-red-400'
                                      : 'text-amber-300'
                                }`}
                              >
                                {rec.status}
                              </span>
                            </div>
                            <div className="text-xs font-mono tabular-nums text-sky-300">
                              Suggested: {rec.suggestedBoats} Boat(s), {rec.suggestedTeams} Team(s) ·{' '}
                              {rec.peopleAffected} est. affected · IDs: {rec.supportingReportIds.join(', ')}
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">{rec.reason}</p>
                            {rec.priorityExplanation && rec.priorityExplanation.length > 0 && (
                              <ul className="text-[11px] text-slate-400 list-disc list-inside space-y-0.5 pt-1">
                                {rec.priorityExplanation.map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Incoming Reports Preview + Recent Officer Decisions */}
                  <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="xl:col-span-2 bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl overflow-hidden">
                      <div className="p-4 border-b border-[#1E3A5F] flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-100">
                          Recent Incoming Reports
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveTab('reports')}
                          className="text-xs text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap"
                        >
                          Submit or View All ({snapshot.reports.length})
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-[#1E3A5F] text-slate-400 bg-[#081224]/70">
                              <th className="py-2 px-3 font-medium">ID</th>
                              <th className="py-2 px-3 font-medium">Channel</th>
                              <th className="py-2 px-3 font-medium">Area</th>
                              <th className="py-2 px-3 font-medium">Severity</th>
                              <th className="py-2 px-3 font-medium text-right">Reliability</th>
                              <th className="py-2 px-3 font-medium">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1E3A5F]/60">
                            {snapshot.reports.slice(0, 6).map((r) => (
                              <tr key={r.id} className="hover:bg-[#132642]/50">
                                <td className="py-2.5 px-3 font-mono tabular-nums text-slate-200">
                                  {r.id}
                                </td>
                                <td className="py-2.5 px-3 text-slate-300">{r.channel}</td>
                                <td className="py-2.5 px-3 text-slate-200">
                                  {r.neighbourhood ?? 'Missing'}
                                </td>
                                <td className="py-2.5 px-3 font-medium">
                                  <span
                                    className={
                                      r.severity === 'High'
                                        ? 'text-red-400'
                                        : r.severity === 'Medium'
                                          ? 'text-orange-400'
                                          : 'text-yellow-400'
                                    }
                                  >
                                    {r.severity}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                                  {r.reliabilityScore}/100
                                </td>
                                <td className="py-2.5 px-3 text-slate-300">
                                  {r.verificationStatus}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-100">
                          Recent Officer Decisions
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveTab('approvals')}
                          className="text-xs text-sky-400 hover:text-sky-300 font-medium"
                        >
                          Audit Log
                        </button>
                      </div>

                      {snapshot.decisionHistory.length === 0 ? (
                        <div className="text-xs text-slate-400 bg-[#081224] border border-[#1E3A5F] rounded-lg p-4 space-y-2">
                          <div className="flex items-center gap-2 text-slate-300 font-medium">
                            <ShieldAlert className="w-4 h-4 text-amber-400" />
                            Awaiting Command Sign-Off
                          </div>
                          <p>
                            No dispatches have been approved yet. Open Officer Approvals to review and approve or reject suggested allocations.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {snapshot.decisionHistory.slice(0, 5).map((d) => (
                            <div
                              key={d.id}
                              className="p-2.5 rounded-lg bg-[#081224] border border-[#1E3A5F] text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-slate-100">
                                  {d.neighbourhood}
                                </span>
                                <span
                                  className={
                                    d.decision === 'Approved'
                                      ? 'text-emerald-400 font-semibold inline-flex items-center gap-1'
                                      : 'text-red-400 font-semibold'
                                  }
                                >
                                  {d.decision === 'Approved' && (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  {d.decision}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                Boats: {d.boatsAllocated} · Teams: {d.teamsAllocated} ·{' '}
                                {new Date(d.timestamp).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </div>
                              {d.officerNote && (
                                <div className="text-[11px] text-slate-300 leading-snug">
                                  {d.officerNote}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'reports' && (
                <IncomingReportsView
                  reports={snapshot.reports}
                  incidents={snapshot.incidents}
                  neighbourhoodCenters={snapshot.neighbourhoodCenters}
                  latestSubmittedReport={latestSubmittedReport}
                  onSubmitReport={handleSubmitReport}
                  onReviewDuplicate={handleReviewDuplicate}
                />
              )}

              {activeTab === 'map' && (
                <FloodMap
                  neighbourhoods={snapshot.neighbourhoods}
                  reports={snapshot.reports}
                  incidents={snapshot.incidents}
                  onInspectVerification={() => setActiveTab('verification')}
                />
              )}

              {activeTab === 'verification' && (
                <VerificationView
                  reports={snapshot.reports}
                  contradictions={snapshot.contradictions}
                  neighbourhoodCenters={snapshot.neighbourhoodCenters}
                  onVerifyReport={handleVerifyReport}
                  onResolveContradiction={handleResolveContradiction}
                />
              )}

              {activeTab === 'allocation' && (
                <ResourceAllocationView
                  resources={snapshot.resources}
                  neighbourhoods={snapshot.neighbourhoods}
                  recommendations={snapshot.recommendations}
                  summary={snapshot.summary}
                  validation={snapshot.validation}
                  onGenerateAreaBrief={handleGenerateAreaBrief}
                  onNavigateToApprovals={() => setActiveTab('approvals')}
                />
              )}

              {activeTab === 'approvals' && (
                <OfficerApprovalsView
                  recommendations={snapshot.recommendations}
                  decisionHistory={snapshot.decisionHistory}
                  onDecision={handleOfficerDecision}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  subtext,
  highlight,
  icon,
  onClick,
}: {
  label: string;
  value: number | string;
  subtext?: string;
  highlight?: 'red' | 'amber';
  icon?: React.ReactNode;
  onClick?: () => void;
}) {
  const valueColor =
    highlight === 'red'
      ? 'text-red-400'
      : highlight === 'amber'
        ? 'text-amber-300'
        : 'text-slate-100';

  const baseClass =
    'bg-[#0D1B2E] border border-[#1E3A5F] rounded-xl p-3.5 text-left transition-colors';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} hover:bg-[#132642] hover:border-sky-500/40`}
      >
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="truncate">{label}</span>
          {icon}
        </div>
        <div className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${valueColor}`}>
          {value}
        </div>
        {subtext && (
          <div className="text-[11px] text-slate-400 mt-0.5 truncate tabular-nums">
            {subtext}
          </div>
        )}
      </button>
    );
  }

  return (
    <div className={baseClass}>
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="truncate">{label}</span>
        {icon}
      </div>
      <div className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${valueColor}`}>
        {value}
      </div>
      {subtext && (
        <div className="text-[11px] text-slate-400 mt-0.5 truncate tabular-nums">
          {subtext}
        </div>
      )}
    </div>
  );
}
