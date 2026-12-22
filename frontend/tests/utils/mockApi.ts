/** Explicit read fixtures and write acknowledgements for GUI-only tests.
 * Real persistence/ownership is exercised by tests/integration, never by these mocks.
 */
import { expect, type Page } from "@playwright/test"

export const EMPTY_BULK = {
  processes: [],
  experiments: [],
  results: [],
  analyses: [],
  folders: [],
  planes: [
    {
      id: "plane-1",
      name: "Test Plane",
      owner_id: "user-1",
      collections: [],
      sticky_notes: [],
      text_fields: [],
    },
  ],
}

export const POPULATED_BULK = {
  ...EMPTY_BULK,
  processes: [
    {
      id: "proc-1",
      name: "Test Process",
      plane_id: "plane-1",
      collection_id: "col-1",
      skip_chemistry: true,
      recipes: [],
      substrate_dimensions: [],
      inline_substrates: [
        { id: "inline-1", name: "Glass", length_cm: "2.5", width_cm: "2.5" },
      ],
      steps: [
        {
          id: "step-1",
          stage_index: 0,
          step_index: 0,
          name: "Coating",
          step_category: "deposition",
        },
      ],
      stacks: [
        {
          id: "stack-1",
          combination: 1,
          layers: [
            {
              id: "layer-1",
              layer_index: 0,
              name: "Glass",
              is_substrate: true,
            },
          ],
        },
      ],
    },
  ],
  experiments: [
    {
      id: "exp-1",
      name: "Test Experiment",
      process_id: "proc-1",
      plane_id: "plane-1",
      collection_id: "col-1",
      substrates: [{ id: "sub-1", name: "Sample 1", parameter_values: {} }],
    },
  ],
  results: [
    {
      id: "res-1",
      experiment_id: "exp-1",
      plane_id: "plane-1",
      collection_id: "col-1",
      grouping_strategy: "import",
      device_groups: [
        {
          id: "group-1",
          name: "Synthetic group",
          assigned_substrate_id: "sub-1",
        },
      ],
      measurement_files: ["FW", "RV"].map((direction, index) => ({
        id: `measurement-${index}`,
        filename: "synthetic_JV.txt",
        file_type: "JV",
        direction,
        device_group_id: "group-1",
        source_file_id: "source-1",
        device_name: "Synthetic group",
        value: 10 + index,
        voc: 1,
        jsc: 20,
        ff: 50,
        curve: [
          { v: 0, j: 20 },
          { v: 1, j: 0 },
        ],
      })),
    },
  ],
  planes: [
    {
      id: "plane-1",
      name: "Test Plane",
      owner_id: "user-1",
      collections: [{ id: "col-1", name: "Test Collection", i: 0, j: 0 }],
      sticky_notes: [],
      text_fields: [
        {
          id: "text-1",
          i: 100,
          j: 100,
          di: 80,
          dj: 200,
          content: "Hello Canvas",
        },
      ],
    },
  ],
}

type Probe = { unexpected: string[]; hits: Map<string, number> }
const probes = new WeakMap<Page, Probe>()

export async function seedMockAuth(page: Page) {
  // The application's existing dev/test hook reads this at module load, so a
  // full page.goto/reload preserves the synthetic session (unlike a JS setter).
  await page.addInitScript(() => {
    localStorage.setItem("__plains_test_token", "mock-test-token")
    localStorage.setItem("plains_active_plane_id", "plane-1")
  })
}

export async function mockApi(
  page: Page,
  overrides: Record<string, unknown> = {},
) {
  const probe: Probe = { unexpected: [], hits: new Map() }
  probes.set(page, probe)
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "*",
  }
  // Registered FIRST: Playwright dispatches newest handlers first.
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers })
    // Only the GUI's existing snapshot-save endpoints are acknowledged. This is
    // not a simulated database and must not be used to assert durable writes.
    const entity =
      "/api/v1/(planes|processes|experiments|results|plane-folders)"
    const top = new RegExp(`^${entity}/[^/]+/?$`)
    const children =
      /^\/api\/v1\/(planes\/[^/]+\/(collections|sticky-notes|text-fields)|processes\/[^/]+\/(recipes|steps|stacks|inline-substrates|substrate-dimensions)|experiments\/[^/]+\/substrates|results\/[^/]+\/(device-groups|measurement-files))\/?$/
    if (
      (method === "PUT" &&
        (top.test(path) || children.test(path) || path === "/api/v1/state/")) ||
      (method === "POST" &&
        /^\/api\/v1\/(planes|processes|experiments|results|plane-folders)\/?$/.test(
          path,
        ))
    ) {
      return route.fulfill({
        status: 200,
        headers,
        json: request.postDataJSON(),
      })
    }
    if (method === "DELETE" && top.test(path)) {
      return route.fulfill({ status: 204, headers })
    }
    if (method === "POST" && path === "/api/v1/trash/") {
      const body = request.postDataJSON()
      return route.fulfill({
        status: 200,
        headers,
        json: { roots: [], trashed: [body] },
      })
    }
    probe.unexpected.push(`${method} ${path}`)
    return route.fulfill({
      status: 501,
      headers,
      json: { detail: `Unexpected mock request: ${method} ${path}` },
    })
  })
  const reads: Record<string, unknown> = {
    "/api/v1/users/me": {
      id: "user-1",
      email: "test@plains.dev",
      full_name: "Test User",
      is_active: true,
      is_superuser: false,
    },
    "/api/v1/auth/config": {
      keycloak_url: "http://mock-keycloak",
      keycloak_realm: "mock",
      keycloak_client_id: "plains",
    },
    "/api/v1/state/bulk": EMPTY_BULK,
    "/api/v1/state/": { data: {} },
    "/api/v1/trash/": [],
    "/api/v1/results/res-1/corrections": [],
    ...overrides,
  }
  for (const [path, json] of Object.entries(reads)) {
    await page.route(`**${path}`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback()
      probe.hits.set(path, (probe.hits.get(path) ?? 0) + 1)
      return route.fulfill({ status: 200, headers, json })
    })
  }
  return probe
}

export function assertMockApiClean(page: Page) {
  const probe = probes.get(page)
  expect(probe, "mock API was not installed").toBeDefined()
  expect(
    probe?.unexpected,
    "unhandled requests must not be acknowledged",
  ).toEqual([])
}

export function mockHits(page: Page, path: string) {
  return probes.get(page)?.hits.get(path) ?? 0
}

export async function assertGuiLoaded(page: Page) {
  await expect(page.locator("main")).toBeVisible()
  await expect(page.getByTestId("not-found")).toHaveCount(0)
  expect(mockHits(page, "/api/v1/users/me")).toBeGreaterThan(0)
  await expect
    .poll(() => mockHits(page, "/api/v1/state/bulk"))
    .toBeGreaterThan(0)
}
