import type {
  ContradictionItem,
  DuplicateReviewStatus,
  FloodReport,
  FloodSeverity,
  IncidentCluster,
  ReliabilityCategory,
  ReliabilityFactor,
  ReportChannel,
} from '../types.ts';

/**
 * SWARNA'S MODULE: Flood Report Processing, Duplicate Detection & Review,
 * Missing/Late Information Detection, and Transparent Reliability Scoring.
 *
 * All reliability calculations are transparent rule-based heuristics (0-100),
 * NOT scientifically validated probabilities. Missing information lowers
 * completeness points, never acting as proof that a report is false.
 */

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'near', 'around', 'and', 'in', 'on', 'of', 'to', 'a', 'an',
  'are', 'with', 'for', 'from', 'by', 'this', 'that', 'please', 'help', 'send',
  'water', 'flood', 'flooding', 'area', 'people', 'now', 'very',
]);

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function severityRank(s: FloodSeverity): number {
  if (s === 'High') return 3;
  if (s === 'Medium') return 2;
  if (s === 'Low') return 1;
  return 0;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function channelWeight(channel: ReportChannel): { score: number; detail: string } {
  switch (channel) {
    case 'Emergency Control Room':
      return { score: 32, detail: 'Emergency Control Room dispatch log' };
    case 'Volunteer':
      return { score: 25, detail: 'Trained field volunteer report' };
    case 'Phone Call':
      return { score: 17, detail: 'Direct emergency phone call' };
    case 'WhatsApp':
      return { score: 12, detail: 'Unverified social/WhatsApp message' };
  }
}

export function processReportsAndClusters(
  rawReports: FloodReport[],
  referenceClockIso: string,
  contradictions: ContradictionItem[],
  manualDuplicateOverrides: Record<string, 'confirm' | 'separate'> = {}
): { reports: FloodReport[]; incidents: IncidentCluster[] } {
  const refTimeMs = new Date(referenceClockIso).getTime();
  const priorDuplicateTargetById = new Map<string, string>();
  const priorDuplicateReasonById = new Map<string, string>();
  for (const r of rawReports) {
    if (r.duplicateOfId) {
      priorDuplicateTargetById.set(r.id, r.duplicateOfId);
      if (r.duplicateMatchReason) {
        priorDuplicateReasonById.set(r.id, r.duplicateMatchReason);
      }
    }
  }

  // Step 1: Normalize age and missing information flags
  const working: FloodReport[] = rawReports.map((r) => {
    const rTimeMs = new Date(r.timestamp).getTime();
    const ageMinutes = Math.max(0, Math.round((refTimeMs - rTimeMs) / 60000));
    const isLate = ageMinutes > 35;
    const isMissingLocation = !r.neighbourhood || r.neighbourhood.trim() === '';
    const isMissingCoordinates = r.latitude === null || r.longitude === null;

    const missingFields: string[] = [];
    if (isMissingLocation) missingFields.push('Neighbourhood / area name');
    if (isMissingCoordinates) missingFields.push('Exact GPS coordinates');
    if (r.affectedPeople === null) missingFields.push('Affected people count');
    if (r.severity === 'Unknown') missingFields.push('Flood severity level');

    let verificationStatus = r.verificationStatus;
    if (isMissingLocation || isMissingCoordinates) {
      if (verificationStatus !== 'Verified') {
        verificationStatus = 'Needs Location';
      }
    } else if (verificationStatus === 'Needs Location') {
      verificationStatus = 'Pending Verification';
    }

    return {
      ...r,
      ageMinutes,
      isLate,
      isMissingLocation,
      isMissingCoordinates,
      coordinateSource:
        r.latitude !== null && r.longitude !== null
          ? r.coordinateSource ?? 'exact_gps'
          : null,
      originalAffectedPeople:
        r.originalAffectedPeople !== undefined
          ? r.originalAffectedPeople
          : r.affectedPeople,
      affectedPeopleHistory: Array.isArray(r.affectedPeopleHistory)
        ? r.affectedPeopleHistory
        : [],
      missingFields,
      verificationStatus,
      duplicateOfId: null,
      duplicateMatchReason: null,
      duplicateReviewStatus: 'Unique' as DuplicateReviewStatus,
      incidentId: '',
      reliabilityReasons: [],
      reliabilityBreakdown: [],
    };
  });

  // Sort chronologically ascending so earliest report anchors each incident cluster
  working.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  // Step 2: Duplicate Detection with officer confirm/separate override support
  const clusters: {
    incidentId: string;
    primary: FloodReport;
    members: FloodReport[];
    duplicateReasons: string[];
  }[] = [];

  let clusterSeq = 1;
  for (const report of working) {
    const override = manualDuplicateOverrides[report.id];
    let matchedCluster: (typeof clusters)[number] | null = null;
    let matchReason: string | null = null;

    const reportIsUnmapped = report.isMissingLocation || report.isMissingCoordinates;

    if (override !== 'separate') {
      // Honor explicit officer-confirmed duplicate link first so confirmed pairs never detach on recompute
      const priorTargetId = priorDuplicateTargetById.get(report.id);
      if (override === 'confirm' && priorTargetId) {
        const targetCluster = clusters.find(
          (c) =>
            c.primary.id === priorTargetId ||
            c.members.some((m) => m.id === priorTargetId)
        );
        if (targetCluster) {
          const anchorIsUnmapped =
            targetCluster.primary.isMissingLocation ||
            targetCluster.primary.isMissingCoordinates;
          if (reportIsUnmapped === anchorIsUnmapped) {
            matchedCluster = targetCluster;
            matchReason =
              priorDuplicateReasonById.get(report.id) ??
              `Officer-confirmed duplicate of ${priorTargetId}`;
          }
        }
      }

      if (!matchedCluster) {
        let bestSim = -1;
        for (const cluster of clusters) {
        const anchor = cluster.primary;
        const anchorIsUnmapped = anchor.isMissingLocation || anchor.isMissingCoordinates;

        // Prevent unmapped/unverified-location reports from merging into mapped incidents before verification
        if (reportIsUnmapped !== anchorIsUnmapped) {
          continue;
        }

        const sameNeighbourhood =
          Boolean(report.neighbourhood && anchor.neighbourhood) &&
          report.neighbourhood!.toLowerCase() === anchor.neighbourhood!.toLowerCase();

        const distKm =
          report.latitude !== null &&
          report.longitude !== null &&
          anchor.latitude !== null &&
          anchor.longitude !== null
            ? haversineKm(report.latitude, report.longitude, anchor.latitude, anchor.longitude)
            : null;
        const closeCoords = distKm !== null && distKm <= 1.2;

        const timeDiffMin = Math.round(
          Math.abs(
            (new Date(report.timestamp).getTime() - new Date(anchor.timestamp).getTime()) / 60000
          )
        );

        const sim = jaccardSimilarity(tokenize(report.message), tokenize(anchor.message));
        const sameSeverityCluster =
          report.severity !== 'Unknown' &&
          anchor.severity !== 'Unknown' &&
          report.severity === anchor.severity;
        const normLoc = (s: string | null) =>
          (s ?? '')
            .toLowerCase()
            .replace(/\(.*?\)/g, '')
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const rLoc = normLoc(report.locationDetail);
        const aLoc = normLoc(anchor.locationDetail);
        const sameLandmark = rLoc.length >= 4 && aLoc.length >= 4 && rLoc === aLoc;
        const samePeopleCount =
          typeof report.affectedPeople === 'number' &&
          report.affectedPeople > 0 &&
          report.affectedPeople === anchor.affectedPeople;
        const score = sim + (sameLandmark ? 0.3 : 0) + (samePeopleCount ? 0.08 : 0);

        if (
          (sameNeighbourhood || closeCoords) &&
          timeDiffMin <= 45 &&
          (sim >= 0.22 ||
            (sameSeverityCluster && sim >= 0.2) ||
            (sameLandmark && sameSeverityCluster && sim >= 0.12) ||
            (samePeopleCount && sameSeverityCluster && sim >= 0.155)) &&
          score > bestSim
        ) {
          bestSim = score;
          matchedCluster = cluster;
          const locDesc = sameLandmark
            ? `Same landmark (${report.locationDetail})`
            : sameNeighbourhood
              ? `Same neighbourhood (${report.neighbourhood})`
              : `Coordinates within ${distKm?.toFixed(2)} km`;
          const simPct = Math.round(sim * 100);
          matchReason = `${locDesc} · ${timeDiffMin}m apart · ${simPct}% keyword overlap (${report.severity} severity)`;
        }
        }
      }
    }

    if (matchedCluster && matchReason) {
      report.incidentId = matchedCluster.incidentId;
      report.duplicateOfId = matchedCluster.primary.id;
      report.duplicateMatchReason = matchReason;
      report.duplicateReviewStatus =
        override === 'confirm' ? 'Confirmed Duplicate' : 'Auto-Clustered';
      matchedCluster.members.push(report);
      matchedCluster.duplicateReasons.push(`${report.id} → ${matchedCluster.primary.id}: ${matchReason}`);
    } else {
      const incidentId = `INC-${String(clusterSeq++).padStart(3, '0')}`;
      report.incidentId = incidentId;
      report.duplicateOfId = null;
      report.duplicateMatchReason =
        override === 'separate' ? 'Officer chose to keep this report as a separate incident.' : null;
      report.duplicateReviewStatus = override === 'separate' ? 'Kept Separate' : 'Unique';
      clusters.push({
        incidentId,
        primary: report,
        members: [report],
        duplicateReasons: [],
      });
    }
  }

  // Active unresolved contradictions lookup
  const contradictedReportIds = new Set<string>();
  for (const c of contradictions) {
    if (!c.resolved) {
      contradictedReportIds.add(c.reportAId);
      contradictedReportIds.add(c.reportBId);
    }
  }

  // Step 3: Transparent Rule-Based Reliability Scoring (0-100, exact factor breakdown)
  const clusterMap = new Map(clusters.map((c) => [c.incidentId, c]));

  for (const report of working) {
    const breakdown: ReliabilityFactor[] = [];

    // Factor 1: Source verification (0-32)
    const ch = channelWeight(report.channel);
    breakdown.push({
      factor: 'Source Verification',
      points: ch.score,
      maxPoints: 32,
      detail: ch.detail,
    });

    // Factor 2: Location completeness (0-20)
    const locPts =
      !report.isMissingLocation && !report.isMissingCoordinates
        ? 20
        : !report.isMissingLocation
          ? 10
          : 0;
    const locDetail =
      locPts === 20
        ? report.coordinateSource === 'synthetic_center'
          ? 'Neighbourhood and verified synthetic neighbourhood-center pin supplied (approximate)'
          : 'Neighbourhood and exact GPS coordinates supplied'
        : locPts === 10
          ? 'Neighbourhood known; coordinates missing (does not imply false report)'
          : 'Location missing; held in verification queue (does not imply false report)';
    breakdown.push({
      factor: 'Location Completeness',
      points: locPts,
      maxPoints: 20,
      detail: locDetail,
    });

    // Factor 3: Independent corroboration (0-25)
    // Unmapped reports are not counted as confirmed geographical corroboration until verified
    const reportIsUnmapped = report.isMissingLocation || report.isMissingCoordinates;
    const cluster = clusterMap.get(report.incidentId);
    const sameAreaMappedReports = reportIsUnmapped
      ? []
      : working.filter(
          (other) =>
            other.id !== report.id &&
            !other.isMissingLocation &&
            !other.isMissingCoordinates &&
            report.neighbourhood &&
            other.neighbourhood &&
            other.neighbourhood.toLowerCase() === report.neighbourhood.toLowerCase()
        );
    const independentChannels = new Set(
      sameAreaMappedReports
        .filter((other) => other.channel !== report.channel)
        .map((other) => other.channel)
    );
    const clusterExtra = cluster ? Math.max(0, cluster.members.length - 1) : 0;
    const corrPts = reportIsUnmapped
      ? 0
      : Math.min(25, independentChannels.size * 10 + clusterExtra * 5);
    breakdown.push({
      factor: 'Independent Corroboration',
      points: corrPts,
      maxPoints: 25,
      detail: reportIsUnmapped
        ? 'Held outside mapped corroboration until location/coordinates are verified'
        : corrPts > 0
          ? `Supported by ${independentChannels.size} verified-location independent channel(s) and ${clusterExtra} linked cluster report(s)`
          : 'Single-source report so far; awaiting independent corroboration',
    });

    // Factor 4: Information freshness (0-15)
    const freshPts =
      report.ageMinutes <= 15
        ? 15
        : report.ageMinutes <= 35
          ? 9
          : report.ageMinutes <= 60
            ? 3
            : 0;
    breakdown.push({
      factor: 'Information Freshness',
      points: freshPts,
      maxPoints: 15,
      detail:
        report.isLate
          ? `Late/outdated report (${report.ageMinutes}m old; kept visible for context)`
          : `Recent report (${report.ageMinutes}m old)`,
    });

    // Factor 5: Verification & consistency adjustment (+8 verified, -20 active contradiction, 0 pending)
    let consistencyPts = 0;
    let consistencyDetail = 'Awaiting officer verification; no contradiction detected';
    if (contradictedReportIds.has(report.id)) {
      consistencyPts = -20;
      consistencyDetail = 'Active contradiction with another report in the same neighbourhood';
      if (report.verificationStatus !== 'Verified') {
        report.verificationStatus = 'Contradiction Flagged';
      }
    } else if (report.verificationStatus === 'Verified') {
      consistencyPts = 8;
      consistencyDetail = 'Confirmed by officer or field verification';
    } else if (report.verificationStatus === 'Contradiction Flagged') {
      // Previously flagged, now reconciled
      report.verificationStatus =
        report.isMissingLocation || report.isMissingCoordinates
          ? 'Needs Location'
          : 'Pending Verification';
    }

    breakdown.push({
      factor: 'Verification & Consistency',
      points: consistencyPts,
      maxPoints: 8,
      detail: consistencyDetail,
    });

    const rawTotal = breakdown.reduce((sum, item) => sum + item.points, 0);
    const score = Math.max(0, Math.min(100, rawTotal));

    let category: ReliabilityCategory = 'Low Reliability';
    if (score >= 70) category = 'High Reliability';
    else if (score >= 45) category = 'Moderate Reliability';

    report.reliabilityBreakdown = breakdown;
    report.reliabilityScore = score;
    report.reliabilityCategory = category;
    report.reliabilityReasons = breakdown.map(
      (b) => `${b.factor} (${b.points >= 0 ? `+${b.points}` : b.points}/${b.maxPoints}): ${b.detail}`
    );
  }

  // Step 4: Build IncidentClusters summary objects (never double-count affected people)
  const incidents: IncidentCluster[] = clusters.map((c) => {
    const channels = Array.from(new Set(c.members.map((m) => m.channel)));
    const maxSev = c.members.reduce<FloodSeverity>((best, cur) => {
      return severityRank(cur.severity) > severityRank(best) ? cur.severity : best;
    }, 'Unknown');

    const peopleValues = c.members
      .map((m) => m.affectedPeople)
      .filter((v): v is number => typeof v === 'number' && v >= 0);
    // Max rather than sum prevents duplicate reports from inflating affected people count!
    const estimatedPeopleAffected = peopleValues.length > 0 ? Math.max(...peopleValues) : 0;

    const avgRel = Math.round(
      c.members.reduce((sum, m) => sum + m.reliabilityScore, 0) / c.members.length
    );

    const coordMember = c.members.find((m) => m.latitude !== null && m.longitude !== null);
    const allMembersHaveLocation = c.members.every(
      (m) => !m.isMissingLocation && !m.isMissingCoordinates
    );
    const isMapped = allMembersHaveLocation && Boolean(coordMember);

    const verifiedPeopleValues = isMapped
      ? c.members
          .filter(
            (m) =>
              m.verificationStatus === 'Verified' &&
              typeof m.affectedPeople === 'number' &&
              m.affectedPeople >= 0
          )
          .map((m) => m.affectedPeople as number)
      : [];
    const confirmedPeopleAffected =
      verifiedPeopleValues.length > 0 ? Math.max(...verifiedPeopleValues) : 0;

    const latest = c.members[c.members.length - 1];

    return {
      incidentId: c.incidentId,
      neighbourhood: c.primary.neighbourhood,
      primaryReportId: c.primary.id,
      reportIds: c.members.map((m) => m.id),
      channels,
      duplicateCount: Math.max(0, c.members.length - 1),
      duplicateReasons: c.duplicateReasons,
      maxSeverity: maxSev,
      estimatedPeopleAffected,
      confirmedPeopleAffected,
      latestTimestamp: latest.timestamp,
      averageReliability: avgRel,
      isMapped,
      hasCoordinates: Boolean(coordMember),
      latitude: coordMember?.latitude ?? null,
      longitude: coordMember?.longitude ?? null,
      summary: c.primary.message,
    };
  });

  // Sort reports newest first
  working.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return { reports: working, incidents };
}
