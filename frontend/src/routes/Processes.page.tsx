import {
  ActionIcon,
  Autocomplete,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Menu,
  Modal,
  NativeSelect,
  NumberInput,
  Paper,
  Popover,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core"
import { useMediaQuery } from "@mantine/hooks"
import { modals } from "@mantine/modals"
import {
  IconArrowBackUp,
  IconAtom,
  IconBan,
  IconBrush,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconCpu,
  IconDots,
  IconDownload,
  IconDroplet,
  IconLayersIntersect,
  IconLayoutSidebar,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconRowInsertTop,
  IconSearch,
  IconSparkles,
  IconSquare,
  IconTrash,
  IconX,
} from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  DryingMethodInput,
  summariseQuenchingValue,
} from "@/components/QuenchingModal"
import { SectionLabel } from "@/components/SectionLabel"
import type { CollectionConfirmParams } from "@/components/SelectCollectionModal"
import { autoResolveCollection } from "@/lib/autoResolveCollection"
import { exportProcessProtocolAsPdf } from "@/lib/processExport"
import type { StackDivergence } from "@/lib/stackDivergence"
import {
  enumerateStackVariants,
  stackDivergences,
  stackSubstrates,
} from "@/lib/stackDivergence"
import {
  type CanvasCollectionElement,
  getDependentLocations,
  getProcessStatus,
  type Material,
  newProcess,
  newProcessStep,
  type Plane,
  PROCESS_PARAMETER_DEFINITIONS,
  type Process,
  type ProcessGeneratedStack,
  type ProcessInlineSubstrate,
  type ProcessParam,
  type ProcessParameterKey,
  type ProcessSolutionRecipe,
  type ProcessStep,
  type ProcessStepCategory,
  type ProcessStepInlineMaterial,
  type Solution,
  useAppContext,
  useEntityCollection,
} from "@/store/AppContext"
import { DependencyBlockModal } from "../components/DependencyBlockModal"
import {
  ChemistryTab,
  PEROVSKITE_MATERIAL_SUGGESTIONS,
} from "./-Processes.chemistry"

const MATERIAL_TYPES = [
  "n-type (ETL)",
  "p-type (HTL)",
  "perovskite precursor",
  "solvent",
  "additive",
  "passivation agent/layer",
  "conductor (contact)",
  "encapsulant",
  "semiconductor (i)",
  "molecule",
  "polymer",
  "other",
]

const MATERIAL_TYPE_SELECT_DATA = [
  { label: "—", value: "" },
  ...MATERIAL_TYPES.map((t) => ({ label: t, value: t })),
]

function typeStrToLayerType(type: string): string {
  const t = type.toLowerCase()
  if (t.includes("n-type") || t.includes("etl")) return "ETL"
  if (t.includes("p-type") || t.includes("htl")) return "HTL"
  if (t.includes("perovskite")) return "absorber"
  if (t.includes("conductor") || t.includes("contact")) return "contact"
  if (t.includes("semiconductor")) return "absorber"
  return "interlayer"
}

const STEP_CATEGORIES: Array<{
  value: ProcessStepCategory
  label: string
  icon: React.ReactNode
}> = [
  {
    value: "wet_deposition",
    label: "Wet Deposition",
    icon: <IconDroplet size={14} />,
  },
  {
    value: "dry_deposition",
    label: "Dry Deposition",
    icon: <IconLayersIntersect size={14} />,
  },
  {
    value: "surface_treatment",
    label: "Surface Treatment",
    icon: <IconSparkles size={14} />,
  },
  {
    value: "doping_aging",
    label: "Doping/Aging",
    icon: <IconAtom size={14} />,
  },
  {
    value: "substrate_preparation",
    label: "Substrate Preparation",
    icon: <IconBrush size={14} />,
  },
  {
    value: "do_nothing",
    label: "Do Nothing (skip layer)",
    icon: <IconBan size={14} />,
  },
]

const STEP_CATEGORY_ICON_MAP: Record<ProcessStepCategory, React.ReactNode> = {
  wet_deposition: <IconDroplet size={14} />,
  dry_deposition: <IconLayersIntersect size={14} />,
  surface_treatment: <IconSparkles size={14} />,
  doping_aging: <IconAtom size={14} />,
  substrate_preparation: <IconBrush size={14} />,
  do_nothing: <IconBan size={14} />,
}

// Standard deposition/treatment methods offered as a hover submenu when adding
// a step. Selecting one pre-fills the step's Deposition Method; "Custom" (added
// separately) leaves it blank so the user can type their own.
const WET_DEPOSITION_METHODS = [
  "Spin Coating",
  "Blade Coating",
  "Slot-die Coating",
  "Drop Casting",
  "Dip Coating",
  "Spray Coating",
  "Inkjet Printing",
]

const DRY_DEPOSITION_METHODS = [
  "Thermal Evaporation",
  "Sputtering",
  "Chemical Vapor Deposition",
  "Atomic Layer Deposition",
  "Electron Beam Deposition",
  "Laser Beam Deposition",
]

const SURFACE_TREATMENT_METHODS = [
  ...WET_DEPOSITION_METHODS,
  "Dipping",
  "Immersion",
  "Gas Exposure",
]

const SUBSTRATE_PREPARATION_METHODS = [
  "UV/Ozone",
  "Rinsing/Washing",
  "Blow Cleaning",
  "Sonication",
]

// Cleaning/prep methods that involve no material or solution — the post-add
// "choose material" dialog is pointless for these, so it is skipped.
const METHODS_WITHOUT_MATERIAL = new Set(["UV/Ozone", "Blow Cleaning"])

/** Whether a freshly added step should prompt for a material. */
function stepNeedsMaterial(
  category: ProcessStepCategory,
  method?: string,
): boolean {
  if (category === "do_nothing") return false
  return !method || !METHODS_WITHOUT_MATERIAL.has(method)
}

const STEP_METHOD_OPTIONS: Record<ProcessStepCategory, string[]> = {
  wet_deposition: WET_DEPOSITION_METHODS,
  dry_deposition: DRY_DEPOSITION_METHODS,
  surface_treatment: SURFACE_TREATMENT_METHODS,
  doping_aging: SURFACE_TREATMENT_METHODS,
  substrate_preparation: SUBSTRATE_PREPARATION_METHODS,
  // A no-op has no method to pick, so it is offered as a plain entry in the
  // top-level "Add step" menu rather than as a submenu of methods.
  do_nothing: [],
}

type StepCategoryEntry = {
  value: ProcessStepCategory
  label: string
  icon: React.ReactNode
}

/**
 * Button + dropdown for adding a process step. Each category opens a hover
 * submenu of standard methods plus a "Custom" option. Mantine v7 has no
 * `Menu.Sub`, so submenus are nested `Menu` instances with `trigger="hover"`;
 * the outer menu is controlled so it closes once a method is chosen.
 */
function AddStepMenu({
  label,
  categories,
  onAdd,
}: {
  label: string
  categories: StepCategoryEntry[]
  onAdd: (category: ProcessStepCategory, method?: string) => void
}) {
  const [opened, setOpened] = useState(false)

  return (
    <Menu
      shadow="md"
      width={240}
      opened={opened}
      onChange={setOpened}
      closeOnItemClick={false}
      position="bottom-start"
    >
      <Menu.Target>
        <Button size="xs" variant="subtle" leftSection={<IconPlus size={14} />}>
          {label}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {categories.map((category) =>
          // A category with no methods to choose from (e.g. "Do Nothing") has
          // nothing to put in a submenu, so it is added straight from here.
          STEP_METHOD_OPTIONS[category.value].length === 0 ? (
            <Menu.Item
              key={category.value}
              leftSection={category.icon}
              onClick={() => {
                setOpened(false)
                onAdd(category.value)
              }}
            >
              {category.label}
            </Menu.Item>
          ) : (
            <Menu
              key={category.value}
              trigger="hover"
              position="right-start"
              offset={2}
              shadow="md"
              width={220}
              closeOnItemClick={false}
            >
              <Menu.Target>
                <Menu.Item
                  leftSection={category.icon}
                  rightSection={<IconChevronRight size={14} />}
                >
                  {category.label}
                </Menu.Item>
              </Menu.Target>
              <Menu.Dropdown>
                {STEP_METHOD_OPTIONS[category.value].map((method) => (
                  <Menu.Item
                    key={method}
                    onClick={() => {
                      setOpened(false)
                      onAdd(category.value, method)
                    }}
                  >
                    {method}
                  </Menu.Item>
                ))}
                <Menu.Divider />
                <Menu.Item
                  onClick={() => {
                    setOpened(false)
                    onAdd(category.value)
                  }}
                >
                  Custom
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          ),
        )}
      </Menu.Dropdown>
    </Menu>
  )
}

/**
 * Button + popover for importing a step (with its chemistry recipe, if any)
 * from another process. Mirrors the "Import Solution" widget in the
 * Chemistry tab: Collection (Plane / Collection) → Process → Step, cascading
 * NativeSelects. Defaults to the last process the user was active in
 * (excluding the current one), resolved to its owning Plane/Collection, when
 * available; otherwise falls back to the first option, same as Chemistry.
 */
