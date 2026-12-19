import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  SIMULATED_INCOMING_STREAM,
  VerificationError,
  applyReportVerification,
  buildDashboardSnapshot,
  createInitialScenarioState,
  loadState,
  recomputePipeline,
  saveState,
} from './server/data/store.ts';
import { applyOfficerDecision } from './server/services/approvalManager.ts';
import {
  analyzeIncomingReportWithGemini,
  generateOfficerSituationBriefWithGemini,
  summarizeNeighbourhoodWithGemini,
} from './server/services/geminiService.ts';
import type { FloodReport, FloodSeverity, ReportChannel } from './server/types.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  let state = loadState();

  const buildBriefRequestParams = () => {
    const snap = buildDashboardSnapshot(state);
    return {
      neighbourhoods: snap.neighbourhoods,
      unlocatedReports: snap.reports.filter(
        (r) => r.isMissingLocation || r.isMissingCoordinates
      ),
      totalReports: snap.summary.totalReports,
      uniqueIncidents: snap.summary.uniqueIncidents,
      duplicateReports: snap.summary.duplicateReports,
      totalAffectedPeople: snap.summary.totalAffectedPeople,
      confirmedAffectedPeople: snap.summary.confirmedAffectedPeople,
      mappedEstimatedPeople: snap.summary.mappedEstimatedPeople,
      unmappedEstimatedPeople: snap.summary.unmappedEstimatedPeople,
      missingLocationCount: snap.summary.unmappedReports,
      contradictionCount: snap.summary.activeContradictions,
      contradictions: snap.contradictions,
      availableBoats: snap.resources.availableBoats,
      totalBoats: snap.resources.totalBoats,
      availableTeams: snap.resources.availableTeams,
      totalTeams: snap.resources.totalTeams,
      criticalNeighbourhoods: snap.summary.criticalNeighbourhoods,
      pendingDecisions: snap.summary.pendingDecisions,
      approvedDecisions: snap.summary.approvedDecisions,
      rejectedDecisions: snap.summary.rejectedDecisions,
      latestDecision: snap.decisionHistory[0] ?? null,
      validReportIds: snap.reports.map((r) => r.id),
    };
  };

  const getNextReportId = () => {
    const maxNum = state.rawReports.reduce((max, r) => {
      const m = /^REP-(\d+)$/.exec(r.id);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    return `REP-${String(maxNum + 1).padStart(3, '0')}`;
  };

  // Persist changes first, then best-effort refresh Gemini brief without risking data loss
  const saveAndRefreshBrief = async () => {
    saveState(state);
    try {
      state.situationBrief = await generateOfficerSituationBriefWithGemini(buildBriefRequestParams());
      saveState(state);
    } catch (err) {
      console.error('Situation brief refresh failed after durable state save:', err);
    }
  };

  // Generate initial situation brief if missing or if previous cached brief was not from live Gemini
  const ensureBrief = async () => {
    if (!state.situationBrief || state.situationBrief.source !== 'gemini') {
      state.situationBrief = await generateOfficerSituationBriefWithGemini(buildBriefRequestParams());
      saveState(state);
    }
  };

  // 1. Get complete dashboard state
  app.get('/api/dashboard', async (_req, res) => {
    await ensureBrief();
    res.json(buildDashboardSnapshot(state));
  });

  // 2. Submit a new manual flood report + Gemini AI structured extraction
  app.post('/api/reports', async (req, res) => {
    try {
      const body = req.body as {
        channel?: ReportChannel;
        message?: string;
        neighbourhood?: string | null;
        locationDetail?: string | null;
        latitude?: number | string | null;
        longitude?: number | string | null;
        affectedPeople?: number | string | null;
        severity?: FloodSeverity;
        timestamp?: string;
      };

      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Report message is required.' });
        return;
      }

      const channel: ReportChannel =
        body.channel && ['WhatsApp', 'Phone Call', 'Volunteer', 'Emergency Control Room'].includes(body.channel)
          ? body.channel
          : 'WhatsApp';

      const parsedLat =
        body.latitude !== undefined && body.latitude !== null && body.latitude !== ''
          ? Number(body.latitude)
          : null;
      const parsedLng =
        body.longitude !== undefined && body.longitude !== null && body.longitude !== ''
          ? Number(body.longitude)
          : null;
      const hasCoords =
        parsedLat !== null && parsedLng !== null && Number.isFinite(parsedLat) && Number.isFinite(parsedLng);

      const providedPeople =
        body.affectedPeople !== undefined && body.affectedPeople !== null && body.affectedPeople !== ''
          ? Math.max(0, Math.round(Number(body.affectedPeople)))
          : null;

      const providedNeighbourhood =
        typeof body.neighbourhood === 'string' && body.neighbourhood.trim() !== ''
          ? body.neighbourhood.trim()
          : null;

      const providedSeverity: FloodSeverity =
        body.severity && ['High', 'Medium', 'Low', 'Unknown'].includes(body.severity)
          ? body.severity
          : 'Unknown';

      // Call Gemini AI service (never invents missing coordinates or facts)
      const geminiResult = await analyzeIncomingReportWithGemini({
        message,
        channel,
        providedNeighbourhood,
        providedPeople: providedPeople !== null && Number.isFinite(providedPeople) ? providedPeople : null,
        providedSeverity,
        hasCoordinates: hasCoords,
      });

      const resolvedNeighbourhood = providedNeighbourhood ?? geminiResult.matchedNeighbourhood;
      const resolvedPeople =
        providedPeople !== null && Number.isFinite(providedPeople)
          ? providedPeople
          : geminiResult.peopleAffected;
      const resolvedSeverity: FloodSeverity =
        providedSeverity !== 'Unknown' ? providedSeverity : geminiResult.severity;

      const newId = getNextReportId();
      const newReport: FloodReport = {
        id: newId,
        channel,
        message,
        timestamp: body.timestamp || new Date().toISOString(),
        neighbourhood: resolvedNeighbourhood,
        locationDetail:
          typeof body.locationDetail === 'string' && body.locationDetail.trim()
            ? body.locationDetail.trim()
            : geminiResult.extractedLocation,
        latitude: hasCoords ? parsedLat : null,
        longitude: hasCoords ? parsedLng : null,
        affectedPeople: resolvedPeople,
        originalAffectedPeople: resolvedPeople,
        affectedPeopleHistory: [],
        severity: resolvedSeverity,
        verificationStatus:
          !resolvedNeighbourhood || !hasCoords ? 'Needs Location' : 'Pending Verification',
        isSimulated: true,
        ageMinutes: 0,
        isLate: false,
        isMissingLocation: !resolvedNeighbourhood,
        isMissingCoordinates: !hasCoords,
        missingFields: [],
        incidentId: '',
        duplicateOfId: null,
        duplicateMatchReason: null,
        duplicateReviewStatus: 'Unique',
        reliabilityScore: 0,
        reliabilityCategory: 'Low Reliability',
        reliabilityReasons: [],
        reliabilityBreakdown: [],
        geminiAnalysis: geminiResult,
      };

      state.rawReports.push(newReport);
      state = recomputePipeline(state, { advanceClock: true });
      // Save report durably before refreshing Gemini brief so it cannot be lost if AI times out
      await saveAndRefreshBrief();

      res.status(201).json({
        createdReport: state.rawReports.find((r) => r.id === newReport.id) ?? newReport,
        snapshot: buildDashboardSnapshot(state),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process flood report',
      });
    }
  });

  // 3. Simulate a dynamic incoming midnight report
  app.post('/api/reports/simulate', async (_req, res) => {
    try {
      const sample =
        SIMULATED_INCOMING_STREAM[state.simulationCursor % SIMULATED_INCOMING_STREAM.length];
      state.simulationCursor += 1;

      const hasCoords = sample.latitude !== null && sample.longitude !== null;
      const geminiResult = await analyzeIncomingReportWithGemini({
        message: sample.message,
        channel: sample.channel,
        providedNeighbourhood: sample.neighbourhood,
        providedPeople: sample.affectedPeople,
        providedSeverity: sample.severity,
        hasCoordinates: hasCoords,
      });

      const newId = getNextReportId();
      const newReport: FloodReport = {
        id: newId,
        channel: sample.channel,
        message: sample.message,
        timestamp: new Date().toISOString(),
        neighbourhood: sample.neighbourhood ?? geminiResult.matchedNeighbourhood,
        locationDetail: sample.locationDetail ?? geminiResult.extractedLocation,
        latitude: sample.latitude,
        longitude: sample.longitude,
        affectedPeople: sample.affectedPeople ?? geminiResult.peopleAffected,
        originalAffectedPeople: sample.affectedPeople ?? geminiResult.peopleAffected,
        affectedPeopleHistory: [],
        severity: sample.severity !== 'Unknown' ? sample.severity : geminiResult.severity,
        verificationStatus:
          !sample.neighbourhood || !hasCoords ? 'Needs Location' : 'Pending Verification',
        isSimulated: true,
        ageMinutes: 0,
        isLate: false,
        isMissingLocation: !sample.neighbourhood,
        isMissingCoordinates: !hasCoords,
        missingFields: [],
        incidentId: '',
        duplicateOfId: null,
        duplicateMatchReason: null,
        duplicateReviewStatus: 'Unique',
        reliabilityScore: 0,
        reliabilityCategory: 'Low Reliability',
        reliabilityReasons: [],
        reliabilityBreakdown: [],
        geminiAnalysis: geminiResult,
      };

      state.rawReports.push(newReport);
      state = recomputePipeline(state, { advanceClock: true });
      await saveAndRefreshBrief();

      res.status(201).json({
        createdReport: state.rawReports.find((r) => r.id === newReport.id) ?? newReport,
        snapshot: buildDashboardSnapshot(state),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to simulate report',
      });
    }
  });

  // 4. Verify or assign officer-confirmed location/coordinates to a report in verification queue
  app.post('/api/reports/:id/verify', async (req, res) => {
    const { id } = req.params;
    const body = req.body as {
      neighbourhood?: string;
      latitude?: number;
      longitude?: number;
      useNeighbourhoodPin?: boolean;
      severity?: FloodSeverity;
      affectedPeople?: number;
      correctionReason?: string;
      markVerified?: boolean;
    };

    try {
      const result = applyReportVerification(state, id, body);
      state = result.state;
      await saveAndRefreshBrief();

      res.json(buildDashboardSnapshot(state));
    } catch (err) {
      if (err instanceof VerificationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to verify report location.',
      });
    }
  });

  // 4b. Officer Duplicate Review: confirm duplicate cluster or keep reports separate
  app.post('/api/reports/:id/duplicate-review', async (req, res) => {
    const { id } = req.params;
    const body = req.body as { action?: 'confirm' | 'separate' };

    if (body.action !== 'confirm' && body.action !== 'separate') {
      res.status(400).json({ error: 'action must be confirm or separate.' });
      return;
    }

    const exists = state.rawReports.some((r) => r.id === id);
    if (!exists) {
      res.status(404).json({ error: 'Report not found' });
      return;
    }

    state.manualDuplicateOverrides = {
      ...(state.manualDuplicateOverrides ?? {}),
      [id]: body.action,
    };
    state = recomputePipeline(state);
    await saveAndRefreshBrief();

    res.json(buildDashboardSnapshot(state));
  });

  // 5. Resolve a contradiction after officer review
  app.post('/api/contradictions/:id/resolve', async (req, res) => {
    const { id } = req.params;
    const body = req.body as { resolutionNote?: string; winningReportId?: string };

    const idx = state.contradictions.findIndex((c) => c.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Contradiction record not found' });
      return;
    }

    const item = state.contradictions[idx];
    item.resolved = true;
    item.resolutionNote =
      body.resolutionNote?.trim() || 'Reviewed and resolved by duty command officer.';

    if (body.winningReportId) {
      const winIdx = state.rawReports.findIndex((r) => r.id === body.winningReportId);
      if (winIdx !== -1) {
        state.rawReports[winIdx] = {
          ...state.rawReports[winIdx],
          verificationStatus: 'Verified',
        };
      }
    }

    state = recomputePipeline(state);
    await saveAndRefreshBrief();
    res.json(buildDashboardSnapshot(state));
  });

  // 6. Gemini AI summary for a specific neighbourhood
  app.post('/api/neighbourhoods/:name/ai-brief', async (req, res) => {
    const areaName = decodeURIComponent(req.params.name);
    const areaReports = state.rawReports.filter(
      (r) => r.neighbourhood?.toLowerCase() === areaName.toLowerCase()
    );
    if (areaReports.length === 0) {
      res.status(404).json({ error: `No reports found for ${areaName}` });
      return;
    }

    const result = await summarizeNeighbourhoodWithGemini(areaName, areaReports);
    state.aiBriefsByArea[areaName] = result.summary;
    saveState(state);

    res.json({
      neighbourhood: areaName,
      ...result,
      snapshot: buildDashboardSnapshot(state),
    });
  });

  // 7. Gemini AI overall officer situation brief
  app.post('/api/situation-brief', async (_req, res) => {
    const brief = await generateOfficerSituationBriefWithGemini(buildBriefRequestParams());
    state.situationBrief = brief;
    saveState(state);
    const snapshot = buildDashboardSnapshot(state);
    if (brief.source === 'error') {
      res.status(502).json({
        error: brief.errorMessage || 'Gemini API situation brief request failed.',
        snapshot,
      });
      return;
    }
    res.json({ snapshot });
  });

  // 8. Officer Approval or Rejection of a suggested resource allocation
  app.post('/api/recommendations/:id/decision', async (req, res) => {
    const { id } = req.params;
    const body = req.body as {
      decision?: 'Approved' | 'Rejected';
      officerNote?: string;
      officerName?: string;
    };

    if (body.decision !== 'Approved' && body.decision !== 'Rejected') {
      res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
      return;
    }

    const outcome = applyOfficerDecision({
      recommendationId: id,
      decision: body.decision,
      officerNote: body.officerNote ?? '',
      officerName: body.officerName ?? 'Duty Command Officer',
      recommendations: state.recommendations,
      resources: state.resources,
      history: state.decisionHistory,
    });

    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }

    state.recommendations = outcome.recommendations;
    state.resources = outcome.resources;
    state.decisionHistory = outcome.history;
    state = recomputePipeline(state);
    await saveAndRefreshBrief();

    res.json(buildDashboardSnapshot(state));
  });

  // 9. Explicit authorized removal of a single report
  app.delete('/api/reports/:id', async (req, res) => {
    const { id } = req.params;
    const body = (req.body ?? {}) as { authorized?: boolean; reason?: string };
    if (body.authorized !== true || !body.reason?.trim()) {
      res.status(403).json({
        error: 'Explicit authorization and reason are required to remove a stored report.',
      });
      return;
    }

    const exists = state.rawReports.some((r) => r.id === id);
    if (!exists) {
      res.status(404).json({ error: `Report ${id} not found.` });
      return;
    }

    state.rawReports = state.rawReports.filter((r) => r.id !== id);
    state = recomputePipeline(state);
    await saveAndRefreshBrief();
    res.json(buildDashboardSnapshot(state));
  });

  // 10. Reset synthetic scenario (requires explicit authorized confirmation token)
  app.post('/api/scenario/reset', async (req, res) => {
    const body = (req.body ?? {}) as { authorized?: boolean; confirmToken?: string };
    if (body.authorized !== true || body.confirmToken !== 'RESET_SCENARIO') {
      res.status(403).json({
        error:
          'Scenario reset blocked: explicit officer confirmation ({ authorized: true, confirmToken: "RESET_SCENARIO" }) is required to clear submitted reports.',
      });
      return;
    }

    state = recomputePipeline(createInitialScenarioState());
    state.situationBrief = null;
    await ensureBrief();
    saveState(state);
    res.json(buildDashboardSnapshot(state));
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Flood Night Command Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
