// Grouping proposals for the import wizard. Pure, deterministic functions that
// propose device groups from the parsed measurements — organizational proposals,
// never inferred scientific identities.

import {
  acquisitionSequence,
  candidateDeviceIdentity,
  type DeviceHierarchy,
  deviceHierarchy,
  normalizeSampleName,
} from "@/lib/importFindings"
import type { ServerMeasurement } from "@/lib/parseMeasurements"

/** Stable identity for one measurement record within its source file. */
export function measurementKey(m: ServerMeasurement): string {
  return `${m.source}|${m.direction ?? "?"}|${m.filename}`
}

/** The physical sample/device label a measurement carries (preserved verbatim —
 *  never reduced to an experimental group). */
export function sampleLabel(m: ServerMeasurement): string {
  return m.device || m.substrate_group || m.filename
}

export type GroupingMode =
  | "recommended"
  | "device"
  | "folder"
  | "single"
  | "manual"

export type ProposedGroup = {
  id: string
  name: string
  memberKeys: string[]
  /** Substrate association (only meaningful when appending to a designed
   *  experiment with substrates). null = unassigned. */
  assignedSubstrateId: string | null
}

/** Parent directory of a source path ("" when at the root). */
function parentFolder(source: string): string {
  const clean = source.replace(/\\/g, "/")
  const idx = clean.lastIndexOf("/")
  return idx < 0 ? "" : clean.slice(0, idx)
}

/** The grouping label a measurement would use under the given mode. */
export function groupLabel(m: ServerMeasurement, mode: GroupingMode): string {
  switch (mode) {
    case "recommended":
      // Experimental group = candidate device base (LabFlow sampleHierarchy
      // experiment). Distinct cells/samples stay distinct *within* the group.
      return candidateDeviceIdentity(m) || sampleLabel(m)
    case "device":
      return m.substrate_group || m.device || m.filename
    case "folder":
      return (
        parentFolder(m.source) || m.substrate_group || m.device || m.filename
      )
    case "single":
      return "Imported measurements"
    case "manual":
      return ""
  }
}

/** Propose groups + per-measurement assignment for the given mode. */
export function proposeGroups(
  measurements: ServerMeasurement[],
  mode: GroupingMode,
): { groups: ProposedGroup[]; assignment: Map<string, string | null> } {
  const assignment = new Map<string, string | null>()
  if (mode === "manual") {
    for (const m of measurements) assignment.set(measurementKey(m), null)
    return { groups: [], assignment }
  }
  const byLabel = new Map<string, ProposedGroup>()
  for (const m of measurements) {
    const label = groupLabel(m, mode)
    let g = byLabel.get(label)
    if (!g) {
      g = {
        id: crypto.randomUUID(),
        name: label,
        memberKeys: [],
        assignedSubstrateId: null,
      }
      byLabel.set(label, g)
    }
    g.memberKeys.push(measurementKey(m))
  }
  const groups = Array.from(byLabel.values())
  for (const g of groups) {
    for (const key of g.memberKeys) assignment.set(key, g.id)
  }
  return { groups, assignment }
}

export type ConsolidationProposal = {
  id: string
  /** Proposed group name. */
  name: string
  /** Why this consolidation is proposed. */
  reason: "normalized-name" | "shared-identity"
  /** Distinct original device labels that map to the candidate identity. */
  rawLabels: string[]
  /** Measurement keys covered by the proposal. */
  memberKeys: string[]
  /** Human-readable evidence (cells/positions, normalization). */
  evidence: string
}

/** Detect consolidation proposals: distinct device labels that either
 *  normalize to the same name (LabFlow `canonicalSample`) or share a candidate
 *  device base (LabFlow `sampleHierarchy` experiment). A proposal is never
 *  applied automatically — normalized/hierarchical labels never establish
 *  identity, and nothing is merged silently. */
