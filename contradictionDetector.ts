import type { ContradictionItem, FloodReport, FloodSeverity } from '../types.ts';

/**
 * HASINI'S MODULE: Contradiction Management Integration
 * Detects disagreements between reports in the same neighbourhood and stores
 * full side-by-side details (channel, timestamp, severity, reliability, explanation).
 */

function hasLowWaterText(msg: string): boolean {
  return /(low water|ankle|receding|draining|passable|dry|clear|minimal water|no flooding)/i.test(msg);
}

function hasSevereWaterText(msg: string): boolean {
  return /(neck|chest|roof|submerged|trapped|stranded|severe|overflowing|entering houses|waist)/i.test(msg);
}

function isConflictingPair(a: FloodReport, b: FloodReport): { conflict: boolean; reason: string; guidance: string } {
  if (
    (a.severity === 'High' && b.severity === 'Low') ||
    (a.severity === 'Low' && b.severity === 'High')
  ) {
    return {
      conflict: true,
      reason: `Severity disagreement in ${a.neighbourhood}: ${a.id} (${a.channel}) reports ${a.severity} flooding while ${b.id} (${b.channel}) reports ${b.severity} water levels.`,
      guidance: `Confirm water depth at specific street landmarks in ${a.neighbourhood} before committing heavy boat assets.`,
    };
  }

  if ((hasSevereWaterText(a.message) && hasLowWaterText(b.message)) || (hasLowWaterText(a.message) && hasSevereWaterText(b.message))) {
    return {
      conflict: true,
      reason: `Water-level claim conflict in ${a.neighbourhood}: one report describes severe/trapped conditions while another reports low or receding water.`,
      guidance: `Check report ages (${a.ageMinutes}m vs ${b.ageMinutes}m) and call field volunteer to confirm whether localized pocket flooding persists.`,
    };
  }

  if (
    a.affectedPeople !== null &&
    b.affectedPeople !== null &&
    Math.abs(a.affectedPeople - b.affectedPeople) >= 25 &&
    Math.max(a.affectedPeople, b.affectedPeople) >= Math.max(1, Math.min(a.affectedPeople, b.affectedPeople)) * 3
  ) {
    return {
      conflict: true,
      reason: `Headcount discrepancy in ${a.neighbourhood}: ${a.id} estimates ${a.affectedPeople} affected while ${b.id} estimates ${b.affectedPeople}.`,
      guidance: `Verify whether ${a.id} covers an entire apartment block/cluster while ${b.id} covers a single lane.`,
    };
  }

  return { conflict: false, reason: '', guidance: '' };
}

export function detectContradictions(
  reports: FloodReport[],
  existingContradictions: ContradictionItem[]
): ContradictionItem[] {
  const existingMap = new Map<string, ContradictionItem>();
  for (const item of existingContradictions) {
    const key = [item.reportAId, item.reportBId].sort().join('::');
    existingMap.set(key, item);
  }

  const byArea = new Map<string, FloodReport[]>();
  for (const r of reports) {
    if (!r.neighbourhood) continue;
    const key = r.neighbourhood.trim();
    const list = byArea.get(key) ?? [];
    list.push(r);
    byArea.set(key, list);
  }

  const detected: ContradictionItem[] = [];

  for (const [neighbourhood, areaReports] of byArea.entries()) {
    for (let i = 0; i < areaReports.length; i++) {
      for (let j = i + 1; j < areaReports.length; j++) {
        const a = areaReports[i];
        const b = areaReports[j];
        const check = isConflictingPair(a, b);
        if (!check.conflict) continue;

        const pairKey = [a.id, b.id].sort().join('::');
        const prev = existingMap.get(pairKey);

        detected.push({
          id: prev?.id ?? `CTR-${a.id}-${b.id}`,
          neighbourhood,
          reportAId: a.id,
          reportBId: b.id,
          reportAChannel: a.channel,
          reportBChannel: b.channel,
          reportATimestamp: a.timestamp,
          reportBTimestamp: b.timestamp,
          reportAReliability: a.reliabilityScore,
          reportBReliability: b.reliabilityScore,
          reportASummary: a.message,
          reportBSummary: b.message,
          reportASeverity: a.severity as FloodSeverity,
          reportBSeverity: b.severity as FloodSeverity,
          reason: check.reason,
          verificationGuidance: check.guidance,
          resolved: prev?.resolved ?? false,
          resolutionNote: prev?.resolutionNote,
        });
      }
    }
  }

  return detected;
}

export function refreshContradictionReliabilities(
  contradictions: ContradictionItem[],
  reports: FloodReport[]
): ContradictionItem[] {
  const byId = new Map(reports.map((r) => [r.id, r]));
  return contradictions.map((c) => ({
    ...c,
    reportAReliability: byId.get(c.reportAId)?.reliabilityScore ?? c.reportAReliability,
    reportBReliability: byId.get(c.reportBId)?.reliabilityScore ?? c.reportBReliability,
  }));
}
