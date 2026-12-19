import type {
  AllocationRecommendation,
  ContradictionItem,
  FloodReport,
  FloodSeverity,
  IncidentCluster,
  NeighbourhoodPriority,
  PriorityLevel,
  ResourcePool,
} from '../types.ts';

/**
 * HASINI'S MODULE: Emergency Priority Calculation & Deterministic Resource Allocation
 *
 * Design principles:
 * 1. Transparent deterministic scoring using people affected, severity, reliability, urgency, and freshness.
 * 2. Low reliability or missing coordinates NEVER hide a high-risk emergency report from priority ranking.
 * 3. Coordinates are NEVER guessed automatically — unverified locations keep hasCoordinates: false until
 *    explicitly confirmed by an officer.
 * 4. Resource allocation distributes limited boats and rescue teams across multiple affected neighbourhoods
 *    and prevents double allocation of approved assets.
 */

export const SYNTHETIC_NEIGHBOURHOOD_CENTERS: Record<string, { lat: number; lng: number }> = {
  Uppal: { lat: 17.4058, lng: 78.5591 },
  'LB Nagar': { lat: 17.3457, lng: 78.5522 },
  Malakpet: { lat: 17.3728, lng: 78.4979 },
  Dilsukhnagar: { lat: 17.3688, lng: 78.5247 },
  Amberpet: { lat: 17.3921, lng: 78.5142 },
  Kukatpally: { lat: 17.4948, lng: 78.3996 },
  Moosarambagh: { lat: 17.3705, lng: 78.5091 },
  Charminar: { lat: 17.3616, lng: 78.4747 },
  Ramanthapur: { lat: 17.3924, lng: 78.5378 },
  Boduppal: { lat: 17.4139, lng: 78.5783 },
};

function severityWeight(sev: FloodSeverity): number {
  if (sev === 'High') return 35;
  if (sev === 'Medium') return 20;
  if (sev === 'Low') return 8;
  return 12;
}

function severityRank(sev: FloodSeverity): number {
  if (sev === 'High') return 3;
  if (sev === 'Medium') return 2;
  if (sev === 'Low') return 1;
  return 0;
}

export const PRIORITY_CLASSIFICATION_RULE =
  'Critical: Score ≥ 75 OR (High severity AND ≥ 25 est. people) · High: Score ≥ 55 OR High severity · Medium: Score ≥ 35 · Low: Score < 35';

export function classifyPriorityLevel(
  priorityScore: number,
  maxSeverity: FloodSeverity,
  totalAffectedPeople: number
): PriorityLevel {
  if (priorityScore >= 75 || (maxSeverity === 'High' && totalAffectedPeople >= 25)) {
    return 'Critical';
  }
  if (priorityScore >= 55 || maxSeverity === 'High') {
    return 'High';
  }
  if (priorityScore >= 35) {
    return 'Medium';
  }
  return 'Low';
}

