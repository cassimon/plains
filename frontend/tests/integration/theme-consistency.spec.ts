import { expect, test } from "./fixtures"

const SHOTS = "/tmp/plains-verify"

async function themeState(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const html = document.documentElement
    return {
      htmlDark: html.classList.contains("dark"),
      htmlLight: html.classList.contains("light"),
      mantine: html.getAttribute("data-mantine-color-scheme"),
      primary: getComputedStyle(html).getPropertyValue("--primary").trim(),
    }
  })
}

test("light is the default and toggles stay consistent across areas", async ({
  authedPage: page,
}) => {
  // Fresh state: clear both keys once (before the first load), so the default
  // (light) applies. The sessionStorage flag prevents re-clearing on reload.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("theme-clear-done")) {
      localStorage.removeItem("vite-ui-theme")
      localStorage.removeItem("mantine-color-scheme-value")
      sessionStorage.setItem("theme-clear-done", "1")
    }
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/")
  await page.waitForLoadState("networkidle")

  // Default is light, and Mantine follows.
  let state = await themeState(page)
  expect(state.htmlDark).toBe(false)
  expect(state.mantine).toBe("light")

  // Toggle to dark via the scientific GUI header.
  await page.getByRole("button", { name: "Toggle color scheme" }).click()
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  expect(state.mantine).toBe("dark")
  await page.screenshot({ path: `${SHOTS}/theme-dark-scientific.png` })

  // The primary accent is blue (hue ~250, Mantine blue-6), not teal (hue ~182).
  expect(state.primary).toMatch(/250\.3/)
  expect(state.primary).not.toMatch(/182/)

  // Navigate to Settings (shadcn area) — theme stays consistent.
  await page.getByRole("button", { name: /Integration Test User/ }).click()
  await page.getByRole("menuitem", { name: "User settings" }).click()
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  await page.screenshot({ path: `${SHOTS}/theme-dark-settings.png` })

  // Reload — the preference persists (html class is authoritative).
  await page.reload()
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)

  // Back on the scientific GUI, Mantine follows the persisted preference.
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  expect(state.mantine).toBe("dark")
})

test("settings appearance switch drives the scientific GUI", async ({
  authedPage: page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("theme-settings-clear-done")) {
      localStorage.removeItem("vite-ui-theme")
      localStorage.removeItem("mantine-color-scheme-value")
      sessionStorage.setItem("theme-settings-clear-done", "1")
    }
  })

  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)

  // Light is the default in the shadcn area too.
  let state = await themeState(page)
  expect(state.htmlDark).toBe(false)

  // Switch to dark with the Settings appearance control.
  await page.getByTestId("theme-button").click()
  await page.getByTestId("dark-mode").click()
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)

  // The scientific GUI follows it.
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  expect(state.mantine).toBe("dark")

  // And switching back to light from Settings also reaches Mantine.
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(200)
  await page.getByTestId("theme-button").click()
  await page.getByTestId("light-mode").click()
  await page.waitForTimeout(300)
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(false)
  expect(state.mantine).toBe("light")
})

test("system mode follows OS colour-scheme changes", async ({
  authedPage: page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("vite-ui-theme", "system")
  })
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)

  let state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  expect(state.mantine).toBe("dark")

  // OS switches to light while the app is open — no reload required.
  await page.emulateMedia({ colorScheme: "light" })
  await page.waitForTimeout(400)
  state = await themeState(page)
  expect(state.htmlDark).toBe(false)
  expect(state.mantine).toBe("light")

  // The shadcn area reflects the same resolved preference.
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  state = await themeState(page)
  expect(state.htmlDark).toBe(false)
})

test("legacy Mantine preference migrates when no shadcn preference exists", async ({
  authedPage: page,
}) => {
  await page.addInitScript(() => {
    localStorage.removeItem("vite-ui-theme")
    localStorage.setItem("mantine-color-scheme-value", "dark")
  })
  await page.goto("/")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(300)
  const state = await themeState(page)
  expect(state.htmlDark).toBe(true)
  expect(state.mantine).toBe("dark")
})
