import { jsonValuesEqual } from './json-schema';
import { findProcessExchangeAmountConflict } from './process-exchange-amount';
import { composeFlowName } from './process-flow-reference-name';

/**
 * Pure, read-only structural inventory triage (`inventory_triage.v1`).
 *
 * Separate from generated structural schemas and consumer execution policy:
 * diagnostic execution never mutates input documents or performs I/O.
 */
export const INVENTORY_TRIAGE_CONTRACT = 'inventory_triage.v1' as const;

export type InventoryTriageState =
  'pass' | 'deterministic_fix_hint' | 'review_required' | 'advisory_log';

export type InventoryTriageFindingState = Exclude<InventoryTriageState, 'pass'>;

export type InventoryTriageDirection = 'Input' | 'Output';

export type InventoryTriageFlowType =
  'Product' | 'Waste' | 'Elementary' | 'Other';

export type InventoryTriageAmount = number | string;

export type InventoryTriageReference = Readonly<Record<string, unknown>>;

export type InventoryTriageSubject = {
  kind: 'process' | 'flow';
  id: string;
  version: string;
};

export type InventoryTriageRule =
  | 'reference_unresolved'
  | 'elementary_reference_policy'
  | 'reference_direction_conflict'
  | 'freight_reference_scale'
  | 'technosphere_impact_property'
  | 'isotope_mass_mismatch'
  | 'reagent_on_emission_interface'
  | 'ground_particulate_compartment'
  | 'land_destination_direction'
  | 'water_intake_scale'
  | 'water_intake_unclosed'
  | 'reference_evidence_unresolved';

export type InventoryTriagePropertyEvidence = {
  name: string;
  unit?: string;
  pointer?: string;
  value?: InventoryTriageReference;
  /** Additional enclosing/identity preimage tests protecting FlowProperty repairs. */
  contextPreimages?: readonly InventoryTriageOperation[];
};

export type InventoryTriageLiquidKind =
  'freshwater' | 'seawater' | 'brine' | 'effluent';

export type InventoryTriageBoundary =
  | 'seawater'
  | 'biological_growth'
  | 'brine'
  | 'concentration'
  | 'refining'
  | 'high_purity'
  | 'high_energy';

export type InventoryFlowEvidence = {
  subject: { kind: 'flow'; id: string; version: string };
  type: InventoryTriageFlowType;
  unit: string;
  name?: string;
  property?: InventoryTriagePropertyEvidence;
  compartment?:
    | 'upper_air'
    | 'standard_air'
    | 'indoor_air'
    | 'emission'
    | 'land_transformation'
    | 'resource';
  particle?: 'PM2.5' | 'PM10';
  land?: 'From' | 'To';
  liquid?: InventoryTriageLiquidKind;
  characterizedDirection?: InventoryTriageDirection;
  /** Explicit caller-supplied conflict flag (e.g. from cross-corpus checks). */
  dimensionalConflict?: boolean;
};

export type InventoryExchangeEvidence = {
  id: string;
  /** Raw scalar value stored at `@dataSetInternalID` when different from `id` (e.g. numeric `0`). */
  rawId?: string | number;
  pointer: string;
  /** Pointer to the exact `referenceToFlowDataSet` object (handles singleton vs array). */
  flowReferencePointer?: string;
  flow: InventoryFlowEvidence;
  flowReference: InventoryTriageReference;
  direction: InventoryTriageDirection;
  comment?: string;
  meanAmount?: InventoryTriageAmount;
  resultingAmount?: InventoryTriageAmount;
  referenceToVariable?: string;
  /** Explicit signal when raw amount or variable fields are present with malformed non-scalar types. */
  rawAmountInvalid?: boolean;
  /** Optional explicit release-context classification when known locally. */
  releaseContext?: 'ground_clear' | 'uncertain';
  /** Optional explicit conflict signal from upstream callers/heuristics. */
  roleConflict?: 'reagent_on_emission';
  /** Optional enclosing/authorizing preimage tests (e.g. full raw exchange object). */
  contextPreimages?: readonly InventoryTriageOperation[];
};

export type InventoryStandardAirCandidate = {
  flow: InventoryFlowEvidence;
  reference: InventoryTriageReference;
};

export type InventoryProcessTriageInput = {
  subject: { kind: 'process'; id: string; version: string };
  referenceId: string | null;
  /** Explicit signal when raw input contains non-unique quantitative reference IDs. */
  referenceAmbiguous?: boolean;
  /** Explicit signal when quantitative reference `@type` is non-flow (e.g. Production period). */
  referenceMode?: 'reference_flows' | 'non_flow';
  exchanges: readonly InventoryExchangeEvidence[];
  authoredBasis?: string;
  /** Optional process name used for physical boundary context without altering authored freight basis. */
  processName?: string;
  activity?: 'ground' | 'aviation';
  boundary?: InventoryTriageBoundary;
  numberOfItems?: InventoryTriageReference;
  standardAir?: readonly InventoryStandardAirCandidate[];
  /** Additional occupied Output flow keys `(id@version)` discovered in raw exchanges before resolution. */
  occupiedOutputFlowKeys?: readonly string[];
  /** Duplicate exchange internal IDs discovered in raw exchanges before resolution. */
  duplicateExchangeIds?: readonly string[];
  /** Explicit signal when one or more raw process exchanges could not be resolved. */
  hasUnresolvedExchanges?: boolean;
  /** Complete exchange-collection preimages protecting closure-based repairs. */
  waterClosurePreimages?: readonly InventoryTriageOperation[];
  /** Explicit signal when raw process identity/reference/exchange preimages are incomplete. */
  waterClosurePreimageIncomplete?: boolean;
  /** Additional exact-flow observations supplied by caller (e.g. other datasets). */
  otherFlowUses?: readonly InventoryExchangeEvidence[];
  /** Authorizing process-level preimages (subject identity, quantitativeReference, etc.). */
  contextPreimages?: readonly InventoryTriageOperation[];
};

export type InventoryFlowTriageInput = {
  subject: { kind: 'flow'; id: string; version: string };
  flow: InventoryFlowEvidence;
  numberOfItems?: InventoryTriageReference;
  /** Additional exact-flow observations supplied by caller. */
  otherFlowUses?: readonly InventoryExchangeEvidence[];
  /** Authorizing flow-level preimages (subject identity, typeOfDataSet, etc.). */
  contextPreimages?: readonly InventoryTriageOperation[];
};

export type InventoryTriageInput =
  InventoryProcessTriageInput | InventoryFlowTriageInput;

export type InventoryTriageOperation = {
  op: 'test' | 'replace';
  path: string;
  value: unknown;
};

export type InventoryTriageFindingEvidence = {
  exchange_ids: readonly string[];
  detail: string;
  reference_exchange?: string;
  structured?: Readonly<Record<string, unknown>>;
  authored?: Readonly<Record<string, unknown>>;
};

export type InventoryTriageFinding = {
  rule: InventoryTriageRule;
  state: InventoryTriageFindingState;
  subject: InventoryTriageSubject;
  evidence: InventoryTriageFindingEvidence;
  operations: readonly InventoryTriageOperation[];
};

export type InventoryTriageReport = {
  contract: typeof INVENTORY_TRIAGE_CONTRACT;
  subject: InventoryTriageSubject;
  state: InventoryTriageState;
  findings: readonly InventoryTriageFinding[];
};

export type ApplyInventoryTriageResult<T> =
  | {
      applied: true;
      document: T;
      appliedOperations: number;
    }
  | {
      applied: false;
      reason:
        | 'empty_operations'
        | 'invalid_pointer'
        | 'path_missing'
        | 'preimage_mismatch'
        | 'missing_preimage'
        | 'unsupported_operation';
      failedOperationIndex: number;
      path: string;
    };

export type TidasInventoryTriageOptions = {
  /** Raw TIDAS Process or Flow dataset document. */
  document: Record<string, unknown>;
  /** Exact resolved reference documents (Flow, FlowProperty, UnitGroup). */
  referenceDocuments?: readonly Record<string, unknown>[];
  /** Optional complete GlobalReference for `Number of items` count repairs. */
  numberOfItemsReference?: InventoryTriageReference;
  /** Optional activity classification for particulate compartment remapping. */
  activity?: 'ground' | 'aviation';
  /** Optional physical boundary exemption for unit-aware liquid-water closure. */
  boundary?: InventoryTriageBoundary;
  /** Optional standard-air target Flow documents (must compose valid complete GlobalReference). */
  standardAirFlowDocuments?: readonly Record<string, unknown>[];
  /** Optional map of exact Flow `uuid@version` -> characterized direction for land transformation. */
  characterizedDirections?: Readonly<Record<string, InventoryTriageDirection>>;
  /** Optional additional exact-flow uses supplied by caller for conflict screening. */
  otherFlowUses?: readonly InventoryExchangeEvidence[];
};

const AMOUNT_FIELDS = ['meanAmount', 'resultingAmount'] as const;
const REFERENCE_FIELD = 'referenceToFlowDataSet';
const EXCHANGE_ID_FIELD = '@dataSetInternalID';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const VERSION_PATTERN = /^\d{2}\.\d{2}(?:\.\d{3})?$/u;

const IMPACT_PROPERTY_PATTERN =
  /\b(?:ctue|ctuh)\b|comparative\s+toxic|ecotoxicity|toxicity\s+equivalen|human\s+toxicity/iu;

// Complete signed numeric + t*km token scanner on whitespace-normalized text (linear-time, no backtracking).
const TKM_TOKEN_PATTERN =
  /(?<![\d.+-])(?:([+-]?(?:\d+(?:\.\d+)?|\.\d+)) ?|(?:per ))(?:t|tonne|tonnes|metric tonne|metric tonnes)(?: ?[*·⋅×-] ?| )km(?![\p{L}\p{N}/])|(?<![\d.+-])(?:([+-]?(?:\d+(?:\.\d+)?|\.\d+)) ?|(?:per ))tonne[- ]kilomet(?:re|er)s?(?![\p{L}\p{N}/])/giu;

const KGKM_ANY_MENTION_PATTERN =
  /(?<![\p{L}])(?:kg(?: ?[*·⋅×-] ?| )km|kilogram[- ]kilomet(?:re|er)s?)(?![\p{L}\p{N}/])/iu;

const REAGENT_COMMENT_PATTERN =
  /\b(?:reagent|solvent|consumed\s+as|reactant|feedstock)\b/iu;

const CLEAR_GROUND_RELEASE_PATTERN =
  /\b(?:emission|emissions|released|stack|ground[- ]level)\b/iu;

const UNCERTAIN_RELEASE_PATTERN =
  /\b(?:collected\s+dust|unknown\s+medium|medium\s+unknown|uncertain|unknown|unverified|captured|possibly|maybe|not\s+released|no\s+emission|unspecified\s+compartment)\b/iu;

