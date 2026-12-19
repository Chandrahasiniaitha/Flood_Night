import fs from 'fs';
import path from 'path';
import type {
  AllocationRecommendation,
  ContradictionItem,
  DashboardSnapshot,
  FloodReport,
  FloodSeverity,
  LocationClassification,
  OfficerDecisionRecord,
  ResourcePool,
  SituationBrief,
  UnverifiedWatchlistItem,
} from '../types.ts';
import {
  detectContradictions,
  refreshContradictionReliabilities,
} from '../services/contradictionDetector.ts';
import {
  PRIORITY_CLASSIFICATION_RULE,
  SYNTHETIC_NEIGHBOURHOOD_CENTERS,
  calculateNeighbourhoodPriorities,
  generateFairResourceAllocations,
} from '../services/priorityAndAllocation.ts';
import { validateDashboardConsistency } from '../services/dataValidator.ts';
import { processReportsAndClusters } from '../services/reportProcessor.ts';

/**
 * Lightweight persistent JSON file store + Realistic Synthetic Midnight Flood Dataset
 * Clearly labelled as an academic demonstration prototype — NOT connected to real emergency services.
 */

const STORE_FILE = path.resolve(process.cwd(), 'server/data/flood-state.json');

export interface PersistedState {
  scenarioName: string;
  referenceClockIso: string;
  rawReports: FloodReport[];
  contradictions: ContradictionItem[];
  manualDuplicateOverrides: Record<string, 'confirm' | 'separate'>;
  resources: ResourcePool;
  recommendations: AllocationRecommendation[];
  decisionHistory: OfficerDecisionRecord[];
  aiBriefsByArea: Record<string, string>;
  situationBrief: SituationBrief | null;
  simulationCursor: number;
}

function minsBefore(baseIso: string, minutes: number): string {
  return new Date(new Date(baseIso).getTime() - minutes * 60000).toISOString();
}

