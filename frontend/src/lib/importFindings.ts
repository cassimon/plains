// Deterministic import-preview interpretation: scientific findings, naming
// normalization, reference recognition and acquisition-support association.
//
// Everything here is pure and advisory — it is preview information shown in the
// wizard, never persisted on its own and never modifies scientific values or
// auto-excludes measurements. Formulas and thresholds are transferred from
// LabFlow's static rules (scientific-rules.js) and verified against Plains'
// existing quality/analysis functions:
//
//   - hysteresis:  LabFlow `(rv.eff − fw.eff) / rv.eff` is a *fraction*; Plains
//     `hysteresisPct` multiplies by 100, so the LabFlow threshold of 0.3 is 30
//     here. Both are `|value| > threshold` (strictly greater).
//   - diffPct:     `|a − b| / max(|a|, |b|) × 100` — identical in both.
//   - pair_checks: Jsc 20%, efficiency 15% (both use diffPct).
//   - ranges:      Voc 2.0 / |Jsc| 50 / FF 90 / PCE 40 (already in quality.ts).

import { hysteresisPct } from "@/lib/analysis"
import type { InventoryEntry, ServerMeasurement } from "@/lib/parseMeasurements"
import { qualityFindings } from "@/lib/quality"

export type FindingSeverity = "attention" | "info"

export type ImportFinding = {
  severity: FindingSeverity
  type: string
  title: string
  detail: string
  /** Source paths or device labels the finding refers to. */
  targets: string[]
  /** Complete source paths of the affected measurements (for reveal). */
  sources: string[]
}

export type ImportFindings = {
  findings: ImportFinding[]
  attention: number
  info: number
  references: Set<string>
}

// LabFlow pair_checks thresholds (scientific-rules.js).
const JSC_DIFF_WARN_PCT = 20
const EFF_DIFF_WARN_PCT = 15
// LabFlow stores 0.3 as a fraction; Plains `hysteresisPct` returns ×100.
const HYSTERESIS_ABS_WARN_PCT = 30

// ── Naming & identity helpers ────────────────────────────────────────────────

// LabFlow `normalization.canonical_sample_patterns` (scientific-rules.js).
// These collapse the CHOSE instrument's separator variants for a *proposal* only;
// the original label is always preserved alongside.
const CANONICAL_SAMPLE_PATTERNS: { regex: RegExp; replacement: string }[] = [
  {
    regex: /^N\s+(\d)(\d+)\s*[-_]\s*(\d+[A-Za-z])$/i,
    replacement: "N$1_$2_$3",
  },
  {
    regex: /^N\s*(\d+)\s+(\d+)\s*[-_]\s*(\d+[A-Za-z])$/i,
    replacement: "N$1_$2_$3",
  },
  { regex: /^REF\s+(\d+)\s*[-_]\s*(\d+[A-Za-z])$/i, replacement: "REF_$1_$2" },
  { regex: /^NEW\s*[-_]\s*(\d+[A-Za-z])$/i, replacement: "NEW_$1" },
]

/** Deterministic sample-name normalization (LabFlow `canonicalSample`): trim,
 *  collapse whitespace, apply the canonical separator patterns, then normalize
 *  separator spacing. The normalized form is used only to *detect* name
 *  collisions (a consolidation proposal); it never establishes identity on its
 *  own, and originals are always preserved. */
export function normalizeSampleName(raw: string): string {
  let s = (raw ?? "").trim().replace(/\s+/g, " ")
  for (const { regex, replacement } of CANONICAL_SAMPLE_PATTERNS) {
    if (regex.test(s)) {
      s = s.replace(regex, replacement)
      break
    }
  }
  s = s.replace(/\s*([_-])\s*/g, "$1")
  return s
}

/** Word-boundary recognition of a reference sample (LabFlow `reference_token`). */
export function isReferenceSample(name: string): boolean {
  return /(?:^|[^A-Za-z0-9])REF(?=$|[^A-Za-z0-9])/i.test(name)
}

/** Parent directory of a relative path ("" at the archive root). */
export function parentDir(path: string): string {
  const parts = String(path).replace(/\\/g, "/").split("/").filter(Boolean)
  return parts.length > 1 ? parts.slice(0, -1).join("/") : ""
}

/** Leading acquisition sequence number from a filename, or null. */
export function acquisitionSequence(fileName: string): number | null {
  const base =
    String(fileName).replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? ""
  const m = /^(\d+)[_-]/.exec(base)
  return m ? Number(m[1]) : null
}

