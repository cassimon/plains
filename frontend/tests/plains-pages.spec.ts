/**
 * Page rendering and basic interaction tests for Plains.
 *
 * Each test verifies the page:
 * - Mounts without throwing a JS error.
 * - Renders expected UI landmarks.
 * - Handles empty data gracefully.
 * - Does not freeze (page remains responsive after 2 s).
 *
 * Synthetic auth is seeded before module boot via the existing dev/test hook.
 * Network calls are mocked per-test via page.route() so tests are hermetic.
 */

import type { Page } from "@playwright/test"
import { expect, test } from "@playwright/test"

import {
  assertGuiLoaded,
  assertMockApiClean,
  mockApi,
  POPULATED_BULK,
  seedMockAuth,
} from "./utils/mockApi"

test.beforeEach(async ({ page }) => seedMockAuth(page))
test.afterEach(async ({ page }) => assertMockApiClean(page))

/** Navigate to a route and ensure the page is alive after 2 s. */
async function loadRoute(page: Page, route: string): Promise<void> {
  await page.goto(route, { waitUntil: "domcontentloaded" })
  if (["/materials", "/solutions"].includes(route)) {
    await expect(page.getByTestId("not-found")).toBeVisible()
  } else {
    await assertGuiLoaded(page)
  }
  await page.waitForTimeout(2000)
}

async function assertAlive(page: Page): Promise<void> {
  const r = await page.evaluate(
    () =>
      new Promise<string>((resolve) =>
        requestAnimationFrame(() => resolve("alive")),
      ),
  )
  expect(r).toBe("alive")
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests per page
// ─────────────────────────────────────────────────────────────────────────────

test.describe("Retired Materials route", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/materials")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })

  test("remains NotFound with a populated backend fixture", async ({
    page,
  }) => {
    await mockApi(page, { "/api/v1/state/bulk": POPULATED_BULK })
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/materials")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Retired Solutions route", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/solutions")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Experiments page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/experiments")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })

  test("renders with experiment data", async ({ page }) => {
    await mockApi(page, { "/api/v1/state/bulk": POPULATED_BULK })
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/experiments")
    await expect(
      page.getByText("Test Experiment", { exact: true }).first(),
    ).toBeVisible()
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Results page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/results")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Processes page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/processes")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })

  test("query param ?expand does not cause render loop", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    // The Processes page reads a URL param and calls setExpanded() in an effect.
    // Verify this does not loop.
    await page.goto("/processes?expand=true", { waitUntil: "domcontentloaded" })
    await assertGuiLoaded(page)
    await page.waitForTimeout(3000)
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Analysis page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/analysis")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })

  test("drag/resize state initialised to null (no phantom events)", async ({
    page,
  }) => {
    await mockApi(page)
    await page.goto("/analysis", { waitUntil: "domcontentloaded" })
    await assertGuiLoaded(page)
    await page.waitForTimeout(2000)

    // No mousemove events should be processed without a mousedown first.
    // Simply move the mouse across the page and verify no JS errors occur.
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await page.mouse.move(100, 100)
    await page.mouse.move(200, 200)
    await page.mouse.move(300, 300)
    await page.waitForTimeout(500)
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Organization page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/organization")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })

  test("renders with a plane and canvas elements", async ({ page }) => {
    await mockApi(page, { "/api/v1/state/bulk": POPULATED_BULK })
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/organization")
    await expect(page.getByText("Hello Canvas", { exact: true })).toBeVisible()
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Export page", () => {
  test("renders without JS errors on empty data", async ({ page }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))
    await loadRoute(page, "/export")
    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})

test.describe("Page navigation", () => {
  test("navigating between pages does not accumulate JS errors", async ({
    page,
  }) => {
    await mockApi(page)
    const jsErrors: string[] = []
    page.on("pageerror", (e) => jsErrors.push(e.message))

    await page.goto("/", { waitUntil: "domcontentloaded" })
    await page.waitForTimeout(1000)

    const routes = [
      "/materials",
      "/solutions",
      "/experiments",
      "/results",
      "/analysis",
      "/organization",
      "/export",
      "/processes",
      "/",
    ]
    for (const route of routes) {
      await page.goto(route, { waitUntil: "domcontentloaded" })
      if (["/materials", "/solutions"].includes(route))
        await expect(page.getByTestId("not-found")).toBeVisible()
      else await assertGuiLoaded(page)
      await page.waitForTimeout(500)
    }

    expect(jsErrors).toHaveLength(0)
    await assertAlive(page)
  })
})
