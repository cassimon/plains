import { describe, expect, test } from "bun:test"
import {
  buildImportFindings,
  candidateDeviceIdentity,
  deviceHierarchy,
  isReferenceSample,
  normalizeSampleName,
  pairFindings,
  supportingFilesFor,
} from "./importFindings"
import {
  consolidationProposals,
  groupEvidence,
  groupLabel,
  recommendOrganization,
  sampleLabel,
} from "./importGrouping"
import type { InventoryEntry, ServerMeasurement } from "./parseMeasurements"

function m(over: Partial<ServerMeasurement> = {}): ServerMeasurement {
  return {
    file: "sub/Dev_Stability (JV)_N01_1A.txt",
    filename: "Dev_Stability (JV)_N01_1A.txt",
    device: "N01-1A",
    direction: "FW",
    voc: 1.1,
    jsc: 22.5,
    ff: 76.4,
    eff: 18.9,
    source: "sub/Dev_Stability (JV)_N01_1A.txt",
    batch: "sub",
    in_summary: null,
    cell: "1",
    pixel: "A",
    substrate_group: "N01",
    ...over,
  }
}

describe("normalizeSampleName (LabFlow canonicalSample)", () => {
  test("collapses separator spacing", () => {
    expect(normalizeSampleName("N01 - 1A")).toBe("N01-1A")
  })

  test("applies the REF canonical pattern", () => {
    // LabFlow `REF\s+(\d+)\s*[-_]\s*(\d+[A-Za-z])` requires a digit+letter cell.
    expect(normalizeSampleName("REF 1-1A")).toBe("REF_1_1A")
    expect(normalizeSampleName("REF_1_1A")).toBe("REF_1_1A")
  })

  test("applies the N canonical pattern", () => {
    expect(normalizeSampleName("N 01-1A")).toBe("N0_1_1A")
  })

  test("does not collapse distinct separators globally", () => {
    // "N01-1A" and "N01_1A" differ only in separator and are NOT unified by
    // the canonical patterns (fallback_separator_normalization is off).
    expect(normalizeSampleName("N01-1A")).not.toBe(
      normalizeSampleName("N01_1A"),
    )
  })
})

describe("isReferenceSample", () => {
  test("recognizes the REF token on word boundaries", () => {
    expect(isReferenceSample("REF_1_A")).toBe(true)
    expect(isReferenceSample("REF-1-A")).toBe(true)
  })

  test("does not match REF inside a larger token", () => {
    expect(isReferenceSample("PREFER_1_A")).toBe(false)
  })
})

describe("pairFindings (LabFlow pair_checks)", () => {
  test("no findings for a clean FW/RV pair", () => {
    const fw = m({ direction: "FW", eff: 18.9, jsc: 22.5 })
    const rv = m({ direction: "RV", eff: 19.1, jsc: 22.6 })
    expect(pairFindings([fw, rv])).toEqual([])
  })

  test("missing reverse scan is reported", () => {
    const fw = m({ direction: "FW" })
    const findings = pairFindings([fw])
    expect(
      findings.some(
        (f) => f.type === "incomplete-pair" && /reverse/i.test(f.title),
      ),
    ).toBe(true)
  })

  test("ambiguous scan (multiple candidates) is reported", () => {
    const fw1 = m({ direction: "FW", filename: "a.txt" })
    const fw2 = m({ direction: "FW", filename: "b.txt" })
    const rv = m({ direction: "RV" })
    expect(
      pairFindings([fw1, fw2, rv]).some((f) => f.type === "ambiguous-scan"),
    ).toBe(true)
  })

  test("Jsc mismatch above 20%", () => {
    const fw = m({ direction: "FW", jsc: 20 })
    const rv = m({ direction: "RV", jsc: 30 })
    expect(pairFindings([fw, rv]).some((f) => f.type === "jsc-mismatch")).toBe(
      true,
    )
  })

  test("hysteresis threshold is 30 percentage points (LabFlow 0.3 fraction)", () => {
    // 50% hysteresis triggers; 28.6% does not.
    const high = pairFindings([
      m({ direction: "FW", eff: 10 }),
      m({ direction: "RV", eff: 20 }),
    ])
    expect(high.some((f) => f.type === "high-hysteresis")).toBe(true)

    const low = pairFindings([
      m({ direction: "FW", eff: 10 }),
      m({ direction: "RV", eff: 14 }),
    ])
    expect(low.some((f) => f.type === "high-hysteresis")).toBe(false)
  })
})

