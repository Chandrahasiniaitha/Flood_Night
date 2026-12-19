import { GoogleGenAI } from '@google/genai';
import { SYNTHETIC_NEIGHBOURHOOD_CENTERS } from './priorityAndAllocation.ts';
import type {
  ContradictionItem,
  FloodReport,
  FloodSeverity,
  GeminiExtractionResult,
  NeighbourhoodPriority,
  OfficerDecisionRecord,
  SituationBrief,
} from '../types.ts';

/**
 * SWARNA'S MODULE: Google Gemini AI Integration Service
 * Uses @google/genai Interactions API (ai.interactions.create) exclusively on the server.
 * Never invents missing coordinates, locations, or people counts.
 * Never mixes up or substitutes neighbourhood names (e.g. Amberpet vs Malakpet vs Ramanthapur).
 * Treats all Gemini output as AI suggestions requiring validation and officer review.
 */

const KNOWN_NEIGHBOURHOODS = Object.keys(SYNTHETIC_NEIGHBOURHOOD_CENTERS);

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';

let hydrogenCooldownUntil = 0;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|rate limit|quota|too_many_requests|resource_exhausted/i.test(msg);
}

async function createInteractionWithGemini(
  ai: GoogleGenAI,
  request: {
    input: string;
    system_instruction: string;
    response_format: {
      type: 'text';
      mime_type: 'application/json';
      schema: Record<string, unknown>;
    };
  }
) {
  const now = Date.now();
  const useFallbackFirst = now < hydrogenCooldownUntil;
  const primaryCandidate = useFallbackFirst ? FALLBACK_GEMINI_MODEL : PRIMARY_MODEL;

  try {
    const interaction = await ai.interactions.create({
      model: primaryCandidate,
      input: request.input,
      system_instruction: request.system_instruction,
      ...(primaryCandidate === PRIMARY_MODEL
        ? { generation_config: { thinking_level: 'low' as const } }
        : {}),
      store: false,
      response_format: request.response_format,
    });
    return { interaction, modelUsed: primaryCandidate };
  } catch (err) {
    if (primaryCandidate === PRIMARY_MODEL && isRateLimitError(err)) {
      hydrogenCooldownUntil = Date.now() + 5 * 60 * 1000;
      const interaction = await ai.interactions.create({
        model: FALLBACK_GEMINI_MODEL,
        input: request.input,
        system_instruction: request.system_instruction,
        store: false,
        response_format: request.response_format,
      });
      return { interaction, modelUsed: FALLBACK_GEMINI_MODEL };
    }
    throw err;
  }
}

function normalizeSeverity(val: unknown): FloodSeverity {
  if (val === 'High' || val === 'Medium' || val === 'Low' || val === 'Unknown') {
    return val;
  }
  return 'Unknown';
}

function canonicalizeNeighbourhoodName(raw: string): string {
  const trimmed = raw.trim();
  const knownMatch = KNOWN_NEIGHBOURHOODS.find(
    (n) => n.toLowerCase() === trimmed.toLowerCase()
  );
  if (knownMatch) return knownMatch;

  // Preserve custom extracted neighbourhood cleanly (e.g. "Ramanthapur main road" -> "Ramanthapur")
  const cleaned = trimmed
    .replace(/\b(main road|bus stop|underpass|x-road|junction|colony|lane|road|area|circle)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || trimmed;
}

function matchNeighbourhood(locationText: string | null): string | null {
  if (!locationText) return null;
  const lower = locationText.toLowerCase();
  const matches: string[] = [];

  for (const area of KNOWN_NEIGHBOURHOODS) {
    if (lower.includes(area.toLowerCase())) {
      matches.push(area);
    }
  }

  // Ambiguous if multiple distinct neighbourhoods appear in the same location phrase
  if (matches.length > 1) {
    return null;
  }
  if (matches.length === 1) {
    return matches[0];
  }

  // Check explicit "Location: <Name>" pattern for new neighbourhoods not in seed list
  const explicitLoc = locationText.match(/location\s*:\s*([a-zA-Z][a-zA-Z\s]{2,35})/i);
  if (explicitLoc) {
    return canonicalizeNeighbourhoodName(explicitLoc[1]);
  }
  return null;
}

/**
 * Validates and sanitizes raw JSON output from Gemini before the backend consumes it.
 * Never rejects valid new neighbourhoods (e.g., Ramanthapur), and never substitutes a different area.
 */
function validateExtractionJson(raw: unknown): GeminiExtractionResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const extractedLocation =
    typeof obj.extractedLocation === 'string' && obj.extractedLocation.trim().length > 0
      ? obj.extractedLocation.trim()
      : null;

  let matchedNeighbourhood: string | null = null;
  if (
    typeof obj.matchedNeighbourhood === 'string' &&
    obj.matchedNeighbourhood.trim().length > 0
  ) {
    const rawMatched = obj.matchedNeighbourhood.trim();
    // Guard against Gemini returning "Unknown" or "None" as a literal string
    if (!/^(unknown|none|n\/a|missing|null|ambiguous)$/i.test(rawMatched)) {
      matchedNeighbourhood = canonicalizeNeighbourhoodName(rawMatched);
    }
  } else {
    matchedNeighbourhood = matchNeighbourhood(extractedLocation);
  }

  let peopleAffected: number | null = null;
  if (typeof obj.peopleAffected === 'number' && Number.isFinite(obj.peopleAffected) && obj.peopleAffected >= 0) {
    peopleAffected = Math.round(obj.peopleAffected);
  }

  const missingInformation = Array.isArray(obj.missingInformation)
    ? obj.missingInformation.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  const verificationSuggestions = Array.isArray(obj.verificationSuggestions)
    ? obj.verificationSuggestions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  const emergencyStatus =
    typeof obj.emergencyStatus === 'string' && obj.emergencyStatus.trim().length > 0
      ? obj.emergencyStatus.trim()
      : 'Requires assessment';

  const aiSummary =
    typeof obj.aiSummary === 'string' && obj.aiSummary.trim().length > 0
      ? obj.aiSummary.trim()
      : 'AI extraction completed; officer review required.';

  return {
    extractedLocation,
    matchedNeighbourhood,
    peopleAffected,
    severity: normalizeSeverity(obj.severity),
    emergencyStatus,
    missingInformation,
    verificationSuggestions,
    aiSummary,
    analyzedByGemini: true,
  };
}

