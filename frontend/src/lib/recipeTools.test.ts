import { describe, expect, test } from "bun:test"
import type {
  ProcessSolute,
  ProcessSolutionRecipe,
  ProcessSolvent,
} from "../store/AppContext"
import {
  concentrationSummary,
  scaleRecipe,
  soluteMassMgFromMolarity,
  solventVolumesMl,
} from "./solutionConcentration"

const solvent = (
  p: Partial<ProcessSolvent> & { name: string },
): ProcessSolvent => ({
  id: p.name,
  pubchemCid: "",
  color: "#000",
  volumeRatio: 1,
  ...p,
})

const solute = (
  p: Partial<ProcessSolute> & { name: string },
): ProcessSolute => ({
  id: p.name,
  pubchemCid: "",
  color: "#000",
  amount: "0",
  unit: "mg",
  ...p,
})

const recipe = (
  p: Partial<ProcessSolutionRecipe> & { id: string },
): ProcessSolutionRecipe => ({
  name: p.id,
  totalSolventVolumeMl: "0",
  solvents: [],
  solutes: [],
  ...p,
})

describe("solventVolumesMl (individual solvent volumes)", () => {
  test("9:1 of 1 mL → 0.9 mL and 0.1 mL", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [
        solvent({ name: "DMF", volumeRatio: 9 }),
        solvent({ name: "DMSO", volumeRatio: 1 }),
      ],
    })
    const vols = solventVolumesMl(r)
    expect(vols[0].volumeMl).toBeCloseTo(0.9, 6)
    expect(vols[1].volumeMl).toBeCloseTo(0.1, 6)
  })

  test("equivalent 0.9:0.1 ratios give the same volumes", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [
        solvent({ name: "DMF", volumeRatio: 0.9 }),
        solvent({ name: "DMSO", volumeRatio: 0.1 }),
      ],
    })
    const vols = solventVolumesMl(r)
    expect(vols[0].volumeMl).toBeCloseTo(0.9, 6)
    expect(vols[1].volumeMl).toBeCloseTo(0.1, 6)
  })

  test("invalid input yields null volumes, not fabricated zeros", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "0",
      solvents: [
        solvent({ name: "DMF", volumeRatio: 9 }),
        solvent({ name: "DMSO", volumeRatio: 1 }),
      ],
    })
    expect(solventVolumesMl(r).map((v) => v.volumeMl)).toEqual([null, null])
  })

  test("no solvents → empty result", () => {
    expect(solventVolumesMl(recipe({ id: "a" }))).toEqual([])
  })
})

describe("soluteMassMgFromMolarity (inverse preparation, solvent-volume basis)", () => {
  test("1.4501 M × 1 mL × 461 g/mol ≈ 668.5 mg", () => {
    // 1.4501 is the concentration rounded to 4 dp; the product is within 0.005 mg.
    expect(soluteMassMgFromMolarity(1.4501, 1, 461)).toBeCloseTo(668.5, 2)
  })

  test("missing inputs return null (no fabricated zero)", () => {
    expect(soluteMassMgFromMolarity(null, 1, 461)).toBeNull()
    expect(soluteMassMgFromMolarity(1.4501, null, 461)).toBeNull()
    expect(soluteMassMgFromMolarity(1.4501, 1, undefined)).toBeNull()
  })

  test("non-positive volume or molar mass return null", () => {
    expect(soluteMassMgFromMolarity(1.4501, 0, 461)).toBeNull()
    expect(soluteMassMgFromMolarity(1.4501, 1, 0)).toBeNull()
  })
})

describe("demo recipe round-trip (regression)", () => {
  // DMF 90% / DMSO 10% by solvent volume, 1 mL total, 668.5 mg PbI2 (461 g/mol).
  const r = recipe({
    id: "demo",
    totalSolventVolumeMl: "1",
    solvents: [
      solvent({ name: "DMF", volumeRatio: 9 }),
      solvent({ name: "DMSO", volumeRatio: 1 }),
    ],
    solutes: [
      solute({ name: "PbI2", amount: "668.5", unit: "mg", molarMass: 461 }),
    ],
  })

  test("solvent-basis molarity ≈ 1.4501 M", () => {
    const s = concentrationSummary(r, [r])
    expect(s.entries[0].molPerMlSolvent! * 1000).toBeCloseTo(1.4501, 4)
  })

  test("inverse calculation reproduces the solute amount", () => {
    const s = concentrationSummary(r, [r])
    const m = s.entries[0].molPerMlSolvent! * 1000
    expect(soluteMassMgFromMolarity(m, 1, 461)!).toBeCloseTo(668.5, 3)
  })
})

describe("scaleRecipe (proportional rescaling)", () => {
  test("scales solvent total, solute amounts and stock volumes; ratios unchanged", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      totalStockSolutionVolumeMl: "1",
      solvents: [
        solvent({ name: "DMF", volumeRatio: 9 }),
        solvent({ name: "DMSO", volumeRatio: 1 }),
      ],
      solutes: [
        solute({ name: "PbI2", amount: "668.5", unit: "mg", molarMass: 461 }),
      ],
      addedSolutions: [{ recipeId: "stock", volumeRatio: 1, volumeMl: "1" }],
    })
    const out = scaleRecipe(r, 2)
    expect(out.totalSolventVolumeMl).toBe("2")
    expect(out.totalStockSolutionVolumeMl).toBe("2")
    expect(out.solutes[0].amount).toBe("1337")
    expect(out.addedSolutions![0].volumeMl).toBe("2")
    // Ratios are relative and unchanged.
    expect(out.solvents.map((s) => s.volumeRatio)).toEqual([9, 1])
    expect(out.addedSolutions![0].volumeRatio).toBe(1)
  })

  test("concentration is preserved under scaling", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", volumeRatio: 1 })],
      solutes: [
        solute({ name: "PbI2", amount: "461", unit: "mg", molarMass: 461 }),
      ],
    })
    const before = concentrationSummary(r, [r]).entries[0].molPerMlSolvent!
    const after = concentrationSummary(scaleRecipe(r, 3), [
      r,
      scaleRecipe(r, 3),
    ]).entries[0].molPerMlSolvent!
    expect(after).toBeCloseTo(before, 9)
  })

  test("invalid factor is a no-op", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solutes: [solute({ name: "PbI2", amount: "100" })],
    })
    expect(scaleRecipe(r, 0)).toBe(r)
    expect(scaleRecipe(r, Number.NaN)).toBe(r)
  })
})

describe("missing density → estimated total-volume molarity is not known", () => {
  test("solvent-basis molarity stays known, total-basis is null", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      // PbI2 weighed in mg with a molar mass but NO density: its volume
      // contribution is unknowable, so the as-prepared (total) volume is an
      // underestimate and must not be presented as a known molarity.
      solutes: [
        solute({ name: "PbI2", amount: "461", unit: "mg", molarMass: 461 }),
      ],
    })
    const s = concentrationSummary(r, [r])
    expect(s.entries[0].molPerMlSolvent! * 1000).toBeCloseTo(1.0, 6)
    expect(s.entries[0].molPerMlTotal).toBeNull()
  })

  test("with density present the total-basis molarity is known", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      solutes: [
        solute({
          name: "PbI2",
          amount: "461",
          unit: "mg",
          molarMass: 461,
          density: 6.16,
        }),
      ],
    })
    const s = concentrationSummary(r, [r])
    expect(s.entries[0].molPerMlTotal).not.toBeNull()
  })
})
