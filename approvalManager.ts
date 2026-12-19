import type {
  AllocationRecommendation,
  OfficerDecisionRecord,
  ResourcePool,
} from '../types.ts';

/**
 * HASINI'S MODULE: Officer Approval System
 * Enforces mandatory human-in-the-loop approval for every rescue recommendation.
 * Never auto-dispatches resources and prevents double allocation.
 */

export function applyOfficerDecision(params: {
  recommendationId: string;
  decision: 'Approved' | 'Rejected';
  officerNote: string;
  officerName: string;
  recommendations: AllocationRecommendation[];
  resources: ResourcePool;
  history: OfficerDecisionRecord[];
}): {
  ok: boolean;
  error?: string;
  recommendations: AllocationRecommendation[];
  resources: ResourcePool;
  history: OfficerDecisionRecord[];
} {
  const { recommendationId, decision, officerNote, officerName, recommendations, resources, history } = params;

  const targetIndex = recommendations.findIndex((r) => r.id === recommendationId);
  if (targetIndex === -1) {
    return { ok: false, error: 'Recommendation not found', recommendations, resources, history };
  }

  const target = recommendations[targetIndex];
  if (target.status !== 'Pending approval') {
    return {
      ok: false,
      error: `Recommendation already ${target.status.toLowerCase()}`,
      recommendations,
      resources,
      history,
    };
  }

  const nextResources: ResourcePool = { ...resources };
  if (decision === 'Approved') {
    const alreadyApprovedArea = recommendations.some(
      (r) =>
        r.id !== target.id &&
        r.status === 'Approved' &&
        r.neighbourhood.toLowerCase() === target.neighbourhood.toLowerCase()
    );
    if (alreadyApprovedArea) {
      return {
        ok: false,
        error: `An approved allocation already exists for ${target.neighbourhood}.`,
        recommendations,
        resources,
        history,
      };
    }
    if (
      target.suggestedBoats < 0 ||
      target.suggestedTeams < 0 ||
      !Number.isFinite(target.suggestedBoats) ||
      !Number.isFinite(target.suggestedTeams)
    ) {
      return {
        ok: false,
        error: 'Invalid negative or non-numeric resource allocation requested.',
        recommendations,
        resources,
        history,
      };
    }
    if (nextResources.availableBoats < 0 || nextResources.availableTeams < 0) {
      return {
        ok: false,
        error: 'Resource pool is in an invalid negative availability state.',
        recommendations,
        resources,
        history,
      };
    }
    if (target.suggestedBoats > nextResources.availableBoats) {
      return {
        ok: false,
        error: `Insufficient available boats (${nextResources.availableBoats} available, ${target.suggestedBoats} required).`,
        recommendations,
        resources,
        history,
      };
    }
    if (target.suggestedTeams > nextResources.availableTeams) {
      return {
        ok: false,
        error: `Insufficient available rescue teams (${nextResources.availableTeams} available, ${target.suggestedTeams} required).`,
        recommendations,
        resources,
        history,
      };
    }

    nextResources.allocatedBoats += target.suggestedBoats;
    nextResources.allocatedTeams += target.suggestedTeams;
    nextResources.availableBoats = nextResources.totalBoats - nextResources.allocatedBoats;
    nextResources.availableTeams = nextResources.totalTeams - nextResources.allocatedTeams;
    if (nextResources.availableBoats < 0 || nextResources.availableTeams < 0) {
      return {
        ok: false,
        error: 'Allocation aborted: resulting resource availability cannot be negative.',
        recommendations,
        resources,
        history,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const updatedRec: AllocationRecommendation = {
    ...target,
    status: decision,
    officerName: officerName || 'Duty Command Officer',
    officerNote: officerNote || (decision === 'Approved' ? 'Approved for dispatch.' : 'Rejected by duty officer.'),
    decisionTimestamp: nowIso,
  };

  const nextRecommendations = [...recommendations];
  nextRecommendations[targetIndex] = updatedRec;

  const record: OfficerDecisionRecord = {
    id: `DEC-${Date.now()}`,
    recommendationId: updatedRec.id,
    neighbourhood: updatedRec.neighbourhood,
    decision,
    boatsAllocated: decision === 'Approved' ? updatedRec.suggestedBoats : 0,
    teamsAllocated: decision === 'Approved' ? updatedRec.suggestedTeams : 0,
    officerNote: updatedRec.officerNote || '',
    timestamp: nowIso,
  };

  return {
    ok: true,
    recommendations: nextRecommendations,
    resources: nextResources,
    history: [record, ...history],
  };
}