const RADIOACTIVITY_UNIT_PATTERN = /^(?:[kmgμu]?bq|[mμu]?ci)$/iu;
const RADIOACTIVITY_PROPERTY_PATTERN =
  /\b(?:radioactiv|radionuclide|nuclide\s+activity|activity\s*\(\s*radioactiv)/iu;
const MASS_UNIT_PATTERN = /^(?:kg|g|mg|ug|μg|t|tonne|tonnes)$/iu;
const KG_UNIT_PATTERN = /^kg$/iu;
const TONNE_UNIT_PATTERN = /^(?:t|tonne|tonnes)$/iu;
const LITER_UNIT_PATTERN = /^(?:l|litres?|liters?)$/iu;
const GRAM_UNIT_PATTERN = /^g$/iu;
const M3_UNIT_PATTERN = /^(?:m3|m³|cubic met(?:re|er)s?)$/iu;
const ANCILLARY_NON_MATERIAL_UNIT_PATTERN =
  /^(?:[kmg]?j|[kmg]?wh|wh|btu|kcal|km|m|m(?:\^?2|²)(?: ?[*·⋅×-]? ?a)?|ha|s|min|hr?|d|a|yr|kg(?: ?[*·⋅×-] ?| )km|t(?: ?[*·⋅×-] ?| )km|item\(s\)|items?|p|unit|units|piece|pieces|[kmgμu]?bq|[mμu]?ci)$/iu;

const WATER_BOUNDARY_ALLOWLIST = new Set<InventoryTriageBoundary>([
  'seawater',
  'biological_growth',
  'brine',
  'concentration',
  'refining',
  'high_purity',
  'high_energy',
]);

const WATER_BOUNDARY_TEXT_PATTERN =
  /\b(?:desalinat(?:ion|ed|ing|e)?|seawater|sea\s+water|biological\s+growth|microalgae|ferment(?:ation|ing|ed)?|cultivat(?:ion|ing|ed)?|brine|concentrat(?:ion|ing|ed|or)?|refin(?:ing|ery|eries)|high[- ]purity|ultrapure|ultra[- ]pure|semiconductor|high[- ]energy)\b/iu;

const NON_LIQUID_OR_SERVICE_WATER_PATTERN =
  /\b(?:steam|vapou?r|vapor|gas(?:eous)?|solid|frozen|ice|snow|heavy\s+water|peroxide|waterborne|waterproof|water[- ]based|treatment|service|distribution|supply\s+network|infrastructure|pipeline|pump|heater|cooler|bottle|tank)\b/iu;
const WATER_FAMILY_PATTERN =
  /\b(?:water|freshwater|groundwater|seawater|rainwater|wastewater|brine|effluent|leachate|sewage)\b/iu;
const BRINE_NAME_PATTERN = /\b(?:brine|salt,\s*sole)\b/iu;
const SEAWATER_NAME_PATTERN =
  /\b(?:seawater|sea\s+water|ocean\s+water|saline|saltwater|salt\s+water|salt|brackish|ocean|marine)\b/iu;
const EFFLUENT_NAME_PATTERN =
  /\b(?:wastewater|waste\s+water|effluent|leachate|sewage)\b/iu;
const FRESHWATER_POSITIVE_NAME_PATTERN =
  /\b(?:fresh\s*water|ground\s*water|tap\s+water|drinking\s+water|potable\s+water|surface\s+water|river\s+water|lake\s+water|well\s+water|rain\s*water|deionis(?:ed)?\s+water|deionized\s+water|demineralis(?:ed)?\s+water|demineralized\s+water|distilled\s+water|ultrapure\s+water|cooling\s+water|process\s+water|municipal\s+water)\b|^water(?:\s*,\s*(?:river|lake|well|surface|ground|unspecified(?:\s+natural\s+origin)?|cooling|turbine|fresh|tap|drinking|potable|rain|deionis(?:ed)?|deionized|demineralis(?:ed)?|demineralized|distilled|ultrapure|process|municipal|in\s+ground|liquid).*)?$|^water$/iu;
const MASS_PROPERTY_PATTERN = /^mass\b|\bmass\s*\(/iu;
const RADIONUCLIDE_KEYWORD_PATTERN =
  /\b(?:radon|radium|uranium|thorium|cesium|caesium|strontium|tritium|carbon-14|cobalt-60|iodine-131|plutonium|americium|krypton-85|xenon-133|potassium-40|polonium|actinium|barium-140|ruthenium-106|radioactive|radionuclide)\b/iu;
const ISOTOPE_SYMBOL_PATTERN =
  /\b(?:(?:Ra|Rn|U|Th|Cs|Sr|Co|I|Pu|Am|Kr|Xe|Po|Ac|Ba|Ru|H|C|K)-(?:[1-9]\d{0,2}m?)|(?:[1-9]\d{0,2}m?)-(?:Ra|Rn|U|Th|Cs|Sr|Co|I|Pu|Am|Kr|Xe|Po|Ac|Ba|Ru|H|C|K))\b/u;
const ACTIVITY_MENTION_PATTERN =
  /(?<![\d.+-])\d+(?:\.\d+)?\s*(?:[kmgμu]?bq|[mμu]?ci)(?![\p{L}\p{N}/])/iu;
const MASS_MENTION_PATTERN =
  /(?<![\d.+-])\d+(?:\.\d+)?\s*(?:kg|g|mg|t)(?![\p{L}\p{N}*/·⋅×-])/iu;
const COUNT_UNIT_PATTERN = /^(?:item\(s\)|items?|p|unit|units|piece|pieces)$/iu;
const KG_KM_UNIT_PATTERN = /^kg(?: ?[*·⋅×-] ?| )km$/iu;
const M2_UNIT_PATTERN = /^m(?:\^?2|²)$/iu;
// Unicode-safe dimensional unit mention guard (handles m³, m², g, mg, kg, L, etc.)
const NON_COUNT_DIMENSIONAL_COMMENT_PATTERN =
  /(?<![\d.+-])\d+(?:\.\d+)?\s*(?:m[³3]|m[²2]|cm[³3]|kg|mg|g|ml|l|litres?|liters?|mj|kwh|t|tonnes?)(?![\p{L}\p{N}/])/iu;

const STATE_PRECEDENCE: readonly InventoryTriageState[] = [
  'review_required',
  'deterministic_fix_hint',
  'advisory_log',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeJsonPointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function parseJsonPointer(pointer: string): string[] | null {
  if (!pointer.startsWith('/') || /~(?![01])/u.test(pointer)) return null;
  const parts = pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  if (
    parts.some(
      (part) =>
        part === '__proto__' || part === 'prototype' || part === 'constructor'
    )
  ) {
    return null;
  }
  return parts;
}

function isSameOrAncestorPointer(
  candidateAncestor: string,
  targetPath: string
): boolean {
  return (
    candidateAncestor === targetPath ||
    targetPath.startsWith(`${candidateAncestor}/`)
  );
}

function readPointerTarget(
  root: unknown,
  parts: readonly string[]
): { exists: boolean; parent: unknown; key: string; value: unknown } {
  let parent: unknown = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const segment = parts[i]!;
    if (Array.isArray(parent)) {
      if (!/^(0|[1-9]\d*)$/u.test(segment)) {
        return { exists: false, parent: null, key: segment, value: undefined };
      }
      const idx = Number(segment);
      if (idx < 0 || idx >= parent.length) {
        return { exists: false, parent: null, key: segment, value: undefined };
      }
      parent = parent[idx];
    } else if (isRecord(parent) && Object.hasOwn(parent, segment)) {
      parent = parent[segment];
    } else {
      return { exists: false, parent: null, key: segment, value: undefined };
    }
  }
  const key = parts[parts.length - 1]!;
  if (Array.isArray(parent)) {
    if (!/^(0|[1-9]\d*)$/u.test(key)) {
      return { exists: false, parent, key, value: undefined };
    }
    const idx = Number(key);
    if (idx < 0 || idx >= parent.length) {
      return { exists: false, parent, key, value: undefined };
    }
    return { exists: true, parent, key, value: parent[idx] };
  }
  if (isRecord(parent) && Object.hasOwn(parent, key)) {
    return { exists: true, parent, key, value: parent[key] };
  }
  return { exists: false, parent, key, value: undefined };
}

function flowKey(flow: Pick<InventoryFlowEvidence, 'subject'>): string {
  return refCompositeKey(flow.subject.id, flow.subject.version);
}

function refCompositeKey(uuid: string, version: string): string {
  return `${uuid.trim().toLowerCase()}@${version.trim()}`;
}

function normalizeDecimalSignature(
  value: unknown
): { coefficient: string; exponent: bigint } | null {
  if (
    typeof value !== 'string' &&
    !(typeof value === 'number' && Number.isFinite(value))
  ) {
    return null;
  }
  const token = String(value).trim();
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/u.exec(token);
  if (!match || match[0] !== token || !(match[2] || match[3])) return null;
  const fraction = match[3] ?? '';
  const digits = (match[2] + fraction).replace(/^0+/u, '');
  if (!digits) return { coefficient: '0', exponent: 0n };
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return {
    coefficient: (match[1] === '-' ? '-' : '') + digits.slice(0, end),
    exponent:
      BigInt(match[4] ?? '0') + BigInt(digits.length - end - fraction.length),
  };
}

function decimalSignatureKey(
  sig: { coefficient: string; exponent: bigint } | null
): string | null {
  if (!sig) return null;
  return `${sig.coefficient}e${sig.exponent.toString()}`;
}

type ExactDecimal = { coeff: bigint; exp: bigint };

const MAX_DECIMAL_EXPONENT_ABS = 100n;

function parseExactDecimal(value: unknown): ExactDecimal | null {
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)))
  ) {
    return null;
  }
  const sig = normalizeDecimalSignature(value);
  if (!sig) return null;
  if (
    sig.exponent > MAX_DECIMAL_EXPONENT_ABS ||
    sig.exponent < -MAX_DECIMAL_EXPONENT_ABS
  ) {
    return null;
  }
  return { coeff: BigInt(sig.coefficient), exp: sig.exponent };
}

function pow10(n: bigint): bigint {
  let result = 1n;
  for (let i = 0n; i < n; i++) result *= 10n;
  return result;
}

function alignDecimals(
  a: ExactDecimal,
  b: ExactDecimal
): [bigint, bigint, bigint] {
  const minExp = a.exp < b.exp ? a.exp : b.exp;
  const aScaled = a.coeff * pow10(a.exp - minExp);
  const bScaled = b.coeff * pow10(b.exp - minExp);
  return [aScaled, bScaled, minExp];
}

function addExactDecimals(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const [as, bs, minExp] = alignDecimals(a, b);
  return { coeff: as + bs, exp: minExp };
}

function compareExactDecimals(a: ExactDecimal, b: ExactDecimal): number {
  const [as, bs] = alignDecimals(a, b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function matchWaterMass(a: ExactDecimal, b: ExactDecimal): boolean {
  const [as, bs] = alignDecimals(a, b);
  const diff = absBigInt(as - bs);
  const scale = absBigInt(as) > absBigInt(bs) ? absBigInt(as) : absBigInt(bs);
  return diff * 10_000_000_000n <= scale;
}

function formatExactDecimalText(dec: ExactDecimal): string {
  if (dec.coeff === 0n) return '0';
  const negative = dec.coeff < 0n;
  let digits = absBigInt(dec.coeff).toString();
  let exp = dec.exp;
  while (digits.endsWith('0') && digits.length > 1) {
    digits = digits.slice(0, -1);
    exp += 1n;
  }
  let text: string;
  if (exp >= 0n) {
    text = digits + '0'.repeat(Number(exp));
  } else {
    const shift = Number(-exp);
    if (shift >= digits.length) {
      text = `0.${'0'.repeat(shift - digits.length)}${digits}`;
    } else {
      text = `${digits.slice(0, digits.length - shift)}.${digits.slice(digits.length - shift)}`;
    }
  }
  return negative ? `-${text}` : text;
}

function hasNonCountUomTag(comment: string): boolean {
  const lower = comment.toLowerCase();
  let cursor = 0;
  while (cursor < lower.length) {
    const start = lower.indexOf('[tg_io_uom_tag', cursor);
    if (start === -1) return false;
    let pos = start + '[tg_io_uom_tag'.length;
    while (pos < lower.length && /\s/u.test(lower[pos]!)) pos++;
    if (lower[pos] !== '=') {
      cursor = start + 1;
      continue;
    }
    const close = lower.indexOf(']', pos + 1);
    if (close === -1) return false;
    const tagUnit = lower.slice(pos + 1, close).trim();
    if (!tagUnit || !COUNT_UNIT_PATTERN.test(tagUnit)) {
      return true;
    }
    cursor = close + 1;
  }
  return false;
}

function convertLiquidOutletToKg(
  unit: string,
  amount: ExactDecimal
): ExactDecimal | null {
  const trimmed = unit.trim();
  if (KG_UNIT_PATTERN.test(trimmed)) return amount;
  if (M3_UNIT_PATTERN.test(trimmed)) {
    return { coeff: amount.coeff, exp: amount.exp + 3n };
  }
  if (TONNE_UNIT_PATTERN.test(trimmed)) {
    return { coeff: amount.coeff, exp: amount.exp + 3n };
  }
  if (LITER_UNIT_PATTERN.test(trimmed)) return amount;
  if (GRAM_UNIT_PATTERN.test(trimmed)) {
    return { coeff: amount.coeff, exp: amount.exp - 3n };
  }
  return null;
}

function formatDecimalForOriginalAmount(
  original: InventoryTriageAmount,
  dec: ExactDecimal
): { ok: true; value: InventoryTriageAmount } | { ok: false } {
  if (dec.coeff <= 0n) return { ok: false };
  const text = formatExactDecimalText(dec);
  if (typeof original === 'string') {
    const parsedBack = parseExactDecimal(text);
    if (!parsedBack || parsedBack.coeff <= 0n) return { ok: false };
    if (compareExactDecimals(parsedBack, dec) !== 0) return { ok: false };
    return { ok: true, value: text };
  }
  if (
    !Number.isFinite(original) ||
    (Number.isInteger(original) && !Number.isSafeInteger(original))
  ) {
    return { ok: false };
  }
  const asNum = Number(text);
  if (
    !Number.isFinite(asNum) ||
    asNum <= 0 ||
    (Number.isInteger(asNum) && !Number.isSafeInteger(asNum))
  ) {
    return { ok: false };
  }
  const parsedBack = parseExactDecimal(asNum);
  if (!parsedBack || compareExactDecimals(parsedBack, dec) !== 0) {
    return { ok: false };
  }
  return { ok: true, value: asNum };
}

function classifyRowAmount(row: InventoryExchangeEvidence): {
  kind: 'positive' | 'zero' | 'negative' | 'invalid';
  value: ExactDecimal | null;
} {
  if (row.rawAmountInvalid === true) {
    return { kind: 'invalid', value: null };
  }
  if (
    row.referenceToVariable !== undefined &&
    row.referenceToVariable.trim() !== ''
  ) {
    return { kind: 'invalid', value: null };
  }
  const hasMean = row.meanAmount !== undefined;
  const hasRes = row.resultingAmount !== undefined;
  if (!hasMean && !hasRes) return { kind: 'invalid', value: null };
  const meanDec = hasMean ? parseExactDecimal(row.meanAmount) : null;
  const resDec = hasRes ? parseExactDecimal(row.resultingAmount) : null;
  if ((hasMean && !meanDec) || (hasRes && !resDec))
    return { kind: 'invalid', value: null };
  if (hasMean && hasRes && compareExactDecimals(meanDec!, resDec!) !== 0) {
    return { kind: 'invalid', value: null };
  }
  const value = resDec ?? meanDec!;
  if (value.coeff === 0n) return { kind: 'zero', value };
  if (value.coeff > 0n) return { kind: 'positive', value };
  return { kind: 'negative', value };
}

function isExactPositiveDecimal(value: unknown): boolean {
  const sig = normalizeDecimalSignature(value);
  return (
    sig !== null && sig.coefficient !== '0' && !sig.coefficient.startsWith('-')
  );
}

function isExactDecimalOne(value: unknown): boolean {
  const sig = normalizeDecimalSignature(value);
  return sig !== null && sig.coefficient === '1' && sig.exponent === 0n;
}

function hasReferenceVariable(row: InventoryExchangeEvidence): boolean {
  return (
    row.referenceToVariable !== undefined &&
    row.referenceToVariable.trim() !== ''
  );
}

function hasConsistentPositiveAmount(row: InventoryExchangeEvidence): boolean {
  if (row.rawAmountInvalid === true || hasReferenceVariable(row)) return false;
  const rawPrimary = row.resultingAmount ?? row.meanAmount;
  if (!isExactPositiveDecimal(rawPrimary)) return false;
  if (row.meanAmount !== undefined && row.resultingAmount !== undefined) {
    if (
      findProcessExchangeAmountConflict({
        meanAmount: row.meanAmount,
        resultingAmount: row.resultingAmount,
        referenceToVariable: row.referenceToVariable,
      }) !== undefined
    ) {
      return false;
    }
    return (
      isExactPositiveDecimal(row.meanAmount) &&
      isExactPositiveDecimal(row.resultingAmount)
    );
  }
  return true;
}

function dedupeOperations(
  operations: readonly InventoryTriageOperation[]
): InventoryTriageOperation[] {
  const result: InventoryTriageOperation[] = [];
  for (const op of operations) {
    const cloned: InventoryTriageOperation = {
      op: op.op,
      path: op.path,
      value: structuredClone(op.value),
    };
    if (
      cloned.op === 'test' &&
      result.some(
        (existing) =>
          existing.op === 'test' &&
          existing.path === cloned.path &&
          jsonValuesEqual(existing.value, cloned.value)
      )
    ) {
      continue;
    }
    result.push(cloned);
  }
  return result;
}

function exchangePreimages(
  row: InventoryExchangeEvidence
): InventoryTriageOperation[] {
  const refPath =
    row.flowReferencePointer ?? `${row.pointer}/${REFERENCE_FIELD}`;
  const operations: InventoryTriageOperation[] = [
    ...(row.contextPreimages ?? []),
    {
      op: 'test',
      path: `${row.pointer}/${EXCHANGE_ID_FIELD}`,
      value: row.rawId ?? row.id,
    },
    {
      op: 'test',
      path: refPath,
      value: structuredClone(row.flowReference),
    },
    {
      op: 'test',
      path: `${row.pointer}/exchangeDirection`,
      value: row.direction,
    },
  ];
  for (const field of AMOUNT_FIELDS) {
    const oldValue = row[field];
    if (oldValue !== undefined) {
      operations.push({
        op: 'test',
        path: `${row.pointer}/${field}`,
        value: oldValue,
      });
    }
  }
  return dedupeOperations(operations);
}

function exchangeAmountReplaceOperations(
  row: InventoryExchangeEvidence,
  nextAmount: number,
  extraPreimages: readonly InventoryTriageOperation[] = []
): InventoryTriageOperation[] {
  const operations: InventoryTriageOperation[] = [
    ...extraPreimages,
    ...exchangePreimages(row),
  ];
  for (const field of AMOUNT_FIELDS) {
    const oldValue = row[field];
    if (oldValue !== undefined) {
      operations.push({
        op: 'replace',
        path: `${row.pointer}/${field}`,
        value: typeof oldValue === 'string' ? String(nextAmount) : nextAmount,
      });
    }
  }
  return dedupeOperations(operations);
}

function exchangeFieldReplaceOperations(
  row: InventoryExchangeEvidence,
  fieldPath: string,
  nextValue: unknown,
  extraPreimages: readonly InventoryTriageOperation[] = []
): InventoryTriageOperation[] {
  return dedupeOperations([
    ...extraPreimages,
    ...exchangePreimages(row),
    { op: 'replace', path: fieldPath, value: structuredClone(nextValue) },
  ]);
}

function isImpactProperty(property: InventoryTriagePropertyEvidence): boolean {
  return (
    IMPACT_PROPERTY_PATTERN.test(property.name) ||
    (property.unit !== undefined && IMPACT_PROPERTY_PATTERN.test(property.unit))
  );
}

function isCompleteGlobalReference(
  ref: InventoryTriageReference | undefined
): boolean {
  if (!ref || !isRecord(ref)) return false;
  const type = ref['@type'];
  const id = ref['@refObjectId'];
  const version = ref['@version'];
  const uri = ref['@uri'];
  const desc = ref['common:shortDescription'];
  if (
    typeof type !== 'string' ||
    !type.trim() ||
    typeof id !== 'string' ||
    !UUID_PATTERN.test(id.trim()) ||
    typeof version !== 'string' ||
    !VERSION_PATTERN.test(version.trim()) ||
    typeof uri !== 'string' ||
    !uri.trim()
  ) {
    return false;
  }
  if (Array.isArray(desc)) {
    return (
      desc.length > 0 &&
      desc.every(
        (entry) =>
          isRecord(entry) &&
          typeof entry['@xml:lang'] === 'string' &&
          entry['@xml:lang'].trim() !== '' &&
          typeof entry['#text'] === 'string' &&
          entry['#text'].trim() !== ''
      )
    );
  }
  if (isRecord(desc)) {
    return (
      typeof desc['@xml:lang'] === 'string' &&
      desc['@xml:lang'].trim() !== '' &&
      typeof desc['#text'] === 'string' &&
      desc['#text'].trim() !== ''
    );
  }
  return false;
}

function analyzeAuthoredFreightBasis(text: string): {
  mentionsTkm: boolean;
  hasExactOneTkm: boolean;
  hasConflictingQuantityOrUnit: boolean;
} {
  const normalized = text.trim().replace(/\s+/gu, ' ');
  if (!normalized) {
    return {
      mentionsTkm: false,
      hasExactOneTkm: false,
      hasConflictingQuantityOrUnit: false,
    };
  }
  const hasKgKm = KGKM_ANY_MENTION_PATTERN.test(normalized);
  let mentionsTkm = false;
  let hasExactOneTkm = false;
  let hasNonOneTkm = false;
  TKM_TOKEN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TKM_TOKEN_PATTERN.exec(normalized)) !== null) {
    mentionsTkm = true;
    const rawNum = match[1] ?? match[2];
    if (rawNum === undefined) {
      // `per t*km` implies 1 t*km
      hasExactOneTkm = true;
    } else if (isExactDecimalOne(rawNum)) {
      hasExactOneTkm = true;
    } else {
      hasNonOneTkm = true;
    }
  }
  return {
    mentionsTkm,
    hasExactOneTkm,
    hasConflictingQuantityOrUnit: hasKgKm || hasNonOneTkm,
  };
}