/**
 * Rule-based safety fallback if GEMINI_API_KEY is absent or API call fails.
 * Explicitly marked analyzedByGemini: false with error reason.
 */
export function buildDeterministicExtractionFallback(
  message: string,
  providedNeighbourhood: string | null,
  providedPeople: number | null,
  providedSeverity: FloodSeverity,
  hasCoordinates: boolean,
  errorReason: string
): GeminiExtractionResult {
  const lower = message.toLowerCase();
  const matchedNeighbourhood = providedNeighbourhood || matchNeighbourhood(message);

  let extractedPeople = providedPeople;
  if (extractedPeople === null) {
    const match = message.match(/(\d{1,4})\s*(?:people|persons|residents|families|stuck|trapped|stranded|affected)/i);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        extractedPeople = parsed;
      }
    }
  }

  let severity: FloodSeverity = providedSeverity;
  if (severity === 'Unknown') {
    if (/(trapped|roof|neck|chest|submerged|urgent|immediate|rescue|swept|rising|heavy waterlogging|severe|elderly)/i.test(lower)) {
      severity = 'High';
    } else if (/(knee|entering|road blocked|waterlogged|waist|moderate|power out)/i.test(lower)) {
      severity = 'Medium';
    } else if (/(ankle|draining|receding|low water|minor|clear)/i.test(lower)) {
      severity = 'Low';
    }
  }

  const missingInformation: string[] = [];
  if (!matchedNeighbourhood) missingInformation.push('Neighbourhood / area name');
  if (!hasCoordinates) missingInformation.push('Exact GPS coordinates');
  if (extractedPeople === null) missingInformation.push('Confirmed count of affected people');
  if (severity === 'Unknown') missingInformation.push('Verified flood depth / severity');

  const verificationSuggestions: string[] = [];
  if (!hasCoordinates) {
    verificationSuggestions.push('Request landmark pin or callback for exact coordinates before dispatch.');
  }
  if (extractedPeople === null) {
    verificationSuggestions.push('Confirm headcount and vulnerable individuals on-site.');
  }
  if (verificationSuggestions.length === 0) {
    verificationSuggestions.push('Cross-check with field volunteer or control room log.');
  }

  return {
    extractedLocation: matchedNeighbourhood,
    matchedNeighbourhood,
    peopleAffected: extractedPeople,
    severity,
    emergencyStatus:
      severity === 'High'
        ? 'Requires urgent verification and attention'
        : severity === 'Medium'
          ? 'Monitor and verify resource need'
          : 'Needs routine verification',
    missingInformation,
    verificationSuggestions,
    aiSummary: `Structured triage parsed locally (Gemini unavailable: ${errorReason}). Treated as unverified preliminary estimate.`,
    analyzedByGemini: false,
    aiError: errorReason,
  };
}

