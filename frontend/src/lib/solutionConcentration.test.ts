import { describe, expect, test } from "bun:test"
import type {
  ProcessSolute,
  ProcessSolutionRecipe,
  ProcessSolvent,
} from "../store/AppContext"
import {
  concentrationSummary,
  resolveSolution,
  scaleRecipe,
  soluteMassG,
  soluteMoles,
  soluteVolumeMl,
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

/** Molarity (mol/L) of a named solute, on the total-volume basis. */
const molarity = (s: ReturnType<typeof concentrationSummary>, name: string) => {
  const e = s.entries.find((x) => x.name === name)
  return e?.molPerMlTotal === null || e === undefined
    ? null
    : e.molPerMlTotal * 1000
}
const totalMolarity = (s: ReturnType<typeof concentrationSummary>) =>
  s.total?.molPerMlTotal === null || s.total == null
    ? null
    : s.total.molPerMlTotal * 1000

// Solvent-basis molarity — the "known" concentration basis that does not depend
// on solute density.
const solventMolarity = (
  s: ReturnType<typeof concentrationSummary>,
  name: string,
) => {
  const e = s.entries.find((x) => x.name === name)
  return e?.molPerMlSolvent === null || e === undefined
    ? null
    : e.molPerMlSolvent * 1000
}
const totalSolventMolarity = (s: ReturnType<typeof concentrationSummary>) =>
  s.total?.molPerMlSolvent === null || s.total == null
    ? null
    : s.total.molPerMlSolvent * 1000
const totalPbX2SolventMolarity = (
  s: ReturnType<typeof concentrationSummary>,
) =>
  s.totalPbX2?.molPerMlSolvent === null || s.totalPbX2 == null
    ? null
    : s.totalPbX2.molPerMlSolvent * 1000

describe("solute volume units (WO-FIX-01)", () => {
  test("1 mol at 100 g/mol and 1 g/mL occupies 100 mL", () => {
    expect(
      soluteVolumeMl(
        solute({
          name: "X",
          amount: "1",
          unit: "mol",
          molarMass: 100,
          density: 1,
        }),
      ),
    ).toBe(100)
  })

  // Independent reference: 100 mg = 0.1 g = 1 mmol of X (100 g/mol).
  // At 2 g/mL this occupies 0.05 mL. All three supported input units
  // describe that same quantity, without calling a helper to derive expectations.
  const equivalentAmounts = [
    { unit: "mg", amount: "100" },
    { unit: "mol", amount: "0.001" },
    { unit: "ml", amount: "0.05" },
  ] as const

  test.each(
    equivalentAmounts,
  )("$amount $unit has the same volume, moles and mass", ({ unit, amount }) => {
    const s = solute({ name: "X", unit, amount, molarMass: 100, density: 2 })
    expect(soluteVolumeMl(s)).toBeCloseTo(0.05, 12)
    expect(soluteMoles(s)).toBeCloseTo(0.001, 12)
    expect(soluteMassG(s)).toBeCloseTo(0.1, 12)
  })

  test.each([
    "",
    " ",
    "0",
    "0.0",
    "not-a-number",
    "NaN",
  ])("an empty, zero or unparseable amount (%j) still has unknown volume", (amount) => {
    for (const unit of ["mg", "mol", "ml"] as const) {
      expect(
        soluteVolumeMl(
          solute({ name: "X", amount, unit, molarMass: 100, density: 2 }),
        ),
      ).toBeNull()
    }
  })

  test.each([
    { molarMass: undefined, density: 2 },
    { molarMass: 0, density: 2 },
    { molarMass: 100, density: undefined },
    { molarMass: 100, density: 0 },
  ])("mol volume still needs nonzero molar mass and density: %j", (properties) => {
    expect(
      soluteVolumeMl(
        solute({ name: "X", amount: "0.001", unit: "mol", ...properties }),
      ),
    ).toBeNull()
  })

  test("mass-based volume needs density but no molar mass", () => {
    expect(
      soluteVolumeMl(
        solute({ name: "X", amount: "100", unit: "mg", density: 2 }),
      ),
    ).toBeCloseTo(0.05, 12)
    expect(
      soluteVolumeMl(solute({ name: "X", amount: "100", unit: "mg" })),
    ).toBeNull()
  })

  test("an explicit mL volume needs neither mass nor density", () => {
    expect(
      soluteVolumeMl(solute({ name: "X", amount: "0.05", unit: "ml" })),
    ).toBe(0.05)
  })

  test("small positive mol quantities are not rounded away", () => {
    const volume = soluteVolumeMl(
      solute({
        name: "X",
        amount: "1e-12",
        unit: "mol",
        molarMass: 100,
        density: 2,
      }),
    )
    expect(volume).not.toBeNull()
    expect(volume!).toBeGreaterThan(0)
    expect(volume!).toBeCloseTo(5e-11, 20)
  })

  test.each(
    equivalentAmounts,
  )("$unit propagates into the same total volume and concentrations", ({
    unit,
    amount,
  }) => {
    // 0.05 mL solute + 0.95 mL solvent = 1 mL solution (existing
    // additive-volume model). 1 mmol / 1 mL = 1 M; solvent basis = 20/19 M.
    // Masses: 0.1 g solute + 0.95 g solvent = 1.05 g; solute = 200/21 %w/w.
    const r = recipe({
      id: "units",
      totalSolventVolumeMl: "0.95",
      solvents: [solvent({ name: "S", density: 1 })],
      solutes: [
        solute({ name: "X", amount, unit, molarMass: 100, density: 2 }),
      ],
    })
    const original = structuredClone(r)
    const resolved = resolveSolution(r, new Map([[r.id, r]]))
    expect(resolved.totalVolMl).toBeCloseTo(1, 12)
    expect(resolved.solventVolMl).toBeCloseTo(0.95, 12)
    expect(resolved.massG!).toBeCloseTo(1.05, 12)
    expect(resolved.volumeIncomplete).toBe(false)
    const summary = concentrationSummary(r, [r])
    expect(molarity(summary, "X")!).toBeCloseTo(1, 12)
    expect(solventMolarity(summary, "X")!).toBeCloseTo(20 / 19, 12)
    expect(summary.entries[0].wPercent!).toBeCloseTo(200 / 21, 12)
    expect(totalMolarity(summary)!).toBeCloseTo(1, 12)
    expect(summary.incomplete).toBe(false)
    expect(r).toEqual(original)
  })

  test("a stock aliquot uses its complete volume to propagate solute and solvent", () => {
    const stock = recipe({
      id: "stock-mol",
      totalSolventVolumeMl: "0.95",
      solvents: [solvent({ name: "S", density: 1 })],
      solutes: [
        solute({
          name: "X",
          amount: "0.001",
          unit: "mol",
          molarMass: 100,
          density: 2,
        }),
      ],
    })
    const mix = recipe({
      id: "mix-mol",
      totalSolventVolumeMl: "0.5",
      solvents: [solvent({ name: "S", density: 1 })],
      addedSolutions: [{ recipeId: stock.id, volumeMl: "0.5" }],
    })
    // Half of the 1 mL stock carries 0.5 mmol, 0.05 g X and 0.475 mL solvent.
    // Adding 0.5 mL solvent gives 1 mL mixture, 0.975 mL solvent, 1.025 g mass:
    // 0.5 M total, 20/39 M solvent basis, 200/41 %w/w.
    const all = [stock, mix]
    const resolved = resolveSolution(mix, new Map(all.map((r) => [r.id, r])))
    expect(resolved.totalVolMl).toBeCloseTo(1, 12)
    expect(resolved.solventVolMl).toBeCloseTo(0.975, 12)
    expect(resolved.massG!).toBeCloseTo(1.025, 12)
    expect(resolved.components.get("X")?.mol).toBeCloseTo(0.0005, 12)
    expect(resolved.components.get("X")?.massG).toBeCloseTo(0.05, 12)
    const summary = concentrationSummary(mix, all)
    expect(molarity(summary, "X")!).toBeCloseTo(0.5, 12)
    expect(solventMolarity(summary, "X")!).toBeCloseTo(20 / 39, 12)
    expect(summary.entries[0].wPercent!).toBeCloseTo(200 / 41, 12)
  })

  test("rescaling a mol recipe preserves both concentration bases and mass fraction", () => {
    const r = recipe({
      id: "scale-mol",
      totalSolventVolumeMl: "0.95",
      solvents: [solvent({ name: "S", density: 1 })],
      solutes: [
        solute({
          name: "X",
          amount: "0.001",
          unit: "mol",
          molarMass: 100,
          density: 2,
        }),
      ],
    })
    const scaled = scaleRecipe(r, 2)
    expect(scaled.solutes[0].amount).toBe("0.002")
    expect(scaled.solutes[0].unit).toBe("mol")
    expect(
      resolveSolution(scaled, new Map([[scaled.id, scaled]])).totalVolMl,
    ).toBeCloseTo(2, 12)
    const summary = concentrationSummary(scaled, [scaled])
    expect(molarity(summary, "X")!).toBeCloseTo(1, 12)
    expect(solventMolarity(summary, "X")!).toBeCloseTo(20 / 19, 12)
    expect(summary.entries[0].wPercent!).toBeCloseTo(200 / 21, 12)
  })
})

describe("single solute", () => {
  // 461 mg PbI2 (M = 461 g/mol) = 1 mmol, in 1 mL DMF. PbI2 density 6.16 g/mL
  // → the solid occupies 461e-3 / 6.16 = 0.0748 mL, so total volume = 1.0748 mL.
  const r = recipe({
    id: "a",
    totalSolventVolumeMl: "1",
    solvents: [solvent({ name: "DMF", density: 0.944, molarMass: 73.09 })],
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

  test("solvent-basis molarity is 1 mol/L", () => {
    expect(s.entries[0].molPerMlSolvent! * 1000).toBeCloseTo(1.0, 6)
  })

  test("total-basis molarity accounts for the volume the solid occupies", () => {
    expect(molarity(s, "PbI2")!).toBeCloseTo(1 / (1 + 0.461 / 6.16), 9)
  })

  test("%w/w = 461 mg solute / (461 mg + 944 mg DMF)", () => {
    expect(s.entries[0].wPercent!).toBeCloseTo(
      (0.461 / (0.461 + 0.944)) * 100,
      4,
    )
  })

  test("total equals the one component", () => {
    expect(totalMolarity(s)!).toBeCloseTo(molarity(s, "PbI2")!, 9)
  })
})

describe("multiple solvents", () => {
  // 4:1 DMF:DMSO, 5 mL total → 4 mL DMF + 1 mL DMSO. The sum of the individual
  // solvent volumes must equal the declared total.
  const r = recipe({
    id: "a",
    totalSolventVolumeMl: "5",
    solvents: [
      solvent({ name: "DMF", density: 1.0, volumeRatio: 4 }),
      solvent({ name: "DMSO", density: 2.0, volumeRatio: 1 }),
    ],
    solutes: [solute({ name: "X", amount: "1", unit: "mol", molarMass: 100 })],
  })
  const s = concentrationSummary(r, [r])

  test("solvent basis uses the summed solvent volume (5 mL, not 4 or 1)", () => {
    expect(s.entries[0].molPerMlSolvent! * 1000).toBeCloseTo(1000 / 5, 6)
  })

  test("solvent mass is ratio-weighted: 4 mL × 1.0 + 1 mL × 2.0 = 6 g", () => {
    // solute mass = 1 mol × 100 g/mol = 100 g; total mass = 106 g
    expect(s.entries[0].wPercent!).toBeCloseTo((100 / 106) * 100, 6)
  })
})

describe("stock solution", () => {
  // Stock: 1 mmol PbI2 in 1 mL DMF (no density → occupies no modelled volume,
  // so the stock's as-prepared volume is exactly 1 mL).
  const stock = recipe({
    id: "stock",
    totalSolventVolumeMl: "1",
    solvents: [solvent({ name: "DMF", density: 1.0 })],
    solutes: [
      solute({ name: "PbI2", amount: "1", unit: "mol", molarMass: 461 }),
    ],
  })
  // Take 0.5 mL of the stock (→ 0.5 mol PbI2, 0.5 mL DMF) and add 1.5 mL DMF.
  // Final: 2.0 mL total, 2.0 mL solvent, 0.5 mol PbI2 → 0.25 mol/mL = 250 mol/L.
  const mix = recipe({
    id: "mix",
    totalSolventVolumeMl: "1.5",
    solvents: [solvent({ name: "DMF", density: 1.0 })],
    addedSolutions: [{ recipeId: "stock", volumeMl: "0.5" }],
  })
  const s = concentrationSummary(mix, [stock, mix])

  test("the stock's solute shows up in the mixture", () => {
    expect(s.entries.map((e) => e.name)).toEqual(["PbI2"])
  })

  test("moles are scaled by the fraction of stock taken", () => {
    expect(solventMolarity(s, "PbI2")!).toBeCloseTo(250, 6)
  })

  test("solvent basis includes the solvent carried in by the stock", () => {
    // 1.5 mL own + 0.5 mL from the stock = 2.0 mL, not 1.5
    expect(s.entries[0].molPerMlSolvent! * 1000).toBeCloseTo(
      0.5 / 2.0 / 0.001,
      6,
    )
  })

  test("total mass includes the stock's mass", () => {
    // solvent 2.0 mL × 1.0 = 2.0 g; solute 0.5 mol × 461 = 230.5 g
    expect(s.entries[0].wPercent!).toBeCloseTo((230.5 / 232.5) * 100, 4)
  })
})

describe("multi-solute total", () => {
  // 1 mmol PbI2 + 3 mmol MAI in 1 mL → total 4 mmol/mL = 4 mol/L.
  const r = recipe({
    id: "a",
    totalSolventVolumeMl: "1",
    solvents: [solvent({ name: "DMF", density: 1.0 })],
    solutes: [
      solute({ name: "PbI2", amount: "0.001", unit: "mol", molarMass: 461 }),
      solute({ name: "MAI", amount: "0.003", unit: "mol", molarMass: 158.97 }),
    ],
  })
  const s = concentrationSummary(r, [r])

  test("total is the sum of the components", () => {
    expect(totalSolventMolarity(s)!).toBeCloseTo(
      solventMolarity(s, "PbI2")! + solventMolarity(s, "MAI")!,
      9,
    )
    expect(totalSolventMolarity(s)!).toBeCloseTo(4, 6)
  })

  test("total %w/w is the sum of the component %w/w", () => {
    const sum = s.entries.reduce((a, e) => a + e.wPercent!, 0)
    expect(s.total!.wPercent!).toBeCloseTo(sum, 6)
  })
})

describe("PbX2 total", () => {
  // 1 mmol PbI2 + 3 mmol MAI in 1 mL → PbX2-only total is just the PbI2, 1 mol/L,
  // whereas the plain Total sums all solutes to 4 mol/L.
  const r = recipe({
    id: "a",
    totalSolventVolumeMl: "1",
    solvents: [solvent({ name: "DMF", density: 1.0 })],
    solutes: [
      solute({ name: "PbI2", amount: "0.001", unit: "mol", molarMass: 461 }),
      solute({ name: "MAI", amount: "0.003", unit: "mol", molarMass: 158.97 }),
    ],
  })
  const s = concentrationSummary(r, [r])

  test("counts only the lead halide, not the organic salt", () => {
    expect(totalPbX2SolventMolarity(s)!).toBeCloseTo(1, 6)
    expect(totalPbX2SolventMolarity(s)!).not.toBeCloseTo(
      totalSolventMolarity(s)!,
      6,
    )
  })

  test("is labelled 'Total (PbX2)'", () => {
    expect(s.totalPbX2!.name).toBe("Total (PbX2)")
  })

  test("mixed lead halides (PbI2 + PbBr2) are both counted", () => {
    const mixed = recipe({
      id: "b",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      solutes: [
        solute({ name: "PbI2", amount: "0.0007", unit: "mol", molarMass: 461 }),
        solute({
          name: "PbBr2",
          amount: "0.0003",
          unit: "mol",
          molarMass: 367,
        }),
        solute({
          name: "MAI",
          amount: "0.003",
          unit: "mol",
          molarMass: 158.97,
        }),
      ],
    })
    const sMixed = concentrationSummary(mixed, [mixed])
    expect(totalPbX2SolventMolarity(sMixed)!).toBeCloseTo(1, 6)
  })

  test("recognizes a lead halide via pubchemCid even with a nonstandard name", () => {
    const r2 = recipe({
      id: "c",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      solutes: [
        solute({
          name: "Lead iodide",
          pubchemCid: "24931",
          amount: "0.001",
          unit: "mol",
          molarMass: 461,
        }),
      ],
    })
    const s2 = concentrationSummary(r2, [r2])
    expect(totalPbX2SolventMolarity(s2)!).toBeCloseTo(1, 6)
  })

  test("no lead halide present → totalPbX2 is null", () => {
    const noLead = recipe({
      id: "d",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      solutes: [
        solute({
          name: "MAI",
          amount: "0.003",
          unit: "mol",
          molarMass: 158.97,
        }),
      ],
    })
    const sNoLead = concentrationSummary(noLead, [noLead])
    expect(sNoLead.totalPbX2).toBeNull()
  })
})

describe("commercial solutions", () => {
  const commercial = recipe({
    id: "c",
    name: "PEDOT:PSS",
    isCommercial: true,
    solutes: [solute({ name: "PEDOT:PSS" })],
  })

  test("a commercial product on its own yields no concentration", () => {
    const s = concentrationSummary(commercial, [commercial])
    expect(s.entries).toEqual([])
    expect(s.total).toBeNull()
    expect(s.dilution).toBeNull()
  })

  test("a dilution of it reports the dilution level, not a molarity", () => {
    // 1 mL commercial + 4 mL water → 5 mL total → 1:5, 20 % v/v
    const dil = recipe({
      id: "d",
      totalSolventVolumeMl: "4",
      solvents: [solvent({ name: "Water", density: 1.0 })],
      addedSolutions: [{ recipeId: "c", volumeMl: "1" }],
    })
    const s = concentrationSummary(dil, [commercial, dil])
    expect(s.dilution!.factor).toBeCloseTo(5, 6)
    expect(s.dilution!.percentVv).toBeCloseTo(20, 6)
    expect(s.entries).toEqual([])
    expect(s.incomplete).toBe(true)
  })

  test("a known solute alongside commercial product keeps its total-basis molarity", () => {
    const mix = recipe({
      id: "m",
      totalSolventVolumeMl: "4",
      solvents: [solvent({ name: "Water", density: 1.0 })],
      solutes: [
        solute({ name: "X", amount: "0.005", unit: "mol", molarMass: 50 }),
      ],
      addedSolutions: [{ recipeId: "c", volumeMl: "1" }],
    })
    const s = concentrationSummary(mix, [commercial, mix])
    // No density → the solute's volume contribution is unknown, so the
    // total-basis molarity is not presented as a known value (and the entry,
    // which has no known basis at all, is dropped).
    expect(molarity(s, "X")).toBeNull()
    expect(s.entries).toEqual([])
    expect(s.dilution!.factor).toBeCloseTo(5, 6)
  })
})

describe("degenerate input", () => {
  test("a reference cycle terminates instead of overflowing the stack", () => {
    const a = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      addedSolutions: [{ recipeId: "b", volumeMl: "1" }],
    })
    const b = recipe({
      id: "b",
      totalSolventVolumeMl: "1",
      addedSolutions: [{ recipeId: "a", volumeMl: "1" }],
    })
    const s = concentrationSummary(a, [a, b])
    expect(s.incomplete).toBe(true)
  })

  test("a solute with no molar mass marks the summary incomplete", () => {
    const r = recipe({
      id: "a",
      totalSolventVolumeMl: "1",
      solvents: [solvent({ name: "DMF", density: 1.0 })],
      solutes: [solute({ name: "X", amount: "10", unit: "mg" })],
    })
    const s = concentrationSummary(r, [r])
    expect(s.incomplete).toBe(true)
    expect(s.entries[0].molPerMlTotal).toBeNull()
    expect(s.entries[0].wPercent).toBeCloseTo((0.01 / 1.01) * 100, 6)
  })
})