function detectIsotopeMassMismatch(
  flow: InventoryFlowEvidence,
  comment?: string
): { detail: string; structured: Record<string, unknown> } | null {
  const unit = flow.unit.trim();
  const propName = flow.property?.name?.trim() ?? '';
  const propUnit = flow.property?.unit?.trim() ?? unit;
  const flowName = flow.name ?? '';

  const unitIsActivity = RADIOACTIVITY_UNIT_PATTERN.test(unit);
  const unitIsMass = MASS_UNIT_PATTERN.test(unit);
  const propIsActivity =
    RADIOACTIVITY_PROPERTY_PATTERN.test(propName) ||
    RADIOACTIVITY_UNIT_PATTERN.test(propUnit);
  const propIsMass =
    MASS_PROPERTY_PATTERN.test(propName) || MASS_UNIT_PATTERN.test(propUnit);

  if (propIsActivity && unitIsMass) {
    return {
      detail:
        'Radioactivity flow property is paired with a mass unit; confirm isotope activity vs mass basis without inventing a specific-activity factor.',
      structured: {
        property: propName || propUnit,
        unit,
      },
    };
  }
  if (propIsMass && unitIsActivity) {
    return {
      detail:
        'Mass flow property is paired with a radioactivity unit; confirm isotope activity vs mass basis without inventing a specific-activity factor.',
      structured: {
        property: propName || propUnit,
        unit,
      },
    };
  }
  const hasRadionuclideName =
    RADIONUCLIDE_KEYWORD_PATTERN.test(flowName) ||
    ISOTOPE_SYMBOL_PATTERN.test(flowName);
  if (
    hasRadionuclideName &&
    unitIsMass &&
    comment !== undefined &&
    ACTIVITY_MENTION_PATTERN.test(comment)
  ) {
    return {
      detail:
        'Radionuclide exchange comment specifies radioactivity units while the referenced flow is mass-based; verify specific-activity provenance before converting.',
      structured: { flow_name: flowName, unit },
    };
  }
  if (
    hasRadionuclideName &&
    unitIsActivity &&
    comment !== undefined &&
    MASS_MENTION_PATTERN.test(comment)
  ) {
    return {
      detail:
        'Radionuclide exchange comment specifies mass units while the referenced flow is radioactivity-based; verify specific-activity provenance before converting.',
      structured: { flow_name: flowName, unit },
    };
  }
  return null;
}

function aggregateState(
  findings: readonly InventoryTriageFinding[]
): InventoryTriageState {
  for (const candidate of STATE_PRECEDENCE) {
    if (findings.some((finding) => finding.state === candidate)) {
      return candidate;
    }
  }
  return 'pass';
}

function evaluateFlowLevelChecks(params: {
  flow: InventoryFlowEvidence;
  exchangeIds: readonly string[];
  allUses: readonly InventoryExchangeEvidence[];
  numberOfItems?: InventoryTriageReference;
  contextPreimages?: readonly InventoryTriageOperation[];
  findings: InventoryTriageFinding[];
  comments?: readonly string[];
}): void {
  const {
    flow,
    exchangeIds,
    allUses,
    numberOfItems,
    contextPreimages,
    findings,
    comments = [],
  } = params;
  const key = flowKey(flow);
  const property = flow.property;

  if (flow.type !== 'Elementary' && property && isImpactProperty(property)) {
    const matchingUses = allUses.filter((use) => flowKey(use.flow) === key);
    // Aggregate dimensionalConflict across ALL exact-flow observations (order-independent).
    const hasUnitCommentConflict = matchingUses.some(
      (use) =>
        (use.comment !== undefined &&
          (NON_COUNT_DIMENSIONAL_COMMENT_PATTERN.test(use.comment) ||
            hasNonCountUomTag(use.comment))) ||
        (use.flow.unit.trim() !== '' &&
          !COUNT_UNIT_PATTERN.test(use.flow.unit.trim()))
    );
    const hasFlagConflict =
      flow.dimensionalConflict === true ||
      matchingUses.some((use) => use.flow.dimensionalConflict === true);
    const hasConflict = hasFlagConflict || hasUnitCommentConflict;

    if (
      COUNT_UNIT_PATTERN.test(flow.unit.trim()) &&
      numberOfItems !== undefined &&
      property.pointer !== undefined &&
      property.value !== undefined &&
      !hasConflict
    ) {
      findings.push({
        rule: 'technosphere_impact_property',
        state: 'deterministic_fix_hint',
        subject: structuredClone(flow.subject),
        evidence: {
          exchange_ids: [...exchangeIds],
          detail:
            'Non-elementary count flow uses a toxicity impact property; replace with the exact Number of items property reference.',
          structured: {
            flow_type: flow.type,
            unit: flow.unit,
            property: property.name,
          },
        },
        operations: dedupeOperations([
          ...(contextPreimages ?? []),
          ...(property.contextPreimages ?? []),
          {
            op: 'test',
            path: property.pointer,
            value: structuredClone(property.value),
          },
          {
            op: 'replace',
            path: property.pointer,
            value: structuredClone(numberOfItems),
          },
        ]),
      });
    } else {
      findings.push({
        rule: 'technosphere_impact_property',
        state: 'review_required',
        subject: structuredClone(flow.subject),
        evidence: {
          exchange_ids: [...exchangeIds],
          detail: hasConflict
            ? 'Non-elementary flow carries an impact property and conflicting dimensional evidence; confirm the physical reference property before editing.'
            : 'Non-elementary flow carries an LCIA toxicity impact property; confirm the compatible physical reference property.',
          structured: {
            flow_type: flow.type,
            unit: flow.unit,
            property: property.name,
            dimensional_conflict: hasConflict,
          },
        },
        operations: [],
      });
    }
  }

  // Evaluate property-level isotope/mass mismatch once, plus any comment-level mismatch.
  const propIsotopeMismatch = detectIsotopeMassMismatch(flow);
  if (propIsotopeMismatch) {
    findings.push({
      rule: 'isotope_mass_mismatch',
      state: 'review_required',
      subject: structuredClone(flow.subject),
      evidence: {
        exchange_ids: [...exchangeIds],
        detail: propIsotopeMismatch.detail,
        structured: structuredClone(propIsotopeMismatch.structured),
      },
      operations: [],
    });
  } else {
    for (const comment of comments) {
      const commentMismatch = detectIsotopeMassMismatch(
        { ...flow, property: undefined },
        comment
      );
      if (commentMismatch) {
        findings.push({
          rule: 'isotope_mass_mismatch',
          state: 'review_required',
          subject: structuredClone(flow.subject),
          evidence: {
            exchange_ids: [...exchangeIds],
            detail: commentMismatch.detail,
            structured: structuredClone(commentMismatch.structured),
          },
          operations: [],
        });
        break;
      }
    }
  }
}

/**
 * Deterministic structural triage over normalized inventory evidence (`inventory_triage.v1`).
 * Never mutates inputs and performs zero I/O.
 */