export async function analyzeIncomingReportWithGemini(params: {
  message: string;
  channel: string;
  providedNeighbourhood: string | null;
  providedPeople: number | null;
  providedSeverity: FloodSeverity;
  hasCoordinates: boolean;
}): Promise<GeminiExtractionResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return buildDeterministicExtractionFallback(
      params.message,
      params.providedNeighbourhood,
      params.providedPeople,
      params.providedSeverity,
      params.hasCoordinates,
      'GEMINI_API_KEY not configured on server'
    );
  }

  const systemInstruction = `You are an emergency flood triage assistant helping a midnight flood command officer evaluate incoming unstructured reports from synthetic demonstration data.
STRICT RULES:
1. Extract ONLY facts explicitly stated in the report message or provided context.
2. NEVER invent missing locations, coordinates, people counts, or severities. If something is absent, return null/-1 or "Unknown".
3. NEVER substitute or confuse one neighbourhood for another (for example, never turn Ramanthapur into Amberpet or Malakpet). Preserve the exact neighbourhood name mentioned in the message (such as Ramanthapur, Uppal, LB Nagar, Malakpet, Amberpet, Dilsukhnagar, Kukatpally, or any new area mentioned).
4. If the location is ambiguous (for instance, names two conflicting neighbourhoods or gives no clear neighbourhood), set matchedNeighbourhood to "" and list "Ambiguous or missing neighbourhood" in missingInformation.
5. Always list "Exact coordinates" in missingInformation if hasCoordinates is false.
6. Keep aiSummary under 25 words, neutral, factual, and framed as an unverified report claim.`;

  const prompt = `Analyze this flood report:
Channel: ${params.channel}
Coordinates provided: ${params.hasCoordinates ? 'Yes' : 'No'}
Optional user-selected neighbourhood: ${params.providedNeighbourhood ?? 'None'}
Message: "${params.message}"`;

  try {
    const { interaction } = await createInteractionWithGemini(ai, {
      input: prompt,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            extractedLocation: { type: 'string', description: 'Exact location phrase from text, or empty string if missing.' },
            matchedNeighbourhood: { type: 'string', description: 'Exact neighbourhood name from message (e.g. Ramanthapur, Uppal), or empty string if missing/ambiguous.' },
            peopleAffected: { type: 'integer', description: 'Number of affected people explicitly mentioned, or -1 if unknown.' },
            severity: { type: 'string', description: 'One of High, Medium, Low, Unknown.' },
            emergencyStatus: { type: 'string', description: 'Short urgency status phrase.' },
            missingInformation: {
              type: 'array',
              items: { type: 'string' },
              description: 'List of missing details like Exact coordinates, People count, etc.',
            },
            verificationSuggestions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Actionable checks for the officer.',
            },
            aiSummary: { type: 'string', description: 'Brief factual summary of the report.' },
          },
          required: [
            'extractedLocation',
            'matchedNeighbourhood',
            'peopleAffected',
            'severity',
            'emergencyStatus',
            'missingInformation',
            'verificationSuggestions',
            'aiSummary',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Empty response from Gemini Interactions API');
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.peopleAffected === -1) {
      parsed.peopleAffected = null;
    }
    if (!params.hasCoordinates) {
      const missing = Array.isArray(parsed.missingInformation) ? [...parsed.missingInformation] : [];
      if (!missing.some((m) => String(m).toLowerCase().includes('coordinate'))) {
        missing.push('Exact coordinates');
      }
      parsed.missingInformation = missing;
    }

    const validated = validateExtractionJson(parsed);
    if (!validated) {
      throw new Error('Gemini returned JSON that failed schema validation');
    }
    return validated;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown Gemini API error';
    return buildDeterministicExtractionFallback(
      params.message,
      params.providedNeighbourhood,
      params.providedPeople,
      params.providedSeverity,
      params.hasCoordinates,
      msg
    );
  }
}

