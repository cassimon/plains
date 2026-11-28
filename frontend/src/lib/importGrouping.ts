// Grouping proposals for the import wizard. Pure, deterministic functions that
// propose device groups from the parsed measurements — organizational proposals,
// never inferred scientific identities.

import type { ServerMeasurement } from "@/lib/parseMeasurements"

/** Stable identity for one measurement record within its source file. */
export function measurementKey(m: ServerMeasurement): string {
  return `${m.source}|${m.direction ?? "?"}|${m.filename}`
}

export type GroupingMode = "device" | "folder" | "single" | "manual"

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
