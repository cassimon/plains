import { expect, test } from "./fixtures"

const SHOTS = "/tmp/plains-verify"

async function addSolventManual(
  page: import("@playwright/test").Page,
  name: string,
) {
  await page.getByRole("button", { name: "Add Solvent" }).click()
  await page.getByRole("button", { name: /without PubChem/ }).click()
  await page.getByLabel("Name", { exact: true }).fill(name)
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.waitForTimeout(150)
}

async function addSoluteManual(
  page: import("@playwright/test").Page,
  name: string,
  molarMass: string,
  amount: string,
) {
  await page.getByRole("button", { name: "Add Solute" }).click()
  await page.getByRole("button", { name: /without PubChem/ }).click()
  await page.getByLabel("Name *", { exact: true }).fill(name)
  await page.getByLabel("Molar mass (g/mol)").fill(molarMass)
  await page.getByLabel("Amount").fill(amount)
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.waitForTimeout(150)
}

async function hasOverflow(
  page: import("@playwright/test").Page,
): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  )
}

test("responsive: nav collapses, process sidebar collapses, editor is readable at 960px", async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 960, height: 900 })
  await page.goto("/processes")
  await page.waitForLoadState("networkidle")

  // Main nav is collapsed into a burger at 960px.
  await expect(
    page.getByRole("button", { name: "Toggle navigation" }),
  ).toBeVisible()

  // Create a process and open Chemistry.
  await page.getByRole("button", { name: "New Process" }).first().click()
  await page.waitForTimeout(600)

  // The compact process selector replaces the sidebar at this width.
  await expect(page.getByLabel("Select process")).toBeVisible()

  // Add a custom solution.
  await page.getByRole("button", { name: "Custom Solution" }).first().click()
  await page
    .locator('[role="menuitem"]')
    .filter({ hasText: "perovskite precursor" })
    .first()
    .click({ force: true })
  await page.waitForTimeout(300)

  // Populate DMF (9), DMSO (1), PbI2 (668.5 mg, 461 g/mol).
  await addSolventManual(page, "DMF")
  await addSolventManual(page, "DMSO")
  await addSoluteManual(page, "PbI2", "461", "668.5")

  // Set DMF ratio to 9: the ratio inputs default to value "1"; total volume is
  // also "1". The first ratio input (nth 1, after the total-volume input) is DMF.
  const ratioInputs = page.locator('input[value="1"]')
  await ratioInputs.nth(1).fill("9")
  await page.waitForTimeout(400)

  const body = await page.locator("body").innerText()

  // Individual solvent volumes: 0.9 mL and 0.1 mL.
  expect(body).toMatch(/0\.9\s*mL/)
  expect(body).toMatch(/0\.1\s*mL/)

  // Concentration is computed and shown (≈1.45 M per solvent volume).
  expect(body).toMatch(/per solv\. vol\./)

  // No app-level horizontal overflow.
  expect(await hasOverflow(page)).toBe(false)

  await page.screenshot({ path: `${SHOTS}/resp-960-populated.png` })

  // Capture the same populated solution at the other required widths.
  for (const width of [1440, 1280, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(250)
    expect(await hasOverflow(page)).toBe(false)
    await page.screenshot({ path: `${SHOTS}/resp-${width}-populated.png` })
  }
})

test("responsive: editor occupies most of the viewport at 960px", async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 960, height: 900 })
  await page.goto("/processes")
  await page.waitForLoadState("networkidle")
  await page.getByRole("button", { name: "New Process" }).first().click()
  await page.waitForTimeout(600)
  await page.getByRole("button", { name: "Custom Solution" }).first().click()
  await page
    .locator('[role="menuitem"]')
    .filter({ hasText: "perovskite precursor" })
    .first()
    .click({ force: true })
  await page.waitForTimeout(300)
  await addSolventManual(page, "DMF")

  // The solution editor's name input is wide enough to type into.
  const nameInput = page.locator('input[placeholder="Name"]').first()
  await nameInput.click()
  await nameInput.fill("Perovskite precursor solution")

  const width = await nameInput.evaluate(
    (el) => el.getBoundingClientRect().width,
  )
  expect(width).toBeGreaterThan(120)
  await page.screenshot({ path: `${SHOTS}/resp-960-editor.png` })
})