export function createInitialScenarioState(): PersistedState {
  const referenceClockIso = new Date().toISOString();

  const seedReports: FloodReport[] = [
    // 1. Uppal - High severity, Volunteer (fresh, coords)
    {
      id: 'REP-001',
      channel: 'Volunteer',
      message:
        'Water is entering houses near Uppal bus stop. Around 24 people including elderly residents are stuck on ground floors. Please send boat assistance immediately.',
      timestamp: minsBefore(referenceClockIso, 8),
      neighbourhood: 'Uppal',
      locationDetail: 'Near Uppal Bus Stop, Main Road',
      latitude: 17.4058,
      longitude: 78.5591,
      affectedPeople: 24,
      severity: 'High',
      verificationStatus: 'Pending Verification',
      isSimulated: true,
      ageMinutes: 8,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Moderate Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 2. Uppal - Duplicate WhatsApp report describing the same bus stop incident
    {
      id: 'REP-002',
      channel: 'WhatsApp',
      message:
        'Urgent! Flood water entering ground floor homes by Uppal bus stop. Over 20 people stuck waiting for rescue!',
      timestamp: minsBefore(referenceClockIso, 4),
      neighbourhood: 'Uppal',
      locationDetail: 'Uppal Bus Stop lane',
      latitude: null,
      longitude: null,
      affectedPeople: 20,
      severity: 'High',
      verificationStatus: 'Pending Verification',
      isSimulated: true,
      ageMinutes: 4,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: true,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Moderate Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 3. Uppal - Control room corroboration
    {
      id: 'REP-003',
      channel: 'Emergency Control Room',
      message:
        'Control Room dispatch log confirms water rising rapidly at Uppal X-Road & bus depot. Power cut reported; 28 citizens stranded across 2 lanes.',
      timestamp: minsBefore(referenceClockIso, 11),
      neighbourhood: 'Uppal',
      locationDetail: 'Uppal X-Road & Bus Depot',
      latitude: 17.4066,
      longitude: 78.5602,
      affectedPeople: 28,
      severity: 'High',
      verificationStatus: 'Verified',
      isSimulated: true,
      ageMinutes: 11,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'High Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 4. LB Nagar - High severity Emergency Control Room
    {
      id: 'REP-004',
      channel: 'Emergency Control Room',
      message:
        'Chest-deep storm drain overflow near LB Nagar Ring Road underpass. 32 commuters and shopkeepers trapped on elevated median.',
      timestamp: minsBefore(referenceClockIso, 12),
      neighbourhood: 'LB Nagar',
      locationDetail: 'LB Nagar Ring Road Underpass',
      latitude: 17.3457,
      longitude: 78.5522,
      affectedPeople: 32,
      severity: 'High',
      verificationStatus: 'Verified',
      isSimulated: true,
      ageMinutes: 12,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'High Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 5. LB Nagar - Contradictory WhatsApp report (Low water)
    {
      id: 'REP-005',
      channel: 'WhatsApp',
      message:
        'Passed LB Nagar main junction 10 mins ago, water levels look low and traffic is moving slowly.',
      timestamp: minsBefore(referenceClockIso, 14),
      neighbourhood: 'LB Nagar',
      locationDetail: 'LB Nagar Junction',
      latitude: 17.3471,
      longitude: 78.5505,
      affectedPeople: 0,
      severity: 'Low',
      verificationStatus: 'Contradiction Flagged',
      isSimulated: true,
      ageMinutes: 14,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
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
    // 6. Malakpet - High severity Phone Call (corroborated by Volunteer)
    {
      id: 'REP-006',
      channel: 'Phone Call',
      message:
        'Railway underbridge in Malakpet is completely submerged. About 18 people on a stranded bus roof need evacuation.',
      timestamp: minsBefore(referenceClockIso, 9),
      neighbourhood: 'Malakpet',
      locationDetail: 'Malakpet Railway Underbridge',
      latitude: 17.3728,
      longitude: 78.4979,
      affectedPeople: 18,
      severity: 'High',
      verificationStatus: 'Pending Verification',
      isSimulated: true,
      ageMinutes: 9,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Moderate Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 7. Malakpet - Duplicate Phone/Volunteer report
    {
      id: 'REP-007',
      channel: 'Volunteer',
      message:
        'Confirmed stranded bus near Malakpet railway bridge. 18 passengers waiting on roof, water depth waist-to-chest high.',
      timestamp: minsBefore(referenceClockIso, 5),
      neighbourhood: 'Malakpet',
      locationDetail: 'Malakpet Railway Bridge South',
      latitude: 17.3733,
      longitude: 78.4984,
      affectedPeople: 18,
      severity: 'High',
      verificationStatus: 'Verified',
      isSimulated: true,
      ageMinutes: 5,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'High Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 8. Dilsukhnagar - Medium severity, Late report (52 mins old)
    {
      id: 'REP-008',
      channel: 'Phone Call',
      message:
        'Knee-deep water entering basement apartments behind Dilsukhnagar Metro station. Around 14 residents moved to first floor.',
      timestamp: minsBefore(referenceClockIso, 52),
      neighbourhood: 'Dilsukhnagar',
      locationDetail: 'Behind Dilsukhnagar Metro Station',
      latitude: 17.3688,
      longitude: 78.5247,
      affectedPeople: 14,
      severity: 'Medium',
      verificationStatus: 'Pending Verification',
      isSimulated: true,
      ageMinutes: 52,
      isLate: true,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Moderate Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 9. Amberpet - Medium severity Volunteer
    {
      id: 'REP-009',
      channel: 'Volunteer',
      message:
        'Musi overflow reaching Amberpet low-lying lanes. Water waist-deep in 2 streets; roughly 16 people asking for assistance.',
      timestamp: minsBefore(referenceClockIso, 19),
      neighbourhood: 'Amberpet',
      locationDetail: 'Amberpet Riverside Colony',
      latitude: 17.3921,
      longitude: 78.5142,
      affectedPeople: 16,
      severity: 'High',
      verificationStatus: 'Pending Verification',
      isSimulated: true,
      ageMinutes: 19,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'Moderate Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 10. Amberpet - Contradictory late report (Low water)
    {
      id: 'REP-010',
      channel: 'WhatsApp',
      message:
        'Amberpet main temple road is draining fine, only ankle-deep puddles near shops.',
      timestamp: minsBefore(referenceClockIso, 46),
      neighbourhood: 'Amberpet',
      locationDetail: 'Amberpet Main Road',
      latitude: 17.3935,
      longitude: 78.5159,
      affectedPeople: 2,
      severity: 'Low',
      verificationStatus: 'Contradiction Flagged',
      isSimulated: true,
      ageMinutes: 46,
      isLate: true,
      isMissingLocation: false,
      isMissingCoordinates: false,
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
    // 11. Kukatpally - Low severity, Volunteer
    {
      id: 'REP-011',
      channel: 'Volunteer',
      message:
        'Minor street waterlogging near Kukatpally Housing Board circle. Drains active; 5 elderly residents requested precautionary check.',
      timestamp: minsBefore(referenceClockIso, 22),
      neighbourhood: 'Kukatpally',
      locationDetail: 'KPHB Circle',
      latitude: 17.4948,
      longitude: 78.3996,
      affectedPeople: 5,
      severity: 'Low',
      verificationStatus: 'Verified',
      isSimulated: true,
      ageMinutes: 22,
      isLate: false,
      isMissingLocation: false,
      isMissingCoordinates: false,
      missingFields: [],
      incidentId: '',
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique',
      reliabilityScore: 0,
      reliabilityCategory: 'High Reliability',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    },
    // 12. Missing Location Report (WhatsApp) -> must go into Verification Queue, NOT guessed on map!
    {
      id: 'REP-012',
      channel: 'WhatsApp',
      message:
        'Please send boat! Water rising inside dark lane near old water tank, 12 family members including two infants on terrace, battery at 4%.',
      timestamp: minsBefore(referenceClockIso, 6),
      neighbourhood: null,
      locationDetail: 'Near old water tank (neighbourhood not stated)',
      latitude: null,
      longitude: null,
      affectedPeople: 12,
      severity: 'High',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 6,
      isLate: false,
      isMissingLocation: true,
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
    // 13. Late + Missing Coordinates Phone Call (74 mins old)
    {
      id: 'REP-013',
      channel: 'Phone Call',
      message:
        'Caller disconnected after reporting flooding near Dilsukhnagar fruit market lane, around 9 people stranded.',
      timestamp: minsBefore(referenceClockIso, 74),
      neighbourhood: 'Dilsukhnagar',
      locationDetail: 'Fruit Market Lane (no GPS pin)',
      latitude: null,
      longitude: null,
      affectedPeople: 9,
      severity: 'Medium',
      verificationStatus: 'Needs Location',
      isSimulated: true,
      ageMinutes: 74,
      isLate: true,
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
  ];

  return {
    scenarioName: 'Midnight Urban Flood Exercise (Simulated Synthetic Data)',
    referenceClockIso,
    rawReports: seedReports,
    contradictions: [],
    manualDuplicateOverrides: {},
    resources: {
      totalBoats: 3,
      totalTeams: 2,
      allocatedBoats: 0,
      allocatedTeams: 0,
      availableBoats: 3,
      availableTeams: 2,
    },
    recommendations: [],
    decisionHistory: [],
    aiBriefsByArea: {},
    situationBrief: null,
    simulationCursor: 0,
  };
}

export const SIMULATED_INCOMING_STREAM: Array<{
  channel: FloodReport['channel'];
  message: string;
  neighbourhood: string | null;
  locationDetail: string | null;
  latitude: number | null;
  longitude: number | null;
  affectedPeople: number | null;
  severity: FloodReport['severity'];
}> = [
  {
    channel: 'WhatsApp',
    message:
      'Water just crossed waist level in Moosarambagh bridge approach! 19 residents waiting near pharmacy roof.',
    neighbourhood: 'Moosarambagh',
    locationDetail: 'Moosarambagh Bridge Approach',
    latitude: 17.3705,
    longitude: 78.5091,
    affectedPeople: 19,
    severity: 'High',
  },
  {
    channel: 'Phone Call',
    message:
      'Help needed urgently near green mosque lane, water inside bedrooms, 8 people including grandmother cannot walk. Area name cut off on call.',
    neighbourhood: null,
    locationDetail: 'Green mosque lane (unverified area)',
    latitude: null,
    longitude: null,
    affectedPeople: 8,
    severity: 'High',
  },
  {
    channel: 'Emergency Control Room',
    message:
      'Control Room patrol confirms Amberpet Riverside Colony water depth exceeded 1.4 meters; 16 people require boat extraction.',
    neighbourhood: 'Amberpet',
    locationDetail: 'Amberpet Riverside Colony',
    latitude: 17.3921,
    longitude: 78.5142,
    affectedPeople: 16,
    severity: 'High',
  },
  {
    channel: 'Volunteer',
    message:
      'LB Nagar Ring Road underpass rescue staging point clear on south ramp, 32 citizens still on median awaiting boat.',
    neighbourhood: 'LB Nagar',
    locationDetail: 'LB Nagar Ring Road South Ramp',
    latitude: 17.3459,
    longitude: 78.5525,
    affectedPeople: 32,
    severity: 'High',
  },
];

export function recomputePipeline(
  state: PersistedState,
  options?: { advanceClock?: boolean }
): PersistedState {
  // Preserve the persisted reference clock across restarts/reloads so report freshness
  // and priority scores never silently drift (e.g., Boduppal flipping Critical -> High).
  // Advance only when explicitly requested (e.g., new report ingestion) or when missing.
  if (options?.advanceClock || !state.referenceClockIso || Number.isNaN(new Date(state.referenceClockIso).getTime())) {
    const newestReportMs = state.rawReports.reduce((max, r) => {
      const ms = new Date(r.timestamp).getTime();
      return Number.isFinite(ms) && ms > max ? ms : max;
    }, 0);
    const existingMs = state.referenceClockIso ? new Date(state.referenceClockIso).getTime() : 0;
    const nowMs = options?.advanceClock ? Date.now() : 0;
    const nextMs = Math.max(
      Number.isFinite(existingMs) ? existingMs : 0,
      newestReportMs,
      nowMs
    );
    state.referenceClockIso = nextMs > 0 ? new Date(nextMs).toISOString() : new Date().toISOString();
  }
  if (!state.manualDuplicateOverrides) {
    state.manualDuplicateOverrides = {};
  }

  // 1. Detect contradictions first so reliability scoring can factor them in
  const contradictions = detectContradictions(state.rawReports, state.contradictions);

  // 2. Process duplicates, missing/late flags, and reliability scores (never drop any stored report)
  const previousCount = state.rawReports.length;
  const { reports, incidents } = processReportsAndClusters(
    state.rawReports,
    state.referenceClockIso,
    contradictions,
    state.manualDuplicateOverrides
  );
  if (reports.length !== previousCount) {
    throw new Error(
      `Report persistence guard blocked state update: expected ${previousCount} reports, got ${reports.length}.`
    );
  }
  state.rawReports = reports;
  state.contradictions = refreshContradictionReliabilities(contradictions, reports);

  // 3. Calculate neighbourhood priorities
  const priorities = calculateNeighbourhoodPriorities(
    reports,
    incidents,
    state.contradictions,
    state.aiBriefsByArea
  );

  // 4. Generate fair resource allocation proposals (preserving Approved/Rejected items)
  state.recommendations = generateFairResourceAllocations({
    priorities,
    reports,
    resources: state.resources,
    existingRecommendations: state.recommendations,
  });

  return state;
}

export function loadState(): PersistedState {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && Array.isArray(parsed.rawReports) && parsed.rawReports.length > 0) {
        return recomputePipeline(parsed);
      }
    }
  } catch (err) {
    // Preserve unreadable file for audit instead of silently discarding reports
    try {
      if (fs.existsSync(STORE_FILE)) {
        fs.copyFileSync(STORE_FILE, `${STORE_FILE}.corrupt.${Date.now()}.bak`);
      }
    } catch {
      // Ignore backup copy failure
    }
    console.error('Failed to parse flood-state.json, initializing fresh state:', err);
  }
  const initial = recomputePipeline(createInitialScenarioState());
  saveState(initial);
  return initial;
}

export function saveState(state: PersistedState): void {
  const dir = path.dirname(STORE_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const backupFile = `${STORE_FILE}.bak`;
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  if (fs.existsSync(STORE_FILE)) {
    try {
      fs.copyFileSync(STORE_FILE, backupFile);
    } catch {
      // Non-fatal: proceed with atomic rename of tmpFile
    }
  }
  fs.renameSync(tmpFile, STORE_FILE);
}

export interface VerifyReportPayload {
  neighbourhood?: string;
  latitude?: number;
  longitude?: number;
  useNeighbourhoodPin?: boolean;
  severity?: FloodSeverity;
  affectedPeople?: number;
  correctionReason?: string;
  markVerified?: boolean;
}

export class VerificationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function applyReportVerification(
  state: PersistedState,
  reportId: string,
  body: VerifyReportPayload
): {
  state: PersistedState;
  report: FloodReport;
  propagatedIds: string[];
  usedSyntheticCenter: boolean;
} {
  const idx = state.rawReports.findIndex((r) => r.id === reportId);
  if (idx === -1) {
    throw new VerificationError('Report not found', 404);
  }

  const original = state.rawReports[idx];
  const preVerifyIncidentId = original.incidentId;
  const preVerifyDuplicateOfId = original.duplicateOfId;
  const report: FloodReport = { ...original };

  const rawArea =
    typeof body.neighbourhood === 'string' && body.neighbourhood.trim()
      ? body.neighbourhood.trim()
      : report.neighbourhood?.trim() || null;

  const centerEntry = rawArea
    ? Object.entries(SYNTHETIC_NEIGHBOURHOOD_CENTERS).find(
        ([k]) => k.toLowerCase() === rawArea.toLowerCase()
      )
    : undefined;

  if (rawArea) {
    report.neighbourhood = centerEntry ? centerEntry[0] : rawArea;
  }

  const hasExplicitLat = typeof body.latitude === 'number' && Number.isFinite(body.latitude);
  const hasExplicitLng = typeof body.longitude === 'number' && Number.isFinite(body.longitude);

  let usedSyntheticCenter = false;

  if (hasExplicitLat !== hasExplicitLng) {
    throw new VerificationError(
      'Both latitude and longitude are required when entering custom GPS coordinates.'
    );
  }

  if (hasExplicitLat && hasExplicitLng) {
    report.latitude = body.latitude as number;
    report.longitude = body.longitude as number;
    report.coordinateSource = 'exact_gps';
  } else if (body.useNeighbourhoodPin === true) {
    if (!centerEntry) {
      throw new VerificationError(
        `No predefined synthetic neighbourhood-center pin exists for "${rawArea ?? 'Unknown'}". Enter verified GPS coordinates instead of guessing.`
      );
    }
    report.latitude = centerEntry[1].lat;
    report.longitude = centerEntry[1].lng;
    report.coordinateSource = 'synthetic_center';
    usedSyntheticCenter = true;
  }

  if (body.severity && ['High', 'Medium', 'Low', 'Unknown'].includes(body.severity)) {
    report.severity = body.severity;
  }
  if (report.originalAffectedPeople === undefined) {
    report.originalAffectedPeople = original.affectedPeople;
  }
  if (typeof body.affectedPeople === 'number' && Number.isFinite(body.affectedPeople)) {
    const nextPeople = Math.max(0, Math.round(body.affectedPeople));
    if (nextPeople !== report.affectedPeople) {
      const history = Array.isArray(report.affectedPeopleHistory)
        ? [...report.affectedPeopleHistory]
        : [];
      history.push({
        previousValue: report.affectedPeople,
        newValue: nextPeople,
        editedBy: 'Duty Officer',
        reason:
          typeof body.correctionReason === 'string' && body.correctionReason.trim()
            ? body.correctionReason.trim()
            : 'Explicit officer edit during report verification',
        timestamp: new Date().toISOString(),
      });
      report.affectedPeopleHistory = history;
      report.affectedPeople = nextPeople;
    }
  }

  const hasValidLocation = Boolean(report.neighbourhood && report.neighbourhood.trim() !== '');
  const hasValidCoords = report.latitude !== null && report.longitude !== null;

  if (body.markVerified !== false && (!hasValidLocation || !hasValidCoords)) {
    throw new VerificationError(
      'Cannot mark report Verified without a neighbourhood and coordinates. Enable the synthetic neighbourhood-center pin or enter verified GPS coordinates.'
    );
  }

  report.isMissingLocation = !hasValidLocation;
  report.isMissingCoordinates = !hasValidCoords;

  if (body.markVerified !== false) {
    report.verificationStatus = 'Verified';
  }

  state.rawReports[idx] = report;

  // Propagate verified location & coordinates ONLY to duplicate reports in the SAME incident cluster
  // (never to unrelated unmapped reports in the same neighbourhood, and never double-counting people).
  const propagatedIds: string[] = [];
  if (hasValidLocation && hasValidCoords) {
    state.rawReports = state.rawReports.map((other) => {
      if (other.id === report.id) return other;

      const sameCluster =
        (Boolean(preVerifyIncidentId) && other.incidentId === preVerifyIncidentId) ||
        other.duplicateOfId === report.id ||
        (Boolean(preVerifyDuplicateOfId) && other.id === preVerifyDuplicateOfId);

      if (!sameCluster) return other;

      const otherMissingLocOrCoords =
        !other.neighbourhood ||
        other.neighbourhood.trim() === '' ||
        other.latitude === null ||
        other.longitude === null;

      if (!otherMissingLocOrCoords) return other;

      propagatedIds.push(other.id);
      return {
        ...other,
        neighbourhood: report.neighbourhood,
        latitude: report.latitude,
        longitude: report.longitude,
        coordinateSource: report.coordinateSource,
        isMissingLocation: false,
        isMissingCoordinates: false,
      };
    });
  }

  const nextState = recomputePipeline(state);
  const updatedReport = nextState.rawReports.find((r) => r.id === report.id) ?? report;

  return {
    state: nextState,
    report: updatedReport,
    propagatedIds,
    usedSyntheticCenter,
  };
}

export function buildDashboardSnapshot(state: PersistedState): DashboardSnapshot {
  const { reports, incidents } = processReportsAndClusters(
    state.rawReports,
    state.referenceClockIso,
    state.contradictions,
    state.manualDuplicateOverrides ?? {}
  );
  const contradictions = refreshContradictionReliabilities(state.contradictions, reports);
  const neighbourhoods = calculateNeighbourhoodPriorities(
    reports,
    incidents,
    contradictions,
    state.aiBriefsByArea
  );

  const duplicateReports = reports.filter((r) => r.duplicateOfId !== null).length;
  const mappedIncidents = incidents.filter((inc) => inc.isMapped);
  const unmappedIncidents = incidents.filter((inc) => !inc.isMapped);

  const mappedEstimatedPeople = mappedIncidents.reduce(
    (sum, inc) => sum + inc.estimatedPeopleAffected,
    0
  );
  const unmappedEstimatedPeople = unmappedIncidents.reduce(
    (sum, inc) => sum + inc.estimatedPeopleAffected,
    0
  );
  const totalAffectedPeople = mappedEstimatedPeople + unmappedEstimatedPeople;
  const confirmedAffectedPeople = mappedIncidents.reduce(
    (sum, inc) => sum + inc.confirmedPeopleAffected,
    0
  );
  const unmappedReports = reports.filter(
    (r) => r.isMissingLocation || r.isMissingCoordinates
  ).length;
  const reportsRequiringVerification = reports.filter(
    (r) => r.verificationStatus !== 'Verified'
  ).length;
  const criticalNeighbourhoods = neighbourhoods.filter(
    (n) => n.priorityLevel === 'Critical'
  ).length;
  const pendingDecisions = state.recommendations.filter(
    (r) => r.status === 'Pending approval'
  ).length;
  const approvedDecisions = state.recommendations.filter(
    (r) => r.status === 'Approved'
  ).length;
  const rejectedDecisions = state.recommendations.filter(
    (r) => r.status === 'Rejected'
  ).length;
  const activeContradictions = contradictions.filter((c) => !c.resolved).length;

  const summary = {
    totalReports: reports.length,
    uniqueIncidents: incidents.length,
    mappedUniqueIncidents: mappedIncidents.length,
    unmappedUniqueIncidents: unmappedIncidents.length,
    duplicateReports,
    totalAffectedPeople,
    confirmedAffectedPeople,
    mappedEstimatedPeople,
    unmappedEstimatedPeople,
    unmappedReports,
    reportsRequiringVerification,
    criticalNeighbourhoods,
    criticalPriorityRule: PRIORITY_CLASSIFICATION_RULE,
    pendingDecisions,
    approvedDecisions,
    rejectedDecisions,
    availableBoats: state.resources.availableBoats,
    availableTeams: state.resources.availableTeams,
    activeContradictions,
  };

  const validation = validateDashboardConsistency({
    summary,
    reports,
    incidents,
    neighbourhoods,
    recommendations: state.recommendations,
    resources: state.resources,
  });

  const categoryOrder: Record<LocationClassification, number> = {
    'Known neighbourhood, missing coordinates': 0,
    'Completely missing location': 1,
    'Location awaiting officer verification': 2,
  };

  const unverifiedWatchlist: UnverifiedWatchlistItem[] = reports
    .filter(
      (r) =>
        r.isMissingLocation ||
        r.isMissingCoordinates ||
        r.verificationStatus !== 'Verified'
    )
    .map((r) => {
      const locationCategory: LocationClassification = r.isMissingLocation
        ? 'Completely missing location'
        : r.isMissingCoordinates
          ? 'Known neighbourhood, missing coordinates'
          : 'Location awaiting officer verification';

      return {
        reportId: r.id,
        channel: r.channel,
        neighbourhood: r.neighbourhood,
        locationDetail: r.locationDetail,
        estimatedPeopleAffected: r.affectedPeople,
        severity: r.severity,
        verificationStatus: r.verificationStatus,
        locationCategory,
        isMissingCoordinates: r.isMissingCoordinates,
        isMissingLocation: r.isMissingLocation,
        ageMinutes: r.ageMinutes,
        reliabilityScore: r.reliabilityScore,
        message: r.message,
      };
    })
    .sort((a, b) => {
      const catDiff = categoryOrder[a.locationCategory] - categoryOrder[b.locationCategory];
      if (catDiff !== 0) return catDiff;
      const peopleDiff = (b.estimatedPeopleAffected ?? -1) - (a.estimatedPeopleAffected ?? -1);
      if (peopleDiff !== 0) return peopleDiff;
      return a.reportId.localeCompare(b.reportId);
    });

  return {
    scenarioName: state.scenarioName,
    referenceClockIso: state.referenceClockIso,
    isSimulatedData: true,
    summary,
    reports,
    incidents,
    contradictions,
    neighbourhoods,
    neighbourhoodCenters: SYNTHETIC_NEIGHBOURHOOD_CENTERS,
    unverifiedWatchlist,
    resources: state.resources,
    recommendations: state.recommendations,
    decisionHistory: state.decisionHistory,
    situationBrief: state.situationBrief,
    validation,
  };
}