/**
 * Sample identity recovered from the CHOSE filename convention
 * ("…_Stability (JV)_IDENTITY.txt" and the analogous Parameters/Tracking
 * exports). Used only to associate supporting files with their acquisition —
 * never to establish a new identity. Returns null when the convention is not
 * present.
 */
export function identityFromFilename(fileName: string): string | null {
  const base =
    String(fileName).replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? ""
  const m = /_Stability \((?:JV|Parameters|Tracking)\)_(.+?)\.[^.]+$/.exec(base)
  return m ? normalizeSampleName(m[1]) : null
}

// ── Device identity recognition (LabFlow sample_identity + grouping) ──────────

// LabFlow `grouping.identity_patterns` (scientific-rules.js): split a canonical
// sample label into experiment / position / cell. Order matters (first match).
const IDENTITY_PATTERNS: {
  regex: RegExp
  experiment: number
  position: number
  cell: number
}[] = [
  {
    regex: /^(.+?)[_-](\d+)[_-](\d+[A-Za-z])$/i,
    experiment: 1,
    position: 2,
    cell: 3,
  },
  { regex: /^(.+?)[_-](\d+[A-Za-z])$/i, experiment: 1, position: 0, cell: 2 },
]

export type DeviceHierarchy = {
  /** Canonical full label. */
  sample: string
  /** Device base ("experiment" in LabFlow terms). */
  experiment: string
  position: string
  cell: string
  matched: boolean
}

/** LabFlow `sampleHierarchy`: split a label into experiment / position / cell
 *  via the configured identity patterns. A non-matching label is its own
 *  experiment — no invented split. */
export function deviceHierarchy(rawLabel: string): DeviceHierarchy {
  const sample = normalizeSampleName(rawLabel)
  for (const p of IDENTITY_PATTERNS) {
    const m = p.regex.exec(sample)
    if (m) {
      return {
        sample,
        experiment: (m[p.experiment] ?? "").trim() || sample,
        position: p.position > 0 ? (m[p.position] ?? "").trim() : "",
        cell: (m[p.cell] ?? "").trim(),
        matched: true,
      }
    }
  }
  return { sample, experiment: sample, position: "", cell: "", matched: false }
}

/** Candidate device identity for a measurement: the internal device field
 *  (LabFlow `sample_identity.internal_device_key`), reduced to its experiment
 *  base via the identity patterns, with a filename-convention fallback. This is
 *  evidence-based recognition — never an established identity. */
export function candidateDeviceIdentity(m: ServerMeasurement): string {
  const label =
    m.device ||
    identityFromFilename(m.filename) ||
    m.substrate_group ||
    m.filename
  return deviceHierarchy(label).experiment
}

// ── Pairing ──────────────────────────────────────────────────────────────────

type SourceGroup = { fw: ServerMeasurement[]; rv: ServerMeasurement[] }

function groupBySource(
  measurements: ServerMeasurement[],
): Map<string, SourceGroup> {
  const map = new Map<string, SourceGroup>()
  for (const m of measurements) {
    if (m.direction !== "FW" && m.direction !== "RV") continue
    const g = map.get(m.source) ?? { fw: [], rv: [] }
    if (m.direction === "FW") g.fw.push(m)
    else g.rv.push(m)
    map.set(m.source, g)
  }
  return map
}

/** LabFlow `diffPct`: |a−b| / max(|a|,|b|) × 100 (denominator is the larger
 *  magnitude, not the reverse value). */
function diffPct(a: number | null, b: number | null): number | null {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b))
    return null
  const max = Math.max(Math.abs(a), Math.abs(b))
  return max ? (Math.abs(a - b) / max) * 100 : 0
}

// ── Findings ─────────────────────────────────────────────────────────────────

/** FW/RV consistency, incomplete-pair and ambiguous-pair findings. Ambiguity is
 *  determined before exclusions: a source with several candidates stays
 *  ambiguous even if some are excluded. */