export function analyzeInventoryTriage(
  input: InventoryTriageInput
): InventoryTriageReport {
  const findings: InventoryTriageFinding[] = [];

  if (input.subject.kind === 'flow') {
    const flowInput = input as InventoryFlowTriageInput;
    evaluateFlowLevelChecks({
      flow: flowInput.flow,
      exchangeIds: [],
      allUses: flowInput.otherFlowUses ?? [],
      numberOfItems: flowInput.numberOfItems,
      contextPreimages: flowInput.contextPreimages,
      findings,
    });
    return {
      contract: INVENTORY_TRIAGE_CONTRACT,
      subject: structuredClone(flowInput.subject),
      state: aggregateState(findings),
      findings,
    };
  }

  const processInput = input as InventoryProcessTriageInput;
  const subject = structuredClone(processInput.subject);
  const exchanges = processInput.exchanges;
  const processContextPreimages = processInput.contextPreimages ?? [];
  const exchangeIdCounts = new Map<string, number>();
  for (const row of exchanges) {
    exchangeIdCounts.set(row.id, (exchangeIdCounts.get(row.id) ?? 0) + 1);
  }
  const rawDuplicateExchangeIds = new Set<string>(
    processInput.duplicateExchangeIds ?? []
  );
  const hasUniqueExchangeId = (row: InventoryExchangeEvidence): boolean =>
    (exchangeIdCounts.get(row.id) ?? 0) === 1 &&
    !rawDuplicateExchangeIds.has(row.id);

  const addFinding = (
    rule: InventoryTriageRule,
    state: InventoryTriageFindingState,
    rows: readonly InventoryExchangeEvidence[],
    detail: string,
    operations: readonly InventoryTriageOperation[] = [],
    extraEvidence: Partial<
      Pick<
        InventoryTriageFindingEvidence,
        'reference_exchange' | 'structured' | 'authored'
      >
    > = {},
    target: InventoryTriageSubject = subject
  ) => {
    findings.push({
      rule,
      state,
      subject: structuredClone(target),
      evidence: {
        exchange_ids: rows.map((row) => row.id),
        detail,
        ...(extraEvidence.reference_exchange !== undefined
          ? { reference_exchange: extraEvidence.reference_exchange }
          : {}),
        ...(extraEvidence.structured !== undefined
          ? { structured: structuredClone(extraEvidence.structured) }
          : {}),
        ...(extraEvidence.authored !== undefined
          ? { authored: structuredClone(extraEvidence.authored) }
          : {}),
      },
      operations: dedupeOperations(operations),
    });
  };

  let reference: InventoryExchangeEvidence | undefined;
  if (processInput.referenceMode !== 'non_flow') {
    const references =
      processInput.referenceId === null
        ? []
        : exchanges.filter((row) => row.id === processInput.referenceId);

    if (processInput.referenceAmbiguous || references.length > 1) {
      addFinding(
        'reference_unresolved',
        'review_required',
        references,
        'Multiple exchanges share the declared quantitative reference internal ID.'
      );
    } else if (references.length === 0) {
      addFinding(
        'reference_unresolved',
        'advisory_log',
        [],
        'A unique quantitative reference exchange is required.'
      );
    } else {
      reference = references[0]!;
      const { flow, direction } = reference;
      if (flow.type === 'Elementary') {
        addFinding(
          'elementary_reference_policy',
          'review_required',
          [reference],
          'An elementary quantitative reference requires an explicit modeling policy.',
          [],
          {
            reference_exchange: reference.id,
            structured: { flow_type: flow.type, direction },
          }
        );
      } else if (
        (flow.type === 'Product' && direction === 'Input') ||
        (flow.type === 'Waste' && direction === 'Output')
      ) {
        addFinding(
          'reference_direction_conflict',
          'review_required',
          [reference],
          'The reference exchange direction conflicts with the ordinary Product/Output or Waste/Input provider contract.',
          [],
          {
            reference_exchange: reference.id,
            structured: { flow_type: flow.type, direction },
          }
        );
      } else if (
        KG_KM_UNIT_PATTERN.test(flow.unit.trim().replace(/\s+/gu, ' '))
      ) {
        const authoredText = [processInput.authoredBasis, reference.comment]
          .filter(
            (part): part is string => typeof part === 'string' && part !== ''
          )
          .join(' ');
        const freightBasis = analyzeAuthoredFreightBasis(authoredText);
        if (freightBasis.mentionsTkm) {
          const hasAmountConflict =
            reference.meanAmount !== undefined &&
            reference.resultingAmount !== undefined &&
            findProcessExchangeAmountConflict({
              meanAmount: reference.meanAmount,
              resultingAmount: reference.resultingAmount,
              referenceToVariable: reference.referenceToVariable,
            }) !== undefined;
          const anyFieldIsExactOne =
            isExactDecimalOne(reference.resultingAmount) ||
            isExactDecimalOne(reference.meanAmount);

          if (hasAmountConflict && anyFieldIsExactOne) {
            const rawAmount = reference.resultingAmount ?? reference.meanAmount;
            addFinding(
              'freight_reference_scale',
              'review_required',
              [reference],
              'Reference exchange meanAmount and resultingAmount conflict; resolve quantity inconsistency before scaling.',
              [],
              {
                reference_exchange: reference.id,
                structured: { amount: String(rawAmount), unit: 'kg*km' },
                authored: { amount: '1', unit: 't*km' },
              }
            );
          } else if (anyFieldIsExactOne && freightBasis.hasExactOneTkm) {
            const rawAmount = reference.resultingAmount ?? reference.meanAmount;
            const evidenceFields = {
              reference_exchange: reference.id,
              structured: { amount: String(rawAmount), unit: 'kg*km' },
              authored: { amount: '1', unit: 't*km' },
            };
            if (
              hasConsistentPositiveAmount(reference) &&
              isExactDecimalOne(rawAmount) &&
              !freightBasis.hasConflictingQuantityOrUnit
            ) {
              addFinding(
                'freight_reference_scale',
                'deterministic_fix_hint',
                [reference],
                'One tonne-kilometre equals 1,000 kg·km.',
                exchangeAmountReplaceOperations(
                  reference,
                  1_000,
                  processContextPreimages
                ),
                evidenceFields
              );
            } else {
              addFinding(
                'freight_reference_scale',
                'review_required',
                [reference],
                freightBasis.hasConflictingQuantityOrUnit
                  ? 'Authored freight basis declares conflicting units or quantities.'
                  : 'The authored basis conflicts with the reference amount fields or variable binding.',
                [],
                evidenceFields
              );
            }
          }
        }
      }
    }
  }

  const allUses = [...exchanges, ...(processInput.otherFlowUses ?? [])];
  const seenFlows = new Set<string>();

  // Precompute occupied Output flow keys from BOTH resolved exchanges and raw occupied keys.
  const occupiedOutputKeys = new Set<string>(
    (processInput.occupiedOutputFlowKeys ?? []).map((k) => k.toLowerCase())
  );
  for (const row of exchanges) {
    if (row.direction === 'Output') {
      occupiedOutputKeys.add(flowKey(row.flow));
    }
  }

  // First pass for flow-level checks and reagent checks; collect PM and land candidates
  // so multi-row contention (competing PM targets / non-1-to-1 land pairs) is detected globally!
  type PmCandidate = {
    row: InventoryExchangeEvidence;
    compatible: readonly InventoryStandardAirCandidate[];
    uniqueCandidate: InventoryStandardAirCandidate | undefined;
    isClearGround: boolean;
    hasExistingDuplicate: boolean;
  };
  const pmCandidates: PmCandidate[] = [];
  const landToCandidates: InventoryExchangeEvidence[] = [];
  const landFromCandidates: InventoryExchangeEvidence[] = [];

  for (const row of exchanges) {
    const { flow } = row;
    const key = flowKey(flow);

    if (!seenFlows.has(key)) {
      seenFlows.add(key);
      const matchingRows = exchanges.filter(
        (item) => flowKey(item.flow) === key
      );
      evaluateFlowLevelChecks({
        flow,
        exchangeIds: matchingRows.map((item) => item.id),
        allUses,
        numberOfItems: processInput.numberOfItems,
        findings,
        comments: matchingRows
          .map((item) => item.comment)
          .filter((c): c is string => typeof c === 'string' && c !== ''),
      });
    }

    if (row === reference || flow.type !== 'Elementary') continue;

    // Reagent consumption recorded on an elementary emission interface.
    if (
      row.direction === 'Input' &&
      (flow.compartment === 'emission' ||
        flow.compartment === 'upper_air' ||
        flow.compartment === 'standard_air' ||
        flow.compartment === 'indoor_air') &&
      (row.roleConflict === 'reagent_on_emission' ||
        (row.comment !== undefined &&
          REAGENT_COMMENT_PATTERN.test(row.comment)))
    ) {
      addFinding(
        'reagent_on_emission_interface',
        'review_required',
        [row],
        'Exchange records reagent/solvent consumption on an elementary emission interface; retain Input direction until technosphere flow identity is resolved.',
        [],
        {
          structured: {
            direction: row.direction,
            compartment: flow.compartment,
          },
        }
      );
      continue;
    }

    // Collect ground particulate candidates
    if (
      row.direction === 'Output' &&
      flow.compartment === 'upper_air' &&
      flow.particle !== undefined &&
      processInput.activity !== 'aviation'
    ) {
      const compatible = (processInput.standardAir ?? []).filter(
        (candidate) =>
          candidate.flow.type === 'Elementary' &&
          candidate.flow.compartment === 'standard_air' &&
          candidate.flow.particle === flow.particle &&
          KG_UNIT_PATTERN.test(candidate.flow.unit.trim()) &&
          KG_UNIT_PATTERN.test(flow.unit.trim())
      );
      const uniqueCandidate =
        compatible.length === 1 ? compatible[0] : undefined;
      const hasExistingDuplicate =
        uniqueCandidate !== undefined &&
        occupiedOutputKeys.has(flowKey(uniqueCandidate.flow));
      const comment = row.comment ?? '';
      const isClearGround =
        row.releaseContext === 'ground_clear' ||
        (row.releaseContext !== 'uncertain' &&
          processInput.activity === 'ground' &&
          CLEAR_GROUND_RELEASE_PATTERN.test(comment) &&
          !UNCERTAIN_RELEASE_PATTERN.test(comment));

      pmCandidates.push({
        row,
        compatible,
        uniqueCandidate,
        isClearGround,
        hasExistingDuplicate,
      });
      continue;
    }

    // Collect eligible non-bidirectional land transformation From/To candidates
    if (
      flow.compartment === 'land_transformation' &&
      M2_UNIT_PATTERN.test(flow.unit.trim()) &&
      row.direction === 'Input' &&
      hasConsistentPositiveAmount(row)
    ) {
      const sameFlowRows = exchanges.filter(
        (other) => flowKey(other.flow) === key
      );
      // Leave bidirectional / repeated same-flow pairs completely intact.
      if (sameFlowRows.length !== 1) continue;
      if (flow.land === 'To' && flow.characterizedDirection === 'Output') {
        landToCandidates.push(row);
      } else if (flow.land === 'From') {
        landFromCandidates.push(row);
      }
    }
  }

  // Resolve PM candidates with cross-row target reservation
  const proposedPmTargetCounts = new Map<string, number>();
  for (const cand of pmCandidates) {
    if (cand.uniqueCandidate) {
      const targetKey = flowKey(cand.uniqueCandidate.flow);
      proposedPmTargetCounts.set(
        targetKey,
        (proposedPmTargetCounts.get(targetKey) ?? 0) + 1
      );
    }
  }
  for (const cand of pmCandidates) {
    const {
      row,
      compatible,
      uniqueCandidate,
      isClearGround,
      hasExistingDuplicate,
    } = cand;
    const targetContended =
      uniqueCandidate !== undefined &&
      (proposedPmTargetCounts.get(flowKey(uniqueCandidate.flow)) ?? 0) > 1;
    if (
      uniqueCandidate !== undefined &&
      !hasExistingDuplicate &&
      !targetContended &&
      isClearGround
    ) {
      const refPath =
        row.flowReferencePointer ?? `${row.pointer}/${REFERENCE_FIELD}`;
      addFinding(
        'ground_particulate_compartment',
        'deterministic_fix_hint',
        [row],
        `Remap upper-atmosphere ${row.flow.particle} emission to the unique compatible standard-air target.`,
        exchangeFieldReplaceOperations(
          row,
          refPath,
          uniqueCandidate.reference,
          processContextPreimages
        ),
        {
          structured: {
            particle: row.flow.particle,
            from_compartment: row.flow.compartment,
            to_flow: uniqueCandidate.flow.subject,
          },
        }
      );
    } else {
      addFinding(
        'ground_particulate_compartment',
        'review_required',
        [row],
        hasExistingDuplicate || targetContended
          ? 'Compatible standard-air particulate flow is already occupied or claimed by multiple exchanges; confirm merge/retention manually.'
          : 'Confirm release compartment, particle size, and a unique unused standard-air target reference.',
        [],
        {
          structured: {
            particle: row.flow.particle,
            compatible_candidates: compatible.length,
            duplicate_target: hasExistingDuplicate,
            target_contended: targetContended,
            clear_ground_release: isClearGround,
          },
        }
      );
    }
  }

  // Resolve land transformation pairing with reciprocal 1-to-1 uniqueness per exact area
  const fromByArea = new Map<string, InventoryExchangeEvidence[]>();
  const toByArea = new Map<string, InventoryExchangeEvidence[]>();
  for (const fromRow of landFromCandidates) {
    const areaKey = decimalSignatureKey(
      normalizeDecimalSignature(fromRow.resultingAmount ?? fromRow.meanAmount)
    );
    if (!areaKey) continue;
    const list = fromByArea.get(areaKey) ?? [];
    list.push(fromRow);
    fromByArea.set(areaKey, list);
  }
  for (const toRow of landToCandidates) {
    const areaKey = decimalSignatureKey(
      normalizeDecimalSignature(toRow.resultingAmount ?? toRow.meanAmount)
    );
    if (!areaKey) continue;
    const list = toByArea.get(areaKey) ?? [];
    list.push(toRow);
    toByArea.set(areaKey, list);
  }
  for (const [areaKey, toRows] of toByArea) {
    const fromRows = fromByArea.get(areaKey) ?? [];
    if (fromRows.length === 1 && toRows.length === 1) {
      const partner = fromRows[0]!;
      const toRow = toRows[0]!;
      addFinding(
        'land_destination_direction',
        'deterministic_fix_hint',
        [toRow, partner],
        'A unique equal-area land transformation From input determines the characterized Output direction of the paired To exchange.',
        [
          ...processContextPreimages,
          ...exchangePreimages(partner),
          ...exchangeFieldReplaceOperations(
            toRow,
            `${toRow.pointer}/exchangeDirection`,
            'Output'
          ),
        ],
        {
          structured: {
            from_exchange: partner.id,
            to_exchange: toRow.id,
            characterized_direction: toRow.flow.characterizedDirection,
          },
        }
      );
    } else if (fromRows.length >= 1) {
      for (const toRow of toRows) {
        addFinding(
          'land_destination_direction',
          'review_required',
          [toRow, ...fromRows],
          'Equal-area land transformation From/To pairing is not reciprocally one-to-one; review manually without writing.',
          [],
          {
            structured: {
              matching_from_count: fromRows.length,
              matching_to_count: toRows.length,
            },
          }
        );
      }
    }
  }

  // Unit-aware liquid-water mass closure with density provenance and boundary allowlists
  if (
    reference !== undefined &&
    reference.direction === 'Output' &&
    reference.flow.type === 'Product' &&
    KG_UNIT_PATTERN.test(reference.flow.unit.trim())
  ) {
    const refAmount = classifyRowAmount(reference);
    const anyWaterExchange = exchanges.some(
      (row) => row.flow.liquid !== undefined
    );
    if (refAmount.kind !== 'positive' || refAmount.value === null) {
      if (anyWaterExchange) {
        addFinding(
          'water_intake_unclosed',
          'review_required',
          [reference],
          'Water closure cannot be verified because the reference product exchange has an invalid, non-positive, conflicting, or variable-bound quantity.'
        );
      }
    } else {
      const refDec = refAmount.value;
      const freshwaterInlets: InventoryExchangeEvidence[] = [];
      const invalidLiquidRows: InventoryExchangeEvidence[] = [];
      let positiveFreshwaterSum: ExactDecimal = { coeff: 0n, exp: 0n };
      let anyInvalidFreshwater = false;
      let anyInvalidOtherLiquidIn = false;
      let anyOtherPositiveLiquidIn = false;
      let anyOtherMaterialOrAmbiguousInput = false;
      let anySeawaterOrBrinePositive = false;

      for (const row of exchanges) {
        if (row.direction !== 'Input') continue;
        const unitStr = row.flow.unit.trim();
        const liquid = row.flow.liquid;
        const classified = classifyRowAmount(row);
        if (liquid === 'freshwater' && M3_UNIT_PATTERN.test(unitStr)) {
          freshwaterInlets.push(row);
          if (classified.kind === 'positive' && classified.value !== null) {
            positiveFreshwaterSum = addExactDecimals(
              positiveFreshwaterSum,
              classified.value
            );
          } else if (classified.kind !== 'zero') {
            anyInvalidFreshwater = true;
            invalidLiquidRows.push(row);
          }
        } else if (liquid !== undefined) {
          if (classified.kind === 'positive' && classified.value !== null) {
            anyOtherPositiveLiquidIn = true;
            if (
              (liquid === 'seawater' || liquid === 'brine') &&
              convertLiquidOutletToKg(unitStr, classified.value) !== null
            ) {
              anySeawaterOrBrinePositive = true;
            }
          } else if (classified.kind !== 'zero') {
            anyInvalidOtherLiquidIn = true;
            invalidLiquidRows.push(row);
          }
        } else if (
          classified.kind !== 'zero' &&
          !ANCILLARY_NON_MATERIAL_UNIT_PATTERN.test(unitStr)
        ) {
          anyOtherMaterialOrAmbiguousInput = true;
        }
      }

      const positiveOtherOutputs: Array<{
        row: InventoryExchangeEvidence;
        amount: ExactDecimal;
      }> = [];
      let anyInvalidOrNegativeOtherOutput = false;
      let anyInvalidLiquidOutput = false;
      for (const row of exchanges) {
        if (row === reference || row.direction !== 'Output') continue;
        const classified = classifyRowAmount(row);
        if (classified.kind === 'zero') continue;
        if (classified.kind === 'positive' && classified.value !== null) {
          positiveOtherOutputs.push({ row, amount: classified.value });
        } else {
          anyInvalidOrNegativeOtherOutput = true;
          if (row.flow.liquid !== undefined) {
            anyInvalidLiquidOutput = true;
            invalidLiquidRows.push(row);
          }
        }
      }

      const hasAnyDuplicateExchangeId =
        rawDuplicateExchangeIds.size > 0 ||
        Array.from(exchangeIdCounts.values()).some((count) => count > 1);

      const isolated =
        !processInput.hasUnresolvedExchanges &&
        freshwaterInlets.length === 1 &&
        !anyInvalidFreshwater &&
        !anyInvalidOtherLiquidIn &&
        !anyOtherPositiveLiquidIn &&
        !anyOtherMaterialOrAmbiguousInput &&
        !anyInvalidOrNegativeOtherOutput &&
        positiveOtherOutputs.length === 1 &&
        positiveOtherOutputs[0]!.row.flow.type === 'Waste' &&
        KG_UNIT_PATTERN.test(positiveOtherOutputs[0]!.row.flow.unit.trim()) &&
        positiveOtherOutputs[0]!.row.flow.liquid === 'effluent';

      let waterClosureHandled = false;
      if (isolated) {
        const feed = freshwaterInlets[0]!;
        const effluentEntry = positiveOtherOutputs[0]!;
        const feedAmount = classifyRowAmount(feed);
        if (feedAmount.kind === 'positive' && feedAmount.value !== null) {
          const feedDec = feedAmount.value;
          const outKg = addExactDecimals(refDec, effluentEntry.amount);
          const feedTimes1000: ExactDecimal = {
            coeff: feedDec.coeff,
            exp: feedDec.exp + 3n,
          };
          const exactClosure = compareExactDecimals(feedDec, outKg) === 0;
          const nearClosure =
            !exactClosure &&
            matchWaterMass(feedDec, outKg) &&
            !matchWaterMass(feedTimes1000, outKg);

          if (exactClosure || nearClosure) {
            const scaled: ExactDecimal = {
              coeff: feedDec.coeff,
              exp: feedDec.exp - 3n,
            };
            const allExchangePreimages = exchanges.flatMap((row) =>
              exchangePreimages(row)
            );
            const ops: InventoryTriageOperation[] = [
              ...processContextPreimages,
              ...(processInput.waterClosurePreimages ?? []),
              ...allExchangePreimages,
            ];
            let formatOk = exactClosure;
            const replacedDecimals: ExactDecimal[] = [];
            for (const field of AMOUNT_FIELDS) {
              const oldValue = feed[field];
              if (oldValue !== undefined) {
                const formatted = formatDecimalForOriginalAmount(
                  oldValue,
                  scaled
                );
                if (!formatted.ok) {
                  formatOk = false;
                  break;
                }
                const reparsed = parseExactDecimal(formatted.value);
                if (!reparsed || compareExactDecimals(reparsed, scaled) !== 0) {
                  formatOk = false;
                  break;
                }
                replacedDecimals.push(reparsed);
                ops.push({
                  op: 'replace',
                  path: `${feed.pointer}/${field}`,
                  value: formatted.value,
                });
              }
            }
            const allReplacedConsistent =
              replacedDecimals.length > 0 &&
              replacedDecimals.every(
                (dec) => compareExactDecimals(dec, replacedDecimals[0]!) === 0
              );
            const hasCollectionPreimage = (
              processInput.waterClosurePreimages ?? []
            ).some(
              (op) =>
                op.op === 'test' &&
                op.path !== feed.pointer &&
                isSameOrAncestorPointer(op.path, feed.pointer)
            );
            const hasUuidPreimage = processContextPreimages.some(
              (op) => op.op === 'test' && /(?:UUID|identity|id)/iu.test(op.path)
            );
            const hasVersionPreimage = processContextPreimages.some(
              (op) => op.op === 'test' && /version/iu.test(op.path)
            );
            const hasQuantitativeReferencePreimage =
              processContextPreimages.some(
                (op) =>
                  op.op === 'test' &&
                  /(?:quantitativeReference|referenceToReferenceFlow)/iu.test(
                    op.path
                  )
              );
            const subjectIdentityOk =
              subject.id.trim() !== '' &&
              subject.id !== 'unknown' &&
              subject.version.trim() !== '' &&
              subject.version !== 'unknown' &&
              processInput.waterClosurePreimageIncomplete !== true &&
              hasCollectionPreimage &&
              hasUuidPreimage &&
              hasVersionPreimage &&
              hasQuantitativeReferencePreimage;
            const uniqueIdsOk =
              !hasAnyDuplicateExchangeId &&
              hasUniqueExchangeId(reference) &&
              hasUniqueExchangeId(effluentEntry.row) &&
              hasUniqueExchangeId(feed);
            if (
              formatOk &&
              allReplacedConsistent &&
              uniqueIdsOk &&
              subjectIdentityOk
            ) {
              addFinding(
                'water_intake_scale',
                'deterministic_fix_hint',
                [feed, reference, effluentEntry.row],
                'The recorded freshwater intake closes in kg; scale to m³ at 1,000 kg/m³ density provenance.',
                ops,
                {
                  structured: {
                    density_kg_per_m3: 1000,
                    recorded_freshwater_m3: formatExactDecimalText(feedDec),
                    closure_kg: formatExactDecimalText(outKg),
                    proposed_freshwater_m3: formatExactDecimalText(scaled),
                  },
                }
              );
            } else {
              addFinding(
                'water_intake_scale',
                'review_required',
                [feed, reference, effluentEntry.row],
                'Apparent 1,000-fold freshwater volume closure detected, but exact decimal closure, IDs, preimage context, or numeric precision prevent a safe repair.'
              );
            }
            waterClosureHandled = true;
          }
        }
      }

      if (!waterClosureHandled) {
        const hasInvalidQuantity =
          anyInvalidFreshwater ||
          anyInvalidOtherLiquidIn ||
          anyInvalidLiquidOutput ||
          (freshwaterInlets.length > 0 && anyInvalidOrNegativeOtherOutput);
        if (hasInvalidQuantity) {
          addFinding(
            'water_intake_unclosed',
            'review_required',
            invalidLiquidRows.length > 0 ? invalidLiquidRows : freshwaterInlets,
            'Water closure cannot be verified because one or more liquid inputs or outputs have invalid, negative, conflicting, or variable-bound quantities.'
          );
        } else if (freshwaterInlets.length > 0 && hasAnyDuplicateExchangeId) {
          addFinding(
            'water_intake_unclosed',
            'review_required',
            freshwaterInlets,
            'Water closure cannot be verified because duplicate exchange internal IDs prevent unambiguous outlet aggregation.'
          );
        } else if (freshwaterInlets.length > 0) {
          let corroboratedLiquidOutletsKg: ExactDecimal = {
            coeff: 0n,
            exp: 0n,
          };
          let anyUnsupportedLiquidOutletUnit = false;
          for (const { row, amount } of positiveOtherOutputs) {
            if (
              row.flow.liquid === 'effluent' ||
              row.flow.liquid === 'freshwater'
            ) {
              const converted = convertLiquidOutletToKg(row.flow.unit, amount);
              if (converted === null) {
                anyUnsupportedLiquidOutletUnit = true;
              } else {
                corroboratedLiquidOutletsKg = addExactDecimals(
                  corroboratedLiquidOutletsKg,
                  converted
                );
              }
            }
          }

          if (anyUnsupportedLiquidOutletUnit) {
            addFinding(
              'water_intake_unclosed',
              'review_required',
              freshwaterInlets,
              'Liquid outlet carries a non-mass/non-volume unit incompatible with unit-aware water mass closure.'
            );
          } else {
            const boundaryText = [
              processInput.authoredBasis,
              processInput.processName,
              reference.flow.name,
              reference.comment,
            ]
              .filter(
                (part): part is string =>
                  typeof part === 'string' && part !== ''
              )
              .join(' ');
            const hasBoundaryExemption =
              (processInput.boundary !== undefined &&
                WATER_BOUNDARY_ALLOWLIST.has(processInput.boundary)) ||
              anySeawaterOrBrinePositive ||
              WATER_BOUNDARY_TEXT_PATTERN.test(boundaryText);
            const intakeWaterKg: ExactDecimal = {
              coeff: positiveFreshwaterSum.coeff,
              exp: positiveFreshwaterSum.exp + 3n,
            };
            const thresholdKg: ExactDecimal = {
              coeff: refDec.coeff,
              exp: refDec.exp + 3n,
            };
            const allowableIntakeKg = addExactDecimals(
              corroboratedLiquidOutletsKg,
              thresholdKg
            );
            if (
              !hasBoundaryExemption &&
              compareExactDecimals(intakeWaterKg, allowableIntakeKg) > 0
            ) {
              addFinding(
                'water_intake_unclosed',
                'review_required',
                freshwaterInlets,
                'Freshwater intake exceeds 1 m³/kg product above corroborating liquid outlets without a recognized boundary exemption.',
                [],
                {
                  structured: {
                    freshwater_m3_total: formatExactDecimalText(
                      positiveFreshwaterSum
                    ),
                    corroborated_liquid_outlets_kg: formatExactDecimalText(
                      corroboratedLiquidOutletsKg
                    ),
                    reference_kg: formatExactDecimalText(refDec),
                  },
                }
              );
            }
          }
        }
      }
    }
  }

  return {
    contract: INVENTORY_TRIAGE_CONTRACT,
    subject,
    state: aggregateState(findings),
    findings,
  };
}

