import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Code,
  Collapse,
  Group,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core"
import {
  IconChevronDown,
  IconChevronRight,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react"
import { useMemo, useState } from "react"
import {
  type GroupingMode,
  measurementKey,
  type ProposedGroup,
} from "@/lib/importGrouping"
import type { ServerMeasurement } from "@/lib/parseMeasurements"
import type { Experiment, Substrate } from "@/store/AppContext"
import { SectionLabel } from "../SectionLabel"

function shortSource(source: string): string {
  const parts = source.replace(/\\/g, "/").split("/")
  return parts.slice(-1)[0] || source
}

/**
 * Step 3 — Organize. Choose the destination experiment and propose/refine
 * device groups. Groups are shown as compact, expandable sections; groupings
 * are organizational proposals, not scientific facts.
 */
export function StepOrganize({
  measurements,
  groupingMode,
  groups,
  assignment,
  destinationMode,
  destinationId,
  newExperimentName,
  experiments,
  substrates,
  actions,
  onDestinationModeChange,
  onDestinationIdChange,
  onNewExperimentNameChange,
}: {
  measurements: ServerMeasurement[]
  groupingMode: GroupingMode
  groups: ProposedGroup[]
  assignment: Map<string, string | null>
  destinationMode: "existing" | "new"
  destinationId: string | null
  newExperimentName: string
  experiments: Experiment[]
  substrates: Substrate[]
  actions: {
    applyGroupingMode(mode: GroupingMode): void
    renameGroup(id: string, name: string): void
    createGroup(name: string): void
    removeGroup(id: string): void
    assign(key: string, groupId: string | null): void
    setSubstrate(groupId: string, substrateId: string | null): void
  }
  onDestinationModeChange(mode: "existing" | "new"): void
  onDestinationIdChange(id: string | null): void
  onNewExperimentNameChange(name: string): void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const measurementsByKey = useMemo(() => {
    const map = new Map<string, ServerMeasurement>()
    for (const m of measurements) map.set(measurementKey(m), m)
    return map
  }, [measurements])

  const groupOptions = [
    ...groups.map((g) => ({ value: g.id, label: g.name || "Unnamed group" })),
    { value: "__unassigned__", label: "Unassigned" },
  ]
  const unassignedKeys = measurements
    .map(measurementKey)
    .filter((k) => (assignment.get(k) ?? null) == null)

  const toggle = (id: string) => {
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setExpanded(next)
  }

  const renderMeasurement = (key: string) => {
    const m = measurementsByKey.get(key)
    if (!m) return null
    const gid = assignment.get(key) ?? null
    return (
      <Group key={key} gap={6} wrap="nowrap" py={2}>
        <Tooltip label={m.source} withArrow multiline maw={480}>
          <Code fz="xs" block={false}>
            {shortSource(m.source)}
          </Code>
        </Tooltip>
        <Text size="xs" c="dimmed">
          {m.device || m.filename}
        </Text>
        {m.direction && (
          <Badge
            size="xs"
            variant="outline"
            color={m.direction === "FW" ? "cyan" : "grape"}
          >
            {m.direction}
          </Badge>
        )}
        <Select
          size="xs"
          w={150}
          ml="auto"
          data={groupOptions}
          value={gid ?? "__unassigned__"}
          onChange={(v) =>
            actions.assign(key, v === "__unassigned__" || v == null ? null : v)
          }
        />
      </Group>
    )
  }

  return (
    <Stack gap="md">
      <Box>
        <SectionLabel>Import destination</SectionLabel>
        <SegmentedControl
          value={destinationMode}
          onChange={(v) => onDestinationModeChange(v as "existing" | "new")}
          data={[
            { label: "New experiment", value: "new" },
            { label: "Existing experiment", value: "existing" },
          ]}
          mb="sm"
        />
        {destinationMode === "new" ? (
          <Stack gap={4}>
            <TextInput
              label="Experiment name"
              placeholder="Imported Experiment"
              value={newExperimentName}
              onChange={(e) => onNewExperimentNameChange(e.currentTarget.value)}
            />
            <Text size="xs" c="dimmed">
              The new experiment is created directly from your data. Original
              files are kept and linked to each measurement.
            </Text>
          </Stack>
        ) : experiments.length === 0 ? (
          <Text size="sm" c="yellow.6">
            No experiments yet — switch to “New experiment”.
          </Text>
        ) : (
          <Select
            label="Import into experiment"
            placeholder="Choose an experiment…"
            searchable
            data={experiments.map((e) => ({
              value: e.id,
              label: e.name || "Untitled",
            }))}
            value={destinationId}
            onChange={onDestinationIdChange}
          />
        )}
      </Box>

      <Box>
        <SectionLabel>Device grouping</SectionLabel>
        <SegmentedControl
          value={groupingMode}
          onChange={(v) => actions.applyGroupingMode(v as GroupingMode)}
          data={[
            { label: "Device labels", value: "device" },
            { label: "Parent folders", value: "folder" },
            { label: "Single group", value: "single" },
            { label: "Manual", value: "manual" },
          ]}
          mb="sm"
        />
        <Text size="xs" c="dimmed">
          Grouping is an organizational proposal — it does not assert physical
          devices or scientific identities.
        </Text>
      </Box>

      <Box>
        <SectionLabel>Groups</SectionLabel>
        <Stack gap="xs">
          {groups.length === 0 && (
            <Text size="xs" c="dimmed">
              No groups yet — measurements are unassigned. Use “New group” or
              assign them from the Unassigned section below.
            </Text>
          )}
          {groups.map((g) => {
            const isOpen = expanded.has(g.id)
            return (
              <Paper key={g.id} withBorder p="xs">
                <Group gap="xs" wrap="nowrap">
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    onClick={() => toggle(g.id)}
                    aria-label={isOpen ? "Collapse group" : "Expand group"}
                  >
                    {isOpen ? (
                      <IconChevronDown size={14} />
                    ) : (
                      <IconChevronRight size={14} />
                    )}
                  </ActionIcon>
                  <TextInput
                    size="xs"
                    style={{ flex: 1 }}
                    value={g.name}
                    onChange={(e) =>
                      actions.renameGroup(g.id, e.currentTarget.value)
                    }
                  />
                  <Badge size="sm" variant="light">
                    {g.memberKeys.length}
                  </Badge>
                  {substrates.length > 0 && (
                    <Select
                      size="xs"
                      w={170}
                      placeholder="Substrate"
                      clearable
                      data={substrates.map((s) => ({
                        value: s.id,
                        label: s.name,
                      }))}
                      value={g.assignedSubstrateId ?? null}
                      onChange={(v) => actions.setSubstrate(g.id, v)}
                    />
                  )}
                  <Tooltip
                    label="Remove group (members become unassigned)"
                    withArrow
                  >
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="red"
                      onClick={() => actions.removeGroup(g.id)}
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
                <Collapse in={isOpen}>
                  <Stack gap={0} mt="xs">
                    {g.memberKeys.map(renderMeasurement)}
                  </Stack>
                </Collapse>
              </Paper>
            )
          })}
          <Button
            size="xs"
            variant="light"
            leftSection={<IconPlus size={14} />}
            onClick={() => actions.createGroup("New group")}
          >
            New group
          </Button>
        </Stack>
      </Box>

      {unassignedKeys.length > 0 && (
        <Box>
          <SectionLabel>Unassigned</SectionLabel>
          <Paper withBorder p="xs">
            <Stack gap={0}>{unassignedKeys.map(renderMeasurement)}</Stack>
          </Paper>
        </Box>
      )}
    </Stack>
  )
}
