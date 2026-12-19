import type {
  AllocationRecommendation,
  AreaReconciliationSummary,
  DashboardSnapshot,
  DataValidationIssue,
  DataValidationReport,
  FloodReport,
  IncidentCluster,
  NeighbourhoodPriority,
  ResourcePool,
} from '../types.ts';

/**
 * Runtime Data Consistency Validator & Area-vs-Overall Reconciliation
 * Audits all dashboard totals against individual report & incident records,
 * catches duplicate people inflation or unmapped leakage, and explains any
 * differences between mapped area totals and overall totals.
 */
export function validateDashboardConsistency(params: {
  summary: DashboardSnapshot['summary'];
  reports: FloodReport[];
  incidents: IncidentCluster[];
  neighbourhoods: NeighbourhoodPriority[];
  recommendations: AllocationRecommendation[];
  resources: ResourcePool;
}): DataValidationReport {
  const { summary, reports, incidents, neighbourhoods, recommendations, resources } = params;
  const issues: DataValidationIssue[] = [];

  const reportById = new Map<string, FloodReport>();
  const duplicateIds: string[] = [];
  for (const r of reports) {
    if (reportById.has(r.id)) {
      duplicateIds.push(r.id);
    }
    reportById.set(r.id, r);
  }

  if (duplicateIds.length > 0) {
    issues.push({
      code: 'INVALID_REPORT_COUNT',
      severity: 'error',
      message: `Duplicate report IDs stored in report source: ${duplicateIds.join(', ')}`,
      affectedIds: duplicateIds,
    });
  }

  if (summary.totalReports !== reports.length) {
    issues.push({
      code: 'INVALID_REPORT_COUNT',
      severity: 'error',
      message: `Summary totalReports (${summary.totalReports}) does not match stored report records (${reports.length}).`,
      affectedIds: [],
    });
  }

  if (summary.uniqueIncidents + summary.duplicateReports !== summary.totalReports) {
    issues.push({
      code: 'INVALID_REPORT_COUNT',
      severity: 'error',
      message: `Unique incidents (${summary.uniqueIncidents}) + duplicates (${summary.duplicateReports}) does not equal total reports (${summary.totalReports}).`,
      affectedIds: [],
    });
  }

  const actualUnmappedIds = reports
    .filter((r) => r.isMissingLocation || r.isMissingCoordinates)
    .map((r) => r.id);

  if (summary.unmappedReports !== actualUnmappedIds.length) {
    issues.push({
      code: 'INVALID_REPORT_COUNT',
      severity: 'error',
      message: `Summary unmappedReports (${summary.unmappedReports}) does not match actual unmapped records (${actualUnmappedIds.length}).`,
      affectedIds: actualUnmappedIds,
    });
  }

  // Check duplicate affected-person calculations across every cluster
  let duplicatePreventedPeople = 0;
  for (const inc of incidents) {
    const memberValues = inc.reportIds
      .map((id) => reportById.get(id)?.affectedPeople ?? null)
      .filter((v): v is number => typeof v === 'number' && v >= 0);
    const expectedMax = memberValues.length > 0 ? Math.max(...memberValues) : 0;
    const rawSum = memberValues.reduce((s, v) => s + v, 0);
    duplicatePreventedPeople += Math.max(0, rawSum - expectedMax);

    if (inc.estimatedPeopleAffected !== expectedMax) {
      issues.push({
        code: 'DUPLICATE_PEOPLE_INFLATION',
        severity: 'error',
        message: `Incident ${inc.incidentId} affected people (${inc.estimatedPeopleAffected}) disagrees with deduplicated max (${expectedMax}) across [${inc.reportIds.join(', ')}].`,
        affectedIds: [inc.incidentId, ...inc.reportIds],
      });
    }

    // Check unmapped report leakage into mapped incidents
    if (inc.isMapped) {
      const leakingIds = inc.reportIds.filter((id) => {
        const rep = reportById.get(id);
        return !rep || rep.isMissingLocation || rep.isMissingCoordinates;
      });
      if (leakingIds.length > 0) {
        issues.push({
          code: 'UNMAPPED_IN_MAPPED_INCIDENT',
          severity: 'error',
          message: `Unmapped report(s) [${leakingIds.join(', ')}] were assigned to mapped incident ${inc.incidentId} before location verification.`,
          affectedIds: [inc.incidentId, ...leakingIds],
        });
      }
    }
  }

  const incidentPeopleSum = incidents.reduce((sum, inc) => sum + inc.estimatedPeopleAffected, 0);
  if (summary.totalAffectedPeople !== incidentPeopleSum) {
    issues.push({
      code: 'DUPLICATE_PEOPLE_INFLATION',
      severity: 'error',
      message: `Summary totalAffectedPeople (${summary.totalAffectedPeople}) does not equal deduplicated incident total (${incidentPeopleSum}).`,
      affectedIds: [],
    });
  }

  const mappedAreaSum = neighbourhoods.reduce(
    (sum, n) => sum + (n.mappedEstimatedPeople ?? (n.hasCoordinates ? n.totalAffectedPeople : 0)),
    0
  );
  if (mappedAreaSum !== summary.mappedEstimatedPeople) {
    issues.push({
      code: 'AREA_TOTAL_MISMATCH',
      severity: 'error',
      message: `Mapped neighbourhood totals sum (${mappedAreaSum}) disagrees with mappedEstimatedPeople (${summary.mappedEstimatedPeople}).`,
      affectedIds: neighbourhoods.filter((n) => n.hasCoordinates).map((n) => n.neighbourhood),
    });
  }

  const unlocatedOrphanPeople = incidents
    .filter((inc) => !inc.isMapped && (!inc.neighbourhood || !inc.neighbourhood.trim()))
    .reduce((sum, inc) => sum + inc.estimatedPeopleAffected, 0);
  const unmappedAreaSum =
    neighbourhoods.reduce(
      (sum, n) => sum + (n.unmappedEstimatedPeople ?? (!n.hasCoordinates ? n.totalAffectedPeople : 0)),
      0
    ) + unlocatedOrphanPeople;
  if (unmappedAreaSum !== summary.unmappedEstimatedPeople) {
    issues.push({
      code: 'AREA_TOTAL_MISMATCH',
      severity: 'error',
      message: `Unmapped neighbourhood totals + unlocated incidents (${unmappedAreaSum}) disagrees with unmappedEstimatedPeople (${summary.unmappedEstimatedPeople}).`,
      affectedIds: neighbourhoods
        .filter((n) => (n.unmappedEstimatedPeople ?? 0) > 0)
        .map((n) => n.neighbourhood),
    });
  }

  if (summary.mappedEstimatedPeople + summary.unmappedEstimatedPeople !== summary.totalAffectedPeople) {
    issues.push({
      code: 'AREA_TOTAL_MISMATCH',
      severity: 'error',
      message: `Mapped (${summary.mappedEstimatedPeople}) + Unmapped (${summary.unmappedEstimatedPeople}) does not equal totalEstimatedPeople (${summary.totalAffectedPeople}).`,
      affectedIds: [],
    });
  }

  if (summary.confirmedAffectedPeople > summary.mappedEstimatedPeople) {
    issues.push({
      code: 'CONFIRMED_EXCEEDS_ESTIMATED',
      severity: 'error',
      message: `Officer-confirmed affected people (${summary.confirmedAffectedPeople}) exceeds mapped estimated people (${summary.mappedEstimatedPeople}).`,
      affectedIds: [],
    });
  }

  // Ensure any unmapped report cited on a mapped neighbourhood or recommendation is explicitly tracked in unmappedReportIds
  for (const area of neighbourhoods) {
    if (area.hasCoordinates) {
      const trackedUnmapped = new Set(area.unmappedReportIds ?? []);
      const untrackedUnmapped = area.supportingReportIds.filter((id) => {
        const rep = reportById.get(id);
        return (!rep || rep.isMissingLocation || rep.isMissingCoordinates) && !trackedUnmapped.has(id);
      });
      if (untrackedUnmapped.length > 0) {
        issues.push({
          code: 'UNMAPPED_IN_MAPPED_INCIDENT',
          severity: 'error',
          message: `Unmapped report(s) [${untrackedUnmapped.join(', ')}] listed for ${area.neighbourhood} without being flagged in unmappedReportIds.`,
          affectedIds: untrackedUnmapped,
        });
      }
    }
  }

  for (const rec of recommendations) {
    if (rec.supportingReportIds.length === 0) {
      issues.push({
        code: 'MISSING_SUPPORTING_REPORT_IDS',
        severity: 'warning',
        message: `Recommendation ${rec.id} (${rec.neighbourhood}) has no supporting report IDs.`,
        affectedIds: [rec.id],
      });
    } else {
      const unknownIds = rec.supportingReportIds.filter((id) => !reportById.has(id));
      if (unknownIds.length > 0) {
        issues.push({
          code: 'MISSING_SUPPORTING_REPORT_IDS',
          severity: 'error',
          message: `Recommendation ${rec.id} references unknown report IDs: ${unknownIds.join(', ')}.`,
          affectedIds: unknownIds,
        });
      }
      const area = neighbourhoods.find(
        (n) => n.neighbourhood.toLowerCase() === rec.neighbourhood.toLowerCase()
      );
      if (area?.hasCoordinates) {
        const trackedUnmapped = new Set(rec.unmappedReportIds ?? area.unmappedReportIds ?? []);
        const untrackedRecIds = rec.supportingReportIds.filter((id) => {
          const rep = reportById.get(id);
          return (!rep || rep.isMissingLocation || rep.isMissingCoordinates) && !trackedUnmapped.has(id);
        });
        if (untrackedRecIds.length > 0) {
          issues.push({
            code: 'UNMAPPED_IN_MAPPED_INCIDENT',
            severity: 'error',
            message: `Recommendation ${rec.id} (${rec.neighbourhood}) cites unmapped report(s) [${untrackedRecIds.join(', ')}] without flagging them as unmapped.`,
            affectedIds: untrackedRecIds,
          });
        }
      }
    }
  }

  // Validate resource pool conservation & non-negative availability
  if (
    resources.totalBoats < 0 ||
    resources.totalTeams < 0 ||
    resources.allocatedBoats < 0 ||
    resources.allocatedTeams < 0 ||
    resources.availableBoats < 0 ||
    resources.availableTeams < 0
  ) {
    issues.push({
      code: 'NEGATIVE_RESOURCE_AVAILABILITY',
      severity: 'error',
      message: `Negative resource count detected (Boats: total=${resources.totalBoats}, approved=${resources.allocatedBoats}, available=${resources.availableBoats}; Teams: total=${resources.totalTeams}, approved=${resources.allocatedTeams}, available=${resources.availableTeams}).`,
      affectedIds: [],
    });
  }

  if (
    resources.allocatedBoats + resources.availableBoats !== resources.totalBoats ||
    resources.allocatedTeams + resources.availableTeams !== resources.totalTeams
  ) {
    issues.push({
      code: 'ALLOCATION_EXCEEDS_POOL',
      severity: 'error',
      message: `Resource pool imbalance: approved + available must equal total (Boats: ${resources.allocatedBoats} + ${resources.availableBoats} vs ${resources.totalBoats}; Teams: ${resources.allocatedTeams} + ${resources.availableTeams} vs ${resources.totalTeams}).`,
      affectedIds: [],
    });
  }

  const approvedRecs = recommendations.filter((r) => r.status === 'Approved');
  const approvedBoatsSum = approvedRecs.reduce((s, r) => s + r.suggestedBoats, 0);
  const approvedTeamsSum = approvedRecs.reduce((s, r) => s + r.suggestedTeams, 0);
  if (approvedBoatsSum !== resources.allocatedBoats || approvedTeamsSum !== resources.allocatedTeams) {
    issues.push({
      code: 'ALLOCATION_EXCEEDS_POOL',
      severity: 'error',
      message: `Approved recommendation totals (${approvedBoatsSum} boats, ${approvedTeamsSum} teams) do not match allocated resource pool (${resources.allocatedBoats} boats, ${resources.allocatedTeams} teams).`,
      affectedIds: approvedRecs.map((r) => r.id),
    });
  }

  const seenRecAreas = new Map<string, string>();
  for (const rec of recommendations) {
    const key = rec.neighbourhood.toLowerCase();
    const prevId = seenRecAreas.get(key);
    if (prevId) {
      issues.push({
        code: 'ALLOCATION_EXCEEDS_POOL',
        severity: 'error',
        message: `Duplicate allocation recommendations found for ${rec.neighbourhood} (${prevId}, ${rec.id}).`,
        affectedIds: [prevId, rec.id],
      });
    } else {
      seenRecAreas.set(key, rec.id);
    }

    if (
      rec.suggestedBoats < 0 ||
      rec.suggestedTeams < 0 ||
      rec.shortageBoats < 0 ||
      rec.shortageTeams < 0 ||
      (rec.neededBoats !== undefined && rec.neededBoats < 0) ||
      (rec.neededTeams !== undefined && rec.neededTeams < 0)
    ) {
      issues.push({
        code: 'NEGATIVE_RESOURCE_AVAILABILITY',
        severity: 'error',
        message: `Recommendation ${rec.id} contains negative boat/team or shortage values.`,
        affectedIds: [rec.id],
      });
    }

    if (rec.neededBoats !== undefined) {
      const expectedShortageBoats = Math.max(0, rec.neededBoats - rec.suggestedBoats);
      if (rec.shortageBoats !== expectedShortageBoats) {
        issues.push({
          code: 'INCORRECT_SHORTAGE_CALCULATION',
          severity: 'error',
          message: `Recommendation ${rec.id} boat shortage (${rec.shortageBoats}) disagrees with demand (${rec.neededBoats}) minus suggested (${rec.suggestedBoats}) = ${expectedShortageBoats}.`,
          affectedIds: [rec.id],
        });
      }
    }

    if (rec.neededTeams !== undefined) {
      const expectedShortageTeams = Math.max(0, rec.neededTeams - rec.suggestedTeams);
      if (rec.shortageTeams !== expectedShortageTeams) {
        issues.push({
          code: 'INCORRECT_SHORTAGE_CALCULATION',
          severity: 'error',
          message: `Recommendation ${rec.id} team shortage (${rec.shortageTeams}) disagrees with demand (${rec.neededTeams}) minus suggested (${rec.suggestedTeams}) = ${expectedShortageTeams}.`,
          affectedIds: [rec.id],
        });
      }
    }

    // Check pending recommendation alignment with current priority level, score, people & unique incident counts
    if (rec.status === 'Pending approval') {
      const area = neighbourhoods.find(
        (n) => n.neighbourhood.toLowerCase() === key
      );
      if (
        area &&
        (rec.priorityLevel !== area.priorityLevel ||
          rec.priorityScore !== area.priorityScore ||
          rec.peopleAffected !== area.totalAffectedPeople ||
          (rec.confirmedPeopleAffected !== undefined &&
            rec.confirmedPeopleAffected !== area.confirmedAffectedPeople) ||
          (rec.uniqueIncidentCount !== undefined &&
            rec.uniqueIncidentCount !== area.uniqueIncidentCount))
      ) {
        issues.push({
          code: 'AREA_TOTAL_MISMATCH',
          severity: 'error',
          message: `Recommendation ${rec.id} (${rec.neighbourhood}) is out of sync with priority card (level ${rec.priorityLevel} vs ${area.priorityLevel}, score ${rec.priorityScore} vs ${area.priorityScore}, people ${rec.peopleAffected} vs ${area.totalAffectedPeople}, incidents ${rec.uniqueIncidentCount} vs ${area.uniqueIncidentCount}).`,
          affectedIds: [rec.id],
        });
      }
    }
  }

  const actualCriticalCount = neighbourhoods.filter(
    (n) => n.priorityLevel === 'Critical'
  ).length;
  if (summary.criticalNeighbourhoods !== actualCriticalCount) {
    issues.push({
      code: 'AREA_TOTAL_MISMATCH',
      severity: 'error',
      message: `Summary criticalNeighbourhoods (${summary.criticalNeighbourhoods}) disagrees with actual Critical-priority neighbourhoods (${actualCriticalCount}).`,
      affectedIds: neighbourhoods
        .filter((n) => n.priorityLevel === 'Critical')
        .map((n) => n.neighbourhood),
    });
  }

  const pendingRecs = recommendations.filter((r) => r.status === 'Pending approval');
  const rejectedRecs = recommendations.filter((r) => r.status === 'Rejected');
  if (
    summary.pendingDecisions !== pendingRecs.length ||
    summary.approvedDecisions !== approvedRecs.length ||
    summary.rejectedDecisions !== rejectedRecs.length
  ) {
    issues.push({
      code: 'AREA_TOTAL_MISMATCH',
      severity: 'error',
      message: `Officer Decision Summary (${summary.pendingDecisions} pending, ${summary.approvedDecisions} approved, ${summary.rejectedDecisions} rejected) disagrees with recommendations (${pendingRecs.length} pending, ${approvedRecs.length} approved, ${rejectedRecs.length} rejected).`,
      affectedIds: recommendations.map((r) => r.id),
    });
  }
  const pendingBoats = pendingRecs.reduce((s, r) => s + r.suggestedBoats, 0);
  const pendingTeams = pendingRecs.reduce((s, r) => s + r.suggestedTeams, 0);
  if (pendingBoats > resources.availableBoats || pendingTeams > resources.availableTeams) {
    issues.push({
      code: 'ALLOCATION_EXCEEDS_POOL',
      severity: 'error',
      message: `Suggested allocation (${pendingBoats} boats, ${pendingTeams} teams) exceeds available resources (${resources.availableBoats} boats, ${resources.availableTeams} teams).`,
      affectedIds: pendingRecs.map((r) => r.id),
    });
  }

  // Build transparent reconciliation explaining differences between area-level totals and overall totals
  const missingCoordsReports = reports.filter(
    (r) => !r.isMissingLocation && r.isMissingCoordinates
  );
  const completelyMissingLocReports = reports.filter((r) => r.isMissingLocation);
  const awaitingVerificationReports = reports.filter(
    (r) => !r.isMissingLocation && !r.isMissingCoordinates && r.verificationStatus !== 'Verified'
  );

  const mappedAreasSet = new Set(
    neighbourhoods.filter((n) => n.hasCoordinates).map((n) => n.neighbourhood.toLowerCase())
  );

  const quarantinedWithMappedArea = missingCoordsReports.filter(
    (r) => r.neighbourhood && mappedAreasSet.has(r.neighbourhood.toLowerCase())
  );
  const quarantinedNewArea = missingCoordsReports.filter(
    (r) => !r.neighbourhood || !mappedAreasSet.has(r.neighbourhood.toLowerCase())
  );

  const quarantinedWithMappedSum = quarantinedWithMappedArea.reduce(
    (s, r) => s + (r.affectedPeople ?? 0),
    0
  );
  const quarantinedNewAreaSum = quarantinedNewArea.reduce(
    (s, r) => s + (r.affectedPeople ?? 0),
    0
  );
  const missingLocSum = completelyMissingLocReports.reduce(
    (s, r) => s + (r.affectedPeople ?? 0),
    0
  );

  const explanationNotes: string[] = [
    `Mapped area total (${summary.mappedEstimatedPeople} estimated; ${summary.confirmedAffectedPeople} officer-confirmed) aggregates ${summary.mappedUniqueIncidents} geo-located incident(s) across ${mappedAreasSet.size} mapped neighbourhood(s).`,
  ];

  if (quarantinedNewArea.length > 0) {
    explanationNotes.push(
      `Known area(s) missing coordinates (${quarantinedNewArea.map((r) => `${r.id}: ${r.neighbourhood} (${r.affectedPeople ?? 0})`).join(', ')}) add ${quarantinedNewAreaSum} unmapped people held on the watchlist off the map.`
    );
  }
  if (quarantinedWithMappedArea.length > 0) {
    explanationNotes.push(
      `Unmapped reports in already-mapped areas (${quarantinedWithMappedArea.map((r) => `${r.id}: ${r.neighbourhood} (${r.affectedPeople ?? 0})`).join(', ')}) account for ${quarantinedWithMappedSum} people kept off mapped area totals until coordinates are verified.`
    );
  }
  if (completelyMissingLocReports.length > 0) {
    explanationNotes.push(
      `Completely unlocated report(s) (${completelyMissingLocReports.map((r) => `${r.id} (${r.affectedPeople ?? 0})`).join(', ')}) account for ${missingLocSum} people not assigned to any neighbourhood.`
    );
  }
  if (duplicatePreventedPeople > 0) {
    explanationNotes.push(
      `Duplicate clustering prevented ${duplicatePreventedPeople} duplicate-reported people from inflating overall totals.`
    );
  }

  const reconciliation: AreaReconciliationSummary = {
    officerConfirmedPeople: summary.confirmedAffectedPeople,
    mappedAreaEstimatedPeople: summary.mappedEstimatedPeople,
    unmappedWatchlistEstimatedPeople: summary.unmappedEstimatedPeople,
    totalEstimatedPeople: summary.totalAffectedPeople,
    duplicatePreventedPeople,
    missingCoordsCount: missingCoordsReports.length,
    completelyMissingLocationCount: completelyMissingLocReports.length,
    awaitingVerificationCount: awaitingVerificationReports.length,
    explanationNotes,
  };

  return {
    isValid: issues.length === 0,
    checkedAt: new Date().toISOString(),
    issues,
    reconciliation,
  };
}