export async function summarizeNeighbourhoodWithGemini(
  neighbourhood: string,
  reports: FloodReport[]
): Promise<{ summary: string; contradictionsDetected: string[]; analyzedByGemini: boolean; error?: string }> {
  const ai = getGeminiClient();
  const fallbackSummary = `${neighbourhood}: ${reports.length} report(s) logged across ${Array.from(new Set(reports.map((r) => r.channel))).join(', ')}. Requires officer verification against field reliability scores.`;

  if (!ai) {
    return {
      summary: fallbackSummary,
      contradictionsDetected: [],
      analyzedByGemini: false,
      error: 'GEMINI_API_KEY not configured on server',
    };
  }

  const reportLines = reports
    .map(
      (r) =>
        `[${r.id} | ${r.channel} | Age ${r.ageMinutes}m | Severity: ${r.severity} | People: ${r.affectedPeople ?? 'Unknown'} | Reliability ${r.reliabilityScore}/100]: ${r.message}`
    )
    .join('\n');

  try {
    const { interaction } = await createInteractionWithGemini(ai, {
      input: `Neighbourhood: ${neighbourhood}\nReports:\n${reportLines}`,
      system_instruction:
        `Summarize ONLY the supplied flood reports for ${neighbourhood} in 2 concise sentences. Cite exact report IDs and highlight any contradictions or missing details without inventing facts or referencing any other neighbourhood.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            contradictionsDetected: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'contradictionsDetected'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      summary?: unknown;
      contradictionsDetected?: unknown;
    };
    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) {
      throw new Error('Invalid summary output from Gemini');
    }
    return {
      summary: parsed.summary.trim(),
      contradictionsDetected: Array.isArray(parsed.contradictionsDetected)
        ? parsed.contradictionsDetected.filter((x): x is string => typeof x === 'string')
        : [],
      analyzedByGemini: true,
    };
  } catch (err) {
    return {
      summary: fallbackSummary,
      contradictionsDetected: [],
      analyzedByGemini: false,
      error: err instanceof Error ? err.message : 'Gemini summary error',
    };
  }
}

function sanitizeHallucinatedReportIds(text: string, validIdSet: Set<string>): string {
  return text.replace(/\bREP-\d+\b/g, (match) =>
    validIdSet.has(match) ? match : '[unverified-id-removed]'
  );
}

export async function generateOfficerSituationBriefWithGemini(params: {
  neighbourhoods: NeighbourhoodPriority[];
  unlocatedReports: FloodReport[];
  totalReports: number;
  uniqueIncidents: number;
  duplicateReports: number;
  totalAffectedPeople: number;
  confirmedAffectedPeople: number;
  mappedEstimatedPeople: number;
  unmappedEstimatedPeople: number;
  missingLocationCount: number;
  contradictionCount: number;
  contradictions: ContradictionItem[];
  availableBoats: number;
  totalBoats: number;
  availableTeams: number;
  totalTeams: number;
  criticalNeighbourhoods?: number;
  pendingDecisions?: number;
  approvedDecisions?: number;
  rejectedDecisions?: number;
  latestDecision?: OfficerDecisionRecord | null;
  validReportIds: string[];
}): Promise<SituationBrief> {
  const ai = getGeminiClient();
  const nowIso = new Date().toISOString();
  const validIdSet = new Set(params.validReportIds);

  const buildErrorBrief = (errMsg: string): SituationBrief => ({
    generatedAt: nowIso,
    summaryText: '',
    keyRisks: [],
    verificationPriorities: [],
    recommendedAttentionAreas: [],
    source: 'error',
    errorMessage: errMsg,
  });

  if (!ai) {
    return buildErrorBrief(
      'GEMINI_API_KEY is missing or unset on the server environment. Configure GEMINI_API_KEY in AI Studio Secrets and retry.'
    );
  }

  const areaDigest = params.neighbourhoods
    .map(
      (n) =>
        `- ${n.neighbourhood} [${n.locationStatus}]: Priority=${n.priorityLevel} (score ${n.priorityScore}/100), EstimatedPeople=${n.totalAffectedPeople}, ConfirmedPeople=${n.confirmedAffectedPeople}, MaxSeverity=${n.maxSeverity}, AvgReliability=${n.averageReliability}/100, HasCoordinates=${n.hasCoordinates}, Reports=${n.reportCount}, SupportingReportIDs=[${n.supportingReportIds.join(', ')}], HasContradiction=${n.hasContradiction}, NeedsVerification=${n.needsVerification}`
    )
    .join('\n');

  const unlocatedDigest =
    params.unlocatedReports.length > 0
      ? params.unlocatedReports
          .map(
            (r) =>
              `- ${r.id} (${r.channel}): StatedArea=${r.neighbourhood ?? 'MISSING'}, Coordinates=${r.isMissingCoordinates ? 'MISSING' : 'Present'}, EstimatedPeople=${r.affectedPeople ?? 'Unknown'}, Severity=${r.severity}, Reliability=${r.reliabilityScore}/100, Summary="${r.message.slice(0, 120)}"`
          )
          .join('\n')
      : 'None';

  const contradictionDigest =
    params.contradictions.filter((c) => !c.resolved).length > 0
      ? params.contradictions
          .filter((c) => !c.resolved)
          .map((c) => `- ${c.neighbourhood} (${c.reportAId} vs ${c.reportBId}): ${c.reason}`)
          .join('\n')
      : 'None active';

  try {
    const { interaction, modelUsed } = await createInteractionWithGemini(ai, {
      input: `Current simulated midnight flood command metrics (SINGLE SOURCE OF TRUTH):
- Total Incoming Reports: ${params.totalReports}
- Unique Incidents (after duplicate grouping): ${params.uniqueIncidents}
- Linked Duplicate Reports: ${params.duplicateReports}
- Confirmed Affected People (officer-verified mapped reports only): ${params.confirmedAffectedPeople}
- Mapped Estimated Affected People (mapped incidents, deduplicated): ${params.mappedEstimatedPeople}
- Unmapped Estimated Affected People (unverified-location reports held off map): ${params.unmappedEstimatedPeople}
- Total Estimated Affected People (mapped + unmapped unique incidents, deduplicated): ${params.totalAffectedPeople}
- Unmapped / Missing-Location or Missing-Coordinates Reports: ${params.missingLocationCount}
- Active Contradictory Report Pairs: ${params.contradictionCount}
- Available Boats: ${params.availableBoats} of ${params.totalBoats}
- Available Rescue Teams: ${params.availableTeams} of ${params.totalTeams}
- Critical-Priority Neighbourhoods (shared rule: Score >= 75 OR High severity with >= 25 est. people): ${params.criticalNeighbourhoods ?? params.neighbourhoods.filter((n) => n.priorityLevel === 'Critical').length}
- Officer Decision Summary: Pending=${params.pendingDecisions ?? 0}, Approved=${params.approvedDecisions ?? 0}, Rejected=${params.rejectedDecisions ?? 0}${
        params.latestDecision
          ? ` (Latest: ${params.latestDecision.decision} for ${params.latestDecision.neighbourhood} at ${params.latestDecision.timestamp})`
          : ''
      }
- Allowed Report IDs: [${params.validReportIds.join(', ')}]

Affected Neighbourhoods (EXACT names, mapped vs unverified status, supporting report IDs, confirmed & estimated counts):
${areaDigest}

Unmapped / Missing-Location Reports (held off map until verified; NOT confirmed geographical evidence):
${unlocatedDigest}

Active Contradictions:
${contradictionDigest}`,
      system_instruction:
        'You are briefing a flood command officer for an academic emergency simulation. STRICT GROUNDING RULES: (1) Use ONLY the exact numbers, neighbourhood names, and report IDs listed in Allowed Report IDs. NEVER invent any report ID, location, headcount, or severity. (2) Clearly distinguish Confirmed Affected People (officer-verified mapped incidents) from Estimated Affected People (unverified or unmapped reports). (3) NEVER confuse or swap neighbourhoods (keep Amberpet, Malakpet, Ramanthapur, Uppal, LB Nagar, Dilsukhnagar, Kukatpally strictly separate and match each report ID to its listed neighbourhood). (4) Identify missing-location/unmapped reports separately from contradictory report pairs. (5) Cite supporting report IDs in keyRisks and recommendedAttentionAreas. Return JSON with summaryText, keyRisks, verificationPriorities, recommendedAttentionAreas.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summaryText: { type: 'string' },
            keyRisks: { type: 'array', items: { type: 'string' } },
            verificationPriorities: { type: 'array', items: { type: 'string' } },
            recommendedAttentionAreas: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'summaryText',
            'keyRisks',
            'verificationPriorities',
            'recommendedAttentionAreas',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Gemini API returned an empty response body.');
    }

    const parsed = JSON.parse(rawText) as {
      summaryText?: unknown;
      keyRisks?: unknown;
      verificationPriorities?: unknown;
      recommendedAttentionAreas?: unknown;
    };

    if (typeof parsed.summaryText !== 'string' || !parsed.summaryText.trim()) {
      throw new Error('Gemini returned invalid JSON missing summaryText.');
    }

    const cleanList = (arr: unknown): string[] =>
      Array.isArray(arr)
        ? arr
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 4)
            .map((s) => sanitizeHallucinatedReportIds(s.trim(), validIdSet))
        : [];

    return {
      generatedAt: nowIso,
      summaryText: sanitizeHallucinatedReportIds(parsed.summaryText.trim(), validIdSet),
      keyRisks: cleanList(parsed.keyRisks),
      verificationPriorities: cleanList(parsed.verificationPriorities),
      recommendedAttentionAreas: cleanList(parsed.recommendedAttentionAreas),
      source: 'gemini',
      modelUsed,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gemini situation brief request failed.';
    return buildErrorBrief(errMsg);
  }
}
