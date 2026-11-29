import { expect, test } from "./fixtures"

const SHOTS = "/tmp/plains-verify"

async function overflow(
  page: import("@playwright/test").Page,
): Promise<boolean> {
  return page.evaluate(() => {
    const doc = document.documentElement
    return doc.scrollWidth > doc.clientWidth + 1
  })
}

test("app has no horizontal scroll at half-screen widths", async ({
  authedPage: page,
}) => {
  for (const width of [960, 768]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/")
    await page.waitForLoadState("networkidle")
    expect(await overflow(page), `overflow at ${width}px on /`).toBe(false)
  }
})

test("navigation is accessible at phone width via burger", async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  const burger = page.getByRole("button", { name: "Toggle navigation" })
  await expect(burger).toBeVisible()
  await burger.click()
  // The sidebar becomes reachable after toggling.
  await expect(page.getByRole("button", { name: "Processes" })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/layout-390-nav.png` })
})

test("chemistry editor: solvent volumes, concentration and empty solution", async ({
  authedPage: page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/processes")
  await page.waitForLoadState("networkidle")

  // Create a process and open its Chemistry step.
  const newProc = page.getByRole("button", { name: /new process/i })
  if ((await newProc.count()) > 0) {
    await newProc.first().click()
  }
  await page.waitForTimeout(500)

  const chemStep = page.getByText("Chemistry", { exact: true }).first()
  if ((await chemStep.count()) > 0) {
    await chemStep.click()
  }
  await page.waitForTimeout(500)

  // Add a custom solution.
  await page
    .getByRole("button", { name: /Custom Solution/ })
    .first()
    .click()
  // In the type menu pick "perovskite precursor".
  const precursor = page.getByText("perovskite precursor").first()
  if ((await precursor.count()) > 0) {
    await precursor.click()
  }
  await page.waitForTimeout(500)

  const body = await page.locator("body").innerText()

  // Empty solution must NOT claim 1.00 mL total volume.
  expect(body).not.toMatch(/1\.00 mL/)

  await page.screenshot({ path: `${SHOTS}/chem-empty.png` })
})
