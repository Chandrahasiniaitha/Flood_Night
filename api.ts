import type {
  DashboardSnapshot,
  FloodReport,
  FloodSeverity,
  ReportChannel,
} from '../types';

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchDashboard(): Promise<DashboardSnapshot> {
  const res = await fetch('/api/dashboard');
  return handleJson<DashboardSnapshot>(res);
}

export async function submitManualReport(payload: {
  channel: ReportChannel;
  message: string;
  neighbourhood?: string | null;
  locationDetail?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  affectedPeople?: number | null;
  severity?: FloodSeverity;
}): Promise<{ createdReport: FloodReport; snapshot: DashboardSnapshot }> {
  const res = await fetch('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<{ createdReport: FloodReport; snapshot: DashboardSnapshot }>(res);
}

export async function simulateIncomingReport(): Promise<{
  createdReport: FloodReport;
  snapshot: DashboardSnapshot;
}> {
  const res = await fetch('/api/reports/simulate', { method: 'POST' });
  return handleJson<{ createdReport: FloodReport; snapshot: DashboardSnapshot }>(res);
}

export async function verifyReportLocation(
  reportId: string,
  payload: {
    neighbourhood: string;
    latitude?: number;
    longitude?: number;
    useNeighbourhoodPin?: boolean;
    severity?: FloodSeverity;
    affectedPeople?: number;
  }
): Promise<DashboardSnapshot> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<DashboardSnapshot>(res);
}

export async function reviewDuplicateReport(
  reportId: string,
  action: 'confirm' | 'separate'
): Promise<DashboardSnapshot> {
  const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/duplicate-review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  return handleJson<DashboardSnapshot>(res);
}

export async function resolveContradiction(
  contradictionId: string,
  payload: { resolutionNote: string; winningReportId?: string }
): Promise<DashboardSnapshot> {
  const res = await fetch(`/api/contradictions/${encodeURIComponent(contradictionId)}/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<DashboardSnapshot>(res);
}

export async function generateNeighbourhoodAiBrief(
  neighbourhood: string
): Promise<{
  neighbourhood: string;
  summary: string;
  analyzedByGemini: boolean;
  error?: string;
  snapshot: DashboardSnapshot;
}> {
  const res = await fetch(`/api/neighbourhoods/${encodeURIComponent(neighbourhood)}/ai-brief`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function refreshOfficerSituationBrief(): Promise<{
  snapshot: DashboardSnapshot;
  error?: string;
}> {
  const res = await fetch('/api/situation-brief', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    snapshot?: DashboardSnapshot;
    error?: string;
  };
  if (!res.ok) {
    if (data.snapshot) {
      return {
        snapshot: data.snapshot,
        error: data.error || `Gemini brief failed with status ${res.status}`,
      };
    }
    throw new Error(data.error || `Gemini brief failed with status ${res.status}`);
  }
  if (!data.snapshot) {
    throw new Error('Invalid response from situation brief endpoint');
  }
  return { snapshot: data.snapshot };
}

export async function submitOfficerDecision(
  recommendationId: string,
  payload: {
    decision: 'Approved' | 'Rejected';
    officerNote: string;
    officerName?: string;
  }
): Promise<DashboardSnapshot> {
  const res = await fetch(`/api/recommendations/${encodeURIComponent(recommendationId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<DashboardSnapshot>(res);
}

export async function resetDemoScenario(): Promise<DashboardSnapshot> {
  const res = await fetch('/api/scenario/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorized: true, confirmToken: 'RESET_SCENARIO' }),
  });
  return handleJson<DashboardSnapshot>(res);
}