/**
 * Pure opt-in JSON-Pointer patch applicator for `inventory_triage.v1` operations.
 *
 * Requires every `replace` operation to be guarded by at least one preceding `test`
 * preimage on the exact target path or an ancestor container, verifies every preimage
 * atomically against a deep clone, and never mutates the original document.
 */
export function applyInventoryTriageOperations<T>(
  document: T,
  operations: readonly InventoryTriageOperation[]
): ApplyInventoryTriageResult<T> {
  if (!operations.length) {
    return {
      applied: false,
      reason: 'empty_operations',
      failedOperationIndex: -1,
      path: '',
    };
  }
  const cloned = structuredClone(document);
  const testedPaths: string[] = [];

  for (let index = 0; index < operations.length; index++) {
    const operation = operations[index]!;
    if (operation.op !== 'test' && operation.op !== 'replace') {
      return {
        applied: false,
        reason: 'unsupported_operation',
        failedOperationIndex: index,
        path: operation.path,
      };
    }
    const parts = parseJsonPointer(operation.path);
    if (!parts) {
      return {
        applied: false,
        reason: 'invalid_pointer',
        failedOperationIndex: index,
        path: operation.path,
      };
    }
    const target = readPointerTarget(cloned, parts);
    if (!target.exists) {
      return {
        applied: false,
        reason: 'path_missing',
        failedOperationIndex: index,
        path: operation.path,
      };
    }
    if (operation.op === 'test') {
      if (!jsonValuesEqual(target.value, operation.value)) {
        return {
          applied: false,
          reason: 'preimage_mismatch',
          failedOperationIndex: index,
          path: operation.path,
        };
      }
      testedPaths.push(operation.path);
    } else {
      const guarded = testedPaths.some((tested) =>
        isSameOrAncestorPointer(tested, operation.path)
      );
      if (!guarded) {
        return {
          applied: false,
          reason: 'missing_preimage',
          failedOperationIndex: index,
          path: operation.path,
        };
      }
    }
  }

  let appliedOperations = 0;
  for (let index = 0; index < operations.length; index++) {
    const operation = operations[index]!;
    if (operation.op === 'test') {
      const parts = parseJsonPointer(operation.path)!;
      const target = readPointerTarget(cloned, parts);
      if (!target.exists || !jsonValuesEqual(target.value, operation.value)) {
        return {
          applied: false,
          reason: 'preimage_mismatch',
          failedOperationIndex: index,
          path: operation.path,
        };
      }
      continue;
    }
    const parts = parseJsonPointer(operation.path)!;
    const target = readPointerTarget(cloned, parts);
    if (!target.exists) {
      return {
        applied: false,
        reason: 'path_missing',
        failedOperationIndex: index,
        path: operation.path,
      };
    }
    if (Array.isArray(target.parent)) {
      target.parent[Number(target.key)] = structuredClone(operation.value);
    } else if (isRecord(target.parent)) {
      target.parent[target.key] = structuredClone(operation.value);
    }
    appliedOperations++;
  }

  return { applied: true, document: cloned, appliedOperations };
}