export function pairFindings(
  measurements: ServerMeasurement[],
): ImportFinding[] {
  const findings: ImportFinding[] = []
  for (const [source, g] of groupBySource(measurements)) {
    if (g.fw.length > 1 || g.rv.length > 1) {
      findings.push({
        severity: "attention",
        type: "ambiguous-scan",
        title: "Ambiguous scan pairing",
        detail: `This source has ${g.fw.length} forward and ${g.rv.length} reverse records and cannot be paired unambiguously.`,
        targets: [source],
        sources: [source],
      })
      continue
    }
    if (g.fw.length === 1 && g.rv.length === 0) {
      findings.push({
        severity: "attention",
        type: "incomplete-pair",
        title: "Reverse scan missing",
        detail: "This acquisition has a forward scan but no reverse scan.",
        targets: [source],
        sources: [source],
      })
    } else if (g.rv.length === 1 && g.fw.length === 0) {
      findings.push({
        severity: "attention",
        type: "incomplete-pair",
        title: "Forward scan missing",
        detail: "This acquisition has a reverse scan but no forward scan.",
        targets: [source],
        sources: [source],
      })
    }
    if (g.fw.length !== 1 || g.rv.length !== 1) continue
    const fw = g.fw[0]
    const rv = g.rv[0]
    const jscDiff = diffPct(fw.jsc ?? null, rv.jsc ?? null)
    if (jscDiff != null && jscDiff > JSC_DIFF_WARN_PCT) {
      findings.push({
        severity: "attention",
        type: "jsc-mismatch",
        title: "Jsc mismatch",
        detail: `FW/RV Jsc difference = ${jscDiff.toFixed(1)}%.`,
        targets: [source],
        sources: [source],
      })
    }
    const effDiff = diffPct(fw.eff ?? null, rv.eff ?? null)
    if (effDiff != null && effDiff > EFF_DIFF_WARN_PCT) {
      findings.push({
        severity: "attention",
        type: "efficiency-mismatch",
        title: "Efficiency mismatch",
        detail: `FW/RV efficiency difference = ${effDiff.toFixed(1)}%.`,
        targets: [source],
        sources: [source],
      })
    }
    const hyst = hysteresisPct(fw.eff, rv.eff)
    if (hyst != null && Math.abs(hyst) > HYSTERESIS_ABS_WARN_PCT) {
      findings.push({
        severity: "attention",
        type: "high-hysteresis",
        title: "High hysteresis",
        detail: `|hysteresis| = ${Math.abs(hyst).toFixed(1)}%.`,
        targets: [source],
        sources: [source],
      })
    }
  }
  return findings
}

/** Metric-specific scientific validity findings, reusing Plains' `quality.ts`
 *  (the authoritative warnings — never exclusions). Missing metrics are
 *  informational; non-finite/impossible values and out-of-typical-range values
 *  require attention. */
export function metricFindings(
  measurements: ServerMeasurement[],
): ImportFinding[] {
  const findings: ImportFinding[] = []
  for (const m of measurements) {
    for (const f of qualityFindings({
      fileType: "JV",
      voc: m.voc ?? undefined,
      jsc: m.jsc ?? undefined,
      ff: m.ff ?? undefined,
      value: m.eff ?? undefined,
    })) {
      const target = `${m.device || m.filename}${m.direction ? ` (${m.direction})` : ""}`
      const severity: FindingSeverity =
        f.severity === "missing" ? "info" : "attention"
      findings.push({
        severity,
        type: `metric-${f.metric.toLowerCase()}-${f.severity}`,
        title: f.metric,
        detail: f.message,
        targets: [target],
        sources: [m.source],
      })
    }
  }
  return findings
}

/** Reference sample labels among the measurements (LabFlow `reference_token`). */
export function referenceSamples(
  measurements: ServerMeasurement[],
): Set<string> {
  const refs = new Set<string>()
  for (const m of measurements) {
    const label = m.device || m.substrate_group || ""
    if (label && isReferenceSample(label)) refs.add(label)
  }
  return refs
}

/** Combined deterministic findings for the selected measurements. */
export function buildImportFindings(
  measurements: ServerMeasurement[],
): ImportFindings {
  const findings = [
    ...pairFindings(measurements),
    ...metricFindings(measurements),
  ]
  const attention = findings.filter((f) => f.severity === "attention").length
  return {
    findings,
    attention,
    info: findings.length - attention,
    references: referenceSamples(measurements),
  }
}

// ── Supporting-file association ──────────────────────────────────────────────

/** Parameters/Tracking files in the same folder whose filename identity matches
 *  the given JV source. Association is by the CHOSE filename convention only —
 *  a proposal surfaced in the Explore details, never a persisted relationship.
 *  When no convention evidence exists (null identity), nothing is associated. */
export function supportingFilesFor(
  jvSource: string,
  inventory: InventoryEntry[],
): string[] {
  const jvIdentity = identityFromFilename(jvSource)
  if (jvIdentity == null) return []
  const dir = parentDir(jvSource)
  const out: string[] = []
  for (const e of inventory) {
    if (e.directory) continue
    if (e.type !== "stability-parameters" && e.type !== "stability-tracking")
      continue
    if (parentDir(e.name) !== dir) continue
    if (identityFromFilename(e.name) === jvIdentity) out.push(e.name)
  }
  return out
}
