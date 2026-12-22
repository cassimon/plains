/**
 * Authentication and routing guard tests.
 *
 * Verifies that:
 * - Unauthenticated users are redirected to /login for protected routes.
 * - The login page renders without errors.
 * - After mock-authentication, protected routes are accessible.
 * - Auth errors (401 from backend) redirect to login.
 */
import { expect, test } from "@playwright/test"
import {
  assertGuiLoaded,
  assertMockApiClean,
  mockApi,
  seedMockAuth,
} from "./utils/mockApi"

// These tests run WITHOUT the global auth storage state — they test the
// unauthenticated experience.
test.use({ storageState: { cookies: [], origins: [] } })

// NB: /materials and /solutions are no longer router routes (their pages are
// reached from within other views), so they 404 instead of hitting the auth
// guard — they were removed from this list when the routes were dropped.
const PROTECTED_ROUTES = [
  "/",
  "/processes",
  "/experiments",
  "/results",
  "/analysis",
  "/organization",
  "/export",
]

async function mockBaseApi(page: import("@playwright/test").Page) {
  await page.route("**/api/v1/auth/config", (route) =>
    route.fulfill({
      status: 200,
      json: {
        keycloak_url: "http://mock-keycloak",
        keycloak_realm: "mock",
        keycloak_client_id: "plains",
      },
    }),
  )
}

test.describe("Unauthenticated access", () => {
  test.beforeEach(async ({ page }) => {
    await mockBaseApi(page)
  })

  for (const route of PROTECTED_ROUTES) {
    test(`${route} redirects to /login when not authenticated`, async ({
      page,
    }) => {
      await page.goto(route)
      await expect(page).toHaveURL(/\/login/)
    })
  }
})

test.describe("Login page", () => {
  test.beforeEach(async ({ page }) => {
    await mockBaseApi(page)
  })

  test("renders the NOMAD login button", async ({ page }) => {
    await page.goto("/login", { waitUntil: "domcontentloaded" })
    // App fetches auth config and shows the login button (even before keycloak.init completes)
    await expect(
      page.getByRole("button", { name: /login with nomad/i }),
    ).toBeVisible({
      timeout: 8000,
    })
  })

  test("shows error message when auth config is unavailable", async ({
    page,
  }) => {
    // Override to return server error
    await page.route("**/api/v1/auth/config", (route) =>
      route.fulfill({ status: 500, body: "Internal Server Error" }),
    )
    await page.goto("/login", { waitUntil: "domcontentloaded" })
    await expect(page.getByText(/auth configuration unavailable/i)).toBeVisible(
      { timeout: 8000 },
    )
  })

  test("login page does not redirect authenticated users immediately", async ({
    page,
  }) => {
    // Without injecting mock auth, visiting /login should stay on /login
    await page.goto("/login", { waitUntil: "domcontentloaded" })
    await page.waitForTimeout(2000)
    expect(page.url()).toMatch(/\/login/)
  })
})

test.describe("Authenticated access", () => {
  test.afterEach(async ({ page }) => assertMockApiClean(page))

  test("authenticated user can reach home route", async ({ page }) => {
    await mockApi(page)
    await seedMockAuth(page)
    await page.goto("/", { waitUntil: "domcontentloaded" })
    await assertGuiLoaded(page)
    await expect(page).not.toHaveURL(/\/login/)
    await page.reload()
    await assertGuiLoaded(page)
    await expect(page).not.toHaveURL(/\/login/)
  })

  test("backend 401 response triggers redirect to login", async ({ page }) => {
    await mockApi(page)
    await seedMockAuth(page)
    let rejected = 0
    await page.route("**/api/v1/users/me", (route) => {
      expect(route.request().headers().authorization).toBe(
        "Bearer mock-test-token",
      )
      rejected++
      return route.fulfill({
        status: 401,
        json: { detail: "Not authenticated" },
      })
    })
    await page.goto("/processes")
    await expect(page).toHaveURL(/\/login/, { timeout: 8000 })
    expect(
      rejected,
      "the authenticated guard must actually receive a 401",
    ).toBeGreaterThan(0)
    await expect(
      page.getByRole("button", { name: /login with nomad/i }),
    ).toBeVisible()
  })
})