function ImportStepButton({
  label,
  currentProcess,
  planes,
  allProcesses,
  lastProcessId,
  onImport,
}: {
  label: string
  currentProcess: Process
  planes: Plane[]
  allProcesses: Process[]
  lastProcessId?: string
  onImport: (step: ProcessStep, extraRecipe?: ProcessSolutionRecipe) => void
}) {
  const [opened, setOpened] = useState(false)
  const [collKey, setCollKey] = useState("")
  const [processId, setProcessId] = useState("")
  const [stepId, setStepId] = useState("")

  // Build collection options: one entry per CanvasCollectionElement that has
  // process refs (pointing to a process other than the current one)
  const collectionOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; processIds: string[] }> =
      []
    for (const plane of planes) {
      for (const el of plane.elements) {
        if (el.type !== "collection") continue
        const coll = el as CanvasCollectionElement
        const processIds = coll.refs
          .filter((r) => r.kind === "process" && r.id !== currentProcess.id)
          .map((r) => r.id)
          .filter((id) => allProcesses.some((p) => p.id === id))
        if (processIds.length === 0) continue
        opts.push({
          value: `${plane.id}:${coll.id}`,
          label: `${plane.name} / ${coll.name}`,
          processIds,
        })
      }
    }
    return opts
  }, [planes, allProcesses, currentProcess.id])

  const selectedColl = collectionOptions.find((o) => o.value === collKey)

  const processOptions = useMemo(() => {
    if (!selectedColl) return []
    return selectedColl.processIds
      .map((id) => allProcesses.find((p) => p.id === id))
      .filter((p): p is Process => p !== undefined)
      .map((p) => ({ value: p.id, label: p.name || "Unnamed process" }))
  }, [selectedColl, allProcesses])

  const selectedImportProcess = allProcesses.find((p) => p.id === processId)

  const stepOptions = useMemo(() => {
    if (!selectedImportProcess) return []
    const opts: Array<{ value: string; label: string }> = []
    for (const stage of selectedImportProcess.stages) {
      for (const step of stage.alternatives) {
        const catLabel =
          STEP_CATEGORIES.find((c) => c.value === step.stepCategory)?.label ??
          step.stepCategory
        // Surface the deposited material (inline material or linked recipe) so
        // steps are identifiable when their own name is blank or generic.
        const matName =
          step.inlineMaterial?.name ||
          (step.chemRecipeId
            ? selectedImportProcess.solutionRecipes?.find(
                (r) => r.id === step.chemRecipeId,
              )?.name
            : undefined)
        opts.push({
          value: step.id,
          label: matName
            ? `${step.name || "Unnamed"} — ${matName} (${catLabel})`
            : `${step.name || "Unnamed"} (${catLabel})`,
        })
      }
    }
    return opts
  }, [selectedImportProcess])

  // Reset downstream selects when the parent changes, preferring the last
  // active process (excluding the current one) when it's among the options.
  useEffect(() => {
    if (
      lastProcessId &&
      processOptions.some((o) => o.value === lastProcessId)
    ) {
      setProcessId(lastProcessId)
    } else {
      setProcessId(processOptions[0]?.value ?? "")
    }
  }, [processOptions, lastProcessId])

  useEffect(() => {
    setStepId(stepOptions[0]?.value ?? "")
  }, [stepOptions])

  const openImport = () => {
    const preferred = lastProcessId
      ? collectionOptions.find((o) => o.processIds.includes(lastProcessId))
          ?.value
      : undefined
    setCollKey(preferred ?? collectionOptions[0]?.value ?? "")
    setOpened(true)
  }

  const doImport = () => {
    if (!selectedImportProcess) return
    let srcStep: ProcessStep | undefined
    for (const stage of selectedImportProcess.stages) {
      const found = stage.alternatives.find((s) => s.id === stepId)
      if (found) {
        srcStep = found
        break
      }
    }
    if (!srcStep) return

    // A step's chemRecipeId points at process.solutionRecipes[] scoped to its
    // own process — copy the referenced recipe too so the link stays valid.
    let extraRecipe: ProcessSolutionRecipe | undefined
    if (srcStep.chemRecipeId) {
      const srcRecipe = selectedImportProcess.solutionRecipes?.find(
        (r) => r.id === srcStep?.chemRecipeId,
      )
      if (srcRecipe) {
        extraRecipe = {
          ...srcRecipe,
          id: crypto.randomUUID(),
          solvents: srcRecipe.solvents.map((s) => ({
            ...s,
            id: crypto.randomUUID(),
          })),
          solutes: srcRecipe.solutes.map((s) => ({
            ...s,
            id: crypto.randomUUID(),
          })),
          addedSolutions: srcRecipe.addedSolutions
            ? [...srcRecipe.addedSolutions]
            : undefined,
        }
      }
    }

    const copiedStep: ProcessStep = {
      ...srcStep,
      id: crypto.randomUUID(),
      chemRecipeId: extraRecipe?.id,
    }

    onImport(copiedStep, extraRecipe)
    setOpened(false)
    setCollKey("")
    setProcessId("")
    setStepId("")
  }

  return (
    <Popover
      opened={opened}
      onClose={() => setOpened(false)}
      width={320}
      position="bottom-start"
      shadow="md"
      withinPortal
    >
      <Popover.Target>
        <Button
          size="xs"
          variant="subtle"
          color="teal"
          leftSection={<IconPlus size={14} />}
          onClick={() => (opened ? setOpened(false) : openImport())}
        >
          {label}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Text size="sm" fw={600}>
            Import step from another process
          </Text>
          {collectionOptions.length === 0 ? (
            <Text size="xs" c="dimmed" maw={280}>
              No collections with other processes found. Add processes to a
              collection on a Plane to enable importing.
            </Text>
          ) : (
            <>
              <NativeSelect
                label="Collection"
                size="xs"
                value={collKey}
                onChange={(e) => setCollKey(e.currentTarget.value)}
                data={collectionOptions.map((o) => ({
                  label: o.label,
                  value: o.value,
                }))}
              />
              <NativeSelect
                label="Process"
                size="xs"
                value={processId}
                onChange={(e) => setProcessId(e.currentTarget.value)}
                data={processOptions}
                disabled={processOptions.length === 0}
              />
              <NativeSelect
                label="Step"
                size="xs"
                value={stepId}
                onChange={(e) => setStepId(e.currentTarget.value)}
                data={stepOptions}
                disabled={stepOptions.length === 0}
              />
              <Group gap="xs">
                <Button size="xs" disabled={!stepId} onClick={doImport}>
                  Import (copy)
                </Button>
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => setOpened(false)}
                >
                  Cancel
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

const SUBSTRATE_COLOR = "#6e8c9e"
const ROW_ACTION_SLOT_WIDTH = 220
const DEFAULT_SUBSTRATE_DIMENSIONS = {
  lengthCm: "2",
  widthCm: "2",
  heightMm: "",
  surfaceRoughnessRmsNm: "",
}
const STEP_COLOR_PALETTE = [
  "#d96c4f",
  "#5b8c85",
  "#6f7cc3",
  "#b5895a",
  "#7a9e4b",
  "#b06c8d",
  "#4d8fb3",
  "#9a6bb0",
]

const PROCESS_DETAIL_DEFINITIONS = new Map(
  PROCESS_PARAMETER_DEFINITIONS.map((definition) => [
    definition.key,
    definition,
  ]),
)

const DEFAULT_DEPOSITION_KEYS: ProcessParameterKey[] = [
  "depositionMethod",
  "substrateTemp",
  "depositionAtmosphere",
  "depositionParameters",
  "solutionVolume",
  "dryingMethod",
]

const DEFAULT_ANNEALING_KEYS: ProcessParameterKey[] = [
  // Temperature first — users fill in the setpoint before the duration and
  // read the two-column grid left-to-right.
  "annealingTemp",
  "annealingTime",
  "annealingAtmosphere",
]

function getParameterSections(stepCategory: ProcessStepCategory): {
  deposition: ProcessParameterKey[]
  annealing: ProcessParameterKey[]
  labelOverrides: Partial<Record<ProcessParameterKey, string>>
  placeholderOverrides: Partial<Record<ProcessParameterKey, string>>
} {
  // A no-op has nothing to parameterise.
  if (stepCategory === "do_nothing") {
    return {
      deposition: [],
      annealing: [],
      labelOverrides: {},
      placeholderOverrides: {},
    }
  }
  if (stepCategory === "substrate_preparation") {
    return {
      deposition: ["depositionMethod", "annealingTime", "depositionParameters"],
      annealing: [],
      labelOverrides: {
        depositionMethod: "Cleaning Method",
        annealingTime: "Cleaning Time",
        depositionParameters: "Cleaning Parameters",
      },
      // Cleaning steps aren't spin coating — offer cleaning-appropriate hints
      // rather than the default "4000 rpm for 30 s" spin-speed placeholder.
      placeholderOverrides: {
        depositionMethod: "e.g. UV/Ozone, Sonication",
        annealingTime: "e.g. 15",
        depositionParameters: "e.g. 100 W, acetone then IPA",
      },
    }
  }

  if (stepCategory === "dry_deposition") {
    return {
      deposition: [
        "depositionMethod",
        "substrateTemp",
        "depositionParameters",
        "depositionAtmosphere",
      ],
      annealing: DEFAULT_ANNEALING_KEYS,
      labelOverrides: {},
      placeholderOverrides: {
        depositionParameters: "Rate / Temperature",
      },
    }
  }

  if (stepCategory === "wet_deposition") {
    return {
      // Two-column SimpleGrid is row-major. This ordering yields:
      // Left: Deposition Method, Deposition Parameters, Deposition Atmosphere
      // Right: Solution Volume, Substrate Temperature, Drying/Quenching
      deposition: [
        "depositionMethod",
        "solutionVolume",
        "depositionParameters",
        "substrateTemp",
        "depositionAtmosphere",
        "dryingMethod",
      ],
      annealing: DEFAULT_ANNEALING_KEYS,
      labelOverrides: {},
      placeholderOverrides: {},
    }
  }

  if (stepCategory === "surface_treatment") {
    return {
      // Surface treatment reuses the same layout pattern as wet deposition.
      deposition: [
        "depositionMethod",
        "solutionVolume",
        "depositionParameters",
        "substrateTemp",
        "depositionAtmosphere",
        "dryingMethod",
      ],
      annealing: DEFAULT_ANNEALING_KEYS,
      labelOverrides: {},
      placeholderOverrides: {},
    }
  }

  if (stepCategory === "doping_aging") {
    return {
      deposition: ["annealingAtmosphere", "annealingTemp", "annealingTime"],
      annealing: [],
      labelOverrides: {
        annealingAtmosphere: "Doping Atmosphere",
        annealingTemp: "Atmosphere Temperature",
        annealingTime: "Doping Time",
      },
      placeholderOverrides: {},
    }
  }

  return {
    deposition: DEFAULT_DEPOSITION_KEYS,
    annealing: DEFAULT_ANNEALING_KEYS,
    labelOverrides: {},
    placeholderOverrides: {},
  }
}

function randomStepColor() {
  return STEP_COLOR_PALETTE[
    Math.floor(Math.random() * STEP_COLOR_PALETTE.length)
  ]
}

function ProcessParamInput({
  label,
  param,
  onChange,
  placeholder,
  unit,
  initialParam,
  sourceSuggestions = [],
  type = "text",
}: {
  label: string
  param?: ProcessParam
  onChange: (param: ProcessParam | undefined) => void
  placeholder?: string
  unit?: string
  initialParam?: ProcessParam
  sourceSuggestions?: Array<{
    name: string
    origin: string
    param: ProcessParam
  }>
  type?: "text" | "number" | "datetime-local"
}) {
  const [expanded, setExpanded] = useState(Boolean(param))

  useEffect(() => {
    setExpanded(Boolean(param))
  }, [param])

  if (!expanded) {
    return (
      <Group gap={4} align="flex-start" wrap="wrap">
        <Button
          variant="subtle"
          size="xs"
          color="green"
          leftSection={<IconPlus size={12} />}
          onClick={() => {
            setExpanded(true)
            onChange(initialParam ?? { value: "", mode: "constant" })
          }}
          style={{ justifyContent: "flex-start" }}
        >
          {`Add ${label}`.replace(/\s*\([^)]*\)/g, "")}
        </Button>

        {sourceSuggestions.map((source) => (
          <Button
            key={`${source.name}:${source.origin}:${source.param.mode}:${source.param.value}`}
            variant="subtle"
            size="xs"
            color="teal"
            leftSection={<IconPlus size={12} />}
            onClick={() => {
              setExpanded(true)
              onChange({ ...source.param })
            }}
            style={{ justifyContent: "flex-start" }}
          >
            {`${source.param.value}${unit ? ` ${unit}` : ""}`}
          </Button>
        ))}
      </Group>
    )
  }

  return (
    <Box>
      <Group gap="xs" mb={4}>
        <Text size="xs" fw={500}>
          {label}
        </Text>
        {unit && (
          <Text size="xs" c="dimmed">
            ({unit})
          </Text>
        )}
        <ActionIcon
          size="xs"
          variant="subtle"
          color="red"
          onClick={() => {
            setExpanded(false)
            onChange(undefined)
          }}
        >
          <IconX size={10} />
        </ActionIcon>
      </Group>

      <Group gap="xs" align="flex-end" wrap="nowrap">
        {type === "number" ? (
          <NumberInput
            size="xs"
            value={param?.value ? Number(param.value) : ""}
            onChange={(val) =>
              onChange({
                ...(param ?? { mode: "constant", value: "" }),
                value:
                  typeof val === "number" ? String(val) : String(val ?? ""),
              })
            }
            placeholder={placeholder}
            style={{ flex: 1 }}
          />
        ) : (
          <TextInput
            size="xs"
            type={type}
            value={param?.value ?? ""}
            onChange={(e) =>
              onChange({
                ...(param ?? { mode: "constant", value: "" }),
                value: e.currentTarget.value,
              })
            }
            placeholder={placeholder}
            style={{ flex: 1 }}
          />
        )}
      </Group>
    </Box>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Inline PubChem search helpers (used by MaterialParamsPanel)
// ─────────────────────────────────────────────────────────────────────────────

type PubChemHit = { cid: string; title: string; formula: string }

async function searchPubChemStep(query: string): Promise<PubChemHit[]> {
  const cidRes = await fetch(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(query)}/cids/JSON`,
  )
  if (!cidRes.ok) return []
  const cidData = (await cidRes.json()) as {
    IdentifierList?: { CID?: number[] }
  }
  const cids = (cidData.IdentifierList?.CID ?? []).slice(0, 10)
  if (cids.length === 0) return []
  const propRes = await fetch(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cids.join(",")}/property/Title,MolecularFormula/JSON`,
  )
  if (!propRes.ok) return []
  const propData = (await propRes.json()) as {
    PropertyTable?: {
      Properties?: Array<{
        CID: number
        Title?: string
        MolecularFormula?: string
      }>
    }
  }
  return (propData.PropertyTable?.Properties ?? []).map((p) => ({
    cid: String(p.CID),
    title: p.Title ?? `CID ${p.CID}`,
    formula: p.MolecularFormula ?? "",
  }))
}

// PubChem pug_view density types
type SWM = { String: string }
type InfoVal = { StringWithMarkup?: SWM[] }
type DInfo = { Value?: InfoVal }
type DSec3 = { TOCHeading?: string; Information?: DInfo[] }
type DSec2 = { TOCHeading?: string; Section?: DSec3[] }
type DSec1 = { TOCHeading?: string; Section?: DSec2[] }
type DRec = { Record?: { Section?: DSec1[] } }

function parseDensityStep(data: DRec): number | undefined {
  const strings: string[] = []
  for (const s1 of data.Record?.Section ?? [])
    for (const s2 of s1.Section ?? [])
      for (const s3 of s2.Section ?? []) {
        if (s3.TOCHeading !== "Density") continue
        for (const info of s3.Information ?? [])
          for (const swm of info.Value?.StringWithMarkup ?? [])
            if (swm.String) strings.push(swm.String)
      }
  if (!strings.length) return undefined
  for (const s of strings) {
    const m = s.match(
      /(\d+\.?\d*)\s*g\s*[/\\]\s*(?:cu\s*cm|cm\s*3|cm³|cc|mL|ml)/i,
    )
    if (m) return Number(m[1])
  }
  for (const s of strings) {
    const m = s.match(/^(\d+\.?\d*)\s*(?:at\s+\d|@\s*\d)/i)
    if (m) return Number(m[1])
  }
  for (const s of strings) {
    const m = s.match(/relative\s+density[^:]*:\s*(\d+\.?\d*)/i)
    if (m) return Number(m[1])
  }
  return undefined
}

async function fetchPubChemPropsStep(
  cid: string,
): Promise<{ molarMass?: number; density?: number }> {
  let molarMass: number | undefined
  let density: number | undefined
  try {
    const r = await fetch(
      `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/property/MolecularWeight/JSON`,
    )
    if (r.ok) {
      const d = (await r.json()) as {
        PropertyTable?: {
          Properties?: Array<{ MolecularWeight?: number | string }>
        }
      }
      const raw = d.PropertyTable?.Properties?.[0]?.MolecularWeight
      if (raw !== undefined) molarMass = Number(raw)
    }
  } catch {
    /* best-effort */
  }
  try {
    const r = await fetch(
      `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=Density`,
    )
    if (r.ok) density = parseDensityStep((await r.json()) as DRec)
  } catch {
    /* best-effort */
  }
  return { molarMass, density }
}

// ─────────────────────────────────────────────────────────────────────────────
// MaterialParamsPanel — replaces the step-source Select in the detail panel
// ─────────────────────────────────────────────────────────────────────────────

type MaterialParamsPanelProps = {
  step: ProcessStep
  stepColor: string
  recipes: ProcessSolutionRecipe[]
  onSetRecipe: (recipeId: string | null) => void
  onSetInlineMaterial: (mat: ProcessStepInlineMaterial | null) => void
  // Fired once a concrete material/recipe has been committed. Used by the
  // post-add dialog to dismiss itself as soon as a choice is made.
  onAfterSelect?: () => void
}

function MaterialParamsPanel({
  step,
  stepColor,
  recipes,
  onSetRecipe,
  onSetInlineMaterial,
  onAfterSelect,
}: MaterialParamsPanelProps) {
  type PanelMode =
    | { kind: "idle" }
    | {
        kind: "pubchem"
        query: string
        loading: boolean
        hits: PubChemHit[]
        error: string | null
        fetchingCid: string | null
      }
    | {
        kind: "manual"
        name: string
        type: string
        molarMass: string
        density: string
      }
    // A material picked off a raw PubChem hit carries no category, and the
    // category is what the generated stack reads to type the layer. Hold the
    // material here, uncommitted, until the user supplies one.
    | {
        kind: "category"
        material: ProcessStepInlineMaterial
        type: string
      }

  const searchMode = (): PanelMode => ({
    kind: "pubchem",
    query: "",
    loading: false,
    hits: [],
    error: null,
    fetchingCid: null,
  })

  const hasSelection = !!step.chemRecipeId || !!step.inlineMaterial

  // Open on the search box when there is nothing to show yet: picking a material
  // is the whole point of the panel, so it should not cost an extra click.
  const [mode, setMode] = useState<PanelMode>(() =>
    hasSelection ? { kind: "idle" } : searchMode(),
  )
  const [highlightedIdx, setHighlightedIdx] = useState(-1)
  // Remembers the last query we've already searched (manually or via the
  // typing-pause auto-search) so the debounce doesn't repeat an identical query.
  const lastAutoSearchRef = useRef<string>("")

  // When there is no material yet this panel auto-opens the search box. If a
  // material is then committed *externally* — e.g. picked in the post-add modal
  // for the same step — this instance's mode would stay stuck on that search box.
  // Watch for the selection appearing (false → true) and drop back to the normal
  // idle view. One-directional only: an existing selection being replaced via
  // Search (prev already true) is left alone.
  const prevHasSelectionRef = useRef(hasSelection)
  useEffect(() => {
    if (hasSelection && !prevHasSelectionRef.current) {
      setMode({ kind: "idle" })
    }
    prevHasSelectionRef.current = hasSelection
  }, [hasSelection])

  /**
   * Commit a chosen material, or divert into the category prompt when it has no
   * type yet. Nothing reaches the step (and no dialog closes) until it does.
   */
  const commitMaterial = (mat: ProcessStepInlineMaterial) => {
    if (!mat.type) {
      setMode({ kind: "category", material: mat, type: "" })
      return
    }
    onSetInlineMaterial(mat)
    setMode({ kind: "idle" })
    onAfterSelect?.()
  }

  const filteredSuggestions = useMemo(() => {
    if (mode.kind !== "pubchem") return []
    const q = mode.query.toLowerCase().trim()
    if (q.length === 0) return []
    return PEROVSKITE_MATERIAL_SUGGESTIONS.filter(
      (s) =>
        s.abbr.toLowerCase().startsWith(q) ||
        s.name.toLowerCase().startsWith(q) ||
        s.name.toLowerCase().includes(q),
    ).slice(0, 8)
  }, [mode])

  const showSuggestions =
    mode.kind === "pubchem" &&
    filteredSuggestions.length > 0 &&
    mode.hits.length === 0 &&
    !mode.loading

  const handleSuggestionSelect = async (
    s: (typeof PEROVSKITE_MATERIAL_SUGGESTIONS)[number],
  ) => {
    if (!s.pubchemCid) {
      // Record so the typing-pause auto-search doesn't repeat this same query.
      lastAutoSearchRef.current = s.searchQuery.trim()
      setMode((prev) =>
        prev.kind === "pubchem"
          ? {
              ...prev,
              query: s.searchQuery,
              loading: true,
              error: null,
              hits: [],
            }
          : prev,
      )
      try {
        const hits = await searchPubChemStep(s.searchQuery)
        setMode((prev) =>
          prev.kind === "pubchem"
            ? {
                ...prev,
                loading: false,
                hits,
                error: hits.length === 0 ? "No results." : null,
              }
            : prev,
        )
      } catch {
        setMode((prev) =>
          prev.kind === "pubchem"
            ? { ...prev, loading: false, error: "Search failed." }
            : prev,
        )
      }
      return
    }
    setMode((prev) =>
      prev.kind === "pubchem"
        ? { ...prev, loading: true, error: null, hits: [] }
        : prev,
    )
    try {
      const props = await fetchPubChemPropsStep(s.pubchemCid)
      commitMaterial({
        name: s.name,
        type: s.type,
        pubchemCid: s.pubchemCid,
        componentCids: s.componentCids,
        ...props,
      })
    } catch {
      setMode((prev) =>
        prev.kind === "pubchem"
          ? {
              ...prev,
              loading: false,
              error: "Fetch failed, try searching manually.",
            }
          : prev,
      )
    }
  }

  const currentLabel = step.chemRecipeId
    ? (recipes.find((r) => r.id === step.chemRecipeId)?.name ?? "Recipe")
    : step.inlineMaterial
      ? step.inlineMaterial.name || "Custom material"
      : null

  const doSearch = async () => {
    if (mode.kind !== "pubchem") return
    const q = mode.query.trim()
    if (!q) return
    lastAutoSearchRef.current = q
    setMode({ ...mode, loading: true, error: null, hits: [] })
    try {
      const hits = await searchPubChemStep(q)
      setMode((prev) =>
        prev.kind === "pubchem"
          ? {
              ...prev,
              loading: false,
              hits,
              error: hits.length === 0 ? "No results." : null,
            }
          : prev,
      )
    } catch {
      setMode((prev) =>
        prev.kind === "pubchem"
          ? { ...prev, loading: false, error: "Search failed." }
          : prev,
      )
    }
  }

  // Auto-search PubChem once the user pauses typing, so they don't have to hit
  // the search button. Keyed on the query text; re-typing cancels the pending
  // fire, and lastAutoSearchRef stops an identical query from repeating.
  const pubchemQuery = mode.kind === "pubchem" ? mode.query : null
  // doSearch is recreated each render but reads the current query; keying on
  // pubchemQuery alone is sufficient and intended.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on query only
  useEffect(() => {
    if (pubchemQuery === null) return
    const q = pubchemQuery.trim()
    if (q.length < 2 || q === lastAutoSearchRef.current) return
    const timer = setTimeout(() => void doSearch(), 600)
    return () => clearTimeout(timer)
  }, [pubchemQuery])

  const handleHitClick = async (hit: PubChemHit) => {
    if (mode.kind !== "pubchem" || mode.fetchingCid) return
    setMode({ ...mode, fetchingCid: hit.cid })
    try {
      const props = await fetchPubChemPropsStep(hit.cid)
      commitMaterial({ name: hit.title, pubchemCid: hit.cid, ...props })
    } catch {
      commitMaterial({ name: hit.title, pubchemCid: hit.cid })
    }
  }

  const boxStyle = {
    borderRadius: 8,
    border: `1px solid ${stepColor}66`,
    background: `linear-gradient(90deg, ${stepColor}18 0%, transparent 100%)`,
  }

  return (
    <Stack gap="xs">
      <SectionLabel fw={700}>Material Parameters</SectionLabel>
      <Box p="xs" style={boxStyle}>
        <Stack gap="sm">
          {/* Current selection */}
          {currentLabel && (
            <Stack gap={4}>
              <Group gap="xs" wrap="nowrap">
                <Text size="xs" fw={600} style={{ flex: 1 }} truncate>
                  {currentLabel}
                  {step.inlineMaterial?.pubchemCid && (
                    <Text span c="dimmed" size="xs">
                      {" "}
                      (CID {step.inlineMaterial.pubchemCid})
                    </Text>
                  )}
                </Text>
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  color="red"
                  onClick={() => {
                    onSetRecipe(null)
                    onSetInlineMaterial(null)
                    setMode(searchMode())
                  }}
                >
                  <IconX size={10} />
                </ActionIcon>
              </Group>
              {step.inlineMaterial && (
                <NativeSelect
                  size="xs"
                  label="Type"
                  withAsterisk
                  value={step.inlineMaterial.type ?? ""}
                  onChange={(e) =>
                    onSetInlineMaterial({
                      ...step.inlineMaterial!,
                      type: e.currentTarget.value || undefined,
                    })
                  }
                  data={MATERIAL_TYPE_SELECT_DATA}
                  error={
                    step.inlineMaterial.type ? undefined : "Category required"
                  }
                />
              )}
            </Stack>
          )}

          {/* Chemistry recipes */}
          {recipes.length > 0 && (
            <Box>
              <Text size="xs" c="dimmed" mb={4}>
                Chemistry recipes:
              </Text>
              <Group gap={4} wrap="wrap">
                {recipes.map((r) => (
                  <Button
                    key={r.id}
                    size="xs"
                    variant={step.chemRecipeId === r.id ? "filled" : "light"}
                    color="blue"
                    onClick={() => {
                      onSetRecipe(r.id)
                      setMode({ kind: "idle" })
                      onAfterSelect?.()
                    }}
                  >
                    {r.name || "Unnamed"}
                  </Button>
                ))}
              </Group>
            </Box>
          )}

          {/* PubChem search */}
          {mode.kind === "pubchem" ? (
            <Stack gap="xs">
              <Group gap="xs" wrap="nowrap">
                <TextInput
                  size="xs"
                  placeholder="Name or abbreviation (e.g. DMF, MAI, PbI2)…"
                  value={mode.query}
                  onChange={(e) => {
                    setHighlightedIdx(-1)
                    setMode({ ...mode, query: e.currentTarget.value })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault()
                      setHighlightedIdx((prev) =>
                        Math.min(prev + 1, filteredSuggestions.length - 1),
                      )
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault()
                      setHighlightedIdx((prev) => Math.max(prev - 1, -1))
                    } else if (e.key === "Enter") {
                      if (
                        highlightedIdx >= 0 &&
                        filteredSuggestions[highlightedIdx]
                      ) {
                        void handleSuggestionSelect(
                          filteredSuggestions[highlightedIdx],
                        )
                      } else {
                        void doSearch()
                      }
                    } else if (e.key === "Escape") {
                      setMode({ kind: "idle" })
                    }
                  }}
                  autoFocus
                  style={{ flex: 1 }}
                />
                <ActionIcon
                  size="sm"
                  variant="filled"
                  onClick={doSearch}
                  loading={mode.loading}
                >
                  <IconSearch size={13} />
                </ActionIcon>
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  onClick={() => setMode({ kind: "idle" })}
                >
                  <IconX size={13} />
                </ActionIcon>
              </Group>
              {showSuggestions && (
                <Box
                  style={{
                    border:
                      "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                    borderRadius: 6,
                    overflow: "hidden",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
                  }}
                >
                  {filteredSuggestions.map((s, idx) => (
                    <Box
                      key={`${s.abbr}-${idx}`}
                      onClick={() => void handleSuggestionSelect(s)}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      style={{
                        padding: "5px 10px",
                        background:
                          idx === highlightedIdx
                            ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                            : "white",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        borderBottom:
                          idx < filteredSuggestions.length - 1
                            ? "1px solid light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-5))"
                            : "none",
                      }}
                    >
                      <Text
                        size="xs"
                        fw={700}
                        style={{ width: 70, flexShrink: 0 }}
                        c="blue.6"
                      >
                        {s.abbr}
                      </Text>
                      <Text size="xs" c="dimmed" style={{ flex: 1 }} truncate>
                        {s.name}
                      </Text>
                    </Box>
                  ))}
                </Box>
              )}
              {mode.error && (
                <Text size="xs" c="red">
                  {mode.error}
                </Text>
              )}
              {mode.hits.length > 0 && (
                <Stack gap={3} style={{ maxHeight: 180, overflowY: "auto" }}>
                  {mode.hits.map((hit) => (
                    <Box
                      key={hit.cid}
                      onClick={() => handleHitClick(hit)}
                      style={{
                        padding: "5px 8px",
                        borderRadius: 5,
                        border:
                          "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                        cursor: mode.fetchingCid ? "not-allowed" : "pointer",
                        background:
                          mode.fetchingCid === hit.cid
                            ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                            : "white",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Box>
                        <Text size="xs" fw={600}>
                          {hit.title}
                        </Text>
                        <Text size="xs" c="dimmed">
                          CID {hit.cid}
                          {hit.formula ? ` · ${hit.formula}` : ""}
                        </Text>
                      </Box>
                      {mode.fetchingCid === hit.cid && <Loader size="xs" />}
                    </Box>
                  ))}
                </Stack>
              )}
            </Stack>
          ) : mode.kind === "category" ? (
            <Stack gap="xs">
              <Box>
                <Text size="xs" fw={600}>
                  {mode.material.name}
                  {mode.material.pubchemCid && (
                    <Text span c="dimmed" size="xs">
                      {" "}
                      (CID {mode.material.pubchemCid})
                    </Text>
                  )}
                </Text>
                <Text size="xs" c="dimmed">
                  Pick the category this material acts as in the stack.
                </Text>
              </Box>
              <NativeSelect
                size="xs"
                label="Type"
                withAsterisk
                autoFocus
                value={mode.type}
                // Picking a category commits immediately — no extra Confirm click.
                onChange={(e) => {
                  const type = e.currentTarget.value
                  setMode({ ...mode, type })
                  if (type) commitMaterial({ ...mode.material, type })
                }}
                data={MATERIAL_TYPE_SELECT_DATA}
                error={!mode.type ? "Required" : undefined}
              />
              <Group gap="xs" justify="flex-end">
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => setMode(searchMode())}
                >
                  Back
                </Button>
              </Group>
            </Stack>
          ) : mode.kind === "manual" ? (
            <Stack gap="xs">
              <Group gap="xs" wrap="nowrap">
                <TextInput
                  size="xs"
                  label="Name"
                  autoFocus
                  value={mode.name}
                  onChange={(e) =>
                    setMode({ ...mode, name: e.currentTarget.value })
                  }
                  style={{ flex: 2 }}
                />
                <NativeSelect
                  size="xs"
                  label="Type"
                  withAsterisk
                  value={mode.type}
                  onChange={(e) =>
                    setMode({ ...mode, type: e.currentTarget.value })
                  }
                  data={MATERIAL_TYPE_SELECT_DATA}
                  error={!mode.type ? "Required" : undefined}
                  style={{ flex: 1 }}
                />
              </Group>
              <Group gap="xs" wrap="nowrap">
                <NumberInput
                  size="xs"
                  label="Molar mass (g/mol)"
                  placeholder="—"
                  value={mode.molarMass !== "" ? Number(mode.molarMass) : ""}
                  onChange={(v) =>
                    setMode({ ...mode, molarMass: v !== "" ? String(v) : "" })
                  }
                  min={0}
                  style={{ flex: 1 }}
                />
                <NumberInput
                  size="xs"
                  label="Density (g/mL)"
                  placeholder="—"
                  value={mode.density !== "" ? Number(mode.density) : ""}
                  onChange={(v) =>
                    setMode({ ...mode, density: v !== "" ? String(v) : "" })
                  }
                  min={0}
                  style={{ flex: 1 }}
                />
              </Group>
              <Group gap="xs" justify="flex-end">
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => setMode({ kind: "idle" })}
                >
                  Cancel
                </Button>
                <Button
                  size="xs"
                  disabled={!mode.name.trim() || !mode.type}
                  onClick={() =>
                    commitMaterial({
                      name: mode.name.trim(),
                      type: mode.type,
                      molarMass: mode.molarMass
                        ? Number(mode.molarMass)
                        : undefined,
                      density: mode.density ? Number(mode.density) : undefined,
                    })
                  }
                >
                  Add
                </Button>
              </Group>
            </Stack>
          ) : (
            <Group gap="xs">
              <Button
                size="xs"
                variant="subtle"
                leftSection={<IconSearch size={12} />}
                onClick={() =>
                  setMode({
                    kind: "pubchem",
                    query: "",
                    loading: false,
                    hits: [],
                    error: null,
                    fetchingCid: null,
                  })
                }
              >
                Search PubChem
              </Button>
              <Button
                size="xs"
                variant="subtle"
                leftSection={<IconPlus size={12} />}
                onClick={() =>
                  setMode({
                    kind: "manual",
                    name: "",
                    type: "",
                    molarMass: "",
                    density: "",
                  })
                }
              >
                Add manually
              </Button>
            </Group>
          )}
        </Stack>
      </Box>
    </Stack>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Device Stack Generation & Rendering
// ─────────────────────────────────────────────────────────────────────────────

type StackLayer = {
  id: string
  name: string
  color: string
  isSubstrate: boolean
  layerType: string // "ETL" | "HTL" | "absorber" | "contact" | "interlayer" | ""
  thicknessNm: string
  bandgapEv: string
  perovskiteA: string
  perovskiteB: string
  perovskiteX: string
  /** Source material/solution type (lowercased) — drives molecule/polymer-only fields. */
  materialType?: string
  /** HOMO energy level (eV) — optional, only for molecule/polymer layers. */
  homoEv?: string
  /** LUMO energy level (eV) — optional, only for molecule/polymer layers. */
  lumoEv?: string
}

type StackModification = {
  category: "surface_treatment" | "doping_aging" | "substrate_preparation"
  label: string
  material: string
  followsLayerStepId: string | null // null = before any real layer (e.g. substrate prep)
}

const MODIFICATION_CATEGORY_LABELS: Record<string, string> = {
  substrate_preparation: "Preparation",
  surface_treatment: "Surface Treatment",
  doping_aging: "Aging/Doping",
}

const LAYER_TYPE_OPTIONS = ["ETL", "HTL", "absorber", "contact", "interlayer"]

// Based on NOMAD perovskite schema ion lists (ion_vars.py).
const NOMAD_PEROVSKITE_A_IONS = new Set([
  "MA",
  "FA",
  "Cs",
  "Rb",
  "K",
  "Na",
  "GU",
  "NH4",
  "BA",
  "PEA",
  "EA",
  "DMA",
  "TMA",
  "PMA",
  "AVA",
  "5-AVA",
  "HA",
  "CHMA",
  "Ada",
  "Anyl",
  "A43",
  "BI",
])

const NOMAD_PEROVSKITE_B_IONS = new Set([
  "Fe",
  "Nb",
  "Ag",
  "Te",
  "Ni",
  "Hg",
  "Pt",
  "Ba",
  "Al",
  "Eu",
  "Ca",
  "Co",
  "Y",
  "Ti",
  "Zn",
  "Au",
  "In",
  "Sr",
  "Sn",
  "Sb",
  "Ge",
  "Bi",
  "Mg",
  "Cu",
  "Cr",
  "Pb",
  "Mn",
  "Sm",
  "La",
  "Tb",
])

const NOMAD_PEROVSKITE_X_IONS = new Set([
  "Cl",
  "BF4",
  "S",
  "O",
  "Br",
  "F",
  "I",
  "SCN",
  "PF6",
])

// Pure single-ion entries omit the redundant "1" coefficient (parser defaults
// a bare ion to coefficient 1); mixed compositions keep explicit fractions.
const PEROVSKITE_A_FORMULA_SUGGESTIONS = [
  "FA",
  "MA",
  "Cs",
  "FA0.9MA0.1",
  "Cs0.05FA0.79MA0.16",
  "Cs0.1FA0.9",
]

const PEROVSKITE_B_FORMULA_SUGGESTIONS = [
  "Pb",
  "Sn",
  "Pb0.8Sn0.2",
  "Pb0.5Sn0.5",
  "Pb0.9Ge0.1",
]

const PEROVSKITE_X_FORMULA_SUGGESTIONS = [
  "I",
  "Br",
  "Cl",
  "I0.75Br0.25",
  "I0.5Br0.5",
  "Br0.2I0.8",
]

/**
 * A/B/X site input for the editable perovskite layer. Uses a Mantine
 * Autocomplete (opaque, styled suggestion menu — matching the chemistry
 * pickers) instead of the barely-visible native <datalist> input.
 */
function PerovskiteIonInput({
  siteLabel,
  value,
  suggestions,
  hasError,
  onChange,
}: {
  siteLabel: string
  value: string
  suggestions: string[]
  hasError: boolean
  onChange: (value: string) => void
}) {
  return (
    <Box style={{ flex: 1 }}>
      <Text
        size="9px"
        c="white"
        fw={600}
        style={{ opacity: 0.85, marginBottom: 2 }}
      >
        {siteLabel}
      </Text>
      <Autocomplete
        size="xs"
        value={value}
        data={suggestions}
        error={hasError}
        onChange={onChange}
        onClick={(e) => e.stopPropagation()}
        comboboxProps={{ withinPortal: true }}
        selectFirstOptionOnChange={false}
        styles={{
          input: {
            minHeight: 22,
            height: 22,
            padding: "0 6px",
            fontSize: 11,
            fontWeight: 600,
          },
        }}
      />
    </Box>
  )
}

type PerovskiteSite = "A" | "B" | "X"

type PerovskiteLayerValidation = {
  aErrors: string[]
  bErrors: string[]
  xErrors: string[]
  errors: string[]
}

function normalizePerovskiteIonToken(token: string): string {
  if (token.startsWith("(") && token.endsWith(")")) {
    return token.slice(1, -1)
  }
  return token
}

function parsePerovskiteSiteFormula(rawValue: string): {
  components: Array<{ ion: string; coefficient: number }>
  parseError?: string
} {
  const compact = rawValue.replace(/\s+/g, "")
  if (!compact) {
    return { components: [] }
  }

  // Ion name = letters only (no digits); coefficient is optional — "Pb" or "MA" → coefficient 1
  const componentRegex = /(\([^)]+\)|[A-Za-z]+)(\d+(?:\.\d+)?|\.\d+)?/g
  const components: Array<{ ion: string; coefficient: number }> = []
  let consumedUntil = 0

  let match = componentRegex.exec(compact)
  while (match) {
    // Skip zero-length matches (can happen with optional groups)
    if (match[0].length === 0) break
    if (match.index !== consumedUntil) {
      return {
        components: [],
        parseError:
          "Invalid formula syntax. Use ion names optionally followed by a coefficient, e.g. MA, Cs0.1FA0.9",
      }
    }
    const coefficient = match[2] !== undefined ? Number(match[2]) : 1
    if (!Number.isFinite(coefficient)) {
      return {
        components: [],
        parseError: `Invalid coefficient "${match[2]}"`,
      }
    }
    components.push({
      ion: normalizePerovskiteIonToken(match[1]),
      coefficient,
    })
    consumedUntil = componentRegex.lastIndex
    match = componentRegex.exec(compact)
  }

  if (consumedUntil !== compact.length) {
    return {
      components: [],
      parseError:
        "Invalid formula syntax. Use ion names optionally followed by a coefficient, e.g. I, I0.75Br0.25",
    }
  }

  return { components }
}

function validatePerovskiteSiteFormula(
  site: PerovskiteSite,
  rawValue: string,
  allowedIons: Set<string>,
): string[] {
  const value = rawValue.trim()
  if (!value) return []

  const { components, parseError } = parsePerovskiteSiteFormula(value)
  if (parseError) {
    return [`${site}: ${parseError}`]
  }

  const errors: string[] = []
  let sum = 0

  for (const component of components) {
    if (component.coefficient <= 0) {
      errors.push(
        `${site}: coefficient for ${component.ion} must be > 0 (got ${component.coefficient}).`,
      )
    }

    if (!allowedIons.has(component.ion)) {
      const caseInsensitiveMatch = Array.from(allowedIons).find(
        (candidate) => candidate.toLowerCase() === component.ion.toLowerCase(),
      )
      if (caseInsensitiveMatch) {
        errors.push(
          `${site}: ${component.ion} is not valid in NOMAD. Did you mean ${caseInsensitiveMatch}?`,
        )
      } else {
        errors.push(
          `${site}: ${component.ion} is not in the NOMAD ${site}-site ion list.`,
        )
      }
    }

    sum += component.coefficient
  }

  if (Math.abs(sum - 1) > 1e-3) {
    errors.push(`${site}: coefficients must sum to 1 (got ${sum.toFixed(3)}).`)
  }

  return errors
}

function validatePerovskiteLayerComposition(
  layer: Pick<StackLayer, "perovskiteA" | "perovskiteB" | "perovskiteX">,
): PerovskiteLayerValidation {
  const aErrors = validatePerovskiteSiteFormula(
    "A",
    layer.perovskiteA,
    NOMAD_PEROVSKITE_A_IONS,
  )
  const bErrors = validatePerovskiteSiteFormula(
    "B",
    layer.perovskiteB,
    NOMAD_PEROVSKITE_B_IONS,
  )
  const xErrors = validatePerovskiteSiteFormula(
    "X",
    layer.perovskiteX,
    NOMAD_PEROVSKITE_X_IONS,
  )
  return {
    aErrors,
    bErrors,
    xErrors,
    errors: [...aErrors, ...bErrors, ...xErrors],
  }
}

function getMaterialTypeStr(step: ProcessStep, materials: Material[]): string {
  if (step.materialId) {
    const mat = materials.find((m) => m.id === step.materialId)
    return mat?.type?.toLowerCase() ?? ""
  }
  return ""
}

function getSolidComponents(
  solutionId: string,
  materials: Material[],
  solutions: Solution[],
): Material[] {
  const sol = solutions.find((s) => s.id === solutionId)
  if (!sol?.components?.length) return []
  return sol.components
    .map((comp) => materials.find((m) => m.id === comp.materialId))
    .filter((mat): mat is Material => Boolean(mat))
    .filter(
      (mat) =>
        mat.type?.toLowerCase() !== "solvent" && mat.stateAtRt === "solid",
    )
}

/** Display name for a commercial recipe: the product/catalogue name. */
function commercialRecipeName(recipe: ProcessSolutionRecipe): string {
  return recipe.commercialName?.trim() || recipe.name?.trim() || ""
}

/**
 * The solid names a step leaves behind once its solvent has evaporated — the
 * solutes of a chemistry recipe, the solid components of a solution, or a plain
 * solid material. A commercial product is opaque but still counts as residue,
 * named after the product.
 */
function getStepSolidNames(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): string[] {
  if (step.materialId) {
    const mat = materials.find((m) => m.id === step.materialId)
    if (!mat) return []
    const t = mat.type?.toLowerCase() ?? ""
    if (t.includes("solvent") || t.includes("surface modifier")) return []
    return [mat.name || mat.inventoryLabel || mat.casNumber || mat.id]
  }
  if (step.solutionId) {
    return Array.from(
      new Set(
        getSolidComponents(step.solutionId, materials, solutions).map(
          (mat) => mat.name || mat.inventoryLabel || mat.casNumber || mat.id,
        ),
      ),
    )
  }
  if (step.chemRecipeId) {
    const recipe = solutionRecipes?.find((r) => r.id === step.chemRecipeId)
    if (!recipe) return []
    if (recipe.isCommercial) {
      const nm = commercialRecipeName(recipe)
      return nm ? [nm] : []
    }
    return Array.from(
      new Set(
        (recipe.solutes ?? [])
          .map((s) => s.name.trim())
          .filter((n) => n.length > 0),
      ),
    )
  }
  if (step.inlineMaterial) {
    const t = step.inlineMaterial.type?.toLowerCase() ?? ""
    if (t.includes("solvent")) return []
    return step.inlineMaterial.name ? [step.inlineMaterial.name] : []
  }
  return []
}

/** The solvent names a liquid step deposits (for labelling solvent treatments). */
function getSolventNames(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): string[] {
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    return Array.from(
      new Set(
        (sol?.components ?? [])
          .map((c) => materials.find((m) => m.id === c.materialId))
          .filter((m): m is Material => Boolean(m))
          .filter((m) => m.type?.toLowerCase() === "solvent")
          .map((m) => m.name || m.id),
      ),
    )
  }
  if (step.chemRecipeId) {
    const recipe = solutionRecipes?.find((r) => r.id === step.chemRecipeId)
    return Array.from(
      new Set(
        (recipe?.solvents ?? [])
          .map((s) => s.name.trim())
          .filter((n) => n.length > 0),
      ),
    )
  }
  return []
}

/**
 * True when a deposition step lays down only solvent — no solid solute survives
 * evaporation. Such a step is a surface/solvent treatment of the layer beneath it
 * (an anti-solvent drip, a solvent wash), not a device layer of its own.
 * Commercial products are never solvent-only: their (opaque) residue is the
 * product itself; a recipe that mixes in stock solutions carries their solids.
 */
function isSolventOnlyDeposition(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): boolean {
  const recipe = step.chemRecipeId
    ? solutionRecipes?.find((r) => r.id === step.chemRecipeId)
    : undefined
  const hasLiquidSource =
    !!step.solutionId || (!!step.chemRecipeId && !recipe?.isCommercial)
  if (!hasLiquidSource) return false
  if ((recipe?.addedSolutions?.length ?? 0) > 0) return false
  return (
    getStepSolidNames(step, materials, solutions, solutionRecipes).length === 0
  )
}

/**
 * For each step, the set of layer names that are auto-derived placeholders
 * rather than a name the user deliberately typed: the deposition method, the
 * step name, the recipe's own (solvent-inclusive) name, the commercial product
 * name, any solvent name, and the "Unnamed" fallbacks. A preserved layer name in
 * this set must yield to the freshly derived material name on regeneration —
 * that is what lets a layer whose material is filled in *after* the stack was
 * generated stop showing "Spin Coating". Anything the user actually typed is not
 * in the set, so genuine renames survive. See `mergePreservedStackEdits`.
 */
function buildAutoNameCandidates(
  process: Process,
  materials: Material[],
  solutions: Solution[],
): Map<string, Set<string>> {
  const recipes = process.solutionRecipes ?? []
  const map = new Map<string, Set<string>>()
  for (const stage of process.stages) {
    for (const step of stage.alternatives) {
      const cands = new Set<string>(["", "Unnamed", "Unnamed Material"])
      const dep = step.depositionMethod?.value?.trim()
      if (dep) cands.add(dep)
      if (step.name?.trim()) cands.add(step.name.trim())
      const recipe = step.chemRecipeId
        ? recipes.find((r) => r.id === step.chemRecipeId)
        : undefined
      if (recipe) {
        if (recipe.name?.trim()) cands.add(recipe.name.trim())
        const cn = commercialRecipeName(recipe)
        if (cn) cands.add(cn)
      }
      for (const sv of getSolventNames(step, materials, solutions, recipes)) {
        cands.add(sv)
      }
      map.set(step.id, cands)
    }
  }
  return map
}

function isPerovskitePrecursor(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): boolean {
  if (step.materialId) {
    return getMaterialTypeStr(step, materials).includes("perovskite")
  }
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    if (sol?.type?.toLowerCase().includes("perovskite")) return true
    return getSolidComponents(step.solutionId, materials, solutions).some(
      (mat) => mat.type?.toLowerCase().includes("perovskite"),
    )
  }
  if (step.chemRecipeId && solutionRecipes) {
    const recipe = solutionRecipes.find((r) => r.id === step.chemRecipeId)
    return recipe?.type?.toLowerCase().includes("perovskite") ?? false
  }
  if (step.inlineMaterial) {
    return (
      step.inlineMaterial.type?.toLowerCase().includes("perovskite") ?? false
    )
  }
  return false
}