export function calculateNeighbourhoodPriorities(
  reports: FloodReport[],
  incidents: IncidentCluster[],
  contradictions: ContradictionItem[],
  aiBriefsByArea: Record<string, string>
): NeighbourhoodPriority[] {
  // Group dynamically by EVERY distinct neighbourhood present in reports (never drop new areas like Ramanthapur)
  const canonicalAreas = new Map<string, string>();
  for (const r of reports) {
    if (r.neighbourhood && r.neighbourhood.trim()) {
      const trimmed = r.neighbourhood.trim();
      const key = trimmed.toLowerCase();
      if (!canonicalAreas.has(key)) {
        canonicalAreas.set(key, trimmed);
      }
    }
  }

  const results: NeighbourhoodPriority[] = [];

  for (const [areaKey, area] of canonicalAreas.entries()) {
    const allAreaReports = reports.filter(
      (r) => r.neighbourhood && r.neighbourhood.trim().toLowerCase() === areaKey
    );
    const mappedAreaReports = allAreaReports.filter(
      (r) => !r.isMissingLocation && !r.isMissingCoordinates
    );
    const unmappedAreaReports = allAreaReports.filter(
      (r) => r.isMissingLocation || r.isMissingCoordinates
    );

    const hasMappedEvidence = mappedAreaReports.length > 0;
    // Include ALL unique incidents in the area (mapped + unmapped) for priority & allocation
    // while strictly separating mapped coordinates and officer-confirmed counts.
    const allAreaIncidents = incidents.filter(
      (inc) => inc.neighbourhood && inc.neighbourhood.trim().toLowerCase() === areaKey
    );
    const mappedAreaIncidents = allAreaIncidents.filter((inc) => inc.isMapped);
    const unmappedAreaIncidents = allAreaIncidents.filter((inc) => !inc.isMapped);

    const activeContradiction = contradictions.some(
      (c) => c.neighbourhood.trim().toLowerCase() === areaKey && !c.resolved
    );

    // Sum unique incident headcounts so duplicate reports NEVER double-count people
    const mappedEstimatedPeople = mappedAreaIncidents.reduce(
      (sum, inc) => sum + inc.estimatedPeopleAffected,
      0
    );
    const unmappedEstimatedPeople = unmappedAreaIncidents.reduce(
      (sum, inc) => sum + inc.estimatedPeopleAffected,
      0
    );
    const totalAffectedPeople = mappedEstimatedPeople + unmappedEstimatedPeople;
    const confirmedAffectedPeople = mappedAreaIncidents.reduce(
      (sum, inc) => sum + inc.confirmedPeopleAffected,
      0
    );

    const maxSeverity = allAreaReports.reduce<FloodSeverity>((best, r) => {
      return severityRank(r.severity) > severityRank(best) ? r.severity : best;
    }, 'Unknown');

    const avgReliability = Math.round(
      allAreaReports.reduce((sum, r) => sum + r.reliabilityScore, 0) /
        Math.max(1, allAreaReports.length)
    );

    const freshestAgeMinutes = Math.min(...allAreaReports.map((r) => r.ageMinutes));
    const needsVerification =
      activeContradiction ||
      unmappedAreaReports.length > 0 ||
      allAreaReports.some((r) => r.verificationStatus !== 'Verified');

    const peopleComponent = Math.min(35, Math.round(totalAffectedPeople * 0.7));
    const sevComponent = severityWeight(maxSeverity);
    const reliabilityComponent = Math.max(8, Math.round(avgReliability * 0.18));
    const freshnessComponent = freshestAgeMinutes <= 15 ? 12 : freshestAgeMinutes <= 35 ? 7 : 2;
    const urgencyBoost = allAreaReports.some((r) =>
      /(trapped|roof|elderly|children|medical|rising|urgent|immediate|heavy waterlogging)/i.test(
        r.message
      )
    )
      ? 8
      : 0;

    const priorityScore = Math.min(
      100,
      peopleComponent + sevComponent + reliabilityComponent + freshnessComponent + urgencyBoost
    );

    const priorityLevel = classifyPriorityLevel(
      priorityScore,
      maxSeverity,
      totalAffectedPeople
    );

    const incidentBreakdownText =
      unmappedAreaIncidents.length > 0 && mappedAreaIncidents.length > 0
        ? `${allAreaIncidents.length} unique incident(s) (${mappedAreaIncidents.length} mapped: ${mappedEstimatedPeople} est.; ${unmappedAreaIncidents.length} unmapped awaiting GPS verification: ${unmappedEstimatedPeople} est.)`
        : `${allAreaIncidents.length} unique incident(s)`;

    const explanation: string[] = [
      `${totalAffectedPeople} estimated affected people (${confirmedAffectedPeople} confirmed by officer verification) across ${incidentBreakdownText} (+${peopleComponent} pts)`,
      `Peak reported severity: ${maxSeverity} (+${sevComponent} pts)`,
      `Average report reliability: ${avgReliability}/100 (+${reliabilityComponent} pts; unverified risk floor applied)`,
      `Freshest report age: ${freshestAgeMinutes}m (+${freshnessComponent} pts)`,
    ];
    if (urgencyBoost > 0) {
      explanation.push(`Urgent life-safety indicators detected (+${urgencyBoost} pts)`);
    }
    if (activeContradiction) {
      explanation.push('Active contradiction flagged — officer verification required alongside response');
    }

    // Only use actual provided/verified coordinates; NEVER invent coordinates for unmapped reports
    const coordReport = hasMappedEvidence
      ? mappedAreaReports.find((r) => r.latitude !== null && r.longitude !== null)
      : undefined;
    const hasCoordinates = Boolean(coordReport);
    const usesSyntheticCenterPin =
      hasCoordinates &&
      mappedAreaReports.some((r) => r.coordinateSource === 'synthetic_center');

    if (!hasCoordinates) {
      explanation.push(
        `Exact GPS coordinates missing for ${unmappedAreaReports.map((r) => r.id).join(', ')} — held off map and flagged unverified until officer confirms`
      );
    } else {
      if (unmappedAreaReports.length > 0) {
        explanation.push(
          `Includes ${unmappedEstimatedPeople} est. people from unmapped report(s) [${unmappedAreaReports.map((r) => r.id).join(', ')}] in priority & allocation; held off map without invented coordinates until verified`
        );
      }
      if (usesSyntheticCenterPin) {
        explanation.push('Mapped using predefined synthetic neighbourhood-center pin (approximate location — not exact GPS)');
      }
    }

    results.push({
      neighbourhood: area,
      locationStatus: hasCoordinates ? 'Mapped' : 'Unverified Location',
      hasCoordinates,
      usesSyntheticCenterPin,
      latitude: coordReport?.latitude ?? null,
      longitude: coordReport?.longitude ?? null,
      priorityLevel,
      priorityScore,
      totalAffectedPeople,
      confirmedAffectedPeople,
      mappedEstimatedPeople,
      unmappedEstimatedPeople,
      maxSeverity,
      reportCount: allAreaReports.length,
      uniqueIncidentCount: allAreaIncidents.length,
      incidentIds: allAreaIncidents.map((inc) => inc.incidentId),
      mappedIncidentIds: mappedAreaIncidents.map((inc) => inc.incidentId),
      unmappedIncidentIds: unmappedAreaIncidents.map((inc) => inc.incidentId),
      supportingReportIds: allAreaReports.map((r) => r.id),
      mappedReportIds: mappedAreaReports.map((r) => r.id),
      unmappedReportIds: unmappedAreaReports.map((r) => r.id),
      averageReliability: avgReliability,
      hasContradiction: activeContradiction,
      needsVerification,
      freshestAgeMinutes,
      explanation,
      aiNeighbourhoodBrief: aiBriefsByArea[area],
    });
  }

  results.sort((a, b) => b.priorityScore - a.priorityScore);
  return results;
}