describe("buildImportFindings (references + severities)", () => {
  test("recognizes reference devices", () => {
    const ref = m({ device: "REF_1_A", substrate_group: "REF_1" })
    const res = buildImportFindings([ref])
    expect(res.references.has("REF_1_A")).toBe(true)
  })

  test("missing metrics are informational, not attention", () => {
    const partial = m({ voc: null, jsc: null, ff: null, eff: null })
    const res = buildImportFindings([partial])
    expect(res.info).toBeGreaterThan(0)
    expect(
      res.findings.some(
        (f) => f.severity === "info" && f.type.startsWith("metric-"),
      ),
    ).toBe(true)
  })
})

describe("supportingFilesFor (filename-convention association)", () => {
  const inv = (name: string, type: string): InventoryEntry => ({
    name,
    directory: false,
    size: 10,
    type,
    recognized: true,
  })

  test("associates Parameters/Tracking files with matching identity in the same folder", () => {
    const jvSource = "batch/Dev_Stability (JV)_REF_1_A.txt"
    const inventory = [
      inv(
        "batch/Dev_Stability (Parameters)_REF_1_A.txt",
        "stability-parameters",
      ),
      inv("batch/Dev_Stability (Tracking)_REF_1_A.txt", "stability-tracking"),
      inv("batch/Dev_Stability (Parameters)_OTHER.txt", "stability-parameters"),
      inv(
        "other/Dev_Stability (Parameters)_REF_1_A.txt",
        "stability-parameters",
      ),
    ]
    const support = supportingFilesFor(jvSource, inventory)
    expect(support).toContain("batch/Dev_Stability (Parameters)_REF_1_A.txt")
    expect(support).toContain("batch/Dev_Stability (Tracking)_REF_1_A.txt")
    expect(support).not.toContain("batch/Dev_Stability (Parameters)_OTHER.txt")
    expect(support).not.toContain(
      "other/Dev_Stability (Parameters)_REF_1_A.txt",
    )
  })

  test("returns nothing when the JV source lacks the filename convention", () => {
    const inventory = [
      inv(
        "batch/Dev_Stability (Parameters)_REF_1_A.txt",
        "stability-parameters",
      ),
    ]
    expect(supportingFilesFor("batch/JV_0002_C.txt", inventory)).toEqual([])
  })
})

describe("consolidationProposals (name-collision proposals)", () => {
  test("distinct labels normalizing to the same name propose a merge", () => {
    const a = m({
      device: "REF 1-1A",
      substrate_group: "",
      filename: "a.txt",
      source: "a.txt",
    })
    const b = m({
      device: "REF_1_1A",
      substrate_group: "",
      filename: "b.txt",
      source: "b.txt",
    })
    const proposals = consolidationProposals([a, b])
    expect(proposals.length).toBe(1)
    expect(proposals[0].name).toBe("REF_1_1A")
    expect(proposals[0].reason).toBe("normalized-name")
    expect(proposals[0].rawLabels).toContain("REF 1-1A")
    expect(proposals[0].rawLabels).toContain("REF_1_1A")
  })

  test("same device base with different cells proposes a shared-identity merge", () => {
    const a = m({ device: "N01_1A", substrate_group: "" })
    const b = m({
      device: "N01_1B",
      substrate_group: "",
      filename: "b.txt",
      source: "b.txt",
    })
    const proposals = consolidationProposals([a, b])
    expect(proposals.length).toBe(1)
    expect(proposals[0].name).toBe("N01")
    expect(proposals[0].reason).toBe("shared-identity")
  })

  test("identical labels do not propose a merge", () => {
    const a = m({ device: "N01_1A" })
    const b = m({ device: "N01_1A", filename: "b.txt", source: "b.txt" })
    expect(consolidationProposals([a, b])).toEqual([])
  })
})