function getDefaultLayerType(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): string {
  if (step.materialId) {
    const t = getMaterialTypeStr(step, materials)
    if (t.includes("n-type") || t.includes("etl")) return "ETL"
    if (t.includes("p-type") || t.includes("htl")) return "HTL"
    if (t.includes("perovskite")) return "absorber"
    if (t.includes("conductor") || t.includes("contact")) return "contact"
    if (t.includes("semiconductor")) return "absorber"
    return "interlayer"
  }
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    if (sol?.type) return typeStrToLayerType(sol.type)
    const solids = getSolidComponents(step.solutionId, materials, solutions)
    // Perovskite precursor takes highest priority
    if (solids.some((mat) => mat.type?.toLowerCase().includes("perovskite")))
      return "absorber"
    for (const mat of solids) {
      const t = mat.type?.toLowerCase() ?? ""
      if (t.includes("n-type") || t.includes("etl")) return "ETL"
      if (t.includes("p-type") || t.includes("htl")) return "HTL"
      if (t.includes("conductor") || t.includes("contact")) return "contact"
      if (t.includes("semiconductor")) return "absorber"
    }
  }
  if (step.chemRecipeId && solutionRecipes) {
    const recipe = solutionRecipes.find((r) => r.id === step.chemRecipeId)
    if (recipe?.type) return typeStrToLayerType(recipe.type)
  }
  if (step.inlineMaterial?.type) {
    return typeStrToLayerType(step.inlineMaterial.type)
  }
  return "interlayer"
}

/**
 * The raw material/solution type (lowercased) backing a step, used to decide
 * whether a stack layer is a molecule/polymer (and thus carries HOMO/LUMO).
 */
function getSourceTypeStr(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): string {
  if (step.materialId) {
    return getMaterialTypeStr(step, materials)
  }
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    if (sol?.type) return sol.type.toLowerCase()
    for (const mat of getSolidComponents(
      step.solutionId,
      materials,
      solutions,
    )) {
      if (mat.type) return mat.type.toLowerCase()
    }
    return ""
  }
  if (step.chemRecipeId && solutionRecipes) {
    const recipe = solutionRecipes.find((r) => r.id === step.chemRecipeId)
    if (recipe?.type) return recipe.type.toLowerCase()
  }
  if (step.inlineMaterial?.type) {
    return step.inlineMaterial.type.toLowerCase()
  }
  return ""
}

/** Molecule/polymer layers expose optional HOMO/LUMO energy-level fields. */
function isMoleculeOrPolymerLayer(
  layer: Pick<StackLayer, "materialType">,
): boolean {
  const t = (layer.materialType ?? "").toLowerCase()
  return t.includes("molecule") || t.includes("polymer")
}

type GeneratedStack = {
  layers: StackLayer[]
  modifications?: StackModification[]
  combination: number // for identifying which alternative combo this represents
  architecture?: string
  buildDevice?: "Yes" | "No"
  pixelAreaCm2?: string
  numberOfPixels?: string
}

// Sentinel stored in `thicknessNm` when the user explicitly marks a layer's
// thickness as unknown (as opposed to leaving it un-answered).
const THICKNESS_UNKNOWN = "unknown"

// Defaults for a freshly generated device stack.
const DEFAULT_PIXEL_AREA_CM2 = "0.09"
const DEFAULT_NUMBER_OF_PIXELS = "4"

// Stable empty references so they can be safely used as hook dependencies
// without re-firing effects on every render.
const EMPTY_MATERIALS: Material[] = []
const EMPTY_SOLUTIONS: Solution[] = []

// Compact chemical labels for the generated stack view. Known materials collapse
// to the app's search abbreviation (e.g. the full IUPAC SAM name → "MeO-2PACz");
// anything else is truncated. The full name is preserved for a hover tooltip.
const MAX_STACK_LAYER_LABEL_CHARS = 16

// Full material name (lowercased) → abbreviation, built once from the shared
// suggestion library so the stack view stays in sync with chemical search.
const LAYER_LABEL_ABBREVIATIONS: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const s of PEROVSKITE_MATERIAL_SUGGESTIONS) {
    const nameKey = s.name.trim().toLowerCase()
    // First registration wins, so canonical entries take precedence over aliases.
    if (nameKey && !map.has(nameKey)) map.set(nameKey, s.abbr.trim())
  }
  return map
})()

function getStackLayerLabel(name: string): {
  display: string
  full: string
  shortened: boolean
} {
  const full = name.trim() || "Unnamed"
  const abbr = LAYER_LABEL_ABBREVIATIONS.get(full.toLowerCase())
  if (abbr && abbr.length < full.length) {
    return { display: abbr, full, shortened: true }
  }
  if (full.length > MAX_STACK_LAYER_LABEL_CHARS) {
    return {
      display: `${full.slice(0, MAX_STACK_LAYER_LABEL_CHARS - 1)}…`,
      full,
      shortened: true,
    }
  }
  return { display: full, full, shortened: false }
}