export function consolidationProposals(
  measurements: ServerMeasurement[],
): ConsolidationProposal[] {
  const byBase = new Map<
    string,
    {
      rawLabels: Set<string>
      keys: string[]
      hierarchies: DeviceHierarchy[]
    }
  >()
  for (const m of measurements) {
    const raw = m.device || m.substrate_group || m.filename
    const h = deviceHierarchy(raw)
    const g = byBase.get(h.experiment) ?? {
      rawLabels: new Set(),
      keys: [],
      hierarchies: [],
    }
    g.rawLabels.add(raw)
    g.keys.push(measurementKey(m))
    g.hierarchies.push(h)
    byBase.set(h.experiment, g)
  }

  const proposals: ConsolidationProposal[] = []
  for (const [base, g] of byBase) {
    if (g.rawLabels.size < 2) continue
    const normalized = new Set([...g.rawLabels].map(normalizeSampleName))
    const isNameCollision = normalized.size === 1
    const cells = new Set(
      g.hierarchies.map((h) => h.cell).filter((c): c is string => !!c),
    )
    const positions = new Set(
      g.hierarchies.map((h) => h.position).filter((p): p is string => !!p),
    )
    let evidence: string
    if (isNameCollision) {
      evidence = `labels normalize to “${[...normalized][0]}”`
    } else {
      const parts: string[] = []
      if (cells.size)
        parts.push(
          `${cells.size} cell${cells.size === 1 ? "" : "s"} (${[...cells].join(", ")})`,
        )
      if (positions.size)
        parts.push(
          `${positions.size} position${positions.size === 1 ? "" : "s"}`,
        )
      evidence = parts.length
        ? `same device, ${parts.join(", ")}`
        : "shared device identity"
    }
    proposals.push({
      id: crypto.randomUUID(),
      name: isNameCollision ? normalizeSampleName([...g.rawLabels][0]) : base,
      reason: isNameCollision ? "normalized-name" : "shared-identity",
      rawLabels: [...g.rawLabels],
      memberKeys: g.keys,
      evidence,
    })
  }
  return proposals
}

export type GroupEvidence = {
  /** Distinct source files (acquisitions). */
  acquisitions: number
  /** Distinct parent folders (runs/conditions). */
  folders: string[]
  /** Distinct leading sequence numbers. */
  sequences: number[]
  /** Distinct cells recognized by the identity patterns. */
  cells: string[]
  /** Distinct positions recognized by the identity patterns. */
  positions: string[]
}

/** Acquisition evidence for a set of measurements: repeated acquisitions,
 *  run folders, sequences and the cells/positions of a candidate device. Used
 *  to annotate proposed groups — recognition, never established identity. */
export function groupEvidence(
  measurements: ServerMeasurement[],
): GroupEvidence {
  const sources = new Set<string>()
  const folders = new Set<string>()
  const sequences = new Set<number>()
  const cells = new Set<string>()
  const positions = new Set<string>()
  for (const m of measurements) {
    sources.add(m.source)
    const folder = parentFolder(m.source)
    if (folder) folders.add(folder)
    const seq = acquisitionSequence(m.filename)
    if (seq != null) sequences.add(seq)
    const h = deviceHierarchy(m.device || m.substrate_group || m.filename)
    if (h.cell) cells.add(h.cell)
    if (h.position) positions.add(h.position)
  }
  return {
    acquisitions: sources.size,
    folders: [...folders].sort(),
    sequences: [...sequences].sort((a, b) => a - b),
    cells: [...cells].sort(),
    positions: [...positions].sort(),
  }
}

export type RecommendedOrganization = {
  groups: ProposedGroup[]
  assignment: Map<string, string | null>
  /** Unresolved identity ambiguities (labels that normalize to one name). */
  ambiguities: ConsolidationProposal[]
}

/** Compose the deterministic recognition functions into one recommended
 *  organization: experimental groups keyed by candidate device identity, with
 *  distinct sample/device labels preserved *within* each group, plus the
 *  unresolved identity ambiguities (name collisions) that need a human look.
 *
 *  Experimental grouping is deliberately not physical identity: a shared
 *  experimental group does not mean the cells/samples inside it are one
 *  physical device. */
export function recommendOrganization(
  measurements: ServerMeasurement[],
): RecommendedOrganization {
  const { groups, assignment } = proposeGroups(measurements, "recommended")
  const ambiguities = consolidationProposals(measurements).filter(
    (p) => p.reason === "normalized-name",
  )
  return { groups, assignment, ambiguities }
}
