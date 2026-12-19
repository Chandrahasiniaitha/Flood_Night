import assert from 'node:assert/strict';
import {
  VerificationError,
  applyReportVerification,
  buildDashboardSnapshot,
  createInitialScenarioState,
  recomputePipeline,
} from '../data/store.ts';
import { applyOfficerDecision } from '../services/approvalManager.ts';
import { validateDashboardConsistency } from '../services/dataValidator.ts';
import { buildDeterministicExtractionFallback } from '../services/geminiService.ts';
import { SYNTHETIC_NEIGHBOURHOOD_CENTERS } from '../services/priorityAndAllocation.ts';

function runTests() {
  console.log('Running Flood Night Decision-Support Pipeline Tests...');

  // 1. Initial scenario & Dashboard consistency invariants
  let state = recomputePipeline(createInitialScenarioState());
  let snap = buildDashboardSnapshot(state);

  assert.equal(snap.summary.totalReports, snap.reports.length, 'Total reports must match reports array');
  assert.equal(
    snap.summary.uniqueIncidents + snap.summary.duplicateReports,
    snap.summary.totalReports,
    'Unique incidents + duplicates must equal total reports'
  );
  assert.equal(
    snap.summary.reportsRequiringVerification,
    snap.reports.filter((r) => r.verificationStatus !== 'Verified').length,
    'Verification count must match actual non-verified report statuses'
  );

  // 2. Test unmapped quarantine (REP-002 held separate until verified) vs verified duplicate clustering (REP-006 & REP-007)
  const malakpetCluster = snap.incidents.find(
    (inc) => inc.neighbourhood === 'Malakpet' && inc.reportIds.includes('REP-006') && inc.reportIds.includes('REP-007')
  );
  assert.ok(malakpetCluster, 'Mapped REP-006 and REP-007 should cluster as duplicates in Malakpet');
  assert.equal(
    malakpetCluster.estimatedPeopleAffected,
    18,
    'Duplicate cluster must take max (18), not sum (18+18=36)'
  );
  const rep007 = snap.reports.find((r) => r.id === 'REP-007');
  assert.ok(rep007?.duplicateMatchReason, 'Duplicate report must explain why it matched');

  // Unmapped REP-002 MUST remain quarantined out of mapped IncidentClusters & mappedReportIds,
  // while STILL counted as an unmapped unique incident in Uppal's priority & allocation with off-map disclosure.
  const uppalArea = snap.neighbourhoods.find((n) => n.neighbourhood === 'Uppal');
  const uppalRec = snap.recommendations.find((r) => r.neighbourhood === 'Uppal');
  assert.ok(uppalArea && !uppalArea.mappedReportIds?.includes('REP-002'), 'Unmapped REP-002 must NOT appear in mappedReportIds before verification');
  assert.ok(uppalArea && uppalArea.unmappedReportIds?.includes('REP-002'), 'Unmapped REP-002 must be tracked in unmappedReportIds');
  assert.ok(uppalArea && uppalArea.supportingReportIds.includes('REP-002'), 'Uppal priority must include all unique incidents including unmapped REP-002');
  assert.ok(uppalRec && uppalRec.unmappedReportIds?.includes('REP-002'), 'REC-UPPAL must flag REP-002 as off-map unmapped');
  assert.equal(uppalArea.mappedEstimatedPeople, 52);
  assert.equal(uppalArea.unmappedEstimatedPeople, 20);
  assert.equal(uppalArea.totalAffectedPeople, 72);
  assert.equal(uppalRec.peopleAffected, 72);
  assert.equal(uppalArea.uniqueIncidentCount, 3);
  assert.equal(uppalRec.uniqueIncidentCount, 3);
  assert.ok(
    snap.incidents
      .filter((inc) => inc.isMapped)
      .every((inc) => !inc.reportIds.includes('REP-002')),
    'Unmapped REP-002 must NEVER leak into a mapped IncidentCluster before verification'
  );
  assert.equal(snap.validation.isValid, true, 'Baseline dashboard snapshot must pass all data consistency checks');

  // Verify REP-002 location + coordinates -> only AFTER verification does it associate with Uppal & deduplicate with REP-001
  const rep2Idx = state.rawReports.findIndex((r) => r.id === 'REP-002');
  state.rawReports[rep2Idx] = {
    ...state.rawReports[rep2Idx],
    latitude: 17.4059,
    longitude: 78.5592,
    verificationStatus: 'Verified',
  };
  state = recomputePipeline(state);
  snap = buildDashboardSnapshot(state);
  const verifiedUppalCluster = snap.incidents.find(
    (inc) => inc.neighbourhood === 'Uppal' && inc.reportIds.includes('REP-001') && inc.reportIds.includes('REP-002')
  );
  assert.ok(verifiedUppalCluster, 'After location verification, REP-002 associates cleanly with REP-001 Uppal cluster');
  assert.equal(verifiedUppalCluster.estimatedPeopleAffected, 24, 'Verified duplicate REP-002 must not double-count 24+20=44');

  // Test officer Duplicate Review: Keep Separate vs Confirm Duplicate
  state.manualDuplicateOverrides['REP-002'] = 'separate';
  state = recomputePipeline(state);
  snap = buildDashboardSnapshot(state);
  assert.equal(
    snap.reports.find((r) => r.id === 'REP-002')?.duplicateOfId,
    null,
    'Keep Separate override must detach REP-002 into its own unique incident'
  );
  assert.equal(
    snap.summary.uniqueIncidents + snap.summary.duplicateReports,
    snap.summary.totalReports,
    'Invariant holds after Keep Separate override'
  );

  // Confirm duplicate back
  state.manualDuplicateOverrides['REP-002'] = 'confirm';
  state = recomputePipeline(state);
  snap = buildDashboardSnapshot(state);
  assert.equal(
    snap.reports.find((r) => r.id === 'REP-002')?.duplicateReviewStatus,
    'Confirmed Duplicate',
    'Confirm Duplicate override must mark status Confirmed Duplicate'
  );

  // 3. Test missing locations & no invented coordinates
  const missingReport = snap.reports.find((r) => r.id === 'REP-012');
  assert.ok(missingReport, 'REP-012 missing location report must exist');
  assert.equal(missingReport.isMissingLocation, true);
  assert.equal(missingReport.isMissingCoordinates, true);
  assert.equal(missingReport.latitude, null, 'Missing report must NEVER receive guessed latitude');
  assert.equal(missingReport.longitude, null, 'Missing report must NEVER receive guessed longitude');
  assert.ok(missingReport.missingFields.length >= 2, 'Missing fields list must be populated');

  const fallbackExtract = buildDeterministicExtractionFallback(
    'Water rising near unknown dark lane, battery low.',
    null,
    null,
    'Unknown',
    false,
    'Test check'
  );
  assert.equal(fallbackExtract.matchedNeighbourhood, null, 'Fallback extractor must not invent neighbourhood');
  assert.equal(fallbackExtract.peopleAffected, null, 'Fallback extractor must not invent people count');

  // 4. Test contradictory reports side-by-side
  const lbContradiction = snap.contradictions.find((c) => c.neighbourhood === 'LB Nagar');
  assert.ok(lbContradiction, 'LB Nagar contradiction between REP-004 and REP-005 must be detected');
  assert.equal(lbContradiction.resolved, false);
  assert.ok(lbContradiction.reportATimestamp && lbContradiction.reportBTimestamp);
  assert.ok(lbContradiction.reason.length > 10);

  // 5. Test late reports & reliability breakdown transparency
  const lateRep = snap.reports.find((r) => r.id === 'REP-008');
  assert.ok(lateRep, 'Late report REP-008 must remain visible');
  assert.equal(lateRep.isLate, true);
  assert.ok(lateRep.ageMinutes >= 50);
  const freshnessFactor = lateRep.reliabilityBreakdown.find((f) => f.factor === 'Information Freshness');
  assert.ok(freshnessFactor && freshnessFactor.points <= 3, 'Late report should get reduced freshness score');
  const sumFactorPoints = lateRep.reliabilityBreakdown.reduce((s, f) => s + f.points, 0);
  assert.equal(
    lateRep.reliabilityScore,
    Math.max(0, Math.min(100, sumFactorPoints)),
    'Reliability score must equal clamped sum of transparent breakdown factors'
  );

  // 6. Test multiple affected neighbourhoods, fair allocation & resource shortages
  assert.ok(snap.neighbourhoods.length >= 5, 'At least 5 affected neighbourhoods must be ranked');
  const pendingRecs = snap.recommendations.filter((r) => r.status === 'Pending approval');
  const areasReceivingBoats = pendingRecs.filter((r) => r.suggestedBoats > 0);
  assert.ok(
    areasReceivingBoats.length >= 2,
    'Limited 3 boats must be distributed across multiple affected neighbourhoods instead of 1 area'
  );
  const totalSuggestedBoats = pendingRecs.reduce((s, r) => s + r.suggestedBoats, 0);
  const totalSuggestedTeams = pendingRecs.reduce((s, r) => s + r.suggestedTeams, 0);
  assert.ok(totalSuggestedBoats <= state.resources.availableBoats, 'Suggested boats cannot exceed pool');
  assert.ok(totalSuggestedTeams <= state.resources.availableTeams, 'Suggested teams cannot exceed pool');

  const totalShortageTeams = pendingRecs.reduce((s, r) => s + r.shortageTeams, 0);
  assert.ok(totalShortageTeams > 0, 'With 2 rescue teams and 5+ areas, team shortage must be reported');

  // 7. Test Officer Approval, Rejection, and Double-Allocation Prevention
  const firstRec = pendingRecs[0];
  const approveRes = applyOfficerDecision({
    recommendationId: firstRec.id,
    decision: 'Approved',
    officerNote: 'Approved first unit',
    officerName: 'Officer Hasini',
    recommendations: state.recommendations,
    resources: state.resources,
    history: state.decisionHistory,
  });
  assert.equal(approveRes.ok, true);
  assert.equal(
    approveRes.resources.availableBoats,
    3 - firstRec.suggestedBoats,
    'Available boats must decrement immediately after officer approval'
  );
  assert.equal(
    approveRes.resources.availableTeams,
    2 - firstRec.suggestedTeams,
    'Available teams must decrement immediately after officer approval'
  );

  // Prevent double approval of the same recommendation
  const doubleApprove = applyOfficerDecision({
    recommendationId: firstRec.id,
    decision: 'Approved',
    officerNote: 'Duplicate click',
    officerName: 'Officer Hasini',
    recommendations: approveRes.recommendations,
    resources: approveRes.resources,
    history: approveRes.history,
  });
  assert.equal(doubleApprove.ok, false, 'Double allocation of same recommendation must be rejected');

  // Test rejection leaves resource pool untouched
  const secondRec = approveRes.recommendations.find((r) => r.status === 'Pending approval')!;
  const rejectRes = applyOfficerDecision({
    recommendationId: secondRec.id,
    decision: 'Rejected',
    officerNote: 'Hold pending verification',
    officerName: 'Officer Hasini',
    recommendations: approveRes.recommendations,
    resources: approveRes.resources,
    history: approveRes.history,
  });
  assert.equal(rejectRes.ok, true);
  assert.equal(rejectRes.resources.availableBoats, approveRes.resources.availableBoats);
  assert.equal(rejectRes.resources.availableTeams, approveRes.resources.availableTeams);
  assert.equal(rejectRes.history.length, 2);

  // 8. Test Ramanthapur new report, unmapped exclusion, and duplicate non-double-counting
  let ramState = recomputePipeline(createInitialScenarioState());
  const baseSnap = buildDashboardSnapshot(ramState);
  const baseUnmapped = baseSnap.summary.unmappedReports;
  const basePeople = baseSnap.summary.totalAffectedPeople;

  const ramExtract = buildDeterministicExtractionFallback(
    'Location: Ramanthapur main road. Approximately 35 people affected. Two elderly people require immediate assistance. Heavy waterlogging. Rising water levels.',
    null,
    null,
    'Unknown',
    false,
    'Deterministic test check'
  );
  assert.equal(ramExtract.matchedNeighbourhood, 'Ramanthapur', 'Must detect Ramanthapur accurately');
  assert.equal(ramExtract.peopleAffected, 35, 'Must extract 35 people affected');
  assert.equal(ramExtract.severity, 'High', 'Heavy waterlogging / elderly emergency must classify as High');

  ramState.rawReports.push({
    id: 'REP-014',
    channel: 'WhatsApp',
    message:
      'Location: Ramanthapur main road. Approximately 35 people affected. Two elderly people require immediate assistance. Heavy waterlogging. Rising water levels.',
    timestamp: new Date().toISOString(),
    neighbourhood: ramExtract.matchedNeighbourhood,
    locationDetail: ramExtract.extractedLocation,
    latitude: null,
    longitude: null,
    affectedPeople: ramExtract.peopleAffected,
    severity: ramExtract.severity,
    verificationStatus: 'Needs Location',
    isSimulated: true,
    ageMinutes: 0,
    isLate: false,
    isMissingLocation: false,
    isMissingCoordinates: true,
    missingFields: ['Coordinates'],
    incidentId: '',
    duplicateOfId: null,
    duplicateMatchReason: null,
    duplicateReviewStatus: 'Unique',
    reliabilityScore: 0,
    reliabilityCategory: 'Low Reliability',
    reliabilityReasons: [],
    reliabilityBreakdown: [],
    geminiAnalysis: ramExtract,
  });

  ramState = recomputePipeline(ramState);
  const afterRamSnap = buildDashboardSnapshot(ramState);

  assert.equal(afterRamSnap.summary.totalReports, baseSnap.summary.totalReports + 1);
  assert.equal(afterRamSnap.summary.uniqueIncidents, baseSnap.summary.uniqueIncidents + 1);
  assert.equal(afterRamSnap.summary.totalAffectedPeople, basePeople + 35);
  assert.equal(afterRamSnap.summary.unmappedReports, baseUnmapped + 1);

  const ramPriority = afterRamSnap.neighbourhoods.find((n) => n.neighbourhood === 'Ramanthapur');
  assert.ok(ramPriority, 'Ramanthapur must appear in ranked neighbourhoods');
  assert.equal(ramPriority.totalAffectedPeople, 35);
  assert.equal(ramPriority.hasCoordinates, false, 'Unverified Ramanthapur must NOT have guessed coordinates');
  assert.equal(ramPriority.latitude, null);
  assert.equal(ramPriority.longitude, null);
  assert.ok(ramPriority.supportingReportIds.includes('REP-014'));

  // Now submit a duplicate Ramanthapur report with 35 people and confirm no double-counting
  ramState.rawReports.push({
    id: 'REP-015',
    channel: 'Phone Call',
    message: 'Caller confirms Ramanthapur main road flooding, around 35 people trapped.',
    timestamp: new Date().toISOString(),
    neighbourhood: 'Ramanthapur',
    locationDetail: 'Ramanthapur main road',
    latitude: null,
    longitude: null,
    affectedPeople: 35,
    severity: 'High',
    verificationStatus: 'Needs Location',
    isSimulated: true,
    ageMinutes: 1,
    isLate: false,
    isMissingLocation: false,
    isMissingCoordinates: true,
    missingFields: ['Coordinates'],
    incidentId: '',
    duplicateOfId: null,
    duplicateMatchReason: null,
    duplicateReviewStatus: 'Unique',
    reliabilityScore: 0,
    reliabilityCategory: 'Low Reliability',
    reliabilityReasons: [],
    reliabilityBreakdown: [],
  });

  ramState = recomputePipeline(ramState);
  const afterDupSnap = buildDashboardSnapshot(ramState);
  assert.equal(afterDupSnap.summary.totalReports, baseSnap.summary.totalReports + 2);
  assert.equal(afterDupSnap.summary.uniqueIncidents, baseSnap.summary.uniqueIncidents + 1);
  assert.equal(afterDupSnap.summary.duplicateReports, baseSnap.summary.duplicateReports + 1);
  assert.equal(
    afterDupSnap.summary.totalAffectedPeople,
    basePeople + 35,
    'Duplicate Ramanthapur report must NOT double-count 35 people into 70'
  );
  assert.equal(afterDupSnap.validation.isValid, true);
  assert.ok(afterDupSnap.summary.confirmedAffectedPeople <= afterDupSnap.summary.totalAffectedPeople);

  // 9. Test Data Consistency Validator flags invalid counts, duplicate inflation & unmapped leakage
  const corruptedIncidents = afterDupSnap.incidents.map((inc) =>
    inc.neighbourhood === 'Malakpet'
      ? { ...inc, estimatedPeopleAffected: 36 } // Double counted!
      : inc.isMapped
        ? { ...inc, reportIds: [...inc.reportIds, 'REP-002'] } // Unmapped leaked into mapped incident!
        : inc
  );
  const badValidation = validateDashboardConsistency({
    summary: {
      ...afterDupSnap.summary,
      totalReports: 999, // Invalid report count!
    },
    reports: afterDupSnap.reports,
    incidents: corruptedIncidents,
    neighbourhoods: afterDupSnap.neighbourhoods,
    recommendations: afterDupSnap.recommendations,
    resources: afterDupSnap.resources,
  });
  assert.equal(badValidation.isValid, false, 'Validator must catch injected inconsistencies');
  assert.ok(
    badValidation.issues.some((i) => i.code === 'INVALID_REPORT_COUNT'),
    'Must flag INVALID_REPORT_COUNT'
  );
  assert.ok(
    badValidation.issues.some((i) => i.code === 'DUPLICATE_PEOPLE_INFLATION'),
    'Must flag DUPLICATE_PEOPLE_INFLATION'
  );
  assert.ok(
    badValidation.issues.some((i) => i.code === 'UNMAPPED_IN_MAPPED_INCIDENT'),
    'Must flag UNMAPPED_IN_MAPPED_INCIDENT'
  );

  // 10. Test Unverified Watchlist 3-way categorization & area-vs-overall reconciliation
  const rec = afterRamSnap.validation.reconciliation;
  assert.equal(
    rec.mappedAreaEstimatedPeople + rec.unmappedWatchlistEstimatedPeople,
    rec.totalEstimatedPeople,
    'Mapped + Unmapped must equal Total Estimated Affected People'
  );
  assert.ok(rec.explanationNotes.length >= 3, 'Reconciliation must explain differences between area totals and overall totals');

  const wlRep14 = afterRamSnap.unverifiedWatchlist.find((w) => w.reportId === 'REP-014');
  const wlRep2 = afterRamSnap.unverifiedWatchlist.find((w) => w.reportId === 'REP-002');
  const wlRep12 = afterRamSnap.unverifiedWatchlist.find((w) => w.reportId === 'REP-012');
  const wlRep1 = afterRamSnap.unverifiedWatchlist.find((w) => w.reportId === 'REP-001');
  assert.equal(wlRep14?.locationCategory, 'Known neighbourhood, missing coordinates');
  assert.equal(wlRep2?.locationCategory, 'Known neighbourhood, missing coordinates');
  assert.equal(wlRep12?.locationCategory, 'Completely missing location');
  assert.equal(wlRep1?.locationCategory, 'Location awaiting officer verification');

  // 11. Test REP-015 Boduppal synthetic neighbourhood center verification + duplicate location inheritance + headcount audit
  let bodState = recomputePipeline(createInitialScenarioState());
  const nowIso = new Date().toISOString();
  bodState.rawReports.push(
    {
      id: 'REP-015',
      channel: 'WhatsApp',
      message: 'Severe flooding near Boduppal main road junction, 24 residents trapped on ground floors.',
      timestamp: nowIso,
      neighbourhood: 'Boduppal',
      locationDetail: 'Boduppal main road junction',
      latitude: null,
      longitude: null,
      affectedPeople: 24,
      originalAffectedPeople: 24,
      affectedPeopleHistory: [],
      severity: 'High',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 1,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: true,
      missingFields: ['Exact GPS coordinates'],
      coordinateSource: null,
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Low Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    {
      id: 'REP-016',
      channel: 'Phone Call',
      message: 'Caller reports flooding at Boduppal main road junction, around 24 residents trapped.',
      timestamp: new Date(Date.now() + 1000).toISOString(),
      neighbourhood: 'Boduppal',
      locationDetail: 'Boduppal main road',
      latitude: null,
      longitude: null,
      affectedPeople: 24,
      originalAffectedPeople: 24,
      affectedPeopleHistory: [],
      severity: 'High',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 0,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: true,
      missingFields: ['Exact GPS coordinates'],
      coordinateSource: null,
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Low Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    }
  );
  bodState = recomputePipeline(bodState);
  const preBodSnap = buildDashboardSnapshot(bodState);
  const preBodArea = preBodSnap.neighbourhoods.find((n) => n.neighbourhood === 'Boduppal');
  assert.ok(preBodArea, 'Boduppal should exist in neighbourhoods before verification');
  assert.equal(preBodArea.hasCoordinates, false);
  assert.equal(preBodArea.totalAffectedPeople, 24, 'Duplicate Boduppal reports must not double-count');
  assert.ok(preBodSnap.neighbourhoodCenters.Boduppal, 'Boduppal must be in dashboard neighbourhoodCenters');

  // Verify REP-015 using synthetic Boduppal center pin (blank GPS, no affectedPeople change)
  const verifyResult = applyReportVerification(bodState, 'REP-015', {
    neighbourhood: 'Boduppal',
    useNeighbourhoodPin: true,
  });
  bodState = verifyResult.state;
  const postBodSnap = buildDashboardSnapshot(bodState);

  const rep15 = postBodSnap.reports.find((r) => r.id === 'REP-015');
  const rep16 = postBodSnap.reports.find((r) => r.id === 'REP-016');
  const rep2 = postBodSnap.reports.find((r) => r.id === 'REP-002');
  const expectedBodCoords = SYNTHETIC_NEIGHBOURHOOD_CENTERS.Boduppal;

  assert.equal(verifyResult.usedSyntheticCenter, true);
  assert.deepEqual(verifyResult.propagatedIds, ['REP-016']);
  assert.equal(rep15?.verificationStatus, 'Verified');
  assert.equal(rep15?.isMissingCoordinates, false);
  assert.equal(rep15?.coordinateSource, 'synthetic_center');
  assert.equal(rep15?.latitude, expectedBodCoords.lat);
  assert.equal(rep15?.longitude, expectedBodCoords.lng);
  assert.equal(rep15?.affectedPeople, 24, 'Verification must NEVER silently alter extracted affectedPeople');
  assert.equal(rep15?.originalAffectedPeople, 24);
  assert.equal(rep15?.affectedPeopleHistory?.length, 0);
  assert.ok(
    rep15?.reliabilityBreakdown
      .find((f) => f.factor === 'Location Completeness')
      ?.detail.includes('synthetic neighbourhood-center'),
    'Location reliability breakdown must honestly identify synthetic center pin'
  );

  // Duplicate report inherits verified incident coordinates without double-counting and stays linked to REP-015
  assert.equal(rep16?.isMissingCoordinates, false);
  assert.equal(rep16?.coordinateSource, 'synthetic_center');
  assert.equal(rep16?.latitude, expectedBodCoords.lat);
  assert.equal(rep16?.longitude, expectedBodCoords.lng);
  assert.equal(rep16?.duplicateOfId, 'REP-015', 'REP-016 must stay linked as duplicate of REP-015');
  assert.equal(rep16?.incidentId, rep15?.incidentId, 'Duplicate must remain in same verified incident cluster');

  // Unrelated unmapped reports remain untouched
  assert.equal(rep2?.isMissingCoordinates, true, 'Unrelated REP-002 in Uppal must stay unmapped');

  const postBodArea = postBodSnap.neighbourhoods.find((n) => n.neighbourhood === 'Boduppal');
  assert.equal(postBodArea?.locationStatus, 'Mapped');
  assert.equal(postBodArea?.hasCoordinates, true);
  assert.equal(postBodArea?.usesSyntheticCenterPin, true);
  assert.equal(postBodArea?.latitude, expectedBodCoords.lat);
  assert.equal(postBodArea?.longitude, expectedBodCoords.lng);
  assert.deepEqual(postBodArea?.incidentIds, [rep15?.incidentId], 'One Boduppal marker must map to single incident ID');
  assert.equal(postBodArea?.totalAffectedPeople, 24, 'People count must NOT double after verification');
  assert.equal(postBodArea?.confirmedAffectedPeople, 24);
  assert.equal(
    postBodSnap.summary.unmappedReports,
    preBodSnap.summary.unmappedReports - 2,
    'Both REP-015 and duplicate REP-016 must leave unmapped list after verification'
  );
  assert.equal(postBodSnap.validation.isValid, true);

  // Explicit officer edit preserves originalAffectedPeople (24) and records audit history
  const editRes = applyReportVerification(bodState, 'REP-015', {
    affectedPeople: 22,
    correctionReason: 'Field team recount confirmed 22 residents',
  });
  const editedRep15 = editRes.report;
  assert.equal(editedRep15.affectedPeople, 22);
  assert.equal(editedRep15.originalAffectedPeople, 24);
  assert.equal(editedRep15.affectedPeopleHistory?.length, 1);
  assert.equal(editedRep15.affectedPeopleHistory?.[0].previousValue, 24);
  assert.equal(editedRep15.affectedPeopleHistory?.[0].newValue, 22);
  assert.equal(
    editedRep15.affectedPeopleHistory?.[0].reason,
    'Field team recount confirmed 22 residents'
  );

  // Reject arbitrary coordinates for unknown neighbourhood when pin requested with blank GPS
  assert.throws(
    () =>
      applyReportVerification(bodState, 'REP-012', {
        neighbourhood: 'Unknown Hamlet',
        useNeighbourhoodPin: true,
      }),
    (err: unknown) => err instanceof VerificationError && err.status === 400
  );

  // 12. Resource Allocation Pool, Shortage Math, Rejection Non-Duplication & Negative-Availability Guards
  let allocState = recomputePipeline(createInitialScenarioState());
  let allocSnap = buildDashboardSnapshot(allocState);

  assert.equal(allocSnap.resources.totalBoats, 3, 'Total boat fleet must be 3');
  assert.equal(allocSnap.resources.totalTeams, 2, 'Total rescue team fleet must be 2');
  assert.equal(allocSnap.resources.allocatedBoats, 0, 'No boats may be auto-dispatched before officer approval');
  assert.equal(allocSnap.resources.allocatedTeams, 0, 'No teams may be auto-dispatched before officer approval');
  assert.equal(allocSnap.resources.availableBoats, 3);
  assert.equal(allocSnap.resources.availableTeams, 2);

  const allocPendingRecs = allocSnap.recommendations.filter((r) => r.status === 'Pending approval');
  const pendingBoats = allocPendingRecs.reduce((s, r) => s + r.suggestedBoats, 0);
  const pendingTeams = allocPendingRecs.reduce((s, r) => s + r.suggestedTeams, 0);
  assert.ok(pendingBoats <= allocSnap.resources.availableBoats, 'Pending boats must not exceed available boats');
  assert.ok(pendingTeams <= allocSnap.resources.availableTeams, 'Pending teams must not exceed available teams');
  assert.ok(allocSnap.resources.availableBoats - pendingBoats >= 0, 'Remaining boats cannot be negative');
  assert.ok(allocSnap.resources.availableTeams - pendingTeams >= 0, 'Remaining teams cannot be negative');

  // Verify every recommendation has exact shortage formula & matches its neighbourhood card
  for (const rec of allocPendingRecs) {
    assert.ok(rec.neededBoats !== undefined && rec.neededTeams !== undefined, 'Demand fields must be populated');
    assert.equal(
      rec.shortageBoats,
      Math.max(0, rec.neededBoats! - rec.suggestedBoats),
      `Boat shortage mismatch for ${rec.neighbourhood}`
    );
    assert.equal(
      rec.shortageTeams,
      Math.max(0, rec.neededTeams! - rec.suggestedTeams),
      `Team shortage mismatch for ${rec.neighbourhood}`
    );
    const matchingArea = allocSnap.neighbourhoods.find(
      (n) => n.neighbourhood.toLowerCase() === rec.neighbourhood.toLowerCase()
    );
    assert.ok(matchingArea, `Recommendation ${rec.id} must map to a neighbourhood priority entry`);
    assert.equal(rec.priorityScore, matchingArea.priorityScore, 'Priority score must match underlying card');
    assert.equal(rec.peopleAffected, matchingArea.totalAffectedPeople, 'Estimated people must match underlying card');
    assert.equal(rec.confirmedPeopleAffected, matchingArea.confirmedAffectedPeople, 'Confirmed people must match card');
    assert.deepEqual(rec.incidentIds, matchingArea.incidentIds, 'Incident IDs must match underlying card');
  }
  assert.equal(allocSnap.validation.isValid, true, 'Initial allocation snapshot must pass full validation');

  // Rejecting a recommendation must NOT create a duplicate pending recommendation on recompute
  const rejectTarget = allocPendingRecs[0];
  const allocRejectRes = applyOfficerDecision({
    recommendationId: rejectTarget.id,
    decision: 'Rejected',
    officerNote: 'Holding for aerial confirmation',
    officerName: 'Officer Rao',
    recommendations: allocState.recommendations,
    resources: allocState.resources,
    history: allocState.decisionHistory,
  });
  assert.equal(allocRejectRes.ok, true);
  allocState = recomputePipeline({
    ...allocState,
    recommendations: allocRejectRes.recommendations,
    resources: allocRejectRes.resources,
    decisionHistory: allocRejectRes.history,
  });
  const matchingRejectedAreaRecs = allocState.recommendations.filter(
    (r) => r.neighbourhood.toLowerCase() === rejectTarget.neighbourhood.toLowerCase()
  );
  assert.equal(
    matchingRejectedAreaRecs.length,
    1,
    'Recomputing after rejection must NOT spawn a duplicate pending recommendation for the same area'
  );
  assert.equal(matchingRejectedAreaRecs[0].status, 'Rejected');

  // Approving a recommendation deducts from available, updates allocated, and blocks double-approval
  const approveTarget = allocState.recommendations.find(
    (r) => r.status === 'Pending approval' && (r.suggestedBoats > 0 || r.suggestedTeams > 0)
  );
  assert.ok(approveTarget, 'Must have a pending allocation with resources to test approval');
  const allocApproveRes = applyOfficerDecision({
    recommendationId: approveTarget.id,
    decision: 'Approved',
    officerNote: 'Dispatch cleared by duty officer',
    officerName: 'Officer Rao',
    recommendations: allocState.recommendations,
    resources: allocState.resources,
    history: allocState.decisionHistory,
  });
  assert.equal(allocApproveRes.ok, true);
  assert.equal(
    allocApproveRes.resources.allocatedBoats + allocApproveRes.resources.availableBoats,
    allocApproveRes.resources.totalBoats
  );
  assert.equal(
    allocApproveRes.resources.allocatedTeams + allocApproveRes.resources.availableTeams,
    allocApproveRes.resources.totalTeams
  );
  assert.equal(allocApproveRes.resources.allocatedBoats, approveTarget.suggestedBoats);
  assert.equal(allocApproveRes.resources.allocatedTeams, approveTarget.suggestedTeams);

  // Double-approval for the same neighbourhood (even via a forged second pending rec) must be blocked
  const forgedDupRec = {
    ...approveTarget,
    id: 'REC-FORGED-DUP',
    status: 'Pending approval' as const,
  };
  const dupApproveRes = applyOfficerDecision({
    recommendationId: forgedDupRec.id,
    decision: 'Approved',
    officerNote: 'Attempted duplicate dispatch',
    officerName: 'Officer Rao',
    recommendations: [...allocApproveRes.recommendations, forgedDupRec],
    resources: allocApproveRes.resources,
    history: allocApproveRes.history,
  });
  assert.equal(dupApproveRes.ok, false, 'Must block second approved allocation for the same neighbourhood');

  // Negative resource pool or invalid negative suggested amount must be blocked
  const negPoolRes = applyOfficerDecision({
    recommendationId: forgedDupRec.id,
    decision: 'Approved',
    officerNote: 'Neg pool test',
    officerName: 'Officer Rao',
    recommendations: [{ ...forgedDupRec, neighbourhood: 'TestNegArea', suggestedBoats: -1 }],
    resources: { ...allocApproveRes.resources, availableBoats: -1 },
    history: allocApproveRes.history,
  });
  assert.equal(negPoolRes.ok, false, 'Must block negative allocation or negative available pool');

  // Validator must catch NEGATIVE_RESOURCE_AVAILABILITY, INCORRECT_SHORTAGE_CALCULATION, and ALLOCATION_EXCEEDS_POOL
  const negValidation = validateDashboardConsistency({
    summary: allocSnap.summary,
    reports: allocSnap.reports,
    incidents: allocSnap.incidents,
    neighbourhoods: allocSnap.neighbourhoods,
    recommendations: allocSnap.recommendations,
    resources: { ...allocSnap.resources, availableBoats: -1 },
  });
  assert.ok(
    negValidation.issues.some((i) => i.code === 'NEGATIVE_RESOURCE_AVAILABILITY'),
    'Validator must flag negative resource availability'
  );

  const badShortageRecs = allocSnap.recommendations.map((r, idx) =>
    idx === 0 ? { ...r, shortageBoats: r.shortageBoats + 2 } : r
  );
  const shortageValidation = validateDashboardConsistency({
    summary: allocSnap.summary,
    reports: allocSnap.reports,
    incidents: allocSnap.incidents,
    neighbourhoods: allocSnap.neighbourhoods,
    recommendations: badShortageRecs,
    resources: allocSnap.resources,
  });
  assert.ok(
    shortageValidation.issues.some((i) => i.code === 'INCORRECT_SHORTAGE_CALCULATION'),
    'Validator must flag incorrect shortage calculation'
  );

  const mismatchPoolValidation = validateDashboardConsistency({
    summary: allocSnap.summary,
    reports: allocSnap.reports,
    incidents: allocSnap.incidents,
    neighbourhoods: allocSnap.neighbourhoods,
    recommendations: allocApproveRes.recommendations,
    resources: allocSnap.resources, // still 0 allocated while allocApproveRes has 1 approved rec
  });
  assert.ok(
    mismatchPoolValidation.issues.some((i) => i.code === 'ALLOCATION_EXCEEDS_POOL'),
    'Validator must flag mismatch between approved recommendations and allocated pool'
  );

  // 13. Officer Decision Summary, Kukatpally Rejection Flow & Shared Critical Rule / Clock Stability
  let decState = recomputePipeline(createInitialScenarioState());
  const originalClock = decState.referenceClockIso;
  // Recomputing without advanceClock must preserve referenceClockIso so historical scores never drift
  decState = recomputePipeline(decState);
  assert.equal(
    decState.referenceClockIso,
    originalClock,
    'recomputePipeline without advanceClock must preserve referenceClockIso'
  );

  const preDecSnap = buildDashboardSnapshot(decState);
  assert.equal(
    preDecSnap.summary.criticalNeighbourhoods,
    preDecSnap.neighbourhoods.filter((n) => n.priorityLevel === 'Critical').length,
    'Summary critical count must match neighbourhood Critical count'
  );
  assert.equal(preDecSnap.summary.approvedDecisions, 0);
  assert.equal(preDecSnap.summary.rejectedDecisions, 0);
  assert.equal(
    preDecSnap.summary.pendingDecisions,
    preDecSnap.recommendations.length
  );

  // Simulate rejecting Kukatpally and confirm counts, audit trail & report preservation
  const kukatpallyRec = preDecSnap.recommendations.find(
    (r) => r.neighbourhood === 'Kukatpally'
  );
  assert.ok(kukatpallyRec, 'Kukatpally recommendation must exist');
  const kukReject = applyOfficerDecision({
    recommendationId: kukatpallyRec.id,
    decision: 'Rejected',
    officerNote: 'Minor waterlogging; drains active — holding resources for Critical areas.',
    officerName: 'Duty Command Officer',
    recommendations: decState.recommendations,
    resources: decState.resources,
    history: decState.decisionHistory,
  });
  assert.equal(kukReject.ok, true);
  decState = recomputePipeline({
    ...decState,
    recommendations: kukReject.recommendations,
    resources: kukReject.resources,
    decisionHistory: kukReject.history,
  });
  const postDecSnap = buildDashboardSnapshot(decState);
  assert.equal(postDecSnap.summary.totalReports, preDecSnap.summary.totalReports, 'Reports must not be lost');
  assert.equal(postDecSnap.summary.pendingDecisions, preDecSnap.summary.pendingDecisions - 1);
  assert.equal(postDecSnap.summary.approvedDecisions, 0);
  assert.equal(postDecSnap.summary.rejectedDecisions, 1);
  assert.equal(postDecSnap.decisionHistory[0].neighbourhood, 'Kukatpally');
  assert.equal(postDecSnap.decisionHistory[0].decision, 'Rejected');
  assert.ok(postDecSnap.decisionHistory[0].timestamp, 'Latest decision must carry timestamp');
  assert.equal(postDecSnap.validation.isValid, true);

  // Validator must catch tampered criticalNeighbourhoods or decision summary counts
  const badCriticalVal = validateDashboardConsistency({
    summary: { ...postDecSnap.summary, criticalNeighbourhoods: postDecSnap.summary.criticalNeighbourhoods + 1 },
    reports: postDecSnap.reports,
    incidents: postDecSnap.incidents,
    neighbourhoods: postDecSnap.neighbourhoods,
    recommendations: postDecSnap.recommendations,
    resources: postDecSnap.resources,
  });
  assert.ok(
    badCriticalVal.issues.some((i) => i.code === 'AREA_TOTAL_MISMATCH'),
    'Validator must flag criticalNeighbourhoods mismatch'
  );
  const badDecSummaryVal = validateDashboardConsistency({
    summary: { ...postDecSnap.summary, rejectedDecisions: 0 },
    reports: postDecSnap.reports,
    incidents: postDecSnap.incidents,
    neighbourhoods: postDecSnap.neighbourhoods,
    recommendations: postDecSnap.recommendations,
    resources: postDecSnap.resources,
  });
  assert.ok(
    badDecSummaryVal.issues.some((i) => i.code === 'AREA_TOTAL_MISMATCH'),
    'Validator must flag Officer Decision Summary mismatch'
  );

  // 14. Sync Verification: Uppal REP-016 + linked duplicate REP-017 (unmapped) & preserved Kukatpally rejection
  let syncState = recomputePipeline(createInitialScenarioState());
  const kukToReject = syncState.recommendations.find((r) => r.neighbourhood === 'Kukatpally');
  assert.ok(kukToReject, 'Kukatpally rec must exist');
  const kukDecision = applyOfficerDecision({
    recommendationId: kukToReject.id,
    decision: 'Rejected',
    officerNote: 'Low severity precautionary check — keep boats for Critical areas',
    officerName: 'Duty Command Officer',
    recommendations: syncState.recommendations,
    resources: syncState.resources,
    history: syncState.decisionHistory,
  });
  assert.equal(kukDecision.ok, true);
  syncState = recomputePipeline({
    ...syncState,
    recommendations: kukDecision.recommendations,
    resources: kukDecision.resources,
    decisionHistory: kukDecision.history,
  });

  const beforeUppalSnap = buildDashboardSnapshot(syncState);
  const beforeUppalArea = beforeUppalSnap.neighbourhoods.find((n) => n.neighbourhood === 'Uppal')!;
  const beforeKukRec = beforeUppalSnap.recommendations.find((r) => r.neighbourhood === 'Kukatpally')!;
  const baseTs = new Date(syncState.referenceClockIso).getTime();

  // Submit new unmapped Uppal incident REP-016 and duplicate REP-017
  syncState.rawReports.push(
    {
      id: 'REP-016',
      channel: 'Phone Call',
      message: 'Water entering Uppal colony school basement; 15 residents stranded on terrace awaiting boat rescue.',
      timestamp: new Date(baseTs + 1 * 60000).toISOString(),
      neighbourhood: 'Uppal',
      locationDetail: 'Uppal colony school (no GPS)',
      latitude: null,
      longitude: null,
      affectedPeople: 15,
      originalAffectedPeople: 15,
      affectedPeopleHistory: [],
      severity: 'High',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 0,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: true,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Low Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    {
      id: 'REP-017',
      channel: 'WhatsApp',
      message: 'Duplicate alert: 15 residents stranded on terrace at Uppal colony school basement, need boat rescue.',
      timestamp: new Date(baseTs + 4 * 60000).toISOString(),
      neighbourhood: 'Uppal',
      locationDetail: 'Uppal colony school (no GPS)',
      latitude: null,
      longitude: null,
      affectedPeople: 15,
      originalAffectedPeople: 15,
      affectedPeopleHistory: [],
      severity: 'High',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 0,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: true,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Low Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    }
  );
  syncState = recomputePipeline(syncState, { advanceClock: true });
  const afterSyncSnap = buildDashboardSnapshot(syncState);

  const syncRep16 = afterSyncSnap.reports.find((r) => r.id === 'REP-016');
  const syncRep17 = afterSyncSnap.reports.find((r) => r.id === 'REP-017');
  assert.ok(syncRep16 && syncRep17, 'Both REP-016 and REP-017 must be preserved');
  assert.equal(syncRep16.latitude, null, 'REP-016 must NOT get invented coordinates');
  assert.equal(syncRep17.latitude, null, 'REP-017 must NOT get invented coordinates');
  assert.equal(syncRep17.duplicateOfId, 'REP-016', 'REP-017 must remain linked as duplicate of REP-016');
  assert.equal(syncRep17.incidentId, syncRep16.incidentId, 'REP-017 must share incident ID with REP-016');

  const afterUppalArea = afterSyncSnap.neighbourhoods.find((n) => n.neighbourhood === 'Uppal')!;
  const afterUppalRec = afterSyncSnap.recommendations.find((r) => r.neighbourhood === 'Uppal')!;
  assert.equal(
    afterUppalArea.totalAffectedPeople,
    beforeUppalArea.totalAffectedPeople + 15,
    'Uppal must add +15 for REP-016 and NOT +30 (REP-017 must not double-count)'
  );
  assert.equal(afterUppalArea.uniqueIncidentCount, beforeUppalArea.uniqueIncidentCount + 1);
  assert.ok(afterUppalArea.unmappedReportIds?.includes('REP-016'));
  assert.ok(afterUppalArea.unmappedReportIds?.includes('REP-017'));
  assert.ok(afterUppalArea.supportingReportIds.includes('REP-016'));
  assert.ok(afterUppalArea.supportingReportIds.includes('REP-017'));

  // Dashboard, Resource Allocation, and Officer Approvals share exact same recommendation & priority metrics
  assert.equal(afterUppalRec.peopleAffected, afterUppalArea.totalAffectedPeople);
  assert.equal(afterUppalRec.confirmedPeopleAffected, afterUppalArea.confirmedAffectedPeople);
  assert.equal(afterUppalRec.uniqueIncidentCount, afterUppalArea.uniqueIncidentCount);
  assert.equal(afterUppalRec.priorityScore, afterUppalArea.priorityScore);
  assert.equal(afterUppalRec.priorityLevel, afterUppalArea.priorityLevel);
  assert.ok(afterUppalRec.reason.includes('REP-016'));
  assert.ok(afterUppalRec.reason.includes('REP-017'));
  assert.ok(afterUppalRec.reason.includes('kept off the map'));

  // Existing rejected Kukatpally decision must remain untouched and zero auto-dispatch
  const afterKukRec = afterSyncSnap.recommendations.find((r) => r.neighbourhood === 'Kukatpally')!;
  assert.equal(afterKukRec.status, 'Rejected');
  assert.equal(afterKukRec.officerNote, beforeKukRec.officerNote);
  assert.equal(afterKukRec.decisionTimestamp, beforeKukRec.decisionTimestamp);
  assert.equal(afterSyncSnap.summary.approvedDecisions, 0);
  assert.equal(afterSyncSnap.summary.rejectedDecisions, 1);
  assert.equal(afterSyncSnap.resources.allocatedBoats, 0);
  assert.equal(afterSyncSnap.resources.allocatedTeams, 0);
  assert.equal(afterSyncSnap.validation.isValid, true, 'Synced REP-016/REP-017 snapshot must pass all validation checks');

  console.log('ALL 14 TEST SUITES PASSED SUCCESSFULLY.');
}

runTests();
