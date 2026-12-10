import { expect, test } from "./fixtures"

const SHOTS = "/tmp/plains-verify"

const scientificPages = [
  ["organization", "/organization"],
  ["processes", "/processes"],
  ["experiments", "/experiments"],
  ["results", "/results"],
  ["analysis", "/analysis"],
  ["export", "/export"],
  ["trash", "/trash"],
] as const

async function state(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const html = document.documentElement
    return {
      htmlDark: html.classList.contains("dark"),
      mantine: html.getAttribute("data-mantine-color-scheme"),
      overflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    }
  })
}

test("representative screens stay consistent in light/dark and desktop/narrow", async ({
  authedPage: page,
}) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  page.on("pageerror", (err) => errors.push(String(err)))

  // Clear both theme keys once, before the first load only.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("visual-clear-done")) {
      localStorage.removeItem("vite-ui-theme")
      localStorage.removeItem("mantine-color-scheme-value")
      sessionStorage.setItem("visual-clear-done", "1")
    }
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.waitForLoadState("networkidle")

  // Light is the default for a new user.
  let s = await state(page)
  expect(s.htmlDark).toBe(false)
  expect(s.mantine).toBe("light")

  for (const [name, path] of scientificPages) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(250)
    s = await state(page)
    expect(s.htmlDark, `${path} should stay light`).toBe(false)
    expect(s.mantine, `${path} Mantine scheme`).toBe("light")
    expect(s.overflow, `${path} horizontal overflow at 1440px`).toBe(false)
    await page.screenshot({ path: `${SHOTS}/vis-light-${name}.png` })
  }

  // Settings is the shadcn area: the same light preference must apply there.
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(250)
  s = await state(page)
  expect(s.htmlDark).toBe(false)
  expect(s.overflow, "/settings horizontal overflow at 1440px").toBe(false)
  await page.screenshot({ path: `${SHOTS}/vis-light-settings.png` })

  // Toggle to dark from the scientific header and confirm Mantine follows.
  await page.goto("/organization")
  await page.waitForLoadState("networkidle")
  await page.getByRole("button", { name: "Toggle color scheme" }).click()
  await page.waitForTimeout(300)
  s = await state(page)
  expect(s.htmlDark).toBe(true)
  expect(s.mantine).toBe("dark")

  for (const [name, path] of [
    ["organization", "/organization"],
    ["processes", "/processes"],
    ["results", "/results"],
    ["analysis", "/analysis"],
  ] as const) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(250)
    s = await state(page)
    expect(s.htmlDark, `${path} should stay dark`).toBe(true)
    expect(s.mantine, `${path} Mantine scheme`).toBe("dark")
    expect(s.overflow, `${path} horizontal overflow at 1440px`).toBe(false)
    await page.screenshot({ path: `${SHOTS}/vis-dark-${name}.png` })
  }

  // Settings is the shadcn area: the same preference must apply there.
  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(250)
  s = await state(page)
  expect(s.htmlDark).toBe(true)
  expect(s.overflow, "/settings horizontal overflow at 1440px").toBe(false)
  await page.screenshot({ path: `${SHOTS}/vis-dark-settings.png` })

  // Narrow desktop (960px): nav collapses, no horizontal overflow.
  await page.setViewportSize({ width: 960, height: 900 })
  for (const [name, path] of [
    ["organization", "/organization"],
    ["processes", "/processes"],
    ["experiments", "/experiments"],
    ["results", "/results"],
  ] as const) {
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(250)
    s = await state(page)
    expect(s.overflow, `${path} horizontal overflow at 960px`).toBe(false)
    await page.screenshot({ path: `${SHOTS}/vis-narrow-${name}.png` })
  }

  // Persistence across reload and back into the scientific area.
  await page.goto("/")
  await page.reload()
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(250)
  s = await state(page)
  expect(s.htmlDark).toBe(true)
  expect(s.mantine).toBe("dark")

  expect(errors, `console/page errors: ${errors.join(" | ")}`).toEqual([])
})