// Layer name rendered inside a stack bar: abbreviated/truncated, with the full
// chemical name shown on hover when it was shortened.
function StackLayerLabel({ name }: { name: string }) {
  const { display, full, shortened } = getStackLayerLabel(name)
  const label = (
    <Text
      size="sm"
      c="white"
      fw={600}
      ta="center"
      style={{
        width: "100%",
        textShadow: "0 1px 2px rgba(0,0,0,0.3)",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {display}
    </Text>
  )
  if (!shortened) return label
  return (
    <Tooltip label={full} withArrow multiline w={300} position="top">
      {label}
    </Tooltip>
  )
}

function isAbsorberLayer(
  layer: Pick<StackLayer, "layerType" | "name">,
): boolean {
  return (
    layer.layerType === "absorber" ||
    layer.name.toLowerCase().includes("perovskite")
  )
}

function isPerovskiteStackLayer(layer: Pick<StackLayer, "name">): boolean {
  return layer.name.toLowerCase().includes("perovskite")
}

// The single field a stack still needs the user to fill in. Used both to gate
// completeness (null = fully specified) and to drive the oscillating guide.
type StackFieldTarget =
  | { kind: "buildDevice" }
  | { kind: "architecture" }
  | { kind: "area" }
  | { kind: "pixels" }
  | {
      kind: "layer"
      layerIdx: number
      field: "bandgap" | "thickness" | "pvkA" | "pvkB" | "pvkX"
    }

/**
 * Returns the next required field the user must fill for a stack to count as
 * complete, or null when the stack is fully specified. The traversal order
 * defines the guided flow: build-device choice → architecture → each layer
 * (bottom→top: bandgap for absorbers, thickness, perovskite A/B/X) → geometry.
 */
function getStackNextField(stack: GeneratedStack): StackFieldTarget | null {
  // 1. Must decide whether this stack becomes a device.
  if (stack.buildDevice !== "Yes" && stack.buildDevice !== "No") {
    return { kind: "buildDevice" }
  }
  // 2. Devices need an architecture before the layer menu is shown.
  if (
    stack.buildDevice === "Yes" &&
    (!stack.architecture || stack.architecture === "Unknown")
  ) {
    return { kind: "architecture" }
  }
  // 3. Layer-level requirements, in deposition order (bottom → top).
  for (let layerIdx = 0; layerIdx < stack.layers.length; layerIdx++) {
    const layer = stack.layers[layerIdx]
    if (layer.isSubstrate) continue
    // Absorbers must declare a bandgap.
    if (isAbsorberLayer(layer) && !layer.bandgapEv.trim()) {
      return { kind: "layer", layerIdx, field: "bandgap" }
    }
    // Every layer must have a thickness, either a value or an explicit Unknown.
    if (!layer.thicknessNm.trim()) {
      return { kind: "layer", layerIdx, field: "thickness" }
    }
    // Perovskite absorbers must have valid A/B cations and X anions.
    if (isPerovskiteStackLayer(layer)) {
      const validation = validatePerovskiteLayerComposition(layer)
      if (!layer.perovskiteA.trim() || validation.aErrors.length > 0) {
        return { kind: "layer", layerIdx, field: "pvkA" }
      }
      if (!layer.perovskiteB.trim() || validation.bErrors.length > 0) {
        return { kind: "layer", layerIdx, field: "pvkB" }
      }
      if (!layer.perovskiteX.trim() || validation.xErrors.length > 0) {
        return { kind: "layer", layerIdx, field: "pvkX" }
      }
    }
  }
  // 4. Device geometry (defaults are pre-filled, but must not be blanked).
  if (stack.buildDevice === "Yes") {
    if (!stack.pixelAreaCm2?.trim()) return { kind: "area" }
    if (!stack.numberOfPixels?.trim()) return { kind: "pixels" }
  }
  return null
}

function isStackComplete(stack: GeneratedStack): boolean {
  return getStackNextField(stack) === null
}

// Inject the stack onboarding pulse animation once (mirrors the oscillating
// "next step" hint used on the Organization page).
if (
  typeof document !== "undefined" &&
  !document.getElementById("stk-onboard-styles")
) {
  const s = document.createElement("style")
  s.id = "stk-onboard-styles"
  s.textContent = `
    @keyframes stk-pulse {
      0%   { transform: scale(1);    }
      45%  { transform: scale(1.09); }
      100% { transform: scale(1);    }
    }
    .stk-pulse { animation: stk-pulse 1.4s ease-in-out infinite; transform-origin: center; }
  `
  document.head.appendChild(s)
}

// Red "fill me next" ring. Paired with the stk-pulse buzz so every guided field
// is flagged the same way — buzz + red outline — instead of bandgap being the
// only field with a red border while the rest merely buzz. The box-shadow hugs
// the element's own border radius and adds no layout width, so it drops onto any
// control (button group, select, input, wrapper Box) without shifting anything.
const NEXT_FIELD_RING: React.CSSProperties = {
  boxShadow: "0 0 0 2px #ff8787",
  borderRadius: 6,
}

function getStackInvalidationKey(
  process: Process | null,
  materials: Material[] = EMPTY_MATERIALS,
  solutions: Solution[] = EMPTY_SOLUTIONS,
): string {
  if (!process) return ""

  const recipes = process.solutionRecipes ?? []
  const substrateKey = [
    ...(process.substrateIds ?? []),
    ...(process.inlineSubstrates ?? []).map((s) => s.id),
  ].join("|")
  const stageKey = process.stages
    .map(
      (stage, stagePos) =>
        `${stagePos}:${stage.alternatives
          .map((step, altPos) => {
            // Fold in the *derived* layer name and whether the step reads as a
            // layer or a solvent modification, so filling in a step's material
            // or a recipe's solutes later — which changes neither the step id
            // nor its source id — still re-derives the stack.
            const nameSig = getLayerName(step, materials, solutions, recipes)
            const roleSig = isSolventOnlyDeposition(
              step,
              materials,
              solutions,
              recipes,
            )
              ? "M"
              : "L"
            return `${altPos}:${step.id}:${step.materialId ?? ""}:${step.solutionId ?? ""}:${step.chemRecipeId ?? ""}:${step.inlineMaterial?.name ?? ""}:${nameSig}:${roleSig}`
          })
          .join(",")}`,
    )
    .join(";")

  return `${process.id}::${substrateKey}::${stageKey}`
}

function getLayerName(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): string {
  // Try to get material/solution name
  if (step.materialId) {
    const mat = materials.find((m) => m.id === step.materialId)
    return mat?.name || "Unnamed Material"
  }
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    if (sol?.components?.length) {
      const solidNames = Array.from(
        new Set(
          sol.components
            .map((comp) => materials.find((m) => m.id === comp.materialId))
            .filter((mat): mat is Material => Boolean(mat))
            .filter((mat) => mat.type !== "solvent")
            .filter(
              (mat) =>
                mat.stateAtRt === "solid" ||
                (mat.category ?? "chemical_compound") === "substrate_material",
            )
            .map(
              (mat) =>
                mat.name || mat.inventoryLabel || mat.casNumber || mat.id,
            ),
        ),
      )
      if (solidNames.length > 0) {
        return solidNames.join(", ")
      }
    }
    return step.depositionMethod?.value?.trim() || step.name || "Unnamed"
  }
  if (step.chemRecipeId) {
    // The solvent evaporates during deposition — name the layer after the
    // solute(s) that remain, not the recipe's own (solvent-inclusive) name.
    const recipe = solutionRecipes?.find((r) => r.id === step.chemRecipeId)
    const soluteNames = Array.from(
      new Set(
        (recipe?.solutes ?? [])
          .map((s) => s.name.trim())
          .filter((name) => name.length > 0),
      ),
    )
    if (soluteNames.length > 0) {
      return soluteNames.join(", ")
    }
    // Commercial product with no explicit solutes: name the layer after the
    // product itself, so the stack shows the commercial solution rather than a
    // bare deposition method.
    if (recipe?.isCommercial) {
      const nm = commercialRecipeName(recipe)
      if (nm) return nm
    }
    return (
      recipe?.name ||
      step.depositionMethod?.value?.trim() ||
      step.name ||
      "Unnamed"
    )
  }
  if (step.inlineMaterial?.name) {
    return step.inlineMaterial.name
  }
  // Fallback to deposition method
  return step.depositionMethod?.value?.trim() || step.name || "Unnamed"
}

function shouldIncludeLayer(
  step: ProcessStep,
  materials: Material[],
  solutions: Solution[],
  solutionRecipes?: ProcessSolutionRecipe[],
): boolean {
  // A no-op exists precisely to leave a layer out of this branch.
  if (step.stepCategory === "do_nothing") return false

  // These categories never become device layers — tracked as modifications instead
  if (
    step.stepCategory === "surface_treatment" ||
    step.stepCategory === "doping_aging" ||
    step.stepCategory === "substrate_preparation"
  ) {
    return false
  }

  // A pure-solvent deposition leaves no solid layer — it is a solvent treatment
  // of the layer beneath (tracked as a modification instead).
  if (isSolventOnlyDeposition(step, materials, solutions, solutionRecipes)) {
    return false
  }

  // Check material type
  if (step.materialId) {
    const mat = materials.find((m) => m.id === step.materialId)
    if (!mat) return true // include if not found

    // Exclude solvents in materials (type field)
    const materialType = mat.type?.toLowerCase() || ""
    if (
      materialType.includes("solvent") ||
      materialType.includes("surface modifier")
    ) {
      return false
    }
    return true
  }

  // For solutions, only include solid materials (not solvents)
  if (step.solutionId) {
    const sol = solutions.find((s) => s.id === step.solutionId)
    if (!sol?.components) return true

    // Exclude if solution is typed as solvent
    if (sol.type?.toLowerCase().includes("solvent")) return false

    // Check if solution has any solid components
    for (const comp of sol.components) {
      const mat = materials.find((m) => m.id === comp.materialId)
      if (
        mat &&
        (mat.stateAtRt === "solid" || mat.category === "substrate_material")
      ) {
        return true
      }
    }
    return false
  }

  // Chemistry recipe: exclude if typed as solvent
  if (step.chemRecipeId) {
    // solutionRecipes are on the process, passed to helpers via closure — always include unless we can check type
    return true
  }

  // Inline material: exclude if typed as solvent
  if (step.inlineMaterial) {
    const t = step.inlineMaterial.type?.toLowerCase() || ""
    if (t.includes("solvent")) return false
    return true
  }

  return true
}

/**
 * Generate all possible device stack combinations from a process.
 * Returns one stack per unique combination of alternative steps.
 */
function generateStackCombinations(
  process: Process,
  materials: Material[],
  solutions: Solution[],
  substrateMap: Map<string, Material>,
): GeneratedStack[] {
  const substrateIds = process.substrateIds ?? []
  const inlineSubs = process.inlineSubstrates ?? []
  const solutionRecipes = process.solutionRecipes ?? []

  if (
    substrateIds.length + inlineSubs.length === 0 ||
    process.stages.length === 0
  ) {
    return []
  }

  type MergedEntry = { step: ProcessStep; name: string; isPerovskite: boolean }

  function buildLayersForCombo(
    substrateId: string,
    substrateName: string,
    combo: ProcessStep[],
  ): StackLayer[] {
    const layers: StackLayer[] = []
    layers.push({
      id: substrateId,
      name: `substrate: ${substrateName}`,
      color: SUBSTRATE_COLOR,
      isSubstrate: true,
      layerType: "",
      thicknessNm: "",
      bandgapEv: "",
      perovskiteA: "",
      perovskiteB: "",
      perovskiteX: "",
    })

    const includedSteps = combo.filter((step) =>
      shouldIncludeLayer(step, materials, solutions, solutionRecipes),
    )

    // Merge consecutive perovskite precursor steps into one "Perovskite" layer
    const merged: MergedEntry[] = []
    for (const step of includedSteps) {
      const isPero = isPerovskitePrecursor(
        step,
        materials,
        solutions,
        solutionRecipes,
      )
      if (
        isPero &&
        merged.length > 0 &&
        merged[merged.length - 1].isPerovskite
      ) {
        // absorb into previous perovskite group
      } else {
        merged.push({
          step,
          name: isPero
            ? "Perovskite"
            : getLayerName(step, materials, solutions, solutionRecipes),
          isPerovskite: isPero,
        })
      }
    }

    for (const entry of merged) {
      layers.push({
        id: entry.step.id,
        name: entry.name,
        color: entry.step.color,
        isSubstrate: false,
        layerType: getDefaultLayerType(
          entry.step,
          materials,
          solutions,
          solutionRecipes,
        ),
        thicknessNm: "",
        bandgapEv: "",
        perovskiteA: "",
        perovskiteB: "",
        perovskiteX: "",
        materialType: entry.isPerovskite
          ? "perovskite precursor"
          : getSourceTypeStr(entry.step, materials, solutions, solutionRecipes),
      })
    }
    return layers
  }

  function buildModificationsForCombo(
    combo: ProcessStep[],
  ): StackModification[] {
    const modCategorySet = new Set([
      "substrate_preparation",
      "surface_treatment",
      "doping_aging",
    ])
    // Mirror the perovskite-merge logic from buildLayersForCombo to track
    // the correct merged-layer id that each modification step follows.
    let currentLayerId: string | null = null
    let lastWasPerovskite = false
    // followsId -> category -> names[]
    const pending = new Map<string | null, Map<string, string[]>>()
    for (const step of combo) {
      // A no-op contributes nothing and must not become the layer that a later
      // modification is pinned to.
      if (step.stepCategory === "do_nothing") continue
      // A pure-solvent deposition is a solvent treatment of the layer beneath,
      // not a device layer — record it as a surface-treatment modification.
      const solventOnly = isSolventOnlyDeposition(
        step,
        materials,
        solutions,
        solutionRecipes,
      )
      if (!modCategorySet.has(step.stepCategory) && !solventOnly) {
        // Real layer step — update the current layer tracker
        const isPero = isPerovskitePrecursor(
          step,
          materials,
          solutions,
          solutionRecipes,
        )
        if (isPero && lastWasPerovskite) {
          // Absorbed into the previous perovskite merge — id stays the same
        } else {
          currentLayerId = step.id
          lastWasPerovskite = isPero
        }
      } else {
        // Modification step — associate with the most recent real layer. Solvent
        // treatments are labelled with the solvent(s) they apply, under the
        // surface-treatment category.
        const category = solventOnly ? "surface_treatment" : step.stepCategory
        const name = solventOnly
          ? getSolventNames(step, materials, solutions, solutionRecipes).join(
              ", ",
            ) || getLayerName(step, materials, solutions, solutionRecipes)
          : getLayerName(step, materials, solutions, solutionRecipes)
        if (!pending.has(currentLayerId)) {
          pending.set(currentLayerId, new Map())
        }
        const catMap = pending.get(currentLayerId)!
        catMap.set(category, [...(catMap.get(category) ?? []), name])
      }
    }
    const result: StackModification[] = []
    for (const [followsId, catMap] of pending.entries()) {
      for (const [cat, names] of catMap.entries()) {
        result.push({
          category: cat as StackModification["category"],
          label: MODIFICATION_CATEGORY_LABELS[cat] ?? cat,
          material: names.join(", "),
          followsLayerStepId: followsId,
        })
      }
    }
    return result
  }

  // Convert each substrate + step combination to a stack. The enumeration is
  // shared with the divergence summary so `combination` indexes the same thing
  // in both.
  return enumerateStackVariants(
    process,
    stackSubstrates(process, (id) => substrateMap.get(id)?.name),
  ).map((variant) => ({
    layers: buildLayersForCombo(
      variant.substrate.id,
      variant.substrate.name,
      variant.combo,
    ),
    modifications: buildModificationsForCombo(variant.combo),
    combination: variant.combination,
    architecture: "Unknown",
    buildDevice: undefined,
    pixelAreaCm2: DEFAULT_PIXEL_AREA_CM2,
    numberOfPixels: DEFAULT_NUMBER_OF_PIXELS,
  }))
}

/**
 * Carry as much user-entered stack data as possible across a regeneration.
 *
 * Layer-level edits (name, layer type, thickness, band gap, perovskite ions,
 * HOMO/LUMO) are matched by stable layer id — which is the originating step id
 * (or substrate id), so they survive as long as that step/substrate still
 * exists. Stack-level edits (architecture, pixel area, pixel count, the
 * build-device toggle) are matched by combination number. Layers and stacks
 * that are genuinely new keep their freshly generated defaults.
 *
 * The one field NOT preserved wholesale is the name: an auto-derived placeholder
 * (a bare deposition method left over from before the step's material was
 * defined) must yield to the freshly derived material name — otherwise a layer
 * whose material is filled in *after* the stack was first generated would stay
 * stuck on "Spin Coating". Names the user actually typed are still kept.
 * `autoNameCandidates` (from `buildAutoNameCandidates`) supplies, per layer id,
 * the placeholder names that are safe to refresh.
 */
function mergePreservedStackEdits(
  newStacks: GeneratedStack[],
  prevStacks: GeneratedStack[],
  autoNameCandidates: Map<string, Set<string>> = new Map(),
): GeneratedStack[] {
  const layerEdits = new Map<string, Partial<StackLayer>>()
  for (const stack of prevStacks) {
    for (const layer of stack.layers) {
      layerEdits.set(layer.id, {
        name: layer.name,
        layerType: layer.layerType,
        thicknessNm: layer.thicknessNm,
        bandgapEv: layer.bandgapEv ?? "",
        perovskiteA: layer.perovskiteA,
        perovskiteB: layer.perovskiteB,
        perovskiteX: layer.perovskiteX,
        homoEv: layer.homoEv ?? "",
        lumoEv: layer.lumoEv ?? "",
      })
    }
  }

  const stackEdits = new Map<number, Partial<GeneratedStack>>()
  for (const stack of prevStacks) {
    stackEdits.set(stack.combination, {
      architecture: stack.architecture,
      pixelAreaCm2: stack.pixelAreaCm2,
      numberOfPixels: stack.numberOfPixels,
      buildDevice: stack.buildDevice,
    })
  }

  return newStacks.map((stack) => ({
    ...stack,
    ...(stackEdits.get(stack.combination) ?? {}),
    layers: stack.layers.map((layer) => {
      const edit = layerEdits.get(layer.id)
      if (!edit) return layer
      // Let a freshly derived material name replace a stale auto-placeholder;
      // keep it when the previous name was a deliberate rename.
      const prevName = (edit.name ?? "").trim()
      const keepName = !autoNameCandidates.get(layer.id)?.has(prevName)
      return {
        ...layer,
        ...edit,
        name: keepName ? (edit.name ?? layer.name) : layer.name,
      }
    }),
  }))
}

/** Differences shown before the list collapses behind a "show all" toggle. */
const MAX_VISIBLE_DIFFS = 4

/**
 * The first thing shown inside a stack box: what makes this stack distinct, and
 * every field on which it diverges from the reference stack. Long diff lists
 * collapse to a count so the heading never crowds out the stack itself.
 */
function StackDivergenceHeading({
  divergence,
}: {
  divergence: StackDivergence
}) {
  const [expanded, setExpanded] = useState(false)
  const { title, subtitle, diffs, isReference } = divergence
  const overflowing = diffs.length > MAX_VISIBLE_DIFFS
  const visible =
    expanded || !overflowing ? diffs : diffs.slice(0, MAX_VISIBLE_DIFFS)

  return (
    <Box
      mb="sm"
      p="xs"
      style={{
        borderRadius: 8,
        border: "1px solid var(--mantine-color-blue-3)",
        background:
          "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-6))",
      }}
    >
      {/* Keeps clear of the absolutely-positioned delete button. */}
      <Text
        size="xs"
        fw={700}
        c="blue.7"
        style={{ lineHeight: 1.35, paddingRight: 18 }}
      >
        {title}
      </Text>
      <Text size="10px" c="dimmed" mt={2}>
        {subtitle}
      </Text>

      {!isReference && diffs.length > 0 && (
        <Stack gap={2} mt={6}>
          {visible.map((d) => (
            <Group key={d.label} gap={6} wrap="nowrap" align="baseline">
              <Text size="10px" c="dimmed" style={{ flexShrink: 0 }}>
                {d.label}
              </Text>
              <Text size="10px" fw={600} style={{ minWidth: 0 }} truncate>
                {d.reference} → {d.value}
              </Text>
            </Group>
          ))}
          {overflowing && (
            <Text
              size="10px"
              c="blue.6"
              fw={600}
              style={{ cursor: "pointer" }}
              onClick={(e) => {
                e.stopPropagation()
                setExpanded((v) => !v)
              }}
            >
              {expanded
                ? "Show fewer"
                : `+ ${diffs.length - MAX_VISIBLE_DIFFS} more differences`}
            </Text>
          )}
        </Stack>
      )}
    </Box>
  )
}

type ResultingStacksProps = {
  stacks: GeneratedStack[]
  /** Keyed by `GeneratedStack.combination`. */
  divergences: Map<number, StackDivergence>
  deletedCombinations: Set<number>
  onLayerChange: (
    stackIdx: number,
    layerIdx: number,
    field: keyof StackLayer,
    value: string,
  ) => void
  onStackFieldChange: (
    stackIdx: number,
    field: "architecture" | "buildDevice" | "pixelAreaCm2" | "numberOfPixels",
    value: string,
  ) => void
  onDelete: (combination: number) => void
  onRecover: (combination: number) => void
  onRefresh: () => void
}

function ResultingStacks({
  stacks,
  divergences,
  deletedCombinations,
  onLayerChange,
  onStackFieldChange,
  onDelete,
  onRecover,
  onRefresh,
}: ResultingStacksProps) {
  const LAYER_HEIGHT = 42
  const PEROVSKITE_LAYER_HEIGHT = 92
  const PEROVSKITE_EDIT_LAYER_HEIGHT = 144
  const SUBSTRATE_HEIGHT = 50
  const [editingLayerKey, setEditingLayerKey] = useState<string | null>(null)
  const [expandedFields, setExpandedFields] = useState<
    Record<string, { thickness: boolean; bandgap: boolean }>
  >({})
  // Which stack's "Yes" build-device button is being hovered — reveals a
  // preview of the architecture selector before the choice is committed.
  const [hoveredBuildYes, setHoveredBuildYes] = useState<number | null>(null)

  const toggleExpandedField = (
    layerKey: string,
    field: "thickness" | "bandgap",
  ) => {
    setExpandedFields((prev) => ({
      ...prev,
      [layerKey]: {
        ...(prev[layerKey] ?? { thickness: false, bandgap: false }),
        [field]: true,
      },
    }))
  }

  const addParamButtonStyle: React.CSSProperties = {
    background: "none",
    border: "1px dashed light-dark(#ced4da, var(--mantine-color-dark-4))",
    borderRadius: 4,
    color: "#868e96",
    fontSize: 9,
    padding: "2px 4px",
    cursor: "pointer",
    width: "100%",
    textAlign: "center" as const,
    lineHeight: "1.4",
  }

  const sideInputStyle: React.CSSProperties = {
    fontSize: 11,
    border: "1px solid light-dark(#dee2e6, var(--mantine-color-dark-4))",
    borderRadius: 4,
    padding: "2px 4px",
    background: "light-dark(white, var(--mantine-color-dark-6))",
    color: "light-dark(#333, #c1c2c5)",
    width: "100%",
    outline: "none",
  }

  const inLayerFieldInputStyle: React.CSSProperties = {
    width: "100%",
    background: "rgba(255,255,255,0.16)",
    border: "1px solid rgba(255,255,255,0.3)",
    borderRadius: 4,
    color: "white",
    fontSize: 11,
    padding: "2px 4px",
    outline: "none",
  }

  const activeStacks = stacks.filter(
    (s) => !deletedCombinations.has(s.combination),
  )
  const deletedStacks = stacks.filter((s) =>
    deletedCombinations.has(s.combination),
  )
  const getLayerKey = (combination: number, layerIdx: number) =>
    `${combination}-${layerIdx}`

  return (
    <Box onClick={() => setEditingLayerKey(null)}>
      <Group justify="space-between" align="center" mb="md">
        <Text size="sm" fw={600}>
          Generated Device Stacks ({activeStacks.length} combination
          {activeStacks.length !== 1 ? "s" : ""})
        </Text>
        <Tooltip label="Refresh generated stacks" withArrow>
          <ActionIcon
            size="sm"
            variant="subtle"
            color="blue"
            onClick={onRefresh}
          >
            <IconRefresh size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <Group gap="xl" wrap="wrap" align="flex-start" justify="center">
        {activeStacks.map((stack) => {
          const stackIdx = stacks.indexOf(stack)
          const hasMods = (stack.modifications?.length ?? 0) > 0
          const modsByLayerId = new Map<string | null, StackModification[]>()
          if (hasMods) {
            for (const mod of stack.modifications!) {
              const key = mod.followsLayerStepId ?? null
              modsByLayerId.set(key, [...(modsByLayerId.get(key) ?? []), mod])
            }
          }
          // Guided flow: the single field the user still needs to fill in.
          const nextField = getStackNextField(stack)
          const isComplete = nextField === null
          const isBuildingDevice = stack.buildDevice === "Yes"
          const hasArchitecture =
            !!stack.architecture && stack.architecture !== "Unknown"
          // Preview the architecture selector while hovering "Yes".
          const previewArchitecture =
            !isBuildingDevice && hoveredBuildYes === stack.combination
          // The layer menu appears once the device path is settled: either
          // "No" (film only) or "Yes" with an architecture chosen.
          const menuVisible =
            stack.buildDevice === "No" || (isBuildingDevice && hasArchitecture)
          const pulseLayerField = (
            layerIdx: number,
            field: "bandgap" | "thickness" | "pvkA" | "pvkB" | "pvkX",
          ) =>
            nextField?.kind === "layer" &&
            nextField.layerIdx === layerIdx &&
            nextField.field === field
          return (
            <Paper
              key={`stack-${stack.combination}`}
              withBorder
              p="md"
              radius="md"
              style={{
                minWidth: 440,
                position: "relative",
                borderColor: isComplete
                  ? "var(--mantine-color-teal-6)"
                  : undefined,
                borderWidth: isComplete ? 2 : undefined,
                background: isComplete
                  ? "light-dark(var(--mantine-color-teal-0), var(--mantine-color-teal-9))"
                  : undefined,
                transition: "background 0.2s, border-color 0.2s",
              }}
            >
              {/* Delete (X) button — top right corner */}
              <Tooltip label="Remove combination" withArrow>
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  color="gray"
                  style={{ position: "absolute", top: 6, right: 6, zIndex: 1 }}
                  onClick={() => onDelete(stack.combination)}
                >
                  <IconX size={12} />
                </ActionIcon>
              </Tooltip>

              {/* Why this stack exists — the first thing the user reads. */}
              {divergences.has(stack.combination) && (
                <StackDivergenceHeading
                  divergence={divergences.get(stack.combination)!}
                />
              )}

              {/* Stack-level metadata fields — guided build-device flow */}
              <Box
                mb="md"
                p="xs"
                style={{
                  background: isComplete
                    ? "light-dark(var(--mantine-color-teal-0), var(--mantine-color-teal-9))"
                    : "light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-6))",
                  borderRadius: 6,
                }}
              >
                {/* 1. Build device? — two buttons; hovering Yes reveals arch. */}
                <Group gap="sm" align="center" wrap="nowrap">
                  <Text size="11px" fw={600} c="dimmed">
                    Build device?
                  </Text>
                  <Box
                    className={
                      nextField?.kind === "buildDevice"
                        ? "stk-pulse"
                        : undefined
                    }
                    style={{
                      display: "inline-flex",
                      ...(nextField?.kind === "buildDevice"
                        ? NEXT_FIELD_RING
                        : {}),
                    }}
                  >
                    <Button.Group>
                      <Button
                        size="compact-xs"
                        color="teal"
                        variant={isBuildingDevice ? "filled" : "default"}
                        onMouseEnter={() =>
                          setHoveredBuildYes(stack.combination)
                        }
                        onMouseLeave={() =>
                          setHoveredBuildYes((cur) =>
                            cur === stack.combination ? null : cur,
                          )
                        }
                        onClick={() =>
                          onStackFieldChange(stackIdx, "buildDevice", "Yes")
                        }
                      >
                        Yes
                      </Button>
                      <Button
                        size="compact-xs"
                        color="gray"
                        variant={
                          stack.buildDevice === "No" ? "filled" : "default"
                        }
                        onClick={() =>
                          onStackFieldChange(stackIdx, "buildDevice", "No")
                        }
                      >
                        No
                      </Button>
                    </Button.Group>
                  </Box>
                  {isComplete && (
                    <Badge
                      size="sm"
                      color="teal"
                      variant="light"
                      leftSection={<IconCheck size={11} />}
                      ml="auto"
                    >
                      Complete
                    </Badge>
                  )}
                </Group>

                {/* 2. Architecture — revealed (preview on hover, live once Yes) */}
                {(isBuildingDevice || previewArchitecture) && (
                  <Box
                    mt="xs"
                    className={
                      nextField?.kind === "architecture"
                        ? "stk-pulse"
                        : undefined
                    }
                    style={{
                      maxWidth: 220,
                      opacity: previewArchitecture ? 0.55 : 1,
                      pointerEvents: previewArchitecture ? "none" : "auto",
                      ...(nextField?.kind === "architecture"
                        ? NEXT_FIELD_RING
                        : {}),
                    }}
                  >
                    <Text size="10px" c="dimmed" mb={2}>
                      Architecture
                    </Text>
                    <select
                      value={stack.architecture || "Unknown"}
                      onChange={(e) =>
                        onStackFieldChange(
                          stackIdx,
                          "architecture",
                          e.currentTarget.value,
                        )
                      }
                      style={{
                        width: "100%",
                        fontSize: 11,
                        border:
                          nextField?.kind === "architecture"
                            ? "1px solid var(--mantine-color-blue-5)"
                            : "1px solid #dee2e6",
                        borderRadius: 4,
                        padding: "4px 6px",
                        background:
                          "light-dark(white, var(--mantine-color-dark-6))",
                        color: "light-dark(#333, #c1c2c5)",
                        outline: "none",
                      }}
                    >
                      <option value="Unknown">Select architecture…</option>
                      <option value="Pn-Heterojunction">
                        Pn-Heterojunction
                      </option>
                      <option value="Front contacted">Front contacted</option>
                      <option value="Back contacted">Back contacted</option>
                      <option value="pin">pin</option>
                      <option value="nip">nip</option>
                      <option value="Schottky">Schottky</option>
                    </select>
                  </Box>
                )}

                {/* 3. Device geometry — only once architecture is chosen */}
                {isBuildingDevice && hasArchitecture && (
                  <Group gap="xs" wrap="nowrap" mt="xs">
                    <Box
                      style={{
                        width: 110,
                        ...(nextField?.kind === "area" ? NEXT_FIELD_RING : {}),
                      }}
                      className={
                        nextField?.kind === "area" ? "stk-pulse" : undefined
                      }
                    >
                      <Text size="10px" c="dimmed" mb={2}>
                        Area (cm²)
                      </Text>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={stack.pixelAreaCm2 ?? ""}
                        onChange={(e) =>
                          onStackFieldChange(
                            stackIdx,
                            "pixelAreaCm2",
                            e.currentTarget.value,
                          )
                        }
                        placeholder="—"
                        style={{
                          width: "100%",
                          fontSize: 11,
                          border:
                            "1px solid light-dark(#dee2e6, var(--mantine-color-dark-4))",
                          borderRadius: 4,
                          padding: "4px 6px",
                          background:
                            "light-dark(white, var(--mantine-color-dark-6))",
                          color: "light-dark(#333, #c1c2c5)",
                          outline: "none",
                          textAlign: "right",
                        }}
                      />
                    </Box>
                    <Box
                      style={{
                        width: 90,
                        ...(nextField?.kind === "pixels"
                          ? NEXT_FIELD_RING
                          : {}),
                      }}
                      className={
                        nextField?.kind === "pixels" ? "stk-pulse" : undefined
                      }
                    >
                      <Text size="10px" c="dimmed" mb={2}>
                        # Pixels
                      </Text>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={stack.numberOfPixels ?? ""}
                        onChange={(e) =>
                          onStackFieldChange(
                            stackIdx,
                            "numberOfPixels",
                            e.currentTarget.value,
                          )
                        }
                        style={{
                          width: "100%",
                          fontSize: 11,
                          border:
                            "1px solid light-dark(#dee2e6, var(--mantine-color-dark-4))",
                          borderRadius: 4,
                          padding: "4px 6px",
                          background:
                            "light-dark(white, var(--mantine-color-dark-6))",
                          color: "light-dark(#333, #c1c2c5)",
                          outline: "none",
                          textAlign: "right",
                        }}
                      />
                    </Box>
                  </Group>
                )}
              </Box>

              {menuVisible ? (
                <>
                  {/* Column headers row — Type | Layer | nm | Modifications */}
                  <Box
                    style={{
                      display: "flex",
                      gap: 4,
                      marginBottom: 4,
                      paddingRight: 20,
                    }}
                  >
                    <Box style={{ width: 96 }}>
                      <Text size="10px" c="dimmed" ta="center">
                        Type
                      </Text>
                    </Box>
                    <Box style={{ flex: 1 }}>
                      <Text size="10px" c="dimmed" ta="center">
                        Layer
                      </Text>
                    </Box>
                    <Box style={{ width: 92 }}>
                      <Text size="10px" c="dimmed" ta="center">
                        nm
                      </Text>
                    </Box>
                    {(stack.modifications?.length ?? 0) > 0 && (
                      <Box
                        style={{
                          width: 160,
                          flexShrink: 0,
                          paddingLeft: 10,
                          borderLeft:
                            "1px solid light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-4))",
                        }}
                      >
                        <Text size="10px" c="dimmed" fw={600} tt="uppercase">
                          Modifications
                        </Text>
                      </Box>
                    )}
                  </Box>

                  <Box
                    style={{
                      display: "flex",
                      flexDirection: "column-reverse",
                      gap: 2,
                    }}
                  >
                    {stack.layers.map((layer, layerIdx) => {
                      const depositIndex = layerIdx
                      const layerKey = getLayerKey(stack.combination, layerIdx)
                      const isEditing = editingLayerKey === layerKey

                      if (layer.isSubstrate) {
                        return (
                          <Box
                            key={`layer-${layer.id}`}
                            style={{
                              display: "flex",
                              alignItems: "stretch",
                              gap: 4,
                            }}
                          >
                            <Box style={{ width: 96, flexShrink: 0 }} />
                            <Box
                              style={{
                                flex: 1,
                                background: layer.color,
                                height: SUBSTRATE_HEIGHT,
                                borderRadius: 4,
                                display: "flex",
                                alignItems: "center",
                                border: "1px solid rgba(0,0,0,0.1)",
                                padding: "0 8px",
                              }}
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditingLayerKey(layerKey)
                              }}
                            >
                              {isEditing ? (
                                <Box
                                  style={{
                                    width: "100%",
                                    position: "relative",
                                  }}
                                >
                                  <ActionIcon
                                    size="xs"
                                    variant="subtle"
                                    color="gray"
                                    style={{
                                      position: "absolute",
                                      top: 2,
                                      right: 2,
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setEditingLayerKey(null)
                                    }}
                                  >
                                    <IconCheck size={12} />
                                  </ActionIcon>
                                  <input
                                    type="text"
                                    value={layer.name}
                                    onChange={(e) =>
                                      onLayerChange(
                                        stackIdx,
                                        layerIdx,
                                        "name",
                                        e.currentTarget.value,
                                      )
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    style={inLayerFieldInputStyle}
                                  />
                                </Box>
                              ) : (
                                <StackLayerLabel name={layer.name} />
                              )}
                            </Box>
                            <Box style={{ width: 92, flexShrink: 0 }} />
                            {hasMods && (
                              <Box
                                style={{
                                  width: 160,
                                  flexShrink: 0,
                                  paddingLeft: 10,
                                  borderLeft:
                                    "1px solid light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-4))",
                                  alignSelf: "flex-start",
                                }}
                              >
                                {(modsByLayerId.get(null) ?? []).map((mod) => (
                                  <Box key={mod.category} mb={4}>
                                    <Text size="10px" c="dimmed" lh={1.2}>
                                      {mod.label}
                                    </Text>
                                    <Text size="11px" fw={500} lh={1.3}>
                                      {mod.material || "—"}
                                    </Text>
                                  </Box>
                                ))}
                              </Box>
                            )}
                          </Box>
                        )
                      }

                      return (
                        <Box
                          key={`layer-${layer.id}`}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          {(() => {
                            const isPerovskiteLayer = layer.name
                              .toLowerCase()
                              .includes("perovskite")
                            const isAbsorber = isAbsorberLayer(layer)
                            const isOrganic =
                              !layer.isSubstrate &&
                              isMoleculeOrPolymerLayer(layer)
                            const perovskiteValidation = isPerovskiteLayer
                              ? validatePerovskiteLayerComposition(layer)
                              : null
                            const hasPerovskiteErrors =
                              (perovskiteValidation?.errors.length ?? 0) > 0
                            const layerHeight = isPerovskiteLayer
                              ? isEditing
                                ? PEROVSKITE_EDIT_LAYER_HEIGHT
                                : PEROVSKITE_LAYER_HEIGHT +
                                  (hasPerovskiteErrors ? 16 : 0)
                              : isAbsorber
                                ? 74
                                : isOrganic
                                  ? 96
                                  : LAYER_HEIGHT

                            return (
                              <>
                                {/* Left: index + type dropdown */}
                                <Box
                                  style={{
                                    width: 96,
                                    flexShrink: 0,
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 4,
                                  }}
                                >
                                  <Box
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 4,
                                    }}
                                  >
                                    <Text
                                      size="10px"
                                      c="dimmed"
                                      fw={700}
                                      style={{
                                        width: 14,
                                        flexShrink: 0,
                                        textAlign: "right",
                                      }}
                                    >
                                      {depositIndex}
                                    </Text>
                                    <select
                                      value={layer.layerType}
                                      onChange={(e) =>
                                        onLayerChange(
                                          stackIdx,
                                          layerIdx,
                                          "layerType",
                                          e.currentTarget.value,
                                        )
                                      }
                                      style={{ ...sideInputStyle, flex: 1 }}
                                    >
                                      {LAYER_TYPE_OPTIONS.map((opt) => (
                                        <option key={opt} value={opt}>
                                          {opt}
                                        </option>
                                      ))}
                                    </select>
                                  </Box>
                                  {/* Bandgap is required for every absorber. */}
                                  {isAbsorber && (
                                    <Box
                                      className={
                                        pulseLayerField(layerIdx, "bandgap")
                                          ? "stk-pulse"
                                          : undefined
                                      }
                                      style={
                                        pulseLayerField(layerIdx, "bandgap")
                                          ? NEXT_FIELD_RING
                                          : undefined
                                      }
                                    >
                                      <Text
                                        size="9px"
                                        c={
                                          layer.bandgapEv.trim()
                                            ? "dimmed"
                                            : "red"
                                        }
                                        ta="left"
                                      >
                                        Eg (eV) *
                                      </Text>
                                      <input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={layer.bandgapEv ?? ""}
                                        onChange={(e) =>
                                          onLayerChange(
                                            stackIdx,
                                            layerIdx,
                                            "bandgapEv",
                                            e.currentTarget.value,
                                          )
                                        }
                                        onClick={(e) => e.stopPropagation()}
                                        placeholder="required"
                                        style={{
                                          ...sideInputStyle,
                                          textAlign: "right",
                                          border: layer.bandgapEv.trim()
                                            ? sideInputStyle.border
                                            : "1px solid #ffa8a8",
                                        }}
                                      />
                                    </Box>
                                  )}
                                  {/* HOMO/LUMO — optional, molecule/polymer layers only. */}
                                  {isOrganic && (
                                    <>
                                      <Box>
                                        <Text size="9px" c="dimmed" ta="left">
                                          HOMO (eV)
                                        </Text>
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={layer.homoEv ?? ""}
                                          onChange={(e) =>
                                            onLayerChange(
                                              stackIdx,
                                              layerIdx,
                                              "homoEv",
                                              e.currentTarget.value,
                                            )
                                          }
                                          onClick={(e) => e.stopPropagation()}
                                          placeholder="—"
                                          style={{
                                            ...sideInputStyle,
                                            textAlign: "right",
                                          }}
                                        />
                                      </Box>
                                      <Box>
                                        <Text size="9px" c="dimmed" ta="left">
                                          LUMO (eV)
                                        </Text>
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={layer.lumoEv ?? ""}
                                          onChange={(e) =>
                                            onLayerChange(
                                              stackIdx,
                                              layerIdx,
                                              "lumoEv",
                                              e.currentTarget.value,
                                            )
                                          }
                                          onClick={(e) => e.stopPropagation()}
                                          placeholder="—"
                                          style={{
                                            ...sideInputStyle,
                                            textAlign: "right",
                                          }}
                                        />
                                      </Box>
                                    </>
                                  )}
                                </Box>

                                {/* Center: colored bar with editable name */}
                                <Box
                                  style={{
                                    flex: 1,
                                    background: layer.color,
                                    height: layerHeight,
                                    borderRadius: 4,
                                    display: "flex",
                                    alignItems: "center",
                                    border:
                                      isPerovskiteLayer && !isEditing
                                        ? "2px dashed rgba(255,255,255,0.55)"
                                        : "1px solid rgba(0,0,0,0.1)",
                                    padding: "0 8px",
                                    cursor: "pointer",
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setEditingLayerKey(layerKey)
                                  }}
                                >
                                  {isPerovskiteLayer && isEditing ? (
                                    <Box
                                      style={{
                                        width: "100%",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 4,
                                      }}
                                    >
                                      <Box
                                        style={{
                                          display: "flex",
                                          justifyContent: "flex-end",
                                        }}
                                      >
                                        <ActionIcon
                                          size="xs"
                                          variant="subtle"
                                          color="gray"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setEditingLayerKey(null)
                                          }}
                                        >
                                          <IconCheck size={12} />
                                        </ActionIcon>
                                      </Box>
                                      <Text
                                        size="10px"
                                        c="white"
                                        fw={700}
                                        ta="center"
                                        style={{ opacity: 0.9, marginTop: -4 }}
                                      >
                                        Perovskite ABX3
                                      </Text>
                                      <Box style={{ display: "flex", gap: 4 }}>
                                        <PerovskiteIonInput
                                          siteLabel="A"
                                          value={layer.perovskiteA}
                                          suggestions={
                                            PEROVSKITE_A_FORMULA_SUGGESTIONS
                                          }
                                          hasError={
                                            (perovskiteValidation?.aErrors
                                              .length ?? 0) > 0
                                          }
                                          onChange={(val) =>
                                            onLayerChange(
                                              stackIdx,
                                              layerIdx,
                                              "perovskiteA",
                                              val,
                                            )
                                          }
                                        />
                                        <PerovskiteIonInput
                                          siteLabel="B"
                                          value={layer.perovskiteB}
                                          suggestions={
                                            PEROVSKITE_B_FORMULA_SUGGESTIONS
                                          }
                                          hasError={
                                            (perovskiteValidation?.bErrors
                                              .length ?? 0) > 0
                                          }
                                          onChange={(val) =>
                                            onLayerChange(
                                              stackIdx,
                                              layerIdx,
                                              "perovskiteB",
                                              val,
                                            )
                                          }
                                        />
                                        <PerovskiteIonInput
                                          siteLabel="X"
                                          value={layer.perovskiteX}
                                          suggestions={
                                            PEROVSKITE_X_FORMULA_SUGGESTIONS
                                          }
                                          hasError={
                                            (perovskiteValidation?.xErrors
                                              .length ?? 0) > 0
                                          }
                                          onChange={(val) =>
                                            onLayerChange(
                                              stackIdx,
                                              layerIdx,
                                              "perovskiteX",
                                              val,
                                            )
                                          }
                                        />
                                      </Box>
                                      {hasPerovskiteErrors && (
                                        <Text
                                          size="9px"
                                          c="#ffd8d8"
                                          ta="left"
                                          style={{ lineHeight: 1.2 }}
                                        >
                                          {perovskiteValidation?.errors
                                            .slice(0, 2)
                                            .join(" ")}
                                        </Text>
                                      )}
                                    </Box>
                                  ) : isPerovskiteLayer ? (
                                    <Box
                                      style={{
                                        width: "100%",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 4,
                                      }}
                                    >
                                      <Text
                                        size="sm"
                                        c="white"
                                        fw={700}
                                        ta="center"
                                        style={{
                                          textShadow:
                                            "0 1px 2px rgba(0,0,0,0.3)",
                                        }}
                                      >
                                        Perovskite ABX₃
                                      </Text>
                                      <Box
                                        style={{
                                          display: "flex",
                                          justifyContent: "center",
                                          gap: 4,
                                        }}
                                      >
                                        {(
                                          [
                                            {
                                              label: "A",
                                              field: "pvkA",
                                              value: layer.perovskiteA,
                                              hasError:
                                                (perovskiteValidation?.aErrors
                                                  .length ?? 0) > 0,
                                            },
                                            {
                                              label: "B",
                                              field: "pvkB",
                                              value: layer.perovskiteB,
                                              hasError:
                                                (perovskiteValidation?.bErrors
                                                  .length ?? 0) > 0,
                                            },
                                            {
                                              label: "X",
                                              field: "pvkX",
                                              value: layer.perovskiteX,
                                              hasError:
                                                (perovskiteValidation?.xErrors
                                                  .length ?? 0) > 0,
                                            },
                                          ] as {
                                            label: string
                                            field: "pvkA" | "pvkB" | "pvkX"
                                            value: string
                                            hasError: boolean
                                          }[]
                                        ).map(
                                          ({
                                            label,
                                            field,
                                            value,
                                            hasError,
                                          }) => {
                                            // The field the guided flow is
                                            // pointing at gets a near-opaque
                                            // white highlight (with dark text)
                                            // so the blinking box is obvious.
                                            const isNext =
                                              pulseLayerField(
                                                layerIdx,
                                                field,
                                              ) && !hasError
                                            return (
                                              <Box
                                                key={label}
                                                className={
                                                  isNext
                                                    ? "stk-pulse"
                                                    : undefined
                                                }
                                                style={{
                                                  display: "flex",
                                                  flexDirection: "column",
                                                  alignItems: "center",
                                                  background: hasError
                                                    ? "rgba(255,100,100,0.3)"
                                                    : isNext
                                                      ? "rgba(255,255,255,0.95)"
                                                      : value
                                                        ? "rgba(255,255,255,0.35)"
                                                        : "rgba(0,0,0,0.28)",
                                                  border: hasError
                                                    ? "1px dashed #ff8787"
                                                    : isNext
                                                      ? "1px solid #ffffff"
                                                      : value
                                                        ? "1px solid rgba(255,255,255,0.6)"
                                                        : "1px dashed rgba(255,255,255,0.5)",
                                                  boxShadow: isNext
                                                    ? "0 0 0 2px rgba(255,255,255,0.55)"
                                                    : undefined,
                                                  borderRadius: 4,
                                                  padding: "1px 5px",
                                                  minWidth: 32,
                                                }}
                                              >
                                                <Text
                                                  size="9px"
                                                  c={
                                                    isNext
                                                      ? "rgba(0,0,0,0.6)"
                                                      : "rgba(255,255,255,0.85)"
                                                  }
                                                  fw={700}
                                                  style={{ lineHeight: 1.1 }}
                                                >
                                                  {label}
                                                </Text>
                                                <Text
                                                  size="xs"
                                                  c={
                                                    hasError
                                                      ? "#ffd8d8"
                                                      : isNext
                                                        ? "#1a1a1a"
                                                        : value
                                                          ? "white"
                                                          : "rgba(255,255,255,0.7)"
                                                  }
                                                  fw={600}
                                                  style={{
                                                    lineHeight: 1.2,
                                                    fontStyle: value
                                                      ? "normal"
                                                      : "italic",
                                                  }}
                                                >
                                                  {value || "…"}
                                                </Text>
                                              </Box>
                                            )
                                          },
                                        )}
                                      </Box>
                                      {hasPerovskiteErrors && (
                                        <Text
                                          size="9px"
                                          c="#ffd8d8"
                                          ta="center"
                                          style={{ lineHeight: 1.2 }}
                                        >
                                          {perovskiteValidation?.errors[0]}
                                        </Text>
                                      )}
                                    </Box>
                                  ) : isEditing ? (
                                    <Box style={{ width: "100%" }}>
                                      <Box
                                        style={{
                                          display: "flex",
                                          justifyContent: "flex-end",
                                        }}
                                      >
                                        <ActionIcon
                                          size="xs"
                                          variant="subtle"
                                          color="gray"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setEditingLayerKey(null)
                                          }}
                                        >
                                          <IconCheck size={12} />
                                        </ActionIcon>
                                      </Box>
                                      <input
                                        type="text"
                                        value={layer.name}
                                        onChange={(e) =>
                                          onLayerChange(
                                            stackIdx,
                                            layerIdx,
                                            "name",
                                            e.currentTarget.value,
                                          )
                                        }
                                        onClick={(e) => e.stopPropagation()}
                                        style={inLayerFieldInputStyle}
                                      />
                                    </Box>
                                  ) : (
                                    <StackLayerLabel name={layer.name} />
                                  )}
                                </Box>

                                {/* Right: thickness (nm) — value or explicit Unknown */}
                                <Box
                                  style={{
                                    width: 92,
                                    flexShrink: 0,
                                    ...(pulseLayerField(layerIdx, "thickness")
                                      ? NEXT_FIELD_RING
                                      : {}),
                                  }}
                                  className={
                                    pulseLayerField(layerIdx, "thickness")
                                      ? "stk-pulse"
                                      : undefined
                                  }
                                >
                                  {layer.thicknessNm === THICKNESS_UNKNOWN ? (
                                    <Box
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        gap: 2,
                                        border:
                                          "1px solid light-dark(#dee2e6, var(--mantine-color-dark-4))",
                                        borderRadius: 4,
                                        padding: "1px 2px 1px 6px",
                                        background:
                                          "light-dark(#f8f9fa, var(--mantine-color-dark-6))",
                                      }}
                                    >
                                      <Text size="10px" c="dimmed" fs="italic">
                                        Unknown
                                      </Text>
                                      <ActionIcon
                                        size="xs"
                                        variant="subtle"
                                        color="gray"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          onLayerChange(
                                            stackIdx,
                                            layerIdx,
                                            "thicknessNm",
                                            "",
                                          )
                                        }}
                                      >
                                        <IconX size={10} />
                                      </ActionIcon>
                                    </Box>
                                  ) : layer.thicknessNm ||
                                    expandedFields[layerKey]?.thickness ? (
                                    <input
                                      type="number"
                                      min={0}
                                      value={layer.thicknessNm}
                                      onChange={(e) =>
                                        onLayerChange(
                                          stackIdx,
                                          layerIdx,
                                          "thicknessNm",
                                          e.currentTarget.value,
                                        )
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      placeholder="—"
                                      style={{
                                        ...sideInputStyle,
                                        textAlign: "right",
                                      }}
                                    />
                                  ) : (
                                    <Box
                                      style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 2,
                                      }}
                                    >
                                      <button
                                        type="button"
                                        style={addParamButtonStyle}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          toggleExpandedField(
                                            layerKey,
                                            "thickness",
                                          )
                                        }}
                                      >
                                        + nm
                                      </button>
                                      <button
                                        type="button"
                                        style={addParamButtonStyle}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          onLayerChange(
                                            stackIdx,
                                            layerIdx,
                                            "thicknessNm",
                                            THICKNESS_UNKNOWN,
                                          )
                                        }}
                                      >
                                        Unknown
                                      </button>
                                    </Box>
                                  )}
                                </Box>
                                {hasMods && (
                                  <Box
                                    style={{
                                      width: 160,
                                      flexShrink: 0,
                                      paddingLeft: 10,
                                      borderLeft:
                                        "1px solid light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-4))",
                                      alignSelf: "flex-start",
                                    }}
                                  >
                                    {(modsByLayerId.get(layer.id) ?? []).map(
                                      (mod) => (
                                        <Box key={mod.category} mb={4}>
                                          <Text size="10px" c="dimmed" lh={1.2}>
                                            {mod.label}
                                          </Text>
                                          <Text size="11px" fw={500} lh={1.3}>
                                            {mod.material || "—"}
                                          </Text>
                                        </Box>
                                      ),
                                    )}
                                  </Box>
                                )}
                              </>
                            )
                          })()}
                        </Box>
                      )
                    })}
                  </Box>
                  {/* Param count badge aligned under nm column */}
                  {(() => {
                    let paramCount = stack.layers
                      .filter((l) => !l.isSubstrate)
                      .reduce((acc, l) => {
                        let count = acc
                        if (l.thicknessNm) count++
                        if (l.bandgapEv) count++
                        if (l.perovskiteA) count++
                        if (l.perovskiteB) count++
                        if (l.perovskiteX) count++
                        return count
                      }, 0)
                    if (stack.architecture && stack.architecture !== "Unknown")
                      paramCount++
                    if (stack.buildDevice !== "No") {
                      if (stack.pixelAreaCm2) paramCount++
                      if (stack.numberOfPixels) paramCount++
                    }
                    return paramCount > 0 ? (
                      <Box
                        mt={4}
                        style={{
                          display: "flex",
                          paddingRight: 20,
                          gap: 4,
                        }}
                      >
                        <Box style={{ width: 96, flexShrink: 0 }} />
                        <Box style={{ flex: 1 }} />
                        <Box
                          style={{
                            width: 92,
                            flexShrink: 0,
                            display: "flex",
                            justifyContent: "flex-end",
                          }}
                        >
                          <Badge size="xs" variant="light" color="teal">
                            + {paramCount} param
                            {paramCount !== 1 ? "s" : ""}
                          </Badge>
                        </Box>
                      </Box>
                    ) : null
                  })()}
                </>
              ) : (
                <Text size="xs" c="dimmed" ta="center" py="lg">
                  {stack.buildDevice === undefined
                    ? "Choose whether to build a device to define this stack."
                    : "Select an architecture to reveal the layer stack."}
                </Text>
              )}
            </Paper>
          )
        })}
      </Group>

      {/* Deleted stack thumbnails */}
      {deletedStacks.length > 0 && (
        <Box
          mt="lg"
          pt="sm"
          style={{
            borderTop:
              "1px dashed light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
          }}
        >
          <Text size="xs" c="dimmed" mb="xs">
            Deleted combinations — click to restore
          </Text>
          <Group gap="sm" wrap="wrap" align="flex-end">
            {deletedStacks.map((stack) => (
              <Tooltip
                key={`deleted-${stack.combination}`}
                label={`Restore combination ${stack.combination + 1}`}
                withArrow
              >
                <Box
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 4,
                    cursor: "pointer",
                    opacity: 0.7,
                  }}
                  onClick={() => onRecover(stack.combination)}
                >
                  {/* Mini stack visualization */}
                  <Box
                    style={{
                      width: 60,
                      display: "flex",
                      flexDirection: "column-reverse",
                      gap: 1,
                    }}
                  >
                    {stack.layers.map((layer) => (
                      <Box
                        key={layer.id}
                        style={{
                          height: layer.isSubstrate ? 10 : 6,
                          background: layer.color,
                          borderRadius: 2,
                          border: "1px solid rgba(0,0,0,0.08)",
                        }}
                      />
                    ))}
                  </Box>
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="blue"
                    tabIndex={-1}
                  >
                    <IconArrowBackUp size={12} />
                  </ActionIcon>
                  <Text size="10px" c="dimmed">
                    #{stack.combination + 1}
                  </Text>
                </Box>
              </Tooltip>
            ))}
          </Group>
        </Box>
      )}
    </Box>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────────────────────────────