export function generateFairResourceAllocations(params: {
  priorities: NeighbourhoodPriority[];
  reports: FloodReport[];
  resources: ResourcePool;
  existingRecommendations: AllocationRecommendation[];
}): AllocationRecommendation[] {
  const { priorities, reports, resources, existingRecommendations } = params;

  const finalizedByArea = new Map<string, AllocationRecommendation>();
  for (const rec of existingRecommendations) {
    if (rec.status === 'Approved' || rec.status === 'Rejected') {
      finalizedByArea.set(rec.neighbourhood.toLowerCase(), rec);
    }
  }

  let remainingBoats = Math.max(0, Math.floor(resources.availableBoats));
  let remainingTeams = Math.max(0, Math.floor(resources.availableTeams));

  const candidateAreas = priorities.filter((p) => {
    const finalized = finalizedByArea.get(p.neighbourhood.toLowerCase());
    if (finalized) return false;
    return p.priorityLevel !== 'Low' || p.totalAffectedPeople > 0;
  });

  const demandMap = new Map<string, { neededBoats: number; neededTeams: number }>();
  for (const area of candidateAreas) {
    const neededBoats =
      area.maxSeverity === 'High'
        ? area.totalAffectedPeople >= 35
          ? 2
          : 1
        : area.maxSeverity === 'Medium' && area.totalAffectedPeople >= 15
          ? 1
          : 0;
    const neededTeams =
      area.priorityLevel === 'Critical' || area.priorityLevel === 'High'
        ? area.totalAffectedPeople >= 30
          ? 2
          : 1
        : area.priorityLevel === 'Medium'
          ? 1
          : 0;
    demandMap.set(area.neighbourhood, { neededBoats, neededTeams });
  }

  const assigned = new Map<string, { boats: number; teams: number }>();
  for (const area of candidateAreas) {
    assigned.set(area.neighbourhood, { boats: 0, teams: 0 });
  }

  // PHASE 1: Fair coverage — 1 boat & 1 team max per area before any second unit
  for (const area of candidateAreas) {
    const demand = demandMap.get(area.neighbourhood)!;
    const slot = assigned.get(area.neighbourhood)!;

    if (demand.neededBoats > 0 && remainingBoats > 0) {
      slot.boats += 1;
      remainingBoats -= 1;
    }
    if (demand.neededTeams > 0 && remainingTeams > 0) {
      slot.teams += 1;
      remainingTeams -= 1;
    }
  }

  // PHASE 2: Distribute remaining units to areas with unmet demand
  for (const area of candidateAreas) {
    const demand = demandMap.get(area.neighbourhood)!;
    const slot = assigned.get(area.neighbourhood)!;

    while (slot.boats < demand.neededBoats && remainingBoats > 0) {
      slot.boats += 1;
      remainingBoats -= 1;
    }
    while (slot.teams < demand.neededTeams && remainingTeams > 0) {
      slot.teams += 1;
      remainingTeams -= 1;
    }
  }

  const recommendations: AllocationRecommendation[] = [];

  for (const finalized of finalizedByArea.values()) {
    recommendations.push(finalized);
  }

  for (const area of candidateAreas) {
    const slot = assigned.get(area.neighbourhood)!;
    const demand = demandMap.get(area.neighbourhood)!;
    const shortageBoats = Math.max(0, demand.neededBoats - slot.boats);
    const shortageTeams = Math.max(0, demand.neededTeams - slot.teams);
    const areaKey = area.neighbourhood.toLowerCase();
    const supportingSet = new Set(area.supportingReportIds);
    const areaReports = reports.filter((r) => supportingSet.has(r.id));
    const supporting = areaReports.map((r) => r.id);
    const supportingSummaries = areaReports.map((r) => ({
      id: r.id,
      channel: r.channel,
      reliabilityScore: r.reliabilityScore,
      severity: r.severity,
      ageMinutes: r.ageMinutes,
    }));

    const areaUnmappedIds = area.unmappedReportIds ?? [];
    const areaMappedPeople = area.mappedEstimatedPeople ?? (area.hasCoordinates ? area.totalAffectedPeople : 0);
    const areaUnmappedPeople = area.unmappedEstimatedPeople ?? (area.hasCoordinates ? 0 : area.totalAffectedPeople);

    const reasons: string[] = [];
    reasons.push(
      `${area.priorityLevel} priority (score ${area.priorityScore}) with ${area.totalAffectedPeople} estimated affected people (${area.confirmedAffectedPeople} confirmed${areaUnmappedPeople > 0 ? `; ${areaMappedPeople} mapped / ${areaUnmappedPeople} unmapped` : ''}) across ${area.uniqueIncidentCount} unique incident(s) and ${area.maxSeverity} severity (Reports: ${supporting.join(', ')}).`
    );
    if (slot.boats > 0 || slot.teams > 0) {
      reasons.push(
        `Fair-split allocation assigns ${slot.boats} boat(s) and ${slot.teams} team(s) while preserving fleet coverage for parallel neighbourhoods.`
      );
    } else {
      reasons.push(
        `No available boats/teams remain in current pool after covering higher-ranked areas; area remains queued.`
      );
    }
    if (shortageBoats > 0 || shortageTeams > 0) {
      const shortageParts: string[] = [];
      if (shortageBoats > 0) shortageParts.push(`${shortageBoats} more boat(s)`);
      if (shortageTeams > 0) shortageParts.push(`${shortageTeams} more team(s)`);
      reasons.push(
        `Insufficient resources: needs ${shortageParts.join(' and ')} beyond current available fleet.`
      );
    }
    if (!area.hasCoordinates) {
      reasons.push('Location pin missing — verify exact street/GPS coordinates before final dispatch.');
    } else if (areaUnmappedIds.length > 0) {
      reasons.push(
        `Includes unmapped report(s) [${areaUnmappedIds.join(', ')}] kept off the map (no invented coordinates); verify location before routing units to those pins.`
      );
    }
    if (area.hasContradiction) {
      reasons.push('Caution: Conflicting reports exist in this area; officer verification advised alongside dispatch.');
    }

    const existingPending = existingRecommendations.find(
      (r) => r.neighbourhood.toLowerCase() === areaKey && r.status === 'Pending approval'
    );

    recommendations.push({
      id: existingPending?.id ?? `REC-${area.neighbourhood.toUpperCase().replace(/\s+/g, '-')}`,
      neighbourhood: area.neighbourhood,
      priorityLevel: area.priorityLevel,
      priorityScore: area.priorityScore,
      maxSeverity: area.maxSeverity,
      peopleAffected: area.totalAffectedPeople,
      confirmedPeopleAffected: area.confirmedAffectedPeople,
      mappedPeopleAffected: areaMappedPeople,
      unmappedPeopleAffected: areaUnmappedPeople,
      uniqueIncidentCount: area.uniqueIncidentCount,
      incidentIds: area.incidentIds ?? [],
      unmappedReportIds: areaUnmappedIds,
      hasCoordinates: area.hasCoordinates,
      hasContradiction: area.hasContradiction,
      neededBoats: demand.neededBoats,
      neededTeams: demand.neededTeams,
      suggestedBoats: slot.boats,
      suggestedTeams: slot.teams,
      shortageBoats,
      shortageTeams,
      reason: reasons.join(' '),
      priorityExplanation: area.explanation,
      supportingReportIds: supporting,
      supportingReportSummaries: supportingSummaries,
      averageReliability: area.averageReliability,
      reliabilityNote:
        area.averageReliability >= 70
          ? 'High corroboration across channels'
          : area.averageReliability >= 45
            ? 'Moderate reliability — verify exact drop-off point'
            : 'Low reliability — unverified risk kept visible for officer check',
      status: 'Pending approval',
    });
  }

  recommendations.sort((a, b) => {
    if (a.status === 'Pending approval' && b.status !== 'Pending approval') return -1;
    if (a.status !== 'Pending approval' && b.status === 'Pending approval') return 1;
    return b.priorityScore - a.priorityScore;
  });

  return recommendations;
}