// ============================================================================
// Real TIDAS JSON + exact reference documents adapter
// ============================================================================

type IndexedDocResult =
  | { status: 'ok'; doc: Record<string, unknown> }
  | { status: 'missing' }
  | { status: 'conflict' };

class ExactDocumentIndex {
  private readonly docs = new Map<string, Record<string, unknown>>();
  private readonly conflicts = new Set<string>();

  add(uuid: string, version: string, doc: Record<string, unknown>): void {
    const key = refCompositeKey(uuid, version);
    if (this.conflicts.has(key)) return;
    const existing = this.docs.get(key);
    if (existing !== undefined) {
      if (!jsonValuesEqual(existing, doc)) {
        this.conflicts.add(key);
        this.docs.delete(key);
      }
      return;
    }
    this.docs.set(key, doc);
  }

  get(uuid: string, version: string): IndexedDocResult {
    const key = refCompositeKey(uuid, version);
    if (this.conflicts.has(key)) return { status: 'conflict' };
    const doc = this.docs.get(key);
    if (!doc) return { status: 'missing' };
    return { status: 'ok', doc };
  }
}

type SingleRefExtraction =
  | { status: 'ok'; ref: Record<string, unknown>; pointerSuffix: string }
  | { status: 'missing' }
  | { status: 'ambiguous' };

function extractSingleGlobalReference(value: unknown): SingleRefExtraction {
  if (isRecord(value)) {
    return { status: 'ok', ref: value, pointerSuffix: '' };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return { status: 'missing' };
    if (value.length > 1) return { status: 'ambiguous' };
    if (isRecord(value[0])) {
      return { status: 'ok', ref: value[0], pointerSuffix: '/0' };
    }
    return { status: 'missing' };
  }
  return { status: 'missing' };
}

function readScalarId(
  value: unknown
): { key: string; raw: string | number } | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    return { key: trimmed, raw: value };
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { key: String(value), raw: value };
  }
  return undefined;
}

function readLocalizedText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    const texts: string[] = [];
    for (const item of value) {
      const text = readLocalizedText(item);
      if (text) texts.push(text);
    }
    return texts.join(' ; ');
  }
  if (isRecord(value)) {
    if (typeof value['#text'] === 'string') return value['#text'].trim();
  }
  return '';
}

function readEnglishPreferredText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    const enItem = value.find(
      (item) =>
        isRecord(item) &&
        typeof item['@xml:lang'] === 'string' &&
        item['@xml:lang'].toLowerCase().startsWith('en') &&
        typeof item['#text'] === 'string' &&
        item['#text'].trim() !== ''
    );
    if (isRecord(enItem) && typeof enItem['#text'] === 'string') {
      return enItem['#text'].trim();
    }
    return readLocalizedText(value);
  }
  if (isRecord(value) && typeof value['#text'] === 'string') {
    return value['#text'].trim();
  }
  return '';
}

function readDataSetIdentity(
  wrapper: Record<string, unknown>,
  infoKey: string
): { id: string; version: string } | null {
  const info = isRecord(wrapper[infoKey]) ? wrapper[infoKey] : undefined;
  const dsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const admin = isRecord(wrapper.administrativeInformation)
    ? wrapper.administrativeInformation
    : undefined;
  const pub =
    admin && isRecord(admin.publicationAndOwnership)
      ? admin.publicationAndOwnership
      : undefined;
  const uuid =
    dsi && typeof dsi['common:UUID'] === 'string'
      ? dsi['common:UUID'].trim()
      : '';
  const version =
    pub && typeof pub['common:dataSetVersion'] === 'string'
      ? pub['common:dataSetVersion'].trim()
      : '';
  if (!uuid || !version) return null;
  return { id: uuid, version };
}

function mapTidasFlowType(raw: unknown): InventoryTriageFlowType {
  if (typeof raw !== 'string') return 'Other';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'product flow' || normalized === 'product') {
    return 'Product';
  }
  if (normalized === 'waste flow' || normalized === 'waste') return 'Waste';
  if (normalized === 'elementary flow' || normalized === 'elementary') {
    return 'Elementary';
  }
  return 'Other';
}

function extractFlowCategories(flowDataSet: Record<string, unknown>): string[] {
  const info = isRecord(flowDataSet.flowInformation)
    ? flowDataSet.flowInformation
    : undefined;
  const dsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const clsInfo =
    dsi && isRecord(dsi.classificationInformation)
      ? dsi.classificationInformation
      : undefined;
  if (!clsInfo) return [];
  const categories: string[] = [];
  for (const containerKey of [
    'common:elementaryFlowCategorization',
    'common:classification',
  ]) {
    const rawContainers = clsInfo[containerKey];
    const containers = Array.isArray(rawContainers)
      ? rawContainers
      : rawContainers !== undefined
        ? [rawContainers]
        : [];
    for (const container of containers) {
      if (!isRecord(container)) continue;
      const rawEntries =
        container['common:category'] ?? container['common:class'];
      const list = Array.isArray(rawEntries)
        ? rawEntries
        : rawEntries !== undefined
          ? [rawEntries]
          : [];
      for (const entry of list) {
        const text = readLocalizedText(entry);
        if (text) categories.push(text);
      }
    }
  }
  return categories;
}

function inferFlowMetadataFromTidas(
  flowName: string,
  categories: readonly string[]
): Pick<InventoryFlowEvidence, 'compartment' | 'particle' | 'land' | 'liquid'> {
  const joinedCategories = categories.join(' / ').toLowerCase();
  const lowerName = flowName.toLowerCase();

  let compartment: InventoryFlowEvidence['compartment'];
  let land: InventoryFlowEvidence['land'];
  if (
    joinedCategories.includes('land') ||
    lowerName.includes('transformation, from') ||
    lowerName.includes('transformation, to')
  ) {
    if (
      lowerName.includes('transformation, from') ||
      joinedCategories.includes('transformation, from')
    ) {
      compartment = 'land_transformation';
      land = 'From';
    } else if (
      lowerName.includes('transformation, to') ||
      joinedCategories.includes('transformation, to')
    ) {
      compartment = 'land_transformation';
      land = 'To';
    }
  }

  if (!compartment) {
    if (
      joinedCategories.includes('upper stratosphere') ||
      joinedCategories.includes('lower stratosphere') ||
      joinedCategories.includes('upper troposphere') ||
      joinedCategories.includes('upper air')
    ) {
      compartment = 'upper_air';
    } else if (joinedCategories.includes('indoor')) {
      compartment = 'indoor_air';
    } else if (
      joinedCategories.includes('emissions to air') ||
      joinedCategories.includes('emission to air') ||
      joinedCategories.includes('lower troposphere') ||
      joinedCategories.includes('urban air') ||
      joinedCategories.includes('non-urban air')
    ) {
      compartment = 'standard_air';
    } else if (joinedCategories.includes('emission')) {
      compartment = 'emission';
    } else if (joinedCategories.includes('resource')) {
      compartment = 'resource';
    }
  }

  let particle: InventoryFlowEvidence['particle'];
  if (/\bpm\s*2\.?5\b|particulates,\s*<\s*2\.5\s*um/iu.test(flowName)) {
    particle = 'PM2.5';
  } else if (
    /\bpm\s*10\b|particulates,\s*>\s*2\.5\s*um,\s*and\s*<\s*10\s*um/iu.test(
      flowName
    )
  ) {
    particle = 'PM10';
  }

  let liquid: InventoryFlowEvidence['liquid'];
  const trimmedName = flowName.trim();
  if (
    WATER_FAMILY_PATTERN.test(trimmedName) &&
    !NON_LIQUID_OR_SERVICE_WATER_PATTERN.test(trimmedName)
  ) {
    if (BRINE_NAME_PATTERN.test(trimmedName)) {
      liquid = 'brine';
    } else if (SEAWATER_NAME_PATTERN.test(trimmedName)) {
      liquid = 'seawater';
    } else if (EFFLUENT_NAME_PATTERN.test(trimmedName)) {
      liquid = 'effluent';
    } else if (FRESHWATER_POSITIVE_NAME_PATTERN.test(trimmedName)) {
      liquid = 'freshwater';
    }
  }

  return {
    ...(compartment ? { compartment } : {}),
    ...(particle ? { particle } : {}),
    ...(land ? { land } : {}),
    ...(liquid ? { liquid } : {}),
  };
}

function resolveUnitFromUnitGroup(
  unitGroupDoc: Record<string, unknown>
): { status: 'ok'; unit: string } | { status: 'unresolved'; reason: string } {
  const ug = isRecord(unitGroupDoc.unitGroupDataSet)
    ? unitGroupDoc.unitGroupDataSet
    : undefined;
  if (!ug)
    return { status: 'unresolved', reason: 'Malformed unitGroupDataSet.' };
  const info = isRecord(ug.unitGroupInformation)
    ? ug.unitGroupInformation
    : undefined;
  const qr =
    info && isRecord(info.quantitativeReference)
      ? info.quantitativeReference
      : undefined;
  const refUnitId = qr ? readScalarId(qr.referenceToReferenceUnit) : undefined;
  if (!refUnitId) {
    return {
      status: 'unresolved',
      reason: 'UnitGroup referenceToReferenceUnit is missing.',
    };
  }
  const unitsContainer = isRecord(ug.units) ? ug.units : undefined;
  const rawUnits = unitsContainer?.unit;
  const unitList = Array.isArray(rawUnits)
    ? rawUnits
    : rawUnits !== undefined
      ? [rawUnits]
      : [];
  const matches = unitList.filter(
    (item): item is Record<string, unknown> =>
      isRecord(item) &&
      readScalarId(item['@dataSetInternalID'])?.key === refUnitId.key
  );
  if (matches.length !== 1) {
    return {
      status: 'unresolved',
      reason: 'UnitGroup reference unit internal ID is missing or ambiguous.',
    };
  }
  const name =
    typeof matches[0]!.name === 'string' ? matches[0]!.name.trim() : '';
  if (!name) {
    return {
      status: 'unresolved',
      reason: 'UnitGroup reference unit name is empty.',
    };
  }
  return { status: 'ok', unit: name };
}

function resolveFlowPropertyDetails(
  flowPropertyDoc: Record<string, unknown>,
  unitGroupIndex: ExactDocumentIndex
):
  | { status: 'ok'; name: string; unit: string }
  | { status: 'conflict'; reason: string }
  | { status: 'unresolved'; name: string; reason: string } {
  const fp = isRecord(flowPropertyDoc.flowPropertyDataSet)
    ? flowPropertyDoc.flowPropertyDataSet
    : undefined;
  if (!fp) {
    return {
      status: 'unresolved',
      name: '',
      reason: 'Malformed flowPropertyDataSet.',
    };
  }
  const info = isRecord(fp.flowPropertiesInformation)
    ? fp.flowPropertiesInformation
    : undefined;
  const dsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const name = readEnglishPreferredText(dsi?.['common:name']);
  const qr =
    info && isRecord(info.quantitativeReference)
      ? info.quantitativeReference
      : undefined;
  const ugExtraction = extractSingleGlobalReference(
    qr?.referenceToReferenceUnitGroup
  );
  if (ugExtraction.status !== 'ok') {
    return {
      status: 'unresolved',
      name,
      reason:
        ugExtraction.status === 'ambiguous'
          ? 'FlowProperty referenceToReferenceUnitGroup contains multiple entries.'
          : 'FlowProperty referenceToReferenceUnitGroup is missing.',
    };
  }
  const ugId =
    typeof ugExtraction.ref['@refObjectId'] === 'string'
      ? ugExtraction.ref['@refObjectId'].trim()
      : '';
  const ugVersion =
    typeof ugExtraction.ref['@version'] === 'string'
      ? ugExtraction.ref['@version'].trim()
      : '';
  if (!ugId || !ugVersion) {
    return {
      status: 'unresolved',
      name,
      reason:
        'FlowProperty referenceToReferenceUnitGroup lacks exact UUID/version.',
    };
  }
  const ugLookup = unitGroupIndex.get(ugId, ugVersion);
  if (ugLookup.status === 'conflict') {
    return {
      status: 'conflict',
      reason: `Conflicting UnitGroup reference documents supplied for ${ugId}@${ugVersion}.`,
    };
  }
  if (ugLookup.status === 'missing') {
    return {
      status: 'unresolved',
      name,
      reason: `Exact UnitGroup document ${ugId}@${ugVersion} was not supplied.`,
    };
  }
  const unitResolved = resolveUnitFromUnitGroup(ugLookup.doc);
  if (unitResolved.status !== 'ok') {
    return { status: 'unresolved', name, reason: unitResolved.reason };
  }
  return { status: 'ok', name, unit: unitResolved.unit };
}