describe("deviceHierarchy (LabFlow sampleHierarchy)", () => {
  test("splits hyphenated device-cell labels", () => {
    expect(deviceHierarchy("ADDITIVE-1A")).toMatchObject({
      experiment: "ADDITIVE",
      cell: "1A",
      matched: true,
    })
  })

  test("splits single-underscore device-cell labels", () => {
    expect(deviceHierarchy("N01_1B")).toMatchObject({
      experiment: "N01",
      cell: "1B",
      matched: true,
    })
  })

  test("leaves unmatched labels as their own experiment", () => {
    expect(deviceHierarchy("Device 1 Run 1 alt")).toMatchObject({
      experiment: "Device 1 Run 1 alt",
      matched: false,
    })
  })
})

describe("candidateDeviceIdentity", () => {
  test("prefers the internal device field, reduced to its base", () => {
    expect(candidateDeviceIdentity(m({ device: "ADDITIVE-1A" }))).toBe(
      "ADDITIVE",
    )
  })

  test("falls back to filename identity", () => {
    const mm = m({
      device: "",
      substrate_group: "",
      filename: "Dev_Stability (JV)_N01_1A.txt",
      source: "Dev_Stability (JV)_N01_1A.txt",
    })
    expect(candidateDeviceIdentity(mm)).toBe("N01")
  })
})

describe("groupEvidence (repeated acquisitions / runs / sequences)", () => {
  test("recognizes repeated acquisitions across folders", () => {
    const a = m({
      device: "BH",
      substrate_group: "BH",
      source: "run1/Stability (JV)_BH.txt",
      filename: "Stability (JV)_BH.txt",
    })
    const b = m({
      device: "BH",
      substrate_group: "BH",
      source: "run2/Stability (JV)_BH.txt",
      filename: "Stability (JV)_BH.txt",
      direction: "RV",
    })
    const ev = groupEvidence([a, b])
    expect(ev.acquisitions).toBe(2)
    expect(ev.folders).toEqual(["run1", "run2"])
  })

  test("recognizes leading sequences", () => {
    const a = m({
      source: "d/0001_file.txt",
      filename: "0001_file.txt",
    })
    const b = m({
      source: "d/0002_file.txt",
      filename: "0002_file.txt",
      direction: "RV",
    })
    const ev = groupEvidence([a, b])
    expect(ev.sequences).toEqual([1, 2])
  })
})

describe("recommendOrganization (experimental grouping ≠ physical identity)", () => {
  test("groups cells of one device into one experimental group, samples kept distinct", () => {
    const a = m({ device: "ADDITIVE-1A", substrate_group: "" })
    const b = m({
      device: "ADDITIVE-1B",
      substrate_group: "",
      filename: "b.txt",
      source: "b.txt",
    })
    const org = recommendOrganization([a, b])
    expect(org.groups.length).toBe(1)
    expect(org.groups[0].name).toBe("ADDITIVE")
    expect(org.groups[0].memberKeys.length).toBe(2)
    // Distinct physical samples preserved within the group.
    expect(sampleLabel(a)).not.toBe(sampleLabel(b))
    expect(org.ambiguities).toEqual([])
  })

  test("name collisions within a group become unresolved ambiguities", () => {
    const a = m({
      device: "REF 1-1A",
      substrate_group: "",
      filename: "a.txt",
      source: "a.txt",
    })
    const b = m({
      device: "REF_1_1A",
      substrate_group: "",
      filename: "b.txt",
      source: "b.txt",
    })
    const org = recommendOrganization([a, b])
    expect(org.groups.length).toBe(1)
    expect(org.ambiguities.length).toBe(1)
    expect(org.ambiguities[0].name).toBe("REF_1_1A")
  })

  test("groupLabel(recommended) uses the candidate device identity", () => {
    expect(groupLabel(m({ device: "ADDITIVE-1A" }), "recommended")).toBe(
      "ADDITIVE",
    )
  })
})
