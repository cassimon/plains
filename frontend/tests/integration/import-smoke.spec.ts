import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { expect, test } from "./fixtures"
import { apiClient } from "./utils/api"

type Bulk = {
  experiments: { id: string; name: string }[]
  results: {
    experiment_id: string
    measurement_files: { id: string; value: number | null }[]
  }[]
}

test("import ZIP → new process-free experiment → results → reload → download → append", async ({
  authedPage: page,
  authToken,
}) => {
  await page.goto("/")
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 })

  // Navigate to Experiments via the sidebar.
  await page.getByRole("button", { name: "Experiments" }).click()
  await expect(page).toHaveURL(/experiments/, { timeout: 20_000 })

  // Open Import Data.
  await page.getByRole("button", { name: "Import Data" }).first().click()
  await expect(page.getByRole("heading", { name: "Import Data" })).toBeVisible({
    timeout: 10_000,
  })

  // Select the ZIP through the dropzone's hidden file input (wizard Step 1).
  const zip = path.resolve(
    "tests",
    "integration",
    "fixtures",
    "valid_perovskite.zip",
  )
  await page
    .locator('.mantine-Dropzone-root input[type="file"]')
    .setInputFiles(zip)

  // Wizard Step 2 (Explore) appears.
  await expect(
    page.getByRole("button", { name: "Select all", exact: true }),
  ).toBeVisible({ timeout: 20_000 })
  await page.getByRole("button", { name: "Continue" }).click()

  // Wizard Step 3 (Organize): create a NEW experiment (no process).
  await expect(page.getByText("Import destination")).toBeVisible({
    timeout: 10_000,
  })
  await page.getByText("New experiment", { exact: true }).click()
  const name = `Smoke Import ${Date.now()}`
  await page.getByPlaceholder("Imported Experiment").fill(name)
  await page.getByRole("button", { name: "Continue" }).click()

  // Wizard Step 4 (Review): import.
  await expect(page.getByText(/new experiment/).first()).toBeVisible({
    timeout: 10_000,
  })
  await page.getByRole("button", { name: "Create experiment & import" }).click()

  // Lands on Results with the imported experiment selected.
  await expect(page).toHaveURL(/results/, { timeout: 30_000 })
  await page.getByText("Original Files", { exact: true }).click()
  await expect(page.getByText("Original files")).toBeVisible({
    timeout: 20_000,
  })

  // The experiment name appears in the breadcrumb/header.
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 15_000 })

  const api = apiClient(authToken)
  const imported = await api.get<Bulk>("/state/bulk")
  const experiment = imported.experiments.find((e) => e.name === name)
  expect(experiment).toBeDefined()
  const experimentId = experiment!.id
  const measurements = (bulk: Bulk) =>
    bulk.results
      .filter((r) => r.experiment_id === experimentId)
      .flatMap((r) => r.measurement_files)
  const original = measurements(imported)
  expect(original.length).toBeGreaterThan(0)
  expect(original.map((m) => m.value)).toEqual(
    expect.arrayContaining([18.9, 18]),
  )

  // Reload: measurements and original files survive.
  await page.reload()
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 })
  await page.getByRole("button", { name: "Expand sidebar" }).click()
  await page.getByText(name, { exact: true }).first().click()
  await page.getByText("Original Files", { exact: true }).click()
  await expect(page.getByText("Original files")).toBeVisible({
    timeout: 20_000,
  })

  expect(measurements(await api.get<Bulk>("/state/bulk"))).toEqual(original)

  // Retrieve a known synthetic original and verify its exact bytes.
  const downloadPromise = page.waitForEvent("download", { timeout: 20_000 })
  await page
    .getByRole("button", { name: "Download JV Summary.txt", exact: true })
    .click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe("JV Summary.txt")
  const downloadedPath = await download.path()
  expect(downloadedPath).not.toBeNull()
  const digest = createHash("sha256")
    .update(await readFile(downloadedPath!))
    .digest("hex")
  // Digest of the checked-in fictional ZIP member, independently inspected.
  expect(digest).toBe(
    "0bb69522d9a6edc24de4675e433a65bf959431dcd0fd254a549ffd66810c943a",
  )

  // Append additional measurements to the SAME experiment.
  await page.getByRole("button", { name: "Experiments" }).click()
  await expect(page).toHaveURL(/experiments/, { timeout: 20_000 })
  await page.getByRole("button", { name: "Import Data" }).first().click()
  await page
    .locator('.mantine-Dropzone-root input[type="file"]')
    .setInputFiles(zip)
  await expect(
    page.getByRole("button", { name: "Select all", exact: true }),
  ).toBeVisible({ timeout: 20_000 })
  await page.getByRole("button", { name: "Continue" }).click()
  // Existing experiment mode is the default; select the one just created by
  // typing its name into the searchable Select and confirming.
  await expect(page.getByText("Import destination")).toBeVisible({
    timeout: 10_000,
  })
  await page.getByPlaceholder("Choose an experiment…").click()
  await page.keyboard.type(name)
  await page.keyboard.press("Enter")
  await page.getByRole("button", { name: "Continue" }).click()
  await page.getByRole("button", { name: "Append measurements" }).click()
  // Re-importing the same fixture triggers the duplicate-confirmation dialog.
  await page.getByRole("button", { name: "Append anyway" }).click()

  await expect
    .poll(async () => measurements(await api.get<Bulk>("/state/bulk")).length)
    .toBe(original.length * 2)
  const appended = measurements(await api.get<Bulk>("/state/bulk"))
  expect(new Set(appended.map((m) => m.id)).size).toBe(appended.length)
  expect(appended.map((m) => m.id)).toEqual(
    expect.arrayContaining(original.map((m) => m.id)),
  )

  // Returns to Results; the appended records are local-only (not uploaded).
  await expect(page).toHaveURL(/results/, { timeout: 30_000 })
  await page.getByText("NOMAD Preparation", { exact: true }).click()
  await expect(page.getByText(/local-only \(not uploaded\)/)).toBeVisible({
    timeout: 20_000,
  })
})