type ExtractedFlowResult =
  | {
      status: 'ok';
      flow: InventoryFlowEvidence;
      contextPreimages: InventoryTriageOperation[];
      warnings: string[];
    }
  | { status: 'conflict'; reason: string }
  | { status: 'invalid'; reason: string };

function extractTidasFlowEvidence(
  flowDoc: Record<string, unknown>,
  flowPropertyIndex: ExactDocumentIndex,
  unitGroupIndex: ExactDocumentIndex,
  characterizedDirections?: Readonly<Record<string, InventoryTriageDirection>>
): ExtractedFlowResult {
  const flowDataSet = isRecord(flowDoc.flowDataSet)
    ? flowDoc.flowDataSet
    : undefined;
  if (!flowDataSet) {
    return { status: 'invalid', reason: 'Missing flowDataSet wrapper.' };
  }
  const identity = readDataSetIdentity(flowDataSet, 'flowInformation');
  if (!identity) {
    return {
      status: 'invalid',
      reason: 'Flow identity (UUID and version) could not be resolved.',
    };
  }

  const info = isRecord(flowDataSet.flowInformation)
    ? flowDataSet.flowInformation
    : undefined;
  const dsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const nameObj = dsi && isRecord(dsi.name) ? dsi.name : undefined;
  const flowName = [
    readEnglishPreferredText(nameObj?.baseName),
    readEnglishPreferredText(nameObj?.treatmentStandardsRoutes),
    readEnglishPreferredText(nameObj?.mixAndLocationTypes),
    readEnglishPreferredText(nameObj?.flowProperties),
  ]
    .filter(Boolean)
    .join(', ');

  const mod = isRecord(flowDataSet.modellingAndValidation)
    ? flowDataSet.modellingAndValidation
    : undefined;
  const lci = mod && isRecord(mod.LCIMethod) ? mod.LCIMethod : undefined;
  const rawFlowType = lci?.typeOfDataSet;
  const flowType = mapTidasFlowType(rawFlowType);

  const contextPreimages: InventoryTriageOperation[] = [
    {
      op: 'test',
      path: '/flowDataSet/flowInformation/dataSetInformation/common:UUID',
      value: identity.id,
    },
    {
      op: 'test',
      path: '/flowDataSet/administrativeInformation/publicationAndOwnership/common:dataSetVersion',
      value: identity.version,
    },
  ];
  if (rawFlowType !== undefined) {
    contextPreimages.push({
      op: 'test',
      path: '/flowDataSet/modellingAndValidation/LCIMethod/typeOfDataSet',
      value: rawFlowType,
    });
  }

  const qr =
    info && isRecord(info.quantitativeReference)
      ? info.quantitativeReference
      : undefined;
  const refPropId = qr
    ? readScalarId(qr.referenceToReferenceFlowProperty)
    : undefined;

  const fpContainer = isRecord(flowDataSet.flowProperties)
    ? flowDataSet.flowProperties
    : undefined;
  const rawProps = fpContainer?.flowProperty;
  const isArrayProps = Array.isArray(rawProps);
  const propEntries: Array<{ idx: number; item: Record<string, unknown> }> = [];
  if (isArrayProps) {
    for (let idx = 0; idx < rawProps.length; idx++) {
      const entry = rawProps[idx];
      if (isRecord(entry)) propEntries.push({ idx, item: entry });
    }
  } else if (isRecord(rawProps)) {
    propEntries.push({ idx: 0, item: rawProps });
  }

  const warnings: string[] = [];
  let propertyEvidence: InventoryTriagePropertyEvidence | undefined;
  let unit = '';

  if (!refPropId) {
    warnings.push('Flow referenceToReferenceFlowProperty is missing.');
  } else {
    const matchedProps = propEntries.filter(
      ({ item }) =>
        readScalarId(item['@dataSetInternalID'])?.key === refPropId.key
    );
    if (matchedProps.length !== 1) {
      warnings.push(
        'Flow referenceToReferenceFlowProperty internal ID is dangling or ambiguous.'
      );
    } else {
      const { idx: matchedIdx, item: matchedProp } = matchedProps[0]!;
      const propExtraction = extractSingleGlobalReference(
        matchedProp.referenceToFlowPropertyDataSet
      );
      if (propExtraction.status !== 'ok') {
        warnings.push(
          propExtraction.status === 'ambiguous'
            ? 'Flow referenceToFlowPropertyDataSet contains multiple references.'
            : 'Flow referenceToFlowPropertyDataSet is missing.'
        );
      } else {
        const propRef = propExtraction.ref;
        const propId =
          typeof propRef['@refObjectId'] === 'string'
            ? propRef['@refObjectId'].trim()
            : '';
        const propVersion =
          typeof propRef['@version'] === 'string'
            ? propRef['@version'].trim()
            : '';
        let resolvedName = readEnglishPreferredText(
          propRef['common:shortDescription']
        );
        if (propId && propVersion) {
          const fpLookup = flowPropertyIndex.get(propId, propVersion);
          if (fpLookup.status === 'conflict') {
            return {
              status: 'conflict',
              reason: `Conflicting FlowProperty reference documents supplied for ${propId}@${propVersion}.`,
            };
          }
          if (fpLookup.status === 'ok') {
            const fpDetails = resolveFlowPropertyDetails(
              fpLookup.doc,
              unitGroupIndex
            );
            if (fpDetails.status === 'conflict') {
              return { status: 'conflict', reason: fpDetails.reason };
            }
            if (fpDetails.status === 'ok') {
              resolvedName = fpDetails.name || resolvedName;
              unit = fpDetails.unit;
            } else {
              resolvedName = fpDetails.name || resolvedName;
              warnings.push(fpDetails.reason);
            }
          } else {
            warnings.push(
              `Exact FlowProperty document ${propId}@${propVersion} was not supplied.`
            );
          }
        } else {
          warnings.push(
            'Flow referenceToFlowPropertyDataSet lacks exact UUID/version.'
          );
        }

        const propItemPath = isArrayProps
          ? `/flowDataSet/flowProperties/flowProperty/${escapeJsonPointerSegment(String(matchedIdx))}`
          : '/flowDataSet/flowProperties/flowProperty';
        const pointer = `${propItemPath}/referenceToFlowPropertyDataSet${propExtraction.pointerSuffix}`;
        propertyEvidence = {
          name: resolvedName,
          ...(unit ? { unit } : {}),
          pointer,
          value: structuredClone(propRef),
          contextPreimages: [
            ...contextPreimages,
            {
              op: 'test',
              path: '/flowDataSet/flowInformation/quantitativeReference/referenceToReferenceFlowProperty',
              value: refPropId.raw,
            },
            {
              op: 'test',
              path: propItemPath,
              value: structuredClone(matchedProp),
            },
          ],
        };
      }
    }
  }

  const categories = extractFlowCategories(flowDataSet);
  const inferred = inferFlowMetadataFromTidas(flowName, categories);
  // Strict exact-version lookup only (no UUID-only fallback).
  const charDir =
    characterizedDirections?.[refCompositeKey(identity.id, identity.version)];

  return {
    status: 'ok',
    flow: {
      subject: { kind: 'flow', id: identity.id, version: identity.version },
      type: flowType,
      unit,
      ...(flowName ? { name: flowName } : {}),
      ...(propertyEvidence ? { property: propertyEvidence } : {}),
      ...inferred,
      ...(charDir ? { characterizedDirection: charDir } : {}),
    },
    contextPreimages,
    warnings,
  };
}

function buildSchemaValidFlowGlobalReference(
  flowDoc: Record<string, unknown>,
  flowEvidence: InventoryFlowEvidence
): InventoryTriageReference | null {
  const flowDataSet = isRecord(flowDoc.flowDataSet)
    ? flowDoc.flowDataSet
    : undefined;
  if (!flowDataSet) return null;
  const info = isRecord(flowDataSet.flowInformation)
    ? flowDataSet.flowInformation
    : undefined;
  const dsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const composed = composeFlowName(dsi?.name);
  if (composed.issues.length > 0 || !composed.description?.length) {
    return null;
  }
  const admin = isRecord(flowDataSet.administrativeInformation)
    ? flowDataSet.administrativeInformation
    : undefined;
  const pub =
    admin && isRecord(admin.publicationAndOwnership)
      ? admin.publicationAndOwnership
      : undefined;
  const existingUri =
    pub && typeof pub['common:permanentDataSetURI'] === 'string'
      ? pub['common:permanentDataSetURI'].trim()
      : '';
  const id = flowEvidence.subject.id.trim().toLowerCase();
  const version = flowEvidence.subject.version.trim();
  if (!UUID_PATTERN.test(id) || !VERSION_PATTERN.test(version)) return null;
  const uri = existingUri || `../flows/${id}_${version}.xml`;
  const candidate: InventoryTriageReference = {
    '@type': 'flow data set',
    '@refObjectId': id,
    '@version': version,
    '@uri': uri,
    'common:shortDescription': structuredClone(composed.description),
  };
  return isCompleteGlobalReference(candidate) ? candidate : null;
}

/**
 * Real TIDAS JSON + exact resolved reference documents adapter for `inventory_triage.v1`.
 *
 * Accepts a raw TIDAS Process or Flow JSON document plus exact referenced Flow,
 * FlowProperty, and UnitGroup documents, builds normalized structural evidence
 * with exact JSON-Pointer paths and authorizing preimages, and runs `analyzeInventoryTriage`.
 */
