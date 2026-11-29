import { expect, test } from "./fixtures"

const SHOTS = "/tmp/plains-verify"

async function addSolvent(
  page: import("@playwright/test").Page,
  name: string,
  density: string,
  molarMass: string,
  cid: string,
) {
  await page.getByRole("button", { name: "Add Solvent" }).click()
  await page.getByRole("button", { name: /without PubChem/ }).click()
  await page.getByLabel("Name", { exact: true }).fill(name)
  await page.getByLabel("Density (g/mL)").fill(density)
  await page.getByLabel("Molar mass (g/mol)").fill(molarMass)
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.waitForTimeout(150)
  // Fill the CID into the just-added row's CID field (last one).
  await page.locator('input[placeholder="CID"]').last().fill(cid)
  await page.waitForTimeout(100)
}

async function addSolute(
  page: import("@playwright/test").Page,
  name: string,
  molarMass: string,
  density: string,
  amount: string,
  cid: string,
) {
  await page.getByRole("button", { name: "Add Solute" }).click()
  await page.getByRole("button", { name: /without PubChem/ }).click()
  await page.getByLabel("Name *", { exact: true }).fill(name)
  await page.getByLabel("Amount").fill(amount)
  await page.getByLabel("Molar mass (g/mol)").fill(molarMass)
  await page.getByLabel("Density (g/mL)").fill(density)
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.waitForTimeout(150)
  await page.locator('input[placeholder="CID"]').last().fill(cid)
  await page.waitForTimeout(100)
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

async function setupPopulated(page: import("@playwright/test").Page) {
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

  await addSolvent(page, "DMF", "0.944", "73.09", "6228")
  await addSolvent(page, "DMSO", "1.1", "78.13", "679")
  await addSolute(page, "PbI2", "461", "6.16", "668.5", "24931")

  // Set DMF ratio to 9 (after the total-volume input).
  await page.locator('input[value="1"]').nth(1).fill("9")
  await page.waitForTimeout(400)
}

test("populated recipe renders with labels and no overflow at 1280 and 768", async ({
  authedPage: page,
}) => {
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await setupPopulated(page)

    const body = await page.locator("body").innerText()
    expect(body).toMatch(/0\.9\s*mL/)
    expect(body).toMatch(/0\.1\s*mL/)
    // Inline labels are visible so wrapped fields stay associated.
    expect(body).toMatch(/ρ \(g\/mL\)/)
    expect(body).toMatch(/M \(g\/mol\)/)
    expect(await hasOverflow(page)).toBe(false)
    await page.screenshot({ path: `${SHOTS}/final-${width}-populated.png` })

    // Clear for the next width (fresh page state).
    await page.goto("/processes")
    await page.waitForLoadState("networkidle")
  }
})

test("sidebars are collapsible at intermediate desktop width", async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await setupPopulated(page)

  // Main nav collapse toggle (desktop).
  await page.getByRole("button", { name: "Collapse navigation" }).click()
  await page.waitForTimeout(300)
  expect(await hasOverflow(page)).toBe(false)

  // Contextual process-list collapse toggle.
  await page.getByRole("button", { name: "Hide process list" }).click()
  await page.waitForTimeout(300)
  // Process creation stays accessible via the header menu.
  await page.getByRole("button", { name: "Process actions" }).click()
  await expect(
    page.getByRole("menuitem", { name: "New process" }),
  ).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/final-1280-collapsed.png` })
})
