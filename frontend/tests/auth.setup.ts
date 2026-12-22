/** Persist the existing dev/test auth hook before the app boots. */
import { test as setup } from "@playwright/test"
import {
  assertGuiLoaded,
  assertMockApiClean,
  mockApi,
  seedMockAuth,
} from "./utils/mockApi"

setup("authenticate via mock keycloak", async ({ page }) => {
  await mockApi(page)
  await seedMockAuth(page)
  await page.goto("/", { waitUntil: "domcontentloaded" })
  await assertGuiLoaded(page)
  assertMockApiClean(page)
  await page.context().storageState({ path: "playwright/.auth/user.json" })
})
