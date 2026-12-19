export type ReportChannel =
  | 'WhatsApp'
  | 'Phone Call'
  | 'Volunteer'
  | 'Emergency Control Room';

export type FloodSeverity = 'High' | 'Medium' | 'Low' | 'Unknown';

export type VerificationStatus =
  | 'Verified'
  | 'Pending Verification'
  | 'Needs Location'
  | 'Contradiction Flagged';

export type ReliabilityCategory =
  | 'High Reliability'
  | 'Moderate Reliability'
  | 'Low Reliability';

export type PriorityLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export type ApprovalStatus = 'Pending approval' | 'Approved' | 'Rejected';

export type DuplicateReviewStatus =
  | 'Unique'
  | 'Auto-Clustered'
  | 'Confirmed Duplicate'
  | 'Kept Separate';

export interface ReliabilityFactor {
  factor: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface GeminiExtractionResult {
  extractedLocation: string | null;
  matchedNeighbourhood: string | null;
  peopleAffected: number | null;
  severity: FloodSeverity;
  emergencyStatus: string;
  missingInformation: string[];
  verificationSuggestions: string[];
  aiSummary: string;
  analyzedByGemini: boolean;
  aiError?: string;
}

export interface AffectedPeopleCorrection {
  previousValue: number | null;
  newValue: number | null;
  editedBy: string;
  reason: string;
  timestamp: string;
}

export interface FloodReport {
  id: string;
  channel: ReportChannel;
  message: string;
  timestamp: string;
  neighbourhood: string | null;
  locationDetail: string | null;
  latitude: number | null;
  longitude: number | null;
  affectedPeople: number | null;
  originalAffectedPeople?: number | null;
  affectedPeopleHistory?: AffectedPeopleCorrection[];
  severity: FloodSeverity;
  verificationStatus: VerificationStatus;
  isSimulated: boolean;
  ageMinutes: number;
  isLate: boolean;
  isMissingLocation: boolean;
  isMissingCoordinates: boolean;
  missingFields: string[];
  coordinateSource?: 'exact_gps' | 'synthetic_center' | null;
  incidentId: string;
  duplicateOfId: string | null;
  duplicateMatchReason: string | null;
  duplicateReviewStatus: DuplicateReviewStatus;
  reliabilityScore: number;
  reliabilityCategory: ReliabilityCategory;
  reliabilityReasons: string[];
  reliabilityBreakdown: ReliabilityFactor[];
  geminiAnalysis?: GeminiExtractionResult;
}

export interface IncidentCluster {
  incidentId: string;
  neighbourhood: string | null;
  primaryReportId: string;
  reportIds: string[];
  channels: ReportChannel[];
  duplicateCount: number;
  duplicateReasons: string[];
  maxSeverity: FloodSeverity;
  estimatedPeopleAffected: number;
  confirmedPeopleAffected: number;
  latestTimestamp: string;
  averageReliability: number;
  isMapped: boolean;
  hasCoordinates: boolean;
  latitude: number | null;
  longitude: number | null;
  summary: string;
}

export interface ContradictionItem {
  id: string;
  neighbourhood: string;
  reportAId: string;
  reportBId: string;
  reportAChannel: ReportChannel;
  reportBChannel: ReportChannel;
  reportATimestamp: string;
  reportBTimestamp: string;
  reportAReliability: number;
  reportBReliability: number;
  reportASummary: string;
  reportBSummary: string;
  reportASeverity: FloodSeverity;
  reportBSeverity: FloodSeverity;
  reason: string;
  verificationGuidance: string;
  resolved: boolean;
  resolutionNote?: string;
}

export interface NeighbourhoodPriority {
  neighbourhood: string;
  locationStatus: 'Mapped' | 'Unverified Location';
  hasCoordinates: boolean;
  usesSyntheticCenterPin?: boolean;
  latitude: number | null;
  longitude: number | null;
  priorityLevel: PriorityLevel;
  priorityScore: number;
  totalAffectedPeople: number;
  confirmedAffectedPeople: number;
  mappedEstimatedPeople?: number;
  unmappedEstimatedPeople?: number;
  maxSeverity: FloodSeverity;
  reportCount: number;
  uniqueIncidentCount: number;
  incidentIds?: string[];
  mappedIncidentIds?: string[];
  unmappedIncidentIds?: string[];
  supportingReportIds: string[];
  mappedReportIds?: string[];
  unmappedReportIds?: string[];
  averageReliability: number;
  hasContradiction: boolean;
  needsVerification: boolean;
  freshestAgeMinutes: number;
  explanation: string[];
  aiNeighbourhoodBrief?: string;
}

export interface ResourcePool {
  totalBoats: number;
  totalTeams: number;
  allocatedBoats: number;
  allocatedTeams: number;
  availableBoats: number;
  availableTeams: number;
}

export interface AllocationRecommendation {
  id: string;
  neighbourhood: string;
  priorityLevel: PriorityLevel;
  priorityScore: number;
  maxSeverity: FloodSeverity;
  peopleAffected: number;
  confirmedPeopleAffected?: number;
  mappedPeopleAffected?: number;
  unmappedPeopleAffected?: number;
  uniqueIncidentCount?: number;
  incidentIds?: string[];
  unmappedReportIds?: string[];
  hasCoordinates?: boolean;
  hasContradiction?: boolean;
  neededBoats?: number;
  neededTeams?: number;
  suggestedBoats: number;
  suggestedTeams: number;
  shortageBoats: number;
  shortageTeams: number;
  reason: string;
  priorityExplanation: string[];
  supportingReportIds: string[];
  supportingReportSummaries: Array<{
    id: string;
    channel: ReportChannel;
    reliabilityScore: number;
    severity: FloodSeverity;
    ageMinutes: number;
  }>;
  averageReliability: number;
  reliabilityNote: string;
  status: ApprovalStatus;
  officerName?: string;
  officerNote?: string;
  decisionTimestamp?: string;
}

export interface OfficerDecisionRecord {
  id: string;
  recommendationId: string;
  neighbourhood: string;
  decision: 'Approved' | 'Rejected';
  boatsAllocated: number;
  teamsAllocated: number;
  officerNote: string;
  timestamp: string;
}

export interface SituationBrief {
  generatedAt: string;
  summaryText: string;
  keyRisks: string[];
  verificationPriorities: string[];
  recommendedAttentionAreas: string[];
  source: 'gemini' | 'error';
  modelUsed?: string;
  errorMessage?: string;
}

export type LocationClassification =
  | 'Known neighbourhood, missing coordinates'
  | 'Completely missing location'
  | 'Location awaiting officer verification';

export interface UnverifiedWatchlistItem {
  reportId: string;
  channel: ReportChannel;
  neighbourhood: string | null;
  locationDetail: string | null;
  estimatedPeopleAffected: number | null;
  severity: FloodSeverity;
  verificationStatus: VerificationStatus;
  locationCategory: LocationClassification;
  isMissingCoordinates: boolean;
  isMissingLocation: boolean;
  ageMinutes: number;
  reliabilityScore: number;
  message: string;
}

export interface DataValidationIssue {
  code:
    | 'INVALID_REPORT_COUNT'
    | 'DUPLICATE_PEOPLE_INFLATION'
    | 'UNMAPPED_IN_MAPPED_INCIDENT'
    | 'MISSING_SUPPORTING_REPORT_IDS'
    | 'CONFIRMED_EXCEEDS_ESTIMATED'
    | 'ALLOCATION_EXCEEDS_POOL'
    | 'NEGATIVE_RESOURCE_AVAILABILITY'
    | 'INCORRECT_SHORTAGE_CALCULATION'
    | 'AREA_TOTAL_MISMATCH';
  severity: 'error' | 'warning';
  message: string;
  affectedIds: string[];
}

export interface AreaReconciliationSummary {
  officerConfirmedPeople: number;
  mappedAreaEstimatedPeople: number;
  unmappedWatchlistEstimatedPeople: number;
  totalEstimatedPeople: number;
  duplicatePreventedPeople: number;
  missingCoordsCount: number;
  completelyMissingLocationCount: number;
  awaitingVerificationCount: number;
  explanationNotes: string[];
}

export interface DataValidationReport {
  isValid: boolean;
  checkedAt: string;
  issues: DataValidationIssue[];
  reconciliation: AreaReconciliationSummary;
}

export interface DashboardSnapshot {
  scenarioName: string;
  referenceClockIso: string;
  isSimulatedData: boolean;
  summary: {
    totalReports: number;
    uniqueIncidents: number;
    mappedUniqueIncidents: number;
    unmappedUniqueIncidents: number;
    duplicateReports: number;
    totalAffectedPeople: number;
    confirmedAffectedPeople: number;
    mappedEstimatedPeople: number;
    unmappedEstimatedPeople: number;
    unmappedReports: number;
    reportsRequiringVerification: number;
    criticalNeighbourhoods: number;
    criticalPriorityRule?: string;
    pendingDecisions: number;
    approvedDecisions: number;
    rejectedDecisions: number;
    availableBoats: number;
    availableTeams: number;
    activeContradictions: number;
  };
  reports: FloodReport[];
  incidents: IncidentCluster[];
  contradictions: ContradictionItem[];
  neighbourhoods: NeighbourhoodPriority[];
  neighbourhoodCenters: Record<string, { lat: number; lng: number }>;
  unverifiedWatchlist: UnverifiedWatchlistItem[];
  resources: ResourcePool;
  recommendations: AllocationRecommendation[];
  decisionHistory: OfficerDecisionRecord[];
  situationBrief: SituationBrief | null;
  validation: DataValidationReport;
}