export function ProcessesPage() {
  const navigate = useNavigate()
  // Below md (992px) the process list sidebar collapses into a compact selector
  // so the scientific editor keeps most of the viewport. Above md the user can
  // still collapse it manually.
  const isDesktopSidebar = useMediaQuery("(min-width: 62em)")
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const showSidebar = isDesktopSidebar && !sidebarCollapsed

  const {
    experiments,
    processes,
    setProcesses,
    planes,
    updateElement,
    setEntityPlaneId,
    removeCollectionRefs,
    trashEntity,
    flushSave,
    pendingCollectionLink,
    setPendingCollectionLink,
    activeCollectionId,
    activePlaneId,
    setActivePlaneId,
    setActiveCollectionId,
    addCollectionElement,
    activeEntity,
    setActiveEntity,
    lastSelectedByKind,
    updateLastSelected,
  } = useAppContext()
  const materials = EMPTY_MATERIALS
  const solutions = EMPTY_SOLUTIONS
  const {
    isEntityVisible,
    getEntityColor,
    getEntityPlane,
    getEntityCollection,
  } = useEntityCollection()

  const [searchQuery, setSearchQuery] = useState("")
  const [draggedStep, setDraggedStep] = useState<{
    stepId: string
    fromStagePos: number
  } | null>(null)
  const [noteEditorStepId, setNoteEditorStepId] = useState<string | null>(null)
  const [dropStagePos, setDropStagePos] = useState<number | null>(null)
  const [dropInsertIndex, setDropInsertIndex] = useState<number | null>(null)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [substrateSelectingIdx, setSubstrateSelectingIdx] = useState<
    number | null
  >(null)
  const [expandedInlineSubId, setExpandedInlineSubId] = useState<string | null>(
    null,
  )
  const inlineSubListRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!expandedInlineSubId) return
    const handler = (e: MouseEvent) => {
      if (
        inlineSubListRef.current &&
        !inlineSubListRef.current.contains(e.target as Node)
      ) {
        setExpandedInlineSubId(null)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [expandedInlineSubId])
  const processNameInputRef = useRef<HTMLInputElement | null>(null)
  const [pendingSelectProcessNameId, setPendingSelectProcessNameId] = useState<
    string | null
  >(null)
  const processedPendingRequestIdsRef = useRef<Set<string>>(new Set())
  const stackInvalidationByProcessRef = useRef<Map<string, string>>(new Map())
  const pendingAutoTabRef = useRef<{
    processId: string
    tab: "chemistry" | "deposition" | "device"
  } | null>(null)
  const [activeProcessTab, setActiveProcessTab] = useState<
    "chemistry" | "deposition" | "device"
  >("chemistry")
  const selectProcess = useCallback(
    (id: string | null) => {
      setActiveEntity(id ? { kind: "process", id } : null)
      if (id) updateLastSelected("process", id)
    },
    [setActiveEntity, updateLastSelected],
  )

  // Restore last selected process on mount if no active entity
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount
  useEffect(() => {
    if (activeEntity?.kind === "process") return
    const lastId = lastSelectedByKind.process
    if (lastId && processes.some((p) => p.id === lastId)) {
      selectProcess(lastId)
    }
  }, [])

  // Auto-create process + link to collection when navigated from action bubble
  useEffect(() => {
    if (pendingCollectionLink?.kind !== "process") {
      return
    }
    if (
      processedPendingRequestIdsRef.current.has(pendingCollectionLink.requestId)
    ) {
      return
    }
    processedPendingRequestIdsRef.current.add(pendingCollectionLink.requestId)

    const { collectionId, planeId } = pendingCollectionLink
    setPendingCollectionLink(null)

    const proc = newProcess()
    setProcesses((prev) => [...prev, proc])

    // Link back to collection
    const plane = planes.find((p) => p.id === planeId)
    if (plane) {
      const col = plane.elements.find((e) => e.id === collectionId)
      if (col && col.type === "collection") {
        const updated = {
          ...col,
          refs: [...col.refs, { kind: "process" as const, id: proc.id }],
        }
        updateElement(planeId, updated)
        setEntityPlaneId("process", [proc.id], planeId)
      }
    }

    // Select the new process and land on the Chemistry tab.
    // Store in ref so the tab is applied once selectedProcess is confirmed non-null.
    pendingAutoTabRef.current = { processId: proc.id, tab: "chemistry" }
    selectProcess(proc.id)
    setPendingSelectProcessNameId(proc.id)
  }, [
    pendingCollectionLink,
    setPendingCollectionLink,
    setProcesses,
    planes,
    updateElement,
    setEntityPlaneId,
    selectProcess,
  ])

  // Filtered list of visible processes
  const visibleProcesses = useMemo(
    () =>
      processes.filter(
        (p) =>
          isEntityVisible("process", p.id) &&
          (p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.description?.toLowerCase().includes(searchQuery.toLowerCase())),
      ),
    [processes, isEntityVisible, searchQuery],
  )

  const selectedProcess = useMemo(
    () =>
      activeEntity?.kind === "process"
        ? (processes.find((p) => p.id === activeEntity.id) ?? null)
        : null,
    [activeEntity, processes],
  )

  // Tracks the process the user was active in immediately before the current
  // one (as opposed to `lastSelectedByKind.process`, which is overwritten to
  // the current process as soon as it's selected). Used to default the step
  // import picker to "the other process the user was just looking at."
  const prevSelectedProcessIdRef = useRef<string | undefined>(undefined)
  const [lastActiveOtherProcessId, setLastActiveOtherProcessId] = useState<
    string | undefined
  >(undefined)
  useEffect(() => {
    const currentId = selectedProcess?.id
    if (
      currentId &&
      prevSelectedProcessIdRef.current &&
      prevSelectedProcessIdRef.current !== currentId
    ) {
      setLastActiveOtherProcessId(prevSelectedProcessIdRef.current)
    }
    if (currentId) {
      prevSelectedProcessIdRef.current = currentId
    }
  }, [selectedProcess?.id])

  const stackInvalidationKey = useMemo(
    // `materials`/`solutions` are stable module constants here; the reactive
    // source is `selectedProcess` (its steps and solution recipes).
    () => getStackInvalidationKey(selectedProcess, materials, solutions),
    [selectedProcess],
  )

  const generatedStacks = useMemo<GeneratedStack[]>(
    () => (selectedProcess?.generatedStacks ?? []) as GeneratedStack[],
    [selectedProcess],
  )

  const deletedCombinations = useMemo(
    () => new Set<number>(selectedProcess?.deletedStackCombinations ?? []),
    [selectedProcess],
  )

  // Why each stack differs from the others. Compared against the first stack the
  // user can still see, so deleting combination 0 doesn't leave the rest
  // measured against something that isn't on screen.
  const stackDivergenceMap = useMemo<Map<number, StackDivergence>>(() => {
    if (!selectedProcess) return new Map()
    const substrateMap = new Map(materials.map((m) => [m.id, m]))
    const baseline = generatedStacks.find(
      (s) => !deletedCombinations.has(s.combination),
    )?.combination
    return stackDivergences(
      selectedProcess,
      stackSubstrates(selectedProcess, (id) => substrateMap.get(id)?.name),
      {
        categoryLabel: (step) =>
          STEP_CATEGORIES.find((c) => c.value === step.stepCategory)?.label ??
          step.stepCategory,
        materialLabel: (step) =>
          getLayerName(
            step,
            materials,
            solutions,
            selectedProcess.solutionRecipes ?? [],
          ),
      },
      baseline,
    )
  }, [selectedProcess, generatedStacks, deletedCombinations])

  // Apply any pending auto-tab once selectedProcess is confirmed visible
  useEffect(() => {
    if (!selectedProcess || !pendingAutoTabRef.current) return
    if (pendingAutoTabRef.current.processId !== selectedProcess.id) return
    setActiveProcessTab(pendingAutoTabRef.current.tab)
    pendingAutoTabRef.current = null
  }, [selectedProcess])

  // Regenerate (preserving user edits) only when the stack-defining STEP
  // structure changes. Parameter-value edits don't change the key, so they
  // never trigger a regeneration.
  useEffect(() => {
    if (!selectedProcess) return

    const previousKey = stackInvalidationByProcessRef.current.get(
      selectedProcess.id,
    )
    // First observation for this process in this session: record key, do not clear.
    if (previousKey === undefined) {
      stackInvalidationByProcessRef.current.set(
        selectedProcess.id,
        stackInvalidationKey,
      )
      return
    }
    if (previousKey === stackInvalidationKey) {
      return
    }

    stackInvalidationByProcessRef.current.set(
      selectedProcess.id,
      stackInvalidationKey,
    )

    // A stack-defining STEP changed (a step was added / removed / reordered, or
    // a step's source material/solution/recipe was swapped). Parameter-value
    // edits do not change the invalidation key, so they never reach here.
    //
    // Instead of discarding the user's work, regenerate the stacks and carry
    // over every edit that still applies (matched by layer id / combination).
    const oldStacks = (selectedProcess.generatedStacks ??
      []) as GeneratedStack[]
    if (oldStacks.length === 0) {
      // Nothing generated yet — just drop any stale deletion bookkeeping and
      // wait for the user's explicit "Generate Stacks".
      if ((selectedProcess.deletedStackCombinations?.length ?? 0) > 0) {
        setProcesses((prev) =>
          prev.map((p) =>
            p.id === selectedProcess.id
              ? { ...p, deletedStackCombinations: [] }
              : p,
          ),
        )
      }
      return
    }

    const substrateMap = new Map(materials.map((m) => [m.id, m]))
    const regenerated = generateStackCombinations(
      selectedProcess,
      materials,
      solutions,
      substrateMap,
    )
    const preserved = mergePreservedStackEdits(
      regenerated,
      oldStacks,
      buildAutoNameCandidates(selectedProcess, materials, solutions),
    )

    // Per-combination deletions are positional; they only stay valid when the
    // number of combinations is unchanged (e.g. a pure source swap). If steps
    // were added/removed the indices shift, so reset the deletions.
    const sameShape = regenerated.length === oldStacks.length

    const updated: Process = {
      ...selectedProcess,
      generatedStacks: preserved as ProcessGeneratedStack[],
      deletedStackCombinations: sameShape
        ? (selectedProcess.deletedStackCombinations ?? [])
        : [],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }, [selectedProcess, setProcesses, stackInvalidationKey])

  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const [changeTypeMenuOpenForStepId, setChangeTypeMenuOpenForStepId] =
    useState<string | null>(null)
  // Step whose material is being chosen in the post-add modal dialog
  const [materialModalStepId, setMaterialModalStepId] = useState<string | null>(
    null,
  )

  const selectedStep: ProcessStep | null = useMemo(() => {
    if (!selectedProcess || !selectedStepId) return null
    for (const stage of selectedProcess.stages) {
      for (const alt of stage.alternatives) {
        if (alt.id === selectedStepId) return alt
      }
    }
    return null
  }, [selectedProcess, selectedStepId])

  // Live step object backing the post-add "select material" modal dialog
  const materialModalStep: ProcessStep | null = useMemo(() => {
    if (!selectedProcess || !materialModalStepId) return null
    for (const stage of selectedProcess.stages) {
      for (const alt of stage.alternatives) {
        if (alt.id === materialModalStepId) return alt
      }
    }
    return null
  }, [selectedProcess, materialModalStepId])

  useEffect(() => {
    if (!selectedProcess || pendingSelectProcessNameId !== selectedProcess.id)
      return
    // Clear the pending flag INSIDE the rAF callback, not synchronously here:
    // a synchronous state reset re-runs this effect and fires its cleanup
    // (cancelAnimationFrame) before the frame paints, cancelling the select.
    const raf = window.requestAnimationFrame(() => {
      const input = processNameInputRef.current
      if (input) {
        input.focus()
        input.select()
      }
      setPendingSelectProcessNameId(null)
    })
    return () => window.cancelAnimationFrame(raf)
  }, [pendingSelectProcessNameId, selectedProcess])

  const selectedStepStagePos = useMemo(() => {
    if (!selectedProcess || !selectedStepId) return null
    const stagePos = selectedProcess.stages.findIndex((stage) =>
      stage.alternatives.some((alt) => alt.id === selectedStepId),
    )
    return stagePos >= 0 ? stagePos : null
  }, [selectedProcess, selectedStepId])

  const doCreateProcess = ({
    planeId,
    collection,
  }: CollectionConfirmParams) => {
    const newProc = newProcess()
    setProcesses((prev) => [...prev, newProc])
    selectProcess(newProc.id)
    setSelectedStepId(null)
    setPendingSelectProcessNameId(newProc.id)
    updateElement(planeId, {
      ...collection,
      refs: [...collection.refs, { kind: "process" as const, id: newProc.id }],
    })
    setEntityPlaneId("process", [newProc.id], planeId)
  }

  const handleCreateProcess = () => {
    if (activeCollectionId && activePlaneId) {
      const plane = planes.find((p) => p.id === activePlaneId)
      const col = plane?.elements.find((e) => e.id === activeCollectionId)
      if (col && col.type === "collection") {
        doCreateProcess({
          planeId: activePlaneId,
          collectionId: activeCollectionId,
          collection: col as CanvasCollectionElement,
        })
        return
      }
    }
    const resolved = autoResolveCollection(
      planes,
      activePlaneId,
      addCollectionElement,
      setActivePlaneId,
      setActiveCollectionId,
    )
    if (resolved)
      doCreateProcess({ ...resolved, collectionId: resolved.collection.id })
  }

  const handleSpawnExperiment = (process: Process) => {
    const owner = getEntityCollection("process", process.id)
    setPendingCollectionLink({
      collectionId: owner?.collection.id ?? activeCollectionId ?? "",
      planeId: owner?.plane.id ?? activePlaneId ?? "",
      kind: "experiment",
      selectedProcessId: process.id,
      requestId: crypto.randomUUID(),
    })
    void navigate({ to: "/experiments" })
  }

  const handleGenerateStacks = () => {
    if (!selectedProcess) return
    const substrateMap = new Map(materials.map((m) => [m.id, m]))
    const newStacks = generateStackCombinations(
      selectedProcess,
      materials,
      solutions,
      substrateMap,
    )

    // Preserve user edits (by layer id and combination) across regeneration.
    const preservedStacks = mergePreservedStackEdits(
      newStacks,
      generatedStacks,
      buildAutoNameCandidates(selectedProcess, materials, solutions),
    )

    const updated: Process = {
      ...selectedProcess,
      generatedStacks: preservedStacks as ProcessGeneratedStack[],
      // intentionally NOT cleared — persists across regenerations
      deletedStackCombinations: selectedProcess.deletedStackCombinations ?? [],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    setActiveProcessTab("device")
  }

  const handleDeleteStack = (combination: number) => {
    if (!selectedProcess) return
    const next = new Set<number>(selectedProcess.deletedStackCombinations ?? [])
    next.add(combination)
    const updated: Process = {
      ...selectedProcess,
      deletedStackCombinations: [...next],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleRecoverStack = (combination: number) => {
    if (!selectedProcess) return
    const next = new Set<number>(selectedProcess.deletedStackCombinations ?? [])
    next.delete(combination)
    const updated: Process = {
      ...selectedProcess,
      deletedStackCombinations: [...next],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateStackLayer = (
    stackIdx: number,
    layerIdx: number,
    field: keyof StackLayer,
    value: string,
  ) => {
    if (!selectedProcess) return
    const stack = generatedStacks[stackIdx]
    if (!stack) return
    const layer = stack.layers[layerIdx]
    if (!layer) return
    // Sync selected fields across ALL stacks that share the same layer (same process step)
    const syncAcrossStacks =
      field === "thicknessNm" ||
      field === "bandgapEv" ||
      field === "perovskiteA" ||
      field === "perovskiteB" ||
      field === "perovskiteX" ||
      field === "homoEv" ||
      field === "lumoEv"
    const updatedStacks = generatedStacks.map((s, si) => ({
      ...s,
      layers: s.layers.map((l, li) => {
        if (si === stackIdx && li === layerIdx) return { ...l, [field]: value }
        if (syncAcrossStacks && !l.isSubstrate && l.id === layer.id)
          return { ...l, [field]: value }
        return l
      }),
    }))
    const updated: Process = {
      ...selectedProcess,
      generatedStacks: updatedStacks as ProcessGeneratedStack[],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateStackField = (
    stackIdx: number,
    field: "architecture" | "buildDevice" | "pixelAreaCm2" | "numberOfPixels",
    value: string,
  ) => {
    if (!selectedProcess) return
    const updatedStacks = generatedStacks.map((s, si) =>
      si === stackIdx ? { ...s, [field]: value } : s,
    )
    const updated: Process = {
      ...selectedProcess,
      generatedStacks: updatedStacks as ProcessGeneratedStack[],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleExportProcessPdf = async () => {
    if (!selectedProcess) return
    try {
      setIsExportingPdf(true)
      await exportProcessProtocolAsPdf({
        process: selectedProcess,
        materials: materials.map((m) => ({ id: m.id, name: m.name })),
        solutions: solutions.map((s) => ({ id: s.id, name: s.name })),
      })
    } catch (error) {
      console.error("Failed to export process PDF", error)
      window.alert("Failed to export process PDF. Please try again.")
    } finally {
      setIsExportingPdf(false)
    }
  }

  const handleDeleteProcess = (id: string) => {
    const proc = processes.find((p) => p.id === id)
    const dependents = getDependentLocations("process", id, {
      experiments,
      processes,
      planes,
    })

    if (dependents.length > 0) {
      modals.open({
        title: "Cannot delete process",
        children: (
          <DependencyBlockModal
            itemName={proc?.name ?? id}
            dependents={dependents}
          />
        ),
      })
      return
    }

    void (async () => {
      // Flush first so the backend has the process's current placement, then
      // soft-delete it (+ its experiments/results) into the Trash.
      try {
        await flushSave()
        await trashEntity("process", id)
      } catch (err) {
        console.error("[Processes] trash failed:", err)
      }
      setProcesses((prev) => prev.filter((p) => p.id !== id))
      removeCollectionRefs("process", [id])
      if (selectedProcess?.id === id) {
        selectProcess(null)
        setSelectedStepId(null)
      }
    })()
  }

  const handleCopyProcess = (process: Process) => {
    const copy: Process = {
      ...process,
      id: crypto.randomUUID(),
      name: `${process.name} (copy)`,
      stages: process.stages.map((stage) => ({
        ...stage,
        alternatives: stage.alternatives.map((step) => ({
          ...step,
          id: crypto.randomUUID(),
        })),
      })),
    }
    setProcesses((prev) => [...prev, copy])
    const owner = getEntityCollection("process", process.id)
    if (owner) {
      updateElement(owner.plane.id, {
        ...owner.collection,
        refs: [
          ...owner.collection.refs,
          { kind: "process" as const, id: copy.id },
        ],
      })
    }
    selectProcess(copy.id)
    setSelectedStepId(null)
    setPendingSelectProcessNameId(copy.id)
  }

  const commitProcessUpdate = useCallback(
    (updated: Process, nextSelectedStepId: string | null) => {
      setProcesses((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      )
      selectProcess(updated.id)
      setSelectedStepId(nextSelectedStepId)
    },
    [selectProcess, setProcesses],
  )

  const addCopiedProcessToCollection = useCallback(
    (sourceProcessId: string, copy: Process) => {
      const owner = getEntityCollection("process", sourceProcessId)
      if (owner) {
        updateElement(owner.plane.id, {
          ...owner.collection,
          refs: [
            ...owner.collection.refs,
            { kind: "process" as const, id: copy.id },
          ],
        })
      }
    },
    [getEntityCollection, updateElement],
  )

  const runGuardedStepStructureEdit = useCallback(
    (
      buildUpdatedProcess: (process: Process) => {
        updated: Process
        nextSelectedStepId: string | null
      } | null,
    ) => {
      if (!selectedProcess) {
        return
      }

      const dependentExperiments = experiments.filter(
        (experiment) => experiment.processId === selectedProcess.id,
      )

      const applyToCurrentProcess = () => {
        const result = buildUpdatedProcess(selectedProcess)
        if (!result) {
          return
        }
        commitProcessUpdate(result.updated, result.nextSelectedStepId)
      }

      if (dependentExperiments.length === 0) {
        applyToCurrentProcess()
        return
      }

      const modalId = `guard-process-edit-${crypto.randomUUID()}`
      const applyToCopiedProcess = () => {
        const copyBase: Process = {
          ...selectedProcess,
          id: crypto.randomUUID(),
          name: `${selectedProcess.name} (copy)`,
          stages: selectedProcess.stages.map((stage) => ({
            ...stage,
            alternatives: stage.alternatives.map((step) => ({ ...step })),
          })),
        }
        const result = buildUpdatedProcess(copyBase)
        if (!result) {
          return
        }
        setProcesses((prev) => [...prev, result.updated])
        addCopiedProcessToCollection(selectedProcess.id, result.updated)
        selectProcess(result.updated.id)
        setSelectedStepId(result.nextSelectedStepId)
      }

      modals.open({
        modalId,
        title: "Edit process with dependent experiments?",
        children: (
          <Stack gap="md">
            <Text size="sm">
              Are you sure you want to edit this process because the following
              experiments depend on it?
            </Text>
            <Text size="sm" c="dimmed">
              Altering the process could change or delete information in these
              experiments. It is highly recommended to edit a copy of the
              process instead.
            </Text>
            <Stack gap={4}>
              {dependentExperiments.map((experiment) => (
                <Text key={experiment.id} size="sm">
                  {experiment.name || "Unnamed experiment"}
                </Text>
              ))}
            </Stack>
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={() => modals.close(modalId)}>
                Cancel
              </Button>
              <Button
                variant="filled"
                onClick={() => {
                  modals.close(modalId)
                  applyToCopiedProcess()
                }}
              >
                Edit a copy (recommended)
              </Button>
              <Button
                color="red"
                onClick={() => {
                  modals.close(modalId)
                  applyToCurrentProcess()
                }}
              >
                Edit process (not recommended)
              </Button>
            </Group>
          </Stack>
        ),
      })
    },
    [
      addCopiedProcessToCollection,
      commitProcessUpdate,
      experiments,
      selectedProcess,
      selectProcess,
      setProcesses,
    ],
  )

  const handleAddProcessStep = (
    category: ProcessStepCategory,
    method?: string,
  ) => {
    if (!selectedProcess) return
    const nextIndex = selectedProcess.stages.length
    const step: ProcessStep = {
      ...newProcessStep(nextIndex, category),
      color: randomStepColor(),
      ...(method
        ? { depositionMethod: { value: method, mode: "constant" as const } }
        : {}),
    }
    const newStage = { index: nextIndex, alternatives: [step] }
    const updated: Process = {
      ...selectedProcess,
      stages: [...selectedProcess.stages, newStage],
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    setActiveEntity({ kind: "process", id: updated.id })
    setSelectedStepId(step.id)
    if (stepNeedsMaterial(category, method)) {
      setMaterialModalStepId(step.id)
    }
  }

  const handleAddAlternativeStep = (
    stageIndex: number,
    category: ProcessStepCategory,
    method?: string,
  ) => {
    if (!selectedProcess) return
    const step: ProcessStep = {
      ...newProcessStep(stageIndex, category),
      color: randomStepColor(),
      ...(method
        ? { depositionMethod: { value: method, mode: "constant" as const } }
        : {}),
    }
    const updated: Process = {
      ...selectedProcess,
      stages: selectedProcess.stages.map((stage) =>
        stage.index === stageIndex
          ? { ...stage, alternatives: [...stage.alternatives, step] }
          : stage,
      ),
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    selectProcess(updated.id)
    setSelectedStepId(step.id)
    if (stepNeedsMaterial(category, method)) {
      setMaterialModalStepId(step.id)
    }
  }

  const handleImportStep = (
    step: ProcessStep,
    extraRecipe?: ProcessSolutionRecipe,
  ) => {
    if (!selectedProcess) return
    const nextIndex = selectedProcess.stages.length
    const newStage = { index: nextIndex, alternatives: [step] }
    const updated: Process = {
      ...selectedProcess,
      stages: [...selectedProcess.stages, newStage],
      solutionRecipes: extraRecipe
        ? [...(selectedProcess.solutionRecipes ?? []), extraRecipe]
        : selectedProcess.solutionRecipes,
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    setActiveEntity({ kind: "process", id: updated.id })
    setSelectedStepId(step.id)
  }

  const handleImportAlternativeStep = (
    stageIndex: number,
    step: ProcessStep,
    extraRecipe?: ProcessSolutionRecipe,
  ) => {
    if (!selectedProcess) return
    const updated: Process = {
      ...selectedProcess,
      stages: selectedProcess.stages.map((stage) =>
        stage.index === stageIndex
          ? { ...stage, alternatives: [...stage.alternatives, step] }
          : stage,
      ),
      solutionRecipes: extraRecipe
        ? [...(selectedProcess.solutionRecipes ?? []), extraRecipe]
        : selectedProcess.solutionRecipes,
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    selectProcess(updated.id)
    setSelectedStepId(step.id)
  }

  const handleChangeStepCategory = useCallback(
    (stepId: string, newCategory: ProcessStepCategory) => {
      if (!selectedProcess) return
      const step = selectedProcess.stages
        .flatMap((s) => s.alternatives)
        .find((s) => s.id === stepId)
      if (!step) return

      const { deposition: newDep, annealing: newAnn } =
        getParameterSections(newCategory)
      const newValidKeys = new Set<ProcessParameterKey>([...newDep, ...newAnn])
      const allParamKeys = PROCESS_PARAMETER_DEFINITIONS.map((d) => d.key)
      const lostKeys = allParamKeys.filter(
        (k) => step[k] !== undefined && !newValidKeys.has(k),
      )

      const doApply = () => {
        const updatedProcess: Process = {
          ...selectedProcess,
          stages: selectedProcess.stages.map((stage) => ({
            ...stage,
            alternatives: stage.alternatives.map((s) => {
              if (s.id !== stepId) return s
              const next: ProcessStep = { ...s, stepCategory: newCategory }
              for (const k of allParamKeys) {
                if (!newValidKeys.has(k)) {
                  delete next[k]
                }
              }
              return next
            }),
          })),
        }
        setProcesses((prev) =>
          prev.map((p) => (p.id === selectedProcess.id ? updatedProcess : p)),
        )
      }

      if (lostKeys.length > 0) {
        const lostLabels = lostKeys.map(
          (k) => PROCESS_DETAIL_DEFINITIONS.get(k)?.label ?? k,
        )
        const newLabel =
          STEP_CATEGORIES.find((c) => c.value === newCategory)?.label ??
          newCategory
        const modalId = `change-step-type-${stepId}`
        modals.open({
          modalId,
          title: "Parameters will be lost",
          children: (
            <Stack gap="md">
              <Text size="sm">
                Changing to <strong>{newLabel}</strong> will delete the
                following filled-in parameters:
              </Text>
              <Stack gap={4}>
                {lostLabels.map((label) => (
                  <Text key={label} size="sm" c="red">
                    • {label}
                  </Text>
                ))}
              </Stack>
              <Group justify="flex-end" gap="sm">
                <Button variant="default" onClick={() => modals.close(modalId)}>
                  Cancel
                </Button>
                <Button
                  color="red"
                  onClick={() => {
                    modals.close(modalId)
                    doApply()
                  }}
                >
                  Change anyway
                </Button>
              </Group>
            </Stack>
          ),
        })
      } else {
        doApply()
      }
    },
    [selectedProcess, setProcesses],
  )

  const handleUpdateProcessName = (name: string) => {
    if (!selectedProcess) return
    const updated: Process = { ...selectedProcess, name }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateStepParam = (
    stepId: string,
    key: ProcessParameterKey,
    param: ProcessParam | undefined,
  ) => {
    if (!selectedProcess) return
    const updated: Process = {
      ...selectedProcess,
      stages: selectedProcess.stages.map((stage) => ({
        ...stage,
        alternatives: stage.alternatives.map((step) =>
          step.id === stepId
            ? {
                ...step,
                [key]: param ? { ...param, mode: "constant" } : undefined,
                ...(key === "depositionMethod"
                  ? { name: param?.value?.trim() || step.name }
                  : {}),
              }
            : step,
        ),
      })),
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateStepNotes = (stepId: string, notes: string) => {
    if (!selectedProcess) return
    const updated: Process = {
      ...selectedProcess,
      stages: selectedProcess.stages.map((stage) => ({
        ...stage,
        alternatives: stage.alternatives.map((step) =>
          step.id === stepId ? { ...step, notes } : step,
        ),
      })),
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateStepColor = (stepId: string, color: string) => {
    if (!selectedProcess) return
    const updated: Process = {
      ...selectedProcess,
      stages: selectedProcess.stages.map((stage) => ({
        ...stage,
        alternatives: stage.alternatives.map((step) =>
          step.id === stepId ? { ...step, color } : step,
        ),
      })),
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleRemoveStep = (stepId: string) => {
    runGuardedStepStructureEdit((process) => ({
      updated: {
        ...process,
        stages: process.stages
          .map((stage) => ({
            ...stage,
            alternatives: stage.alternatives.filter((s) => s.id !== stepId),
          }))
          .filter((stage) => stage.alternatives.length > 0)
          .map((stage, idx) => ({ ...stage, index: idx })),
      },
      nextSelectedStepId: selectedStepId === stepId ? null : selectedStepId,
    }))
  }

  const moveStepToAlternativeStage = (
    stepId: string,
    fromStagePos: number,
    targetStagePos: number,
  ) => {
    if (!selectedProcess || fromStagePos === targetStagePos) {
      return
    }
    runGuardedStepStructureEdit((process) => {
      const stages = process.stages.map((stage) => ({
        ...stage,
        alternatives: [...stage.alternatives],
      }))

      const source = stages[fromStagePos]
      if (!source) {
        return null
      }

      const movingIdx = source.alternatives.findIndex(
        (step) => step.id === stepId,
      )
      if (movingIdx < 0) {
        return null
      }

      const [movingStep] = source.alternatives.splice(movingIdx, 1)
      const sourceEmptied = source.alternatives.length === 0
      if (sourceEmptied) {
        stages.splice(fromStagePos, 1)
      }

      let adjustedTarget = targetStagePos
      if (sourceEmptied && fromStagePos < targetStagePos) {
        adjustedTarget -= 1
      }
      if (adjustedTarget < 0 || adjustedTarget >= stages.length) {
        return null
      }

      stages[adjustedTarget].alternatives.push(movingStep)

      return {
        updated: {
          ...process,
          stages: stages.map((stage, index) => ({ ...stage, index })),
        },
        nextSelectedStepId: stepId,
      }
    })
  }

  const moveStepToNewStageAt = (
    stepId: string,
    fromStagePos: number,
    insertIndex: number,
  ) => {
    if (!selectedProcess) {
      return
    }

    runGuardedStepStructureEdit((process) => {
      const stages = process.stages.map((stage) => ({
        ...stage,
        alternatives: [...stage.alternatives],
      }))
      const source = stages[fromStagePos]
      if (!source) {
        return null
      }
      const movingIdx = source.alternatives.findIndex(
        (step) => step.id === stepId,
      )
      if (movingIdx < 0) {
        return null
      }
      const [movingStep] = source.alternatives.splice(movingIdx, 1)
      const sourceEmptied = source.alternatives.length === 0
      if (sourceEmptied) {
        stages.splice(fromStagePos, 1)
      }

      let adjustedInsert = insertIndex
      if (sourceEmptied && fromStagePos < insertIndex) {
        adjustedInsert -= 1
      }
      adjustedInsert = Math.max(0, Math.min(stages.length, adjustedInsert))

      stages.splice(adjustedInsert, 0, {
        index: adjustedInsert,
        alternatives: [movingStep],
      })

      return {
        updated: {
          ...process,
          stages: stages.map((stage, index) => ({ ...stage, index })),
        },
        nextSelectedStepId: stepId,
      }
    })
  }

  useEffect(() => {
    if (selectedProcess && !isEntityVisible("process", selectedProcess.id)) {
      selectProcess(null)
      setSelectedStepId(null)
    }
  }, [selectedProcess, isEntityVisible, selectProcess])

  const hasBothSubstrateAndStep = useMemo(() => {
    if (!selectedProcess) return false
    const hasSubstrate =
      (selectedProcess.substrateIds ?? []).length > 0 ||
      (selectedProcess.inlineSubstrates ?? []).length > 0
    const hasDepositionStep = selectedProcess.stages.some((stage) =>
      stage.alternatives.some(
        (step) =>
          step.stepCategory !== "surface_treatment" &&
          step.stepCategory !== "substrate_preparation",
      ),
    )
    return hasSubstrate && hasDepositionStep
  }, [selectedProcess])

  /**
   * "empty"           — substrate chosen, no steps yet → show only "Add Substrate Preparation"
   * "substrate-only"  — only substrate_preparation steps exist → show all, substrate_prep first
   * "mixed"           — at least one non-substrate-prep step exists → substrate_prep last (default)
   */
  const stepsOnboardingState = useMemo(():
    | "empty"
    | "substrate-only"
    | "mixed" => {
    const stages = selectedProcess?.stages ?? []
    if (stages.length === 0) return "empty"
    const hasNonSubstratePrepStep = stages.some((stage) =>
      stage.alternatives.some(
        (step) => step.stepCategory !== "substrate_preparation",
      ),
    )
    return hasNonSubstratePrepStep ? "mixed" : "substrate-only"
  }, [selectedProcess])

  const orderedStepCategories = useMemo(() => {
    if (stepsOnboardingState === "substrate-only") {
      const subPrepCat = STEP_CATEGORIES.find(
        (c) => c.value === "substrate_preparation",
      )
      const rest = STEP_CATEGORIES.filter(
        (c) => c.value !== "substrate_preparation",
      )
      return subPrepCat ? [subPrepCat, ...rest] : STEP_CATEGORIES
    }
    return STEP_CATEGORIES
  }, [stepsOnboardingState])

  const chemistryDone =
    !!selectedProcess?.skipChemistry ||
    (selectedProcess?.solutionRecipes?.length ?? 0) > 0
  const depositionDone = hasBothSubstrateAndStep
  // Step 3 is finished only when every non-deleted stack is fully specified
  // (green). Deleted combinations are excluded; at least one must remain.
  const activeGeneratedStacks = generatedStacks.filter(
    (s) => !deletedCombinations.has(s.combination),
  )
  const deviceDone =
    activeGeneratedStacks.length > 0 &&
    activeGeneratedStacks.every((s) => isStackComplete(s))

  useEffect(() => {
    if (!selectedProcess) return
    const substrateIds = selectedProcess.substrateIds ?? []
    if (substrateIds.length === 0) return

    const existing = selectedProcess.substrateDimensionsById ?? {}
    let hasMissing = false
    for (const substrateId of substrateIds) {
      if (!existing[substrateId]) {
        hasMissing = true
        break
      }
    }
    if (!hasMissing) return

    const nextDimensions = { ...existing }
    for (const substrateId of substrateIds) {
      if (!nextDimensions[substrateId]) {
        nextDimensions[substrateId] = { ...DEFAULT_SUBSTRATE_DIMENSIONS }
      }
    }

    const updated: Process = {
      ...selectedProcess,
      substrateDimensionsById: nextDimensions,
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }, [selectedProcess, setProcesses])

  const handleAddSubstrate = (substrateId: string) => {
    if (!selectedProcess) return
    const updated: Process = {
      ...selectedProcess,
      substrateIds: [...(selectedProcess.substrateIds ?? []), substrateId],
      substrateDimensionsById: {
        ...(selectedProcess.substrateDimensionsById ?? {}),
        [substrateId]: {
          ...(selectedProcess.substrateDimensionsById?.[substrateId] ??
            DEFAULT_SUBSTRATE_DIMENSIONS),
        },
      },
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleRemoveSubstrate = (substrateId: string) => {
    if (!selectedProcess) return
    const currentIds = selectedProcess.substrateIds ?? []
    // Block: cannot remove the last substrate while steps exist
    if (currentIds.length === 1 && selectedProcess.stages.length > 0) return
    const updated: Process = {
      ...selectedProcess,
      substrateIds: currentIds.filter((id) => id !== substrateId),
      substrateDimensionsById: Object.fromEntries(
        Object.entries(selectedProcess.substrateDimensionsById ?? {}).filter(
          ([id]) => id !== substrateId,
        ),
      ),
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
    setSubstrateSelectingIdx(null)
  }

  const handleReplaceSubstrate = (index: number, substrateId: string) => {
    if (!selectedProcess) return
    const ids = [...(selectedProcess.substrateIds ?? [])]
    const previousSubstrateId = ids[index]
    ids[index] = substrateId
    const nextDimensions = {
      ...(selectedProcess.substrateDimensionsById ?? {}),
    }
    if (previousSubstrateId && previousSubstrateId !== substrateId) {
      delete nextDimensions[previousSubstrateId]
    }
    nextDimensions[substrateId] = {
      ...(nextDimensions[substrateId] ?? DEFAULT_SUBSTRATE_DIMENSIONS),
    }
    const updated: Process = {
      ...selectedProcess,
      substrateIds: ids,
      substrateDimensionsById: nextDimensions,
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  const handleUpdateSubstrateDimensions = (
    substrateId: string,
    patch: Partial<{
      lengthCm: string
      widthCm: string
      heightMm: string
      surfaceRoughnessRmsNm: string
    }>,
  ) => {
    if (!selectedProcess) return
    const current =
      selectedProcess.substrateDimensionsById?.[substrateId] ??
      DEFAULT_SUBSTRATE_DIMENSIONS
    const updated: Process = {
      ...selectedProcess,
      substrateDimensionsById: {
        ...(selectedProcess.substrateDimensionsById ?? {}),
        [substrateId]: {
          ...current,
          ...patch,
        },
      },
    }
    setProcesses((prev) =>
      prev.map((p) => (p.id === selectedProcess.id ? updated : p)),
    )
  }

  // ── Inline substrate handlers ──────────────────────────────────────────────

  const handleAddInlineSubstrate = () => {
    if (!selectedProcess) return
    const sub: ProcessInlineSubstrate = {
      id: crypto.randomUUID(),
      name: "",
      rigidity: "rigid",
      lengthCm: "2",
      widthCm: "2",
      surfaceRoughnessRmsNm: "",
    }
    setProcesses((prev) =>
      prev.map((p) =>
        p.id === selectedProcess.id
          ? { ...p, inlineSubstrates: [...(p.inlineSubstrates ?? []), sub] }
          : p,
      ),
    )
    setSubstrateSelectingIdx(-sub.id.charCodeAt(0)) // use negative sentinel to track newly created
    setExpandedInlineSubId(sub.id)
    return sub.id
  }

  const handleUpdateInlineSubstrate = (
    subId: string,
    patch: Partial<ProcessInlineSubstrate>,
  ) => {
    if (!selectedProcess) return
    setProcesses((prev) =>
      prev.map((p) =>
        p.id === selectedProcess.id
          ? {
              ...p,
              inlineSubstrates: (p.inlineSubstrates ?? []).map((s) =>
                s.id === subId ? { ...s, ...patch } : s,
              ),
            }
          : p,
      ),
    )
  }

  const handleRemoveInlineSubstrate = (subId: string) => {
    if (!selectedProcess) return
    const remaining = (selectedProcess.inlineSubstrates ?? []).filter(
      (s) => s.id !== subId,
    )
    const totalSubstrates =
      remaining.length + (selectedProcess.substrateIds ?? []).length
    if (totalSubstrates === 0 && selectedProcess.stages.length > 0) return
    setProcesses((prev) =>
      prev.map((p) =>
        p.id === selectedProcess.id ? { ...p, inlineSubstrates: remaining } : p,
      ),
    )
  }

  // ── Step material source handlers ─────────────────────────────────────────

  const handleSetStepChemRecipe = (stepId: string, recipeId: string | null) => {
    if (!selectedProcess) return
    setProcesses((prev) =>
      prev.map((p) =>
        p.id === selectedProcess.id
          ? {
              ...p,
              stages: p.stages.map((stage) => ({
                ...stage,
                alternatives: stage.alternatives.map((step) =>
                  step.id === stepId
                    ? {
                        ...step,
                        chemRecipeId: recipeId ?? undefined,
                        inlineMaterial: undefined,
                        materialId: undefined,
                        solutionId: undefined,
                      }
                    : step,
                ),
              })),
            }
          : p,
      ),
    )
  }

  const handleSetStepInlineMaterial = (
    stepId: string,
    mat: ProcessStepInlineMaterial | null,
  ) => {
    if (!selectedProcess) return
    setProcesses((prev) =>
      prev.map((p) =>
        p.id === selectedProcess.id
          ? {
              ...p,
              stages: p.stages.map((stage) => ({
                ...stage,
                alternatives: stage.alternatives.map((step) =>
                  step.id === stepId
                    ? {
                        ...step,
                        inlineMaterial: mat ?? undefined,
                        chemRecipeId: undefined,
                        materialId: undefined,
                        solutionId: undefined,
                      }
                    : step,
                ),
              })),
            }
          : p,
      ),
    )
  }

  const getSubstrateLabel = useCallback((substrateId: string | undefined) => {
    if (!substrateId) return null
    const substrate = materials.find((m) => m.id === substrateId)
    if (!substrate) return null
    return {
      name: substrate.name || "Unnamed substrate",
      rigidity: substrate.substrateRigidity || "—",
    }
  }, [])

  const getSourceSuggestions = useCallback(
    (
      key: ProcessParameterKey,
    ): Array<{ name: string; origin: string; param: ProcessParam }> => {
      if (!selectedProcess || !selectedStep) {
        return []
      }
      const seen = new Set<string>()
      const suggestions: Array<{
        name: string
        origin: string
        param: ProcessParam
      }> = []

      for (let i = 0; i < selectedProcess.stages.length; i++) {
        const stage = selectedProcess.stages[i]
        for (const step of stage.alternatives) {
          if (step.id === selectedStep.id) {
            continue
          }
          const stepParam = step[key]
          if (!stepParam?.value) {
            continue
          }
          const signature = `${stepParam.mode}::${stepParam.value}`
          if (seen.has(signature)) {
            continue
          }
          seen.add(signature)
          const origin = step.materialId
            ? materials.find((material) => material.id === step.materialId)
                ?.name || "Unnamed material"
            : step.solutionId
              ? solutions.find((solution) => solution.id === step.solutionId)
                  ?.name || "Unnamed solution"
              : "No material"
          suggestions.push({
            name:
              step.depositionMethod?.value?.trim() ||
              step.name ||
              `Step ${i + 1}`,
            origin,
            param: { ...stepParam },
          })
          if (suggestions.length >= 4) {
            return suggestions
          }
        }
      }

      return suggestions
    },
    [selectedProcess, selectedStep],
  )

  const displayedStages = useMemo(() => {
    if (!selectedProcess) {
      return [] as Array<{ stage: Process["stages"][number]; stagePos: number }>
    }
    return selectedProcess.stages.map((stage, stagePos) => ({
      stage,
      stagePos,
    }))
  }, [selectedProcess])

  const visibleSubstrateOptions: {
    value: string
    label: string
    rigidity?: string
  }[] = []

  const getStepSourceLabel = useCallback(
    (step: ProcessStep) => {
      if (step.chemRecipeId && selectedProcess) {
        const recipe = (selectedProcess.solutionRecipes ?? []).find(
          (r) => r.id === step.chemRecipeId,
        )
        return recipe?.name || "Chemistry recipe"
      }
      if (step.inlineMaterial) {
        return step.inlineMaterial.name || "Custom material"
      }
      if (step.materialId) {
        return (
          materials.find((material) => material.id === step.materialId)?.name ||
          "Unnamed material"
        )
      }
      if (step.solutionId) {
        return (
          solutions.find((solution) => solution.id === step.solutionId)?.name ||
          "Unnamed solution"
        )
      }
      return "No material"
    },
    [selectedProcess],
  )

  const getParameterFlowLines = useCallback(
    (step: ProcessStep) => {
      const lines = PROCESS_PARAMETER_DEFINITIONS.flatMap(
        ({ key, label, unit }) => {
          if (
            key === "depositionMethod" ||
            key === "depositionStartTime" ||
            key === "annealingStartTime"
          ) {
            return []
          }
          const value = step[key]?.value?.trim()
          if (!value) {
            return []
          }
          if (key === "dryingMethod") {
            // Use full human-readable quenching summary
            const summary = summariseQuenchingValue(
              value,
              materials,
              solutions,
              selectedProcess?.solutionRecipes,
            )
            return [summary || `${label}: Set`]
          }
          return [`${label}: ${value}${unit ? ` ${unit}` : ""}`]
        },
      )

      if (lines.length === 0) {
        return ["No parameters set"]
      }
      return lines
    },
    [selectedProcess?.solutionRecipes],
  )

  const selectedStepParameterSections = useMemo(() => {
    if (!selectedStep) {
      return null
    }
    return getParameterSections(selectedStep.stepCategory)
  }, [selectedStep])

  const inlineStepDetailsPanel = selectedStep ? (
    <Paper
      data-step-details="true"
      p="md"
      radius="md"
      withBorder
      style={{
        backgroundColor:
          "light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-6))",
      }}
    >
      <Stack gap="md">
        {/* Material Parameters — above deposition params. A no-op step deposits
            nothing, so it has no material to choose. */}
        {selectedStep.stepCategory === "do_nothing" ? (
          <Text size="xs" c="dimmed">
            This step does nothing — it exists so a branch of the plan can leave
            this layer out. It contributes no layer to the generated stacks.
          </Text>
        ) : (
          <MaterialParamsPanel
            key={selectedStep.id}
            step={selectedStep}
            stepColor={selectedStep.color}
            recipes={selectedProcess?.solutionRecipes ?? []}
            onSetRecipe={(id) => handleSetStepChemRecipe(selectedStep.id, id)}
            onSetInlineMaterial={(mat) =>
              handleSetStepInlineMaterial(selectedStep.id, mat)
            }
          />
        )}

        {selectedStepParameterSections && (
          <>
            {selectedStepParameterSections.deposition.length > 0 && (
              <Stack gap="xs">
                <SectionLabel fw={700}>Deposition Parameters</SectionLabel>
                <SimpleGrid cols={2} spacing="md" verticalSpacing="sm">
                  {selectedStepParameterSections.deposition.map((key) => {
                    const definition = PROCESS_DETAIL_DEFINITIONS.get(key)
                    if (!definition) return null
                    return (
                      <Box
                        key={key}
                        p="xs"
                        style={{
                          borderRadius: 8,
                          border: `1px solid ${selectedStep.color}66`,
                          background: `linear-gradient(90deg, ${selectedStep.color}18 0%, transparent 100%)`,
                        }}
                      >
                        {key === "dryingMethod" ? (
                          <DryingMethodInput
                            label={
                              selectedStepParameterSections.labelOverrides[
                                key
                              ] ?? definition.label
                            }
                            param={selectedStep[key]}
                            onChange={(param) =>
                              handleUpdateStepParam(selectedStep.id, key, param)
                            }
                            processSolutionRecipes={
                              selectedProcess?.solutionRecipes ?? []
                            }
                          />
                        ) : (
                          <ProcessParamInput
                            label={
                              selectedStepParameterSections.labelOverrides[
                                key
                              ] ?? definition.label
                            }
                            param={selectedStep[key]}
                            onChange={(param) =>
                              handleUpdateStepParam(selectedStep.id, key, param)
                            }
                            placeholder={
                              selectedStepParameterSections
                                .placeholderOverrides[key] ??
                              definition.placeholder
                            }
                            unit={definition.unit}
                            sourceSuggestions={getSourceSuggestions(key)}
                            type={definition.type ?? "text"}
                          />
                        )}
                      </Box>
                    )
                  })}
                </SimpleGrid>
              </Stack>
            )}

            {selectedStepParameterSections.annealing.length > 0 && (
              <Stack gap="xs">
                <SectionLabel fw={700}>Annealing Parameters</SectionLabel>
                <SimpleGrid cols={2} spacing="md" verticalSpacing="sm">
                  {selectedStepParameterSections.annealing.map((key) => {
                    const definition = PROCESS_DETAIL_DEFINITIONS.get(key)
                    if (!definition) return null
                    return (
                      <Box
                        key={key}
                        p="xs"
                        style={{
                          borderRadius: 8,
                          border: `1px solid ${selectedStep.color}66`,
                          background: `linear-gradient(90deg, ${selectedStep.color}18 0%, transparent 100%)`,
                        }}
                      >
                        <ProcessParamInput
                          label={
                            selectedStepParameterSections.labelOverrides[key] ??
                            definition.label
                          }
                          param={selectedStep[key]}
                          onChange={(param) =>
                            handleUpdateStepParam(selectedStep.id, key, param)
                          }
                          placeholder={
                            selectedStepParameterSections.placeholderOverrides[
                              key
                            ] ?? definition.placeholder
                          }
                          unit={definition.unit}
                          sourceSuggestions={getSourceSuggestions(key)}
                          type={definition.type ?? "text"}
                        />
                      </Box>
                    )
                  })}
                </SimpleGrid>
              </Stack>
            )}
          </>
        )}

        {noteEditorStepId === selectedStep.id || selectedStep.notes?.trim() ? (
          <Textarea
            label="Notes"
            minRows={2}
            maxRows={4}
            value={selectedStep.notes ?? ""}
            onChange={(e) =>
              handleUpdateStepNotes(selectedStep.id, e.currentTarget.value)
            }
          />
        ) : (
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconPlus size={12} />}
            onClick={() => setNoteEditorStepId(selectedStep.id)}
            style={{ justifyContent: "flex-start", width: "fit-content" }}
          >
            Add Note
          </Button>
        )}
      </Stack>
    </Paper>
  ) : null

  return (
    <Box
      style={{
        display: "grid",
        gridTemplateColumns: showSidebar
          ? "minmax(0, 250px) minmax(0, 1fr)"
          : "minmax(0, 1fr)",
        height: "100%",
      }}
    >
      {/* Left Sidebar: Process List (hidden below md via CSS — a compact
          selector takes its place in the editor header). */}
      <Paper
        p="md"
        radius={0}
        style={{
          borderRight:
            "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
          display: showSidebar ? undefined : "none",
        }}
      >
        <Stack gap="md" style={{ height: "100%" }}>
          <TextInput
            placeholder="Search processes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            styles={{ input: { fontSize: "0.875rem" } }}
          />
          <Button
            onClick={handleCreateProcess}
            fullWidth
            leftSection={<IconPlus size={16} />}
          >
            New Process
          </Button>

          <Divider />
          <ScrollArea style={{ flex: 1 }}>
            <Stack gap="xs">
              {visibleProcesses.length === 0 ? (
                <Paper
                  p="lg"
                  ta="center"
                  style={{
                    background:
                      "light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-6))",
                  }}
                >
                  <Text size="sm" c="dimmed">
                    No processes yet
                  </Text>
                </Paper>
              ) : !activePlaneId ? (
                (() => {
                  const groups = new Map<
                    string,
                    { planeName: string; items: typeof visibleProcesses }
                  >()
                  const orphans: typeof visibleProcesses = []
                  for (const process of visibleProcesses) {
                    const plane = getEntityPlane("process", process.id)
                    if (plane) {
                      const group = groups.get(plane.id)
                      if (group) {
                        group.items.push(process)
                      } else {
                        groups.set(plane.id, {
                          planeName: plane.name,
                          items: [process],
                        })
                      }
                    } else {
                      orphans.push(process)
                    }
                  }
                  const sections: React.ReactNode[] = []
                  for (const [planeId, { planeName, items }] of groups) {
                    sections.push(
                      <SectionLabel
                        key={`plane-header-${planeId}`}
                        fw={700}
                        mt="xs"
                      >
                        {planeName}
                      </SectionLabel>,
                    )
                    sections.push(
                      ...items.map((process) => {
                        const isSelected = selectedProcess?.id === process.id
                        const collectionColor = getEntityColor(
                          "process",
                          process.id,
                        )
                        return (
                          <Paper
                            key={process.id}
                            p="xs"
                            radius="sm"
                            style={{
                              cursor: "pointer",
                              backgroundColor: isSelected
                                ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                                : "transparent",
                              borderLeft: collectionColor
                                ? `3px solid ${collectionColor}`
                                : undefined,
                            }}
                            onClick={() => {
                              selectProcess(process.id)
                              setSelectedStepId(null)
                            }}
                          >
                            <Stack gap={4}>
                              <Text
                                size="sm"
                                fw={isSelected ? 600 : 400}
                                truncate
                              >
                                {process.name || "Untitled"}
                              </Text>
                              <Group justify="space-between" wrap="nowrap">
                                <Badge
                                  size="xs"
                                  color={
                                    getProcessStatus(process) === "complete"
                                      ? "green"
                                      : "red"
                                  }
                                  variant="dot"
                                >
                                  {getProcessStatus(process) === "complete"
                                    ? "Complete"
                                    : "Incomplete"}
                                </Badge>
                                <Group gap={2} wrap="nowrap">
                                  <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color="teal"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleCopyProcess(process)
                                    }}
                                  >
                                    <IconCopy size={14} />
                                  </ActionIcon>
                                  <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color="red"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleDeleteProcess(process.id)
                                    }}
                                  >
                                    <IconTrash size={14} />
                                  </ActionIcon>
                                </Group>
                              </Group>
                              <Text size="xs" c="dimmed">
                                {process.solutionRecipes?.length ?? 0} sol ·{" "}
                                {
                                  process.stages.filter((s) =>
                                    s.alternatives.some(
                                      (a) =>
                                        a.stepCategory !==
                                          "surface_treatment" &&
                                        a.stepCategory !==
                                          "substrate_preparation",
                                    ),
                                  ).length
                                }{" "}
                                dep · {process.generatedStacks?.length ?? 0}{" "}
                                stacks
                              </Text>
                            </Stack>
                          </Paper>
                        )
                      }),
                    )
                  }
                  if (orphans.length > 0) {
                    sections.push(
                      <SectionLabel key="plane-header-orphan" fw={700} mt="xs">
                        Unassigned
                      </SectionLabel>,
                    )
                    sections.push(
                      ...orphans.map((process) => {
                        const isSelected = selectedProcess?.id === process.id
                        const collectionColor = getEntityColor(
                          "process",
                          process.id,
                        )
                        return (
                          <Paper
                            key={process.id}
                            p="xs"
                            radius="sm"
                            style={{
                              cursor: "pointer",
                              backgroundColor: isSelected
                                ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                                : "transparent",
                              borderLeft: collectionColor
                                ? `3px solid ${collectionColor}`
                                : undefined,
                            }}
                            onClick={() => {
                              selectProcess(process.id)
                              setSelectedStepId(null)
                            }}
                          >
                            <Stack gap={4}>
                              <Text
                                size="sm"
                                fw={isSelected ? 600 : 400}
                                truncate
                              >
                                {process.name || "Untitled"}
                              </Text>
                              <Group justify="space-between" wrap="nowrap">
                                <Badge
                                  size="xs"
                                  color={
                                    getProcessStatus(process) === "complete"
                                      ? "green"
                                      : "red"
                                  }
                                  variant="dot"
                                >
                                  {getProcessStatus(process) === "complete"
                                    ? "Complete"
                                    : "Incomplete"}
                                </Badge>
                                <Group gap={2} wrap="nowrap">
                                  <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color="teal"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleCopyProcess(process)
                                    }}
                                  >
                                    <IconCopy size={14} />
                                  </ActionIcon>
                                  <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color="red"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleDeleteProcess(process.id)
                                    }}
                                  >
                                    <IconTrash size={14} />
                                  </ActionIcon>
                                </Group>
                              </Group>
                              <Text size="xs" c="dimmed">
                                {process.solutionRecipes?.length ?? 0} sol ·{" "}
                                {
                                  process.stages.filter((s) =>
                                    s.alternatives.some(
                                      (a) =>
                                        a.stepCategory !==
                                          "surface_treatment" &&
                                        a.stepCategory !==
                                          "substrate_preparation",
                                    ),
                                  ).length
                                }{" "}
                                dep · {process.generatedStacks?.length ?? 0}{" "}
                                stacks
                              </Text>
                            </Stack>
                          </Paper>
                        )
                      }),
                    )
                  }
                  return sections
                })()
              ) : (
                visibleProcesses.map((process) => {
                  const isSelected = selectedProcess?.id === process.id
                  const canSpawnFromList =
                    (process.generatedStacks?.length ?? 0) > 0 &&
                    ((process.substrateIds ?? []).length > 0 ||
                      (process.inlineSubstrates ?? []).length > 0) &&
                    process.stages.length > 0
                  const collectionColor = getEntityColor("process", process.id)
                  return (
                    <Paper
                      key={process.id}
                      withBorder
                      p="sm"
                      radius="md"
                      style={{
                        cursor: "pointer",
                        background: isSelected
                          ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                          : undefined,
                        borderLeft: isSelected
                          ? "4px solid var(--mantine-color-blue-4)"
                          : collectionColor
                            ? `4px solid ${collectionColor}`
                            : undefined,
                      }}
                      onClick={() => {
                        selectProcess(process.id)
                        setSelectedStepId(null)
                      }}
                    >
                      <Stack gap={4}>
                        <Text size="sm" fw={600} truncate>
                          {process.name || "Untitled"}
                        </Text>
                        <Group justify="space-between" wrap="nowrap">
                          <Badge
                            size="xs"
                            color={
                              getProcessStatus(process) === "complete"
                                ? "green"
                                : "red"
                            }
                            variant="dot"
                          >
                            {getProcessStatus(process) === "complete"
                              ? "Complete"
                              : "Incomplete"}
                          </Badge>
                          <Group gap={2} wrap="nowrap">
                            {((process.substrateIds ?? []).length > 0 ||
                              (process.inlineSubstrates ?? []).length > 0) &&
                              process.stages.length > 0 && (
                                <Tooltip label="New experiment" withArrow>
                                  <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color={canSpawnFromList ? "green" : "gray"}
                                    disabled={!canSpawnFromList}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleSpawnExperiment(process)
                                    }}
                                  >
                                    <IconPlayerPlay size={14} />
                                  </ActionIcon>
                                </Tooltip>
                              )}
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color="teal"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleCopyProcess(process)
                              }}
                            >
                              <IconCopy size={14} />
                            </ActionIcon>
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color="red"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDeleteProcess(process.id)
                              }}
                            >
                              <IconTrash size={14} />
                            </ActionIcon>
                          </Group>
                        </Group>
                        <Text size="xs" c="dimmed">
                          {process.solutionRecipes?.length ?? 0} sol ·{" "}
                          {
                            process.stages.filter((s) =>
                              s.alternatives.some(
                                (a) =>
                                  a.stepCategory !== "surface_treatment" &&
                                  a.stepCategory !== "substrate_preparation",
                              ),
                            ).length
                          }{" "}
                          dep · {process.generatedStacks?.length ?? 0} stacks
                        </Text>
                      </Stack>
                    </Paper>
                  )
                })
              )}
            </Stack>
          </ScrollArea>
        </Stack>
      </Paper>

      {/* Center: Process Editor */}
      <Box style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        {selectedProcess ? (
          <>
            {/* Header */}
            <Group justify="space-between" p="md" pb={0} wrap="wrap">
              {!showSidebar && (
                <NativeSelect
                  aria-label="Select process"
                  size="sm"
                  value={selectedProcess.id}
                  onChange={(e) => selectProcess(e.currentTarget.value)}
                  data={processes.map((p) => ({
                    value: p.id,
                    label: p.name || "Unnamed process",
                  }))}
                  style={{ minWidth: 200, flex: 1 }}
                />
              )}
              {isDesktopSidebar && (
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  onClick={() => setSidebarCollapsed((v) => !v)}
                  aria-label={
                    sidebarCollapsed ? "Show process list" : "Hide process list"
                  }
                >
                  <IconLayoutSidebar size={18} />
                </ActionIcon>
              )}
              {!showSidebar && (
                <Menu shadow="md" width={200} position="bottom-start">
                  <Menu.Target>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label="Process actions"
                    >
                      <IconDots size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<IconPlus size={14} />}
                      onClick={handleCreateProcess}
                    >
                      New process
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<IconCopy size={14} />}
                      onClick={() => handleCopyProcess(selectedProcess)}
                    >
                      Copy process
                    </Menu.Item>
                    <Menu.Item
                      color="red"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => handleDeleteProcess(selectedProcess.id)}
                    >
                      Delete process
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
              <TextInput
                ref={processNameInputRef}
                placeholder="Process name"
                value={selectedProcess.name}
                onChange={(e) => handleUpdateProcessName(e.currentTarget.value)}
                style={{ flex: 1, minWidth: 160 }}
              />
              <Group gap="xs">
                <Button
                  size="md"
                  color="blue"
                  variant="light"
                  leftSection={<IconSparkles size={18} />}
                  onClick={handleGenerateStacks}
                  disabled={!hasBothSubstrateAndStep}
                  title={
                    !hasBothSubstrateAndStep
                      ? "Select both a substrate and add at least one step to generate stacks"
                      : ""
                  }
                >
                  Generate Stacks
                </Button>
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconDownload size={14} />}
                  onClick={handleExportProcessPdf}
                  loading={isExportingPdf}
                >
                  Export PDF
                </Button>
              </Group>
            </Group>

            {/* 3-Step Progress Flow */}
            <Box px="md" pt="sm" pb="xs">
              <Group gap={0} align="center" wrap="nowrap">
                {(
                  [
                    {
                      id: "chemistry" as const,
                      label: "Step 1",
                      sublabel: "Chemistry",
                      done: chemistryDone,
                    },
                    {
                      id: "deposition" as const,
                      label: "Step 2",
                      sublabel: "Deposition",
                      done: depositionDone,
                    },
                    {
                      id: "device" as const,
                      label: "Step 3",
                      sublabel: "Stacks & Devices",
                      done: deviceDone,
                    },
                  ] as const
                ).map((step, i) => {
                  const isActive = activeProcessTab === step.id
                  return (
                    <React.Fragment key={step.id}>
                      <Box
                        onClick={() => setActiveProcessTab(step.id)}
                        style={{ cursor: "pointer", userSelect: "none" }}
                      >
                        <Group gap="xs" align="center" wrap="nowrap">
                          <Box
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: "50%",
                              flexShrink: 0,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              background: step.done
                                ? "var(--mantine-color-teal-6)"
                                : isActive
                                  ? "var(--mantine-color-blue-6)"
                                  : "light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                              boxShadow: isActive
                                ? step.done
                                  ? "0 0 0 3px var(--mantine-color-teal-2)"
                                  : "0 0 0 3px var(--mantine-color-blue-2)"
                                : "none",
                              transition: "all 0.15s",
                            }}
                          >
                            {step.done ? (
                              <IconCheck size={16} color="white" />
                            ) : (
                              <Text size="sm" fw={700} c="white">
                                {i + 1}
                              </Text>
                            )}
                          </Box>
                          <Box>
                            <Text
                              size="xs"
                              fw={600}
                              c={isActive ? "blue" : "dimmed"}
                              tt="uppercase"
                              lh={1.2}
                            >
                              {step.label}
                            </Text>
                            <Text
                              size="sm"
                              fw={isActive ? 700 : 500}
                              c={isActive ? "blue" : undefined}
                              lh={1.2}
                            >
                              {step.sublabel}
                            </Text>
                          </Box>
                        </Group>
                      </Box>
                      {i < 2 && (
                        <Box
                          style={{
                            flex: 1,
                            height: 2,
                            background:
                              "light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                            margin: "0 12px",
                          }}
                        />
                      )}
                    </React.Fragment>
                  )
                })}
              </Group>
            </Box>

            <Box style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
              {/* Chemistry Tab */}
              {activeProcessTab === "chemistry" && (
                <Stack gap="sm" p="md">
                  <Switch
                    label="Skip Step 1 — no solution chemistry needed"
                    checked={!!selectedProcess.skipChemistry}
                    onChange={(e) =>
                      setProcesses((prev) =>
                        prev.map((p) =>
                          p.id === selectedProcess.id
                            ? { ...p, skipChemistry: e.currentTarget.checked }
                            : p,
                        ),
                      )
                    }
                  />
                  {!selectedProcess.skipChemistry && (
                    <ChemistryTab
                      process={selectedProcess}
                      onUpdateProcess={(updated) =>
                        setProcesses((prev) =>
                          prev.map((p) => (p.id === updated.id ? updated : p)),
                        )
                      }
                      planes={planes}
                      allProcesses={processes}
                    />
                  )}
                </Stack>
              )}

              {/* Device Tab */}
              {activeProcessTab === "device" && (
                <Stack p="md" gap="sm">
                  {generatedStacks.length > 0 ? (
                    <>
                      <ResultingStacks
                        stacks={generatedStacks}
                        divergences={stackDivergenceMap}
                        deletedCombinations={deletedCombinations}
                        onLayerChange={handleUpdateStackLayer}
                        onStackFieldChange={handleUpdateStackField}
                        onDelete={handleDeleteStack}
                        onRecover={handleRecoverStack}
                        onRefresh={handleGenerateStacks}
                      />
                      {chemistryDone && depositionDone && deviceDone && (
                        <Group justify="center" mt="lg">
                          <Button
                            size="lg"
                            color="green"
                            variant="subtle"
                            leftSection={<IconPlayerPlay size={20} />}
                            onClick={() =>
                              handleSpawnExperiment(selectedProcess)
                            }
                          >
                            Create Experiment from Process
                          </Button>
                        </Group>
                      )}
                    </>
                  ) : (
                    <Box
                      style={{
                        display: "grid",
                        placeItems: "center",
                        minHeight: 300,
                      }}
                    >
                      <Stack align="center" gap="md">
                        <IconCpu
                          size={56}
                          style={{ color: "var(--mantine-color-gray-4)" }}
                        />
                        <Text size="lg" fw={600} c="dimmed">
                          No device stacks yet
                        </Text>
                        <Text size="sm" c="dimmed" ta="center" maw={340}>
                          Complete the Deposition step and click{" "}
                          <b>Generate Stacks</b> to see device info here.
                        </Text>
                        <Button
                          size="md"
                          color="blue"
                          variant="light"
                          leftSection={<IconSparkles size={16} />}
                          onClick={handleGenerateStacks}
                          disabled={!hasBothSubstrateAndStep}
                        >
                          Generate Stacks
                        </Button>
                      </Stack>
                    </Box>
                  )}
                </Stack>
              )}

              {/* Deposition Tab */}
              {activeProcessTab === "deposition" && (
                <Stack p="md" gap="sm">
                  {/* Process Board */}
                  <Box>
                    <Stack gap="sm">
                      <Box
                        style={{
                          padding: "6px 8px",
                          borderRadius: 8,
                          background: "transparent",
                        }}
                        onMouseDown={(e) => {
                          const target = e.target as HTMLElement
                          if (
                            target.closest('[data-quenching-modal="true"]') ||
                            target.closest('[role="dialog"]') ||
                            target.closest('[data-step-box="true"]') ||
                            target.closest('[data-step-details="true"]') ||
                            target.closest('[role="listbox"]') ||
                            target.closest('[role="option"]') ||
                            target.closest(".mantine-Select-dropdown")
                          ) {
                            return
                          }
                          if (!target.closest('[data-step-box="true"]')) {
                            setSelectedStepId(null)
                            setSubstrateSelectingIdx(null)
                          }
                        }}
                      >
                        {/* Substrate Row – same visual structure as a steps row */}
                        {(() => {
                          const subIds = selectedProcess.substrateIds ?? []
                          const inlineSubs =
                            selectedProcess.inlineSubstrates ?? []
                          const totalSubCount =
                            subIds.length + inlineSubs.length
                          const isLastSubstrate = totalSubCount === 1
                          const hasSteps = selectedProcess.stages.length > 0
                          const availableForNew =
                            visibleSubstrateOptions.filter(
                              (opt) => !subIds.includes(opt.value),
                            )
                          return (
                            <Box
                              style={{
                                minHeight: 96,
                                borderRadius: 10,
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "8px 12px",
                              }}
                            >
                              <Text
                                size="xl"
                                fw={700}
                                w={84}
                                ta="left"
                                style={{
                                  color: "var(--mantine-color-gray-5)",
                                  flexShrink: 0,
                                }}
                              >
                                Substrate
                              </Text>

                              <Box
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  overflowX: "auto",
                                }}
                              >
                                {totalSubCount === 0 &&
                                substrateSelectingIdx !== -1 ? (
                                  <Group justify="center" gap="xs">
                                    <Button
                                      size="xs"
                                      variant="subtle"
                                      leftSection={<IconPlus size={14} />}
                                      onClick={() => handleAddInlineSubstrate()}
                                    >
                                      Add Substrate
                                    </Button>
                                    {visibleSubstrateOptions.length > 0 && (
                                      <Button
                                        size="xs"
                                        variant="subtle"
                                        color="gray"
                                        leftSection={
                                          <IconRowInsertTop size={14} />
                                        }
                                        onClick={() =>
                                          setSubstrateSelectingIdx(-1)
                                        }
                                      >
                                        From Materials
                                      </Button>
                                    )}
                                  </Group>
                                ) : (
                                  <Group
                                    justify="center"
                                    gap="sm"
                                    wrap="nowrap"
                                    style={{
                                      width: "fit-content",
                                      minWidth: "100%",
                                      margin: "0 auto",
                                    }}
                                  >
                                    {subIds.map((subId, idx) => {
                                      const label = getSubstrateLabel(subId)
                                      const substrateDimensions =
                                        selectedProcess
                                          .substrateDimensionsById?.[subId] ??
                                        DEFAULT_SUBSTRATE_DIMENSIONS
                                      const isActive =
                                        substrateSelectingIdx === idx
                                      const cannotRemove =
                                        isLastSubstrate && hasSteps
                                      const replacementOptions =
                                        visibleSubstrateOptions.filter(
                                          (opt) =>
                                            !subIds.includes(opt.value) ||
                                            opt.value === subId,
                                        )
                                      return (
                                        <Box
                                          key={subId}
                                          data-step-box="true"
                                          onClick={() =>
                                            setSubstrateSelectingIdx(idx)
                                          }
                                          style={{
                                            width: 260,
                                            minHeight: 92,
                                            borderRadius: 8,
                                            padding: "10px 12px",
                                            display: "flex",
                                            flexDirection: "column",
                                            justifyContent: "space-between",
                                            cursor: "default",
                                            userSelect: "none",
                                            background: `linear-gradient(90deg, ${SUBSTRATE_COLOR}2E 0%, transparent 100%)`,
                                            border: isActive
                                              ? `2px solid ${SUBSTRATE_COLOR}`
                                              : "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                                          }}
                                        >
                                          <Stack gap={6}>
                                            <Group
                                              justify="space-between"
                                              wrap="nowrap"
                                              gap="xs"
                                            >
                                              <Group
                                                gap={6}
                                                wrap="nowrap"
                                                style={{ flex: 1, minWidth: 0 }}
                                              >
                                                <IconSquare size={14} />
                                                <Text
                                                  size="sm"
                                                  fw={700}
                                                  truncate
                                                >
                                                  {label?.name ?? "Unnamed"}
                                                </Text>
                                              </Group>
                                              <Tooltip
                                                label="Remove all steps first before removing the last substrate"
                                                disabled={!cannotRemove}
                                                withArrow
                                              >
                                                <ActionIcon
                                                  size="xs"
                                                  variant="subtle"
                                                  color={
                                                    cannotRemove
                                                      ? "gray"
                                                      : "red"
                                                  }
                                                  onClick={(e) => {
                                                    e.stopPropagation()
                                                    if (!cannotRemove)
                                                      handleRemoveSubstrate(
                                                        subId,
                                                      )
                                                  }}
                                                >
                                                  <IconX size={12} />
                                                </ActionIcon>
                                              </Tooltip>
                                            </Group>

                                            <Box>
                                              {isActive ? (
                                                <Stack gap={6}>
                                                  <Select
                                                    size="xs"
                                                    placeholder="Select substrate"
                                                    value={subId}
                                                    data={replacementOptions.map(
                                                      (opt) => ({
                                                        value: opt.value,
                                                        label: opt.label,
                                                      }),
                                                    )}
                                                    searchable
                                                    clearable
                                                    comboboxProps={{
                                                      withinPortal: false,
                                                    }}
                                                    onClick={(e) =>
                                                      e.stopPropagation()
                                                    }
                                                    onChange={(value) => {
                                                      if (value) {
                                                        handleReplaceSubstrate(
                                                          idx,
                                                          value,
                                                        )
                                                        setSubstrateSelectingIdx(
                                                          idx,
                                                        )
                                                      } else {
                                                        handleRemoveSubstrate(
                                                          subId,
                                                        )
                                                        setSubstrateSelectingIdx(
                                                          null,
                                                        )
                                                      }
                                                    }}
                                                  />

                                                  <Group gap={6} wrap="nowrap">
                                                    <NumberInput
                                                      size="xs"
                                                      label="Length (cm)"
                                                      min={0}
                                                      value={
                                                        substrateDimensions.lengthCm
                                                          ? Number(
                                                              substrateDimensions.lengthCm,
                                                            )
                                                          : ""
                                                      }
                                                      onClick={(e) =>
                                                        e.stopPropagation()
                                                      }
                                                      onChange={(value) =>
                                                        handleUpdateSubstrateDimensions(
                                                          subId,
                                                          {
                                                            lengthCm:
                                                              typeof value ===
                                                              "number"
                                                                ? String(value)
                                                                : "",
                                                          },
                                                        )
                                                      }
                                                      style={{ flex: 1 }}
                                                    />
                                                    <NumberInput
                                                      size="xs"
                                                      label="Width (cm)"
                                                      min={0}
                                                      value={
                                                        substrateDimensions.widthCm
                                                          ? Number(
                                                              substrateDimensions.widthCm,
                                                            )
                                                          : ""
                                                      }
                                                      onClick={(e) =>
                                                        e.stopPropagation()
                                                      }
                                                      onChange={(value) =>
                                                        handleUpdateSubstrateDimensions(
                                                          subId,
                                                          {
                                                            widthCm:
                                                              typeof value ===
                                                              "number"
                                                                ? String(value)
                                                                : "",
                                                          },
                                                        )
                                                      }
                                                      style={{ flex: 1 }}
                                                    />
                                                    <NumberInput
                                                      size="xs"
                                                      label="Height (mm)"
                                                      min={0}
                                                      value={
                                                        substrateDimensions.heightMm
                                                          ? Number(
                                                              substrateDimensions.heightMm,
                                                            )
                                                          : ""
                                                      }
                                                      onClick={(e) =>
                                                        e.stopPropagation()
                                                      }
                                                      onChange={(value) =>
                                                        handleUpdateSubstrateDimensions(
                                                          subId,
                                                          {
                                                            heightMm:
                                                              typeof value ===
                                                              "number"
                                                                ? String(value)
                                                                : "",
                                                          },
                                                        )
                                                      }
                                                      style={{ flex: 1 }}
                                                    />
                                                  </Group>
                                                  <NumberInput
                                                    size="xs"
                                                    label="Surface roughness RMS (nm)"
                                                    min={0}
                                                    value={
                                                      substrateDimensions.surfaceRoughnessRmsNm
                                                        ? Number(
                                                            substrateDimensions.surfaceRoughnessRmsNm,
                                                          )
                                                        : ""
                                                    }
                                                    onClick={(e) =>
                                                      e.stopPropagation()
                                                    }
                                                    onChange={(value) =>
                                                      handleUpdateSubstrateDimensions(
                                                        subId,
                                                        {
                                                          surfaceRoughnessRmsNm:
                                                            typeof value ===
                                                            "number"
                                                              ? String(value)
                                                              : "",
                                                        },
                                                      )
                                                    }
                                                  />
                                                </Stack>
                                              ) : (
                                                <Stack gap={2}>
                                                  <Text size="xs" c="dimmed">
                                                    {label?.rigidity ===
                                                    "flexible"
                                                      ? "Flexible"
                                                      : label?.rigidity ===
                                                          "rigid"
                                                        ? "Rigid"
                                                        : "—"}
                                                  </Text>
                                                  <Text size="xs" c="dimmed">
                                                    {`L ${substrateDimensions.lengthCm || "2"} cm · W ${substrateDimensions.widthCm || "2"} cm · H ${substrateDimensions.heightMm || "—"} mm`}
                                                  </Text>
                                                  <Text size="xs" c="dimmed">
                                                    {`Roughness RMS ${substrateDimensions.surfaceRoughnessRmsNm || "—"} nm`}
                                                  </Text>
                                                </Stack>
                                              )}
                                            </Box>
                                          </Stack>
                                        </Box>
                                      )
                                    })}

                                    {/* Inline substrate cards */}
                                    <div
                                      ref={inlineSubListRef}
                                      style={{ display: "contents" }}
                                    >
                                      {inlineSubs.map((sub) => {
                                        const cannotRemove =
                                          isLastSubstrate && hasSteps
                                        return (
                                          <Box
                                            key={sub.id}
                                            data-step-box="true"
                                            onClick={() =>
                                              setExpandedInlineSubId(
                                                expandedInlineSubId === sub.id
                                                  ? null
                                                  : sub.id,
                                              )
                                            }
                                            style={{
                                              width:
                                                expandedInlineSubId === sub.id
                                                  ? 320
                                                  : 260,
                                              borderRadius: 8,
                                              padding: "10px 12px",
                                              display: "flex",
                                              flexDirection: "column",
                                              gap: 6,
                                              cursor: "default",
                                              userSelect: "none",
                                              background: `linear-gradient(90deg, ${SUBSTRATE_COLOR}2E 0%, transparent 100%)`,
                                              border:
                                                expandedInlineSubId === sub.id
                                                  ? `2px solid ${SUBSTRATE_COLOR}`
                                                  : "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                                            }}
                                          >
                                            <Group
                                              justify="space-between"
                                              wrap="nowrap"
                                              gap="xs"
                                            >
                                              <Group
                                                gap={6}
                                                wrap="nowrap"
                                                style={{ flex: 1, minWidth: 0 }}
                                              >
                                                <IconSquare size={14} />
                                                <Text
                                                  size="sm"
                                                  fw={700}
                                                  truncate
                                                >
                                                  {sub.name ||
                                                    "Unnamed substrate"}
                                                </Text>
                                              </Group>
                                              <Tooltip
                                                label="Remove all steps first before removing the last substrate"
                                                disabled={!cannotRemove}
                                                withArrow
                                              >
                                                <ActionIcon
                                                  size="xs"
                                                  variant="subtle"
                                                  color={
                                                    cannotRemove
                                                      ? "gray"
                                                      : "red"
                                                  }
                                                  onClick={(e) => {
                                                    e.stopPropagation()
                                                    if (!cannotRemove) {
                                                      handleRemoveInlineSubstrate(
                                                        sub.id,
                                                      )
                                                      if (
                                                        expandedInlineSubId ===
                                                        sub.id
                                                      )
                                                        setExpandedInlineSubId(
                                                          null,
                                                        )
                                                    }
                                                  }}
                                                >
                                                  <IconX size={12} />
                                                </ActionIcon>
                                              </Tooltip>
                                            </Group>

                                            {expandedInlineSubId === sub.id ? (
                                              <Stack
                                                gap={6}
                                                onClick={(e) =>
                                                  e.stopPropagation()
                                                }
                                              >
                                                <TextInput
                                                  size="xs"
                                                  label="Name"
                                                  placeholder="e.g. ITO/Glass"
                                                  value={sub.name}
                                                  onChange={(e) =>
                                                    handleUpdateInlineSubstrate(
                                                      sub.id,
                                                      {
                                                        name: e.currentTarget
                                                          .value,
                                                      },
                                                    )
                                                  }
                                                />
                                                <Select
                                                  size="xs"
                                                  label="Rigidity"
                                                  value={
                                                    sub.rigidity ?? "rigid"
                                                  }
                                                  data={[
                                                    {
                                                      value: "rigid",
                                                      label: "Rigid",
                                                    },
                                                    {
                                                      value: "flexible",
                                                      label: "Flexible",
                                                    },
                                                  ]}
                                                  onChange={(v) =>
                                                    handleUpdateInlineSubstrate(
                                                      sub.id,
                                                      {
                                                        rigidity:
                                                          (v as
                                                            | "rigid"
                                                            | "flexible") ??
                                                          "rigid",
                                                      },
                                                    )
                                                  }
                                                  comboboxProps={{
                                                    withinPortal: false,
                                                  }}
                                                />
                                                <Group gap={6} wrap="nowrap">
                                                  <NumberInput
                                                    size="xs"
                                                    label="Length (cm)"
                                                    min={0}
                                                    value={
                                                      sub.lengthCm
                                                        ? Number(sub.lengthCm)
                                                        : ""
                                                    }
                                                    onChange={(v) =>
                                                      handleUpdateInlineSubstrate(
                                                        sub.id,
                                                        {
                                                          lengthCm:
                                                            typeof v ===
                                                            "number"
                                                              ? String(v)
                                                              : "",
                                                        },
                                                      )
                                                    }
                                                    style={{ flex: 1 }}
                                                  />
                                                  <NumberInput
                                                    size="xs"
                                                    label="Width (cm)"
                                                    min={0}
                                                    value={
                                                      sub.widthCm
                                                        ? Number(sub.widthCm)
                                                        : ""
                                                    }
                                                    onChange={(v) =>
                                                      handleUpdateInlineSubstrate(
                                                        sub.id,
                                                        {
                                                          widthCm:
                                                            typeof v ===
                                                            "number"
                                                              ? String(v)
                                                              : "",
                                                        },
                                                      )
                                                    }
                                                    style={{ flex: 1 }}
                                                  />
                                                  <NumberInput
                                                    size="xs"
                                                    label="Height (mm)"
                                                    min={0}
                                                    value={
                                                      sub.heightMm
                                                        ? Number(sub.heightMm)
                                                        : ""
                                                    }
                                                    onChange={(v) =>
                                                      handleUpdateInlineSubstrate(
                                                        sub.id,
                                                        {
                                                          heightMm:
                                                            typeof v ===
                                                            "number"
                                                              ? String(v)
                                                              : "",
                                                        },
                                                      )
                                                    }
                                                    style={{ flex: 1 }}
                                                  />
                                                </Group>
                                                <NumberInput
                                                  size="xs"
                                                  label="Surface roughness RMS (nm)"
                                                  min={0}
                                                  value={
                                                    sub.surfaceRoughnessRmsNm
                                                      ? Number(
                                                          sub.surfaceRoughnessRmsNm,
                                                        )
                                                      : ""
                                                  }
                                                  onChange={(v) =>
                                                    handleUpdateInlineSubstrate(
                                                      sub.id,
                                                      {
                                                        surfaceRoughnessRmsNm:
                                                          typeof v === "number"
                                                            ? String(v)
                                                            : "",
                                                      },
                                                    )
                                                  }
                                                />
                                              </Stack>
                                            ) : (
                                              <Stack gap={2}>
                                                <Text size="xs" c="dimmed">
                                                  {sub.rigidity === "flexible"
                                                    ? "Flexible"
                                                    : "Rigid"}
                                                </Text>
                                                <Text size="xs" c="dimmed">
                                                  {`L ${sub.lengthCm || "2"} cm · W ${sub.widthCm || "2"} cm · H ${sub.heightMm || "—"} mm`}
                                                </Text>
                                                {sub.surfaceRoughnessRmsNm && (
                                                  <Text size="xs" c="dimmed">
                                                    {`Roughness RMS ${sub.surfaceRoughnessRmsNm} nm`}
                                                  </Text>
                                                )}
                                              </Stack>
                                            )}
                                          </Box>
                                        )
                                      })}
                                    </div>

                                    {substrateSelectingIdx === -1 && (
                                      <Box
                                        data-step-box="true"
                                        style={{
                                          width: 260,
                                          minHeight: 92,
                                          borderRadius: 8,
                                          padding: "10px 12px",
                                          display: "flex",
                                          flexDirection: "column",
                                          justifyContent: "space-between",
                                          background: `linear-gradient(90deg, ${SUBSTRATE_COLOR}2E 0%, transparent 100%)`,
                                          border: `2px solid ${SUBSTRATE_COLOR}`,
                                        }}
                                      >
                                        <Stack gap={6}>
                                          <Group gap={6} wrap="nowrap">
                                            <IconSquare size={14} />
                                            <Text size="sm" fw={700} c="dimmed">
                                              From Materials page
                                            </Text>
                                          </Group>
                                          <Select
                                            size="xs"
                                            placeholder="Select substrate"
                                            data={availableForNew.map(
                                              (opt) => ({
                                                value: opt.value,
                                                label: opt.label,
                                              }),
                                            )}
                                            searchable
                                            clearable
                                            comboboxProps={{
                                              withinPortal: false,
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(value) => {
                                              if (value) {
                                                handleAddSubstrate(value)
                                                setSubstrateSelectingIdx(
                                                  subIds.length,
                                                )
                                              } else {
                                                setSubstrateSelectingIdx(null)
                                              }
                                            }}
                                          />
                                        </Stack>
                                      </Box>
                                    )}
                                  </Group>
                                )}
                              </Box>

                              <Box
                                style={{
                                  width: ROW_ACTION_SLOT_WIDTH,
                                  flexShrink: 0,
                                  display: "flex",
                                  justifyContent: "flex-start",
                                }}
                              >
                                {totalSubCount > 0 ? (
                                  <Group gap="xs">
                                    <Button
                                      size="xs"
                                      variant="subtle"
                                      leftSection={<IconPlus size={14} />}
                                      onClick={() => handleAddInlineSubstrate()}
                                    >
                                      Add Alternative Substrate
                                    </Button>
                                    {availableForNew.length > 0 && (
                                      <Button
                                        size="xs"
                                        variant="subtle"
                                        color="gray"
                                        leftSection={
                                          <IconRowInsertTop size={14} />
                                        }
                                        onClick={() =>
                                          setSubstrateSelectingIdx(-1)
                                        }
                                      >
                                        From Materials
                                      </Button>
                                    )}
                                  </Group>
                                ) : (
                                  <span />
                                )}
                              </Box>
                            </Box>
                          )
                        })()}

                        {selectedProcess.stages.length > 0 ? (
                          <Stack gap="xs">
                            <Box
                              style={{
                                height: 10,
                                borderRadius: 5,
                                background:
                                  dropInsertIndex === 0
                                    ? "var(--mantine-color-blue-1)"
                                    : "transparent",
                              }}
                              onDragOver={(e) => {
                                e.preventDefault()
                                setDropInsertIndex(0)
                                setDropStagePos(null)
                              }}
                              onDragLeave={() => setDropInsertIndex(null)}
                              onDrop={(e) => {
                                e.preventDefault()
                                if (draggedStep) {
                                  moveStepToNewStageAt(
                                    draggedStep.stepId,
                                    draggedStep.fromStagePos,
                                    0,
                                  )
                                }
                                setDraggedStep(null)
                                setDropInsertIndex(null)
                                setDropStagePos(null)
                              }}
                            />

                            {displayedStages.map(
                              ({ stage, stagePos }, displayIndex) => (
                                <Box key={stage.index}>
                                  <Box
                                    style={{
                                      minHeight: 96,
                                      borderRadius: 10,
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 8,
                                      padding: "8px 12px",
                                      background:
                                        dropStagePos === stagePos
                                          ? "light-dark(var(--mantine-color-blue-0), var(--mantine-color-dark-5))"
                                          : "transparent",
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault()
                                      setDropStagePos(stagePos)
                                      setDropInsertIndex(null)
                                    }}
                                    onDragLeave={() => setDropStagePos(null)}
                                    onDrop={(e) => {
                                      e.preventDefault()
                                      if (draggedStep) {
                                        moveStepToAlternativeStage(
                                          draggedStep.stepId,
                                          draggedStep.fromStagePos,
                                          stagePos,
                                        )
                                      }
                                      setDraggedStep(null)
                                      setDropStagePos(null)
                                      setDropInsertIndex(null)
                                    }}
                                  >
                                    <Text
                                      size="xl"
                                      fw={700}
                                      w={84}
                                      ta="left"
                                      style={{
                                        color: "var(--mantine-color-gray-5)",
                                      }}
                                    >
                                      #{displayIndex + 1}
                                    </Text>

                                    <Box
                                      style={{
                                        flex: 1,
                                        minWidth: 0,
                                        overflowX: "auto",
                                      }}
                                    >
                                      <Group
                                        justify="center"
                                        gap="sm"
                                        wrap="nowrap"
                                        style={{
                                          width: "fit-content",
                                          minWidth: "100%",
                                          margin: "0 auto",
                                        }}
                                      >
                                        {stage.alternatives.map(
                                          (step, altIdx) => {
                                            const parameterLines =
                                              getParameterFlowLines(step)
                                            const isSelected =
                                              selectedStepId === step.id
                                            const cardMinHeight = isSelected
                                              ? 92
                                              : Math.max(
                                                  92,
                                                  86 +
                                                    parameterLines.length * 16,
                                                )

                                            return (
                                              <Box
                                                key={step.id}
                                                data-step-box="true"
                                                draggable
                                                onDragStart={() => {
                                                  setDraggedStep({
                                                    stepId: step.id,
                                                    fromStagePos: stagePos,
                                                  })
                                                }}
                                                onDragEnd={() => {
                                                  setDraggedStep(null)
                                                  setDropInsertIndex(null)
                                                  setDropStagePos(null)
                                                }}
                                                onClick={() =>
                                                  setSelectedStepId(step.id)
                                                }
                                                style={{
                                                  width: 260,
                                                  minHeight: cardMinHeight,
                                                  borderRadius: 8,
                                                  padding: "10px 12px",
                                                  display: "flex",
                                                  flexDirection: "column",
                                                  justifyContent:
                                                    "space-between",
                                                  cursor: "grab",
                                                  userSelect: "none",
                                                  background: `linear-gradient(90deg, ${step.color}2E 0%, transparent 100%)`,
                                                  border:
                                                    selectedStepId === step.id
                                                      ? `2px solid ${step.color}`
                                                      : "1px solid light-dark(var(--mantine-color-gray-3), var(--mantine-color-dark-4))",
                                                }}
                                              >
                                                <Stack gap={6}>
                                                  <Group
                                                    justify="space-between"
                                                    wrap="nowrap"
                                                    gap="xs"
                                                  >
                                                    <Group
                                                      gap={6}
                                                      wrap="nowrap"
                                                      style={{
                                                        flex: 1,
                                                        minWidth: 0,
                                                      }}
                                                    >
                                                      <Menu
                                                        shadow="md"
                                                        width={200}
                                                        opened={
                                                          changeTypeMenuOpenForStepId ===
                                                          step.id
                                                        }
                                                        onClose={() =>
                                                          setChangeTypeMenuOpenForStepId(
                                                            null,
                                                          )
                                                        }
                                                      >
                                                        <Menu.Target>
                                                          <Tooltip
                                                            label="Change step type"
                                                            withArrow
                                                            openDelay={600}
                                                          >
                                                            <ActionIcon
                                                              size={18}
                                                              variant="subtle"
                                                              color="gray"
                                                              onClick={(e) => {
                                                                e.stopPropagation()
                                                                setChangeTypeMenuOpenForStepId(
                                                                  (prev) =>
                                                                    prev ===
                                                                    step.id
                                                                      ? null
                                                                      : step.id,
                                                                )
                                                              }}
                                                            >
                                                              {
                                                                STEP_CATEGORY_ICON_MAP[
                                                                  step
                                                                    .stepCategory
                                                                ]
                                                              }
                                                            </ActionIcon>
                                                          </Tooltip>
                                                        </Menu.Target>
                                                        <Menu.Dropdown>
                                                          {STEP_CATEGORIES.filter(
                                                            (c) =>
                                                              c.value !==
                                                              step.stepCategory,
                                                          ).map((category) => (
                                                            <Menu.Item
                                                              key={`change-type-${step.id}-${category.value}`}
                                                              leftSection={
                                                                category.icon
                                                              }
                                                              onClick={(e) => {
                                                                e.stopPropagation()
                                                                setChangeTypeMenuOpenForStepId(
                                                                  null,
                                                                )
                                                                handleChangeStepCategory(
                                                                  step.id,
                                                                  category.value,
                                                                )
                                                              }}
                                                            >
                                                              {category.label}
                                                            </Menu.Item>
                                                          ))}
                                                        </Menu.Dropdown>
                                                      </Menu>
                                                      {stage.alternatives
                                                        .length > 1 && (
                                                        <Text
                                                          size="xs"
                                                          c="dimmed"
                                                          style={{
                                                            fontWeight: 700,
                                                            minWidth: 16,
                                                          }}
                                                        >
                                                          {String.fromCharCode(
                                                            97 + altIdx,
                                                          )}
                                                        </Text>
                                                      )}
                                                      <Text
                                                        size="sm"
                                                        fw={700}
                                                        truncate
                                                      >
                                                        {getStepSourceLabel(
                                                          step,
                                                        )}
                                                      </Text>
                                                    </Group>
                                                    <Group
                                                      gap={6}
                                                      wrap="nowrap"
                                                    >
                                                      {selectedStepId ===
                                                        step.id && (
                                                        <input
                                                          type="color"
                                                          value={step.color}
                                                          onClick={(e) =>
                                                            e.stopPropagation()
                                                          }
                                                          onChange={(e) =>
                                                            handleUpdateStepColor(
                                                              step.id,
                                                              e.currentTarget
                                                                .value,
                                                            )
                                                          }
                                                          style={{
                                                            width: 28,
                                                            height: 28,
                                                            border: `1px solid ${step.color}`,
                                                            borderRadius: 6,
                                                            background:
                                                              "transparent",
                                                            padding: 1,
                                                          }}
                                                        />
                                                      )}
                                                      <ActionIcon
                                                        size="xs"
                                                        variant="subtle"
                                                        color="red"
                                                        onClick={(e) => {
                                                          e.stopPropagation()
                                                          handleRemoveStep(
                                                            step.id,
                                                          )
                                                        }}
                                                      >
                                                        <IconX size={12} />
                                                      </ActionIcon>
                                                    </Group>
                                                  </Group>

                                                  <Box>
                                                    {(() => {
                                                      // Header shows the material; this sub-line shows the
                                                      // deposition method, edited only in the detail panel.
                                                      return (
                                                        <Stack gap={2}>
                                                          <Group
                                                            justify="space-between"
                                                            wrap="nowrap"
                                                            gap="xs"
                                                          >
                                                            <Text
                                                              size="xs"
                                                              truncate
                                                              style={{
                                                                flex: 1,
                                                                color:
                                                                  "light-dark(black, var(--mantine-color-gray-3))",
                                                              }}
                                                            >
                                                              {step.depositionMethod?.value?.trim() ||
                                                                step.name ||
                                                                "Unnamed"}
                                                            </Text>
                                                            {parameterLines[0] !==
                                                              "No parameters set" && (
                                                              <Badge
                                                                size="xs"
                                                                variant="light"
                                                                color="teal"
                                                              >
                                                                {
                                                                  parameterLines.length
                                                                }{" "}
                                                                params
                                                              </Badge>
                                                            )}
                                                          </Group>
                                                          <Stack gap={1}>
                                                            {parameterLines.map(
                                                              (
                                                                line,
                                                                lineIdx,
                                                              ) => (
                                                                <Text
                                                                  key={`${step.id}-param-line-${lineIdx}`}
                                                                  size="xs"
                                                                  c="dimmed"
                                                                  truncate
                                                                  style={{
                                                                    whiteSpace:
                                                                      "nowrap",
                                                                  }}
                                                                >
                                                                  {line}
                                                                </Text>
                                                              ),
                                                            )}
                                                          </Stack>
                                                        </Stack>
                                                      )
                                                    })()}
                                                  </Box>
                                                </Stack>
                                              </Box>
                                            )
                                          },
                                        )}
                                      </Group>
                                    </Box>

                                    <Box
                                      style={{
                                        width: ROW_ACTION_SLOT_WIDTH,
                                        flexShrink: 0,
                                        display: "flex",
                                        flexWrap: "wrap",
                                        justifyContent: "flex-start",
                                        gap: 4,
                                      }}
                                    >
                                      <AddStepMenu
                                        label="Add Alternative Step"
                                        // Alternatives are alternatives *to the
                                        // steps already in the stage*: for a
                                        // substrate-preparation stage only
                                        // substrate-preparation options make
                                        // sense, so the other categories are
                                        // hidden there.
                                        categories={
                                          stage.alternatives.length > 0 &&
                                          stage.alternatives.every(
                                            (alt) =>
                                              alt.stepCategory ===
                                              "substrate_preparation",
                                          )
                                            ? orderedStepCategories.filter(
                                                (c) =>
                                                  c.value ===
                                                  "substrate_preparation",
                                              )
                                            : orderedStepCategories
                                        }
                                        onAdd={(category, method) =>
                                          handleAddAlternativeStep(
                                            stage.index,
                                            category,
                                            method,
                                          )
                                        }
                                      />
                                      <ImportStepButton
                                        label="Import"
                                        currentProcess={selectedProcess}
                                        planes={planes}
                                        allProcesses={processes}
                                        lastProcessId={lastActiveOtherProcessId}
                                        onImport={(step, extraRecipe) =>
                                          handleImportAlternativeStep(
                                            stage.index,
                                            step,
                                            extraRecipe,
                                          )
                                        }
                                      />
                                    </Box>
                                  </Box>

                                  <Box
                                    style={{
                                      height: 10,
                                      borderRadius: 5,
                                      background:
                                        dropInsertIndex === stagePos + 1
                                          ? "var(--mantine-color-blue-1)"
                                          : "transparent",
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault()
                                      setDropInsertIndex(stagePos + 1)
                                      setDropStagePos(null)
                                    }}
                                    onDragLeave={() => setDropInsertIndex(null)}
                                    onDrop={(e) => {
                                      e.preventDefault()
                                      if (draggedStep) {
                                        moveStepToNewStageAt(
                                          draggedStep.stepId,
                                          draggedStep.fromStagePos,
                                          stagePos + 1,
                                        )
                                      }
                                      setDraggedStep(null)
                                      setDropInsertIndex(null)
                                      setDropStagePos(null)
                                    }}
                                  />

                                  {selectedStepStagePos === stagePos &&
                                    inlineStepDetailsPanel && (
                                      <Box mt="xs" mb="sm">
                                        {inlineStepDetailsPanel}
                                      </Box>
                                    )}
                                </Box>
                              ),
                            )}
                          </Stack>
                        ) : null}
                      </Box>

                      {(selectedProcess.substrateIds ?? []).length +
                        (selectedProcess.inlineSubstrates ?? []).length >
                        0 && (
                        <Box
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent:
                              selectedProcess.stages.length === 0
                                ? "center"
                                : "flex-start",
                            flex:
                              selectedProcess.stages.length === 0
                                ? 1
                                : undefined,
                            minHeight:
                              selectedProcess.stages.length === 0
                                ? 200
                                : undefined,
                            gap: 16,
                          }}
                        >
                          <Group justify="center" gap="sm">
                            {stepsOnboardingState === "empty" ? (
                              <Menu
                                shadow="md"
                                width={220}
                                position="bottom-start"
                              >
                                <Menu.Target>
                                  <Button
                                    size="xs"
                                    variant="subtle"
                                    leftSection={<IconPlus size={14} />}
                                  >
                                    Add Substrate Preparation
                                  </Button>
                                </Menu.Target>
                                <Menu.Dropdown>
                                  {STEP_METHOD_OPTIONS.substrate_preparation.map(
                                    (method) => (
                                      <Menu.Item
                                        key={`sub-prep-${method}`}
                                        onClick={() =>
                                          handleAddProcessStep(
                                            "substrate_preparation",
                                            method,
                                          )
                                        }
                                      >
                                        {method}
                                      </Menu.Item>
                                    ),
                                  )}
                                  <Menu.Divider />
                                  <Menu.Item
                                    onClick={() =>
                                      handleAddProcessStep(
                                        "substrate_preparation",
                                      )
                                    }
                                  >
                                    Custom
                                  </Menu.Item>
                                </Menu.Dropdown>
                              </Menu>
                            ) : (
                              <AddStepMenu
                                label="Add Next Step"
                                categories={orderedStepCategories}
                                onAdd={handleAddProcessStep}
                              />
                            )}
                            <ImportStepButton
                              label="Import"
                              currentProcess={selectedProcess}
                              planes={planes}
                              allProcesses={processes}
                              lastProcessId={lastActiveOtherProcessId}
                              onImport={handleImportStep}
                            />
                          </Group>

                          {hasBothSubstrateAndStep && (
                            <Group justify="center">
                              {generatedStacks.length === 0 ? (
                                <Button
                                  size="lg"
                                  color="blue"
                                  variant="subtle"
                                  leftSection={<IconSparkles size={20} />}
                                  onClick={handleGenerateStacks}
                                >
                                  Generate Resulting Stacks
                                </Button>
                              ) : null}
                            </Group>
                          )}
                        </Box>
                      )}
                    </Stack>
                  </Box>
                </Stack>
              )}
            </Box>
          </>
        ) : (
          <Box
            style={{ display: "grid", placeItems: "center", height: "100%" }}
          >
            <Stack align="center" gap="md">
              <Text c="dimmed">Select or create a process to begin</Text>
              <Button
                onClick={handleCreateProcess}
                leftSection={<IconPlus size={16} />}
              >
                New Process
              </Button>
            </Stack>
          </Box>
        )}
      </Box>

      {/* Post-add material selection dialog (Task 3) */}
      <Modal
        opened={materialModalStep !== null}
        onClose={() => setMaterialModalStepId(null)}
        title="Select a material for this step"
        centered
        size="lg"
      >
        {materialModalStep && (
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              Choose the material used in this step. You can change this later
              from the step details.
            </Text>
            <MaterialParamsPanel
              key={materialModalStep.id}
              step={materialModalStep}
              stepColor={materialModalStep.color}
              recipes={selectedProcess?.solutionRecipes ?? []}
              onSetRecipe={(id) =>
                handleSetStepChemRecipe(materialModalStep.id, id)
              }
              onSetInlineMaterial={(mat) =>
                handleSetStepInlineMaterial(materialModalStep.id, mat)
              }
              onAfterSelect={() => setMaterialModalStepId(null)}
            />
            <Group justify="space-between">
              <Button
                variant="subtle"
                color="gray"
                onClick={() => {
                  handleSetStepChemRecipe(materialModalStep.id, null)
                  setMaterialModalStepId(null)
                }}
              >
                No Material
              </Button>
              <Button onClick={() => setMaterialModalStepId(null)}>Done</Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Box>
  )
}