export function analyzeTidasInventoryTriage(
  options: TidasInventoryTriageOptions
): InventoryTriageReport {
  const flowIndex = new ExactDocumentIndex();
  const flowPropertyIndex = new ExactDocumentIndex();
  const unitGroupIndex = new ExactDocumentIndex();

  for (const refDoc of options.referenceDocuments ?? []) {
    if (!isRecord(refDoc)) continue;
    if (isRecord(refDoc.flowDataSet)) {
      const id = readDataSetIdentity(refDoc.flowDataSet, 'flowInformation');
      if (id) flowIndex.add(id.id, id.version, refDoc);
    } else if (isRecord(refDoc.flowPropertyDataSet)) {
      const id = readDataSetIdentity(
        refDoc.flowPropertyDataSet,
        'flowPropertiesInformation'
      );
      if (id) flowPropertyIndex.add(id.id, id.version, refDoc);
    } else if (isRecord(refDoc.unitGroupDataSet)) {
      const id = readDataSetIdentity(
        refDoc.unitGroupDataSet,
        'unitGroupInformation'
      );
      if (id) unitGroupIndex.add(id.id, id.version, refDoc);
    }
  }

  // Standalone Flow document triage
  if (isRecord(options.document.flowDataSet)) {
    const extracted = extractTidasFlowEvidence(
      options.document,
      flowPropertyIndex,
      unitGroupIndex,
      options.characterizedDirections
    );
    if (extracted.status === 'conflict') {
      const fallbackId = readDataSetIdentity(
        options.document.flowDataSet,
        'flowInformation'
      ) ?? { id: 'unknown', version: 'unknown' };
      const subject: InventoryTriageSubject = { kind: 'flow', ...fallbackId };
      return {
        contract: INVENTORY_TRIAGE_CONTRACT,
        subject,
        state: 'review_required',
        findings: [
          {
            rule: 'reference_evidence_unresolved',
            state: 'review_required',
            subject,
            evidence: { exchange_ids: [], detail: extracted.reason },
            operations: [],
          },
        ],
      };
    }
    if (extracted.status === 'invalid') {
      const subject: InventoryTriageSubject = {
        kind: 'flow',
        id: 'unknown',
        version: 'unknown',
      };
      return {
        contract: INVENTORY_TRIAGE_CONTRACT,
        subject,
        state: 'advisory_log',
        findings: [
          {
            rule: 'reference_evidence_unresolved',
            state: 'advisory_log',
            subject,
            evidence: { exchange_ids: [], detail: extracted.reason },
            operations: [],
          },
        ],
      };
    }
    const baseReport = analyzeInventoryTriage({
      subject: extracted.flow.subject,
      flow: extracted.flow,
      numberOfItems: options.numberOfItemsReference,
      otherFlowUses: options.otherFlowUses,
      contextPreimages: extracted.contextPreimages,
    });
    if (!extracted.warnings.length) return baseReport;
    const warningFindings: InventoryTriageFinding[] = extracted.warnings.map(
      (detail) => ({
        rule: 'reference_evidence_unresolved',
        state: 'advisory_log',
        subject: structuredClone(extracted.flow.subject),
        evidence: { exchange_ids: [], detail },
        operations: [],
      })
    );
    const merged = [...baseReport.findings, ...warningFindings];
    return {
      contract: INVENTORY_TRIAGE_CONTRACT,
      subject: baseReport.subject,
      state: aggregateState(merged),
      findings: merged,
    };
  }

  // Process document triage
  const processDataSet = isRecord(options.document.processDataSet)
    ? options.document.processDataSet
    : {};
  const procIdentity = readDataSetIdentity(
    processDataSet,
    'processInformation'
  ) ?? { id: 'unknown', version: 'unknown' };
  const subject: { kind: 'process'; id: string; version: string } = {
    kind: 'process',
    id: procIdentity.id,
    version: procIdentity.version,
  };

  const info = isRecord(processDataSet.processInformation)
    ? processDataSet.processInformation
    : undefined;
  const qr =
    info && isRecord(info.quantitativeReference)
      ? info.quantitativeReference
      : undefined;
  const qrType = typeof qr?.['@type'] === 'string' ? qr['@type'].trim() : '';
  const referenceMode: 'reference_flows' | 'non_flow' =
    qrType && qrType !== 'Reference flow(s)' ? 'non_flow' : 'reference_flows';

  const extraFindings: InventoryTriageFinding[] = [];
  let referenceId: string | null = null;
  let referenceAmbiguous = false;

  if (referenceMode === 'reference_flows') {
    const rawRefFlow = qr?.referenceToReferenceFlow;
    if (Array.isArray(rawRefFlow)) {
      const parsedIds = rawRefFlow
        .map((entry) => readScalarId(entry))
        .filter(
          (entry): entry is { key: string; raw: string | number } =>
            entry !== undefined
        );
      if (parsedIds.length === 1 && rawRefFlow.length === 1) {
        referenceId = parsedIds[0]!.key;
      } else if (rawRefFlow.length > 1) {
        referenceAmbiguous = true;
      }
    } else {
      const scalar = readScalarId(rawRefFlow);
      if (scalar) referenceId = scalar.key;
    }
  }

  const authoredBasis = readLocalizedText(qr?.functionalUnitOrOther);
  const procDsi =
    info && isRecord(info.dataSetInformation)
      ? info.dataSetInformation
      : undefined;
  const procNameObj =
    procDsi && isRecord(procDsi.name) ? procDsi.name : undefined;
  const processName = [
    readEnglishPreferredText(procNameObj?.baseName),
    readEnglishPreferredText(procNameObj?.treatmentStandardsRoutes),
    readEnglishPreferredText(procNameObj?.mixAndLocationTypes),
    readEnglishPreferredText(procNameObj?.functionalUnitFlowProperties),
  ]
    .filter(Boolean)
    .join(', ');
  const qrTypeExplicitReferenceFlow = qrType === 'Reference flow(s)';
  const processContextPreimages: InventoryTriageOperation[] = [];
  if (procIdentity.id !== 'unknown' && procIdentity.version !== 'unknown') {
    processContextPreimages.push(
      {
        op: 'test',
        path: '/processDataSet/processInformation/dataSetInformation/common:UUID',
        value: procIdentity.id,
      },
      {
        op: 'test',
        path: '/processDataSet/administrativeInformation/publicationAndOwnership/common:dataSetVersion',
        value: procIdentity.version,
      }
    );
  }
  if (qr !== undefined) {
    processContextPreimages.push({
      op: 'test',
      path: '/processDataSet/processInformation/quantitativeReference',
      value: structuredClone(qr),
    });
  }

  const exchangesContainer = isRecord(processDataSet.exchanges)
    ? processDataSet.exchanges
    : undefined;
  const rawExchanges = exchangesContainer?.exchange;
  const isArrayExchanges = Array.isArray(rawExchanges);
  const rawSlots: Array<{ idx: number; raw: unknown }> = isArrayExchanges
    ? rawExchanges.map((raw, idx) => ({ idx, raw }))
    : rawExchanges !== undefined
      ? [{ idx: 0, raw: rawExchanges }]
      : [];

  // Index ALL raw exchange internal IDs and Output flow keys BEFORE filtering unresolved rows!
  const rawIdCounts = new Map<string, number>();
  const occupiedOutputFlowKeys: string[] = [];
  for (const { raw } of rawSlots) {
    if (!isRecord(raw)) continue;
    const parsedId = readScalarId(raw['@dataSetInternalID']);
    if (parsedId) {
      rawIdCounts.set(parsedId.key, (rawIdCounts.get(parsedId.key) ?? 0) + 1);
    }
    const dir =
      typeof raw.exchangeDirection === 'string'
        ? raw.exchangeDirection.trim()
        : '';
    if (dir === 'Output') {
      const refExt = extractSingleGlobalReference(raw.referenceToFlowDataSet);
      if (refExt.status === 'ok') {
        const fid =
          typeof refExt.ref['@refObjectId'] === 'string'
            ? refExt.ref['@refObjectId'].trim()
            : '';
        const fver =
          typeof refExt.ref['@version'] === 'string'
            ? refExt.ref['@version'].trim()
            : '';
        if (fid && fver) {
          occupiedOutputFlowKeys.push(refCompositeKey(fid, fver));
        }
      }
    }
  }
  if (referenceId !== null && (rawIdCounts.get(referenceId) ?? 0) > 1) {
    referenceAmbiguous = true;
  }

  const duplicateExchangeIds: string[] = [];
  for (const [idKey, count] of rawIdCounts) {
    if (count > 1) duplicateExchangeIds.push(idKey);
  }

  const resolvedExchanges: InventoryExchangeEvidence[] = [];
  let hasUnresolvedExchanges = false;

  for (const { idx, raw } of rawSlots) {
    const pointer = isArrayExchanges
      ? `/processDataSet/exchanges/exchange/${escapeJsonPointerSegment(String(idx))}`
      : '/processDataSet/exchanges/exchange';
    if (!isRecord(raw)) {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'review_required',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [],
          detail: `Malformed non-object exchange entry at ${pointer}.`,
        },
        operations: [],
      });
      continue;
    }

    const parsedId = readScalarId(raw['@dataSetInternalID']);
    if (!parsedId) {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'review_required',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [],
          detail: `Exchange at ${pointer} lacks a valid @dataSetInternalID.`,
        },
        operations: [],
      });
      continue;
    }

    const directionRaw =
      typeof raw.exchangeDirection === 'string'
        ? raw.exchangeDirection.trim()
        : '';
    if (directionRaw !== 'Input' && directionRaw !== 'Output') {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'review_required',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [parsedId.key],
          detail: `Exchange ${parsedId.key} has missing or invalid exchangeDirection; skipping direction-dependent checks.`,
        },
        operations: [],
      });
      continue;
    }
    const direction: InventoryTriageDirection = directionRaw;

    const flowRefExtraction = extractSingleGlobalReference(
      raw.referenceToFlowDataSet
    );
    if (flowRefExtraction.status !== 'ok') {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state:
          flowRefExtraction.status === 'ambiguous'
            ? 'review_required'
            : 'advisory_log',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [parsedId.key],
          detail:
            flowRefExtraction.status === 'ambiguous'
              ? `Exchange ${parsedId.key} declares multiple Flow references.`
              : `Exchange ${parsedId.key} lacks a valid referenceToFlowDataSet.`,
        },
        operations: [],
      });
      continue;
    }

    const flowRef = flowRefExtraction.ref;
    const flowUuid =
      typeof flowRef['@refObjectId'] === 'string'
        ? flowRef['@refObjectId'].trim()
        : '';
    const flowVersion =
      typeof flowRef['@version'] === 'string' ? flowRef['@version'].trim() : '';
    const flowLookup =
      flowUuid && flowVersion
        ? flowIndex.get(flowUuid, flowVersion)
        : ({ status: 'missing' } as const);

    if (flowLookup.status === 'conflict') {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'review_required',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [parsedId.key],
          detail: `Conflicting Flow reference documents supplied for ${flowUuid}@${flowVersion}.`,
          structured: { flow_id: flowUuid, flow_version: flowVersion },
        },
        operations: [],
      });
      continue;
    }

    if (flowLookup.status === 'missing') {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'advisory_log',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [parsedId.key],
          detail:
            'Exact Flow reference document was not supplied; structural triage skipped this exchange without guessing.',
          structured: {
            flow_id: flowUuid || null,
            flow_version: flowVersion || null,
          },
        },
        operations: [],
      });
      continue;
    }

    const extractedFlow = extractTidasFlowEvidence(
      flowLookup.doc,
      flowPropertyIndex,
      unitGroupIndex,
      options.characterizedDirections
    );
    if (extractedFlow.status !== 'ok') {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state:
          extractedFlow.status === 'conflict'
            ? 'review_required'
            : 'advisory_log',
        subject: structuredClone(subject),
        evidence: {
          exchange_ids: [parsedId.key],
          detail: extractedFlow.reason,
        },
        operations: [],
      });
      continue;
    }

    for (const warning of extractedFlow.warnings) {
      hasUnresolvedExchanges = true;
      extraFindings.push({
        rule: 'reference_evidence_unresolved',
        state: 'advisory_log',
        subject: structuredClone(subject),
        evidence: { exchange_ids: [parsedId.key], detail: warning },
        operations: [],
      });
    }

    const comment = readLocalizedText(raw.generalComment);
    const hasRawMean =
      Object.hasOwn(raw, 'meanAmount') && raw.meanAmount !== undefined;
    const meanValidType =
      typeof raw.meanAmount === 'string' ||
      (typeof raw.meanAmount === 'number' && Number.isFinite(raw.meanAmount));
    const hasRawRes =
      Object.hasOwn(raw, 'resultingAmount') &&
      raw.resultingAmount !== undefined;
    const resValidType =
      typeof raw.resultingAmount === 'string' ||
      (typeof raw.resultingAmount === 'number' &&
        Number.isFinite(raw.resultingAmount));
    const hasRawVar =
      Object.hasOwn(raw, 'referenceToVariable') &&
      raw.referenceToVariable !== undefined;
    const varValidType = typeof raw.referenceToVariable === 'string';
    const rawAmountInvalid =
      (hasRawMean && !meanValidType) ||
      (hasRawRes && !resValidType) ||
      (hasRawVar && !varValidType);

    const meanAmount = meanValidType
      ? (raw.meanAmount as InventoryTriageAmount)
      : undefined;
    const resultingAmount = resValidType
      ? (raw.resultingAmount as InventoryTriageAmount)
      : undefined;
    const referenceToVariable = varValidType
      ? (raw.referenceToVariable as string)
      : undefined;

    resolvedExchanges.push({
      id: parsedId.key,
      rawId: parsedId.raw,
      pointer,
      flowReferencePointer: `${pointer}/${REFERENCE_FIELD}${flowRefExtraction.pointerSuffix}`,
      flow: extractedFlow.flow,
      flowReference: structuredClone(flowRef),
      direction,
      ...(comment ? { comment } : {}),
      ...(meanAmount !== undefined ? { meanAmount } : {}),
      ...(resultingAmount !== undefined ? { resultingAmount } : {}),
      ...(referenceToVariable !== undefined ? { referenceToVariable } : {}),
      ...(rawAmountInvalid ? { rawAmountInvalid: true } : {}),
      // Snapshot full enclosing exchange object so adding referenceToVariable or mutating fields fails closed.
      contextPreimages: [
        { op: 'test', path: pointer, value: structuredClone(raw) },
      ],
    });
  }

  const standardAir: InventoryStandardAirCandidate[] = [];
  for (const candidateDoc of options.standardAirFlowDocuments ?? []) {
    if (!isRecord(candidateDoc)) continue;
    const extracted = extractTidasFlowEvidence(
      candidateDoc,
      flowPropertyIndex,
      unitGroupIndex,
      options.characterizedDirections
    );
    if (extracted.status !== 'ok') continue;
    const completeRef = buildSchemaValidFlowGlobalReference(
      candidateDoc,
      extracted.flow
    );
    // Only admit candidates that produce a schema-valid GlobalReference (@uri + localized shortDescription).
    if (!completeRef) continue;
    standardAir.push({
      flow: extracted.flow,
      reference: completeRef,
    });
  }

  const waterClosurePreimages: InventoryTriageOperation[] =
    rawExchanges !== undefined
      ? [
          {
            op: 'test',
            path: '/processDataSet/exchanges/exchange',
            value: structuredClone(rawExchanges),
          },
        ]
      : [];
  const waterClosurePreimageIncomplete =
    procIdentity.id === 'unknown' ||
    procIdentity.version === 'unknown' ||
    qr === undefined ||
    !qrTypeExplicitReferenceFlow ||
    rawExchanges === undefined;

  const baseReport = analyzeInventoryTriage({
    subject,
    referenceId,
    referenceAmbiguous,
    referenceMode,
    exchanges: resolvedExchanges,
    ...(authoredBasis ? { authoredBasis } : {}),
    ...(processName ? { processName } : {}),
    ...(options.activity ? { activity: options.activity } : {}),
    ...(options.boundary ? { boundary: options.boundary } : {}),
    ...(options.numberOfItemsReference
      ? { numberOfItems: options.numberOfItemsReference }
      : {}),
    ...(standardAir.length ? { standardAir } : {}),
    occupiedOutputFlowKeys,
    ...(duplicateExchangeIds.length ? { duplicateExchangeIds } : {}),
    ...(hasUnresolvedExchanges ? { hasUnresolvedExchanges: true } : {}),
    ...(waterClosurePreimages.length ? { waterClosurePreimages } : {}),
    ...(waterClosurePreimageIncomplete
      ? { waterClosurePreimageIncomplete: true }
      : {}),
    ...(options.otherFlowUses ? { otherFlowUses: options.otherFlowUses } : {}),
    contextPreimages: processContextPreimages,
  });

  if (!extraFindings.length) return baseReport;
  const mergedFindings = [...baseReport.findings, ...extraFindings];
  return {
    contract: INVENTORY_TRIAGE_CONTRACT,
    subject: baseReport.subject,
    state: aggregateState(mergedFindings),
    findings: mergedFindings,
  };
}
