import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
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
  IconArrowRight,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconLink,
  IconPlus,
  IconRestore,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import {
  type ConsolidationProposal,
  type GroupEvidence,
  type GroupingMode,
  groupEvidence,
  measurementKey,
  type ProposedGroup,
  sampleLabel,
} from "@/lib/importGrouping"
import type { ServerMeasurement } from "@/lib/parseMeasurements"
import type { Experiment, Substrate } from "@/store/AppContext"
import { SectionLabel } from "../SectionLabel"

function shortSource(source: string): string {
  const parts = source.replace(/\\/g, "/").split("/")
  return parts.slice(-1)[0] || source
}

function evidenceText(ev: GroupEvidence): string | null {
  const parts: string[] = []
  if (ev.acquisitions > 1) parts.push(`${ev.acquisitions} acquisitions`)
  if (ev.folders.length > 1) parts.push(`${ev.folders.length} folders`)
  if (ev.sequences.length > 1)
    parts.push(
      `sequences ${ev.sequences[0]}–${ev.sequences[ev.sequences.length - 1]}`,
    )
  if (ev.cells.length > 1) parts.push(`cells ${ev.cells.join(", ")}`)
  if (ev.positions.length > 1)
    parts.push(`positions ${ev.positions.join(", ")}`)
  return parts.length ? parts.join(" · ") : null
}

/**
 * Step 3 — Organize. A read-only "Recommended organization" is the default; the
 * destination and a collapsible "Edit organization" section hold the manual
 * tools. Groupings are organizational proposals, never scientific facts.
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
  consolidations,
  ambiguities,
  revealSources,
  onClearReveal,
  onResetToRecommended,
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
  consolidations: ConsolidationProposal[]
  ambiguities: ConsolidationProposal[]
  revealSources: Set<string> | null
  onClearReveal: () => void
  onResetToRecommended: () => void
  actions: {
    applyGroupingMode(mode: GroupingMode): void
    renameGroup(id: string, name: string): void
    createGroup(name: string): void
    removeGroup(id: string): void
    assign(key: string, groupId: string | null): void
    setSubstrate(groupId: string, substrateId: string | null): void
    consolidate(proposal: ConsolidationProposal): void
    batchAssign(keys: string[], targetGroupId: string | null): void
  }
  onDestinationModeChange(mode: "existing" | "new"): void
  onDestinationIdChange(id: string | null): void
  onNewExperimentNameChange(name: string): void
}) {
  const [editOpen, setEditOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState("")
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set())
  const [batchTarget, setBatchTarget] = useState<string | null>(null)
  const measurementsByKey = useMemo(() => {
    const map = new Map<string, ServerMeasurement>()
    for (const m of measurements) map.set(measurementKey(m), m)
    return map
  }, [measurements])

  const evidenceByGroup = useMemo(() => {
    const map = new Map<string, GroupEvidence>()
    for (const g of groups) {
      const members = g.memberKeys
        .map((k) => measurementsByKey.get(k))
        .filter((m): m is ServerMeasurement => !!m)
      map.set(g.id, groupEvidence(members))
    }
    return map
  }, [groups, measurementsByKey])

  const samplesByGroup = useMemo(() => {
    const map = new Map<string, { label: string; keys: string[] }[]>()
    for (const g of groups) {
      const bySample = new Map<string, string[]>()
      for (const k of g.memberKeys) {
        const m = measurementsByKey.get(k)
        if (!m) continue
        const label = sampleLabel(m)
        const arr = bySample.get(label) ?? []
        arr.push(k)
        bySample.set(label, arr)
      }
      map.set(
        g.id,
        [...bySample.entries()].map(([label, keys]) => ({ label, keys })),
      )
    }
    return map
  }, [groups, measurementsByKey])

  const totalSamples = useMemo(
    () => new Set(measurements.map(sampleLabel)).size,
    [measurements],
  )

  const revealActive = revealSources !== null
  const isRevealed = (source: string | undefined): boolean =>
    !!source && revealSources?.has(source) === true

  // Auto-expand groups containing revealed measurements.
  useEffect(() => {
    if (!revealActive) return
    const toExpand = new Set<string>()
    for (const g of groups) {
      if (
        g.memberKeys.some((k) =>
          revealSources?.has(measurementsByKey.get(k)?.source ?? ""),
        )
      )
        toExpand.add(g.id)
    }
    setExpanded(toExpand)
  }, [revealSources, groups, measurementsByKey, revealActive])

  const matchesSearch = (key: string): boolean => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    const m = measurementsByKey.get(key)
    if (!m) return true
    return (
      (m.source ?? "").toLowerCase().includes(q) ||
      (m.device ?? "").toLowerCase().includes(q) ||
      (m.filename ?? "").toLowerCase().includes(q)
    )
  }

  const visibleKeys = (keys: string[]): string[] => {
    let ks = keys.filter(matchesSearch)
    if (revealActive)
      ks = ks.filter((k) => isRevealed(measurementsByKey.get(k)?.source))
    return ks
  }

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

  const toggleGroupSelection = (id: string) => {
    const next = new Set(selectedGroups)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedGroups(next)
  }

  const selectedKeys = groups
    .filter((g) => selectedGroups.has(g.id))
    .flatMap((g) => g.memberKeys)
  const canBatchMove = selectedGroups.size > 0 && batchTarget != null
  const doBatchMove = () => {
    if (!canBatchMove) return
    actions.batchAssign(selectedKeys, batchTarget)
    setSelectedGroups(new Set())
    setBatchTarget(null)
  }

  const renderReadOnlyMeasurement = (key: string) => {
    const m = measurementsByKey.get(key)
    if (!m) return null
    const revealed = isRevealed(m.source)
    return (
      <Group
        key={key}
        gap={6}
        wrap="nowrap"
        py={2}
        px={4}
        style={{
          borderRadius: 4,
          background: revealed
            ? "var(--mantine-color-yellow-light)"
            : undefined,
        }}
      >
        <Code fz="xs" block={false}>
          {shortSource(m.source)}
        </Code>
        {m.direction && (
          <Badge
            size="xs"
            variant="outline"
            color={m.direction === "FW" ? "cyan" : "grape"}
          >
            {m.direction}
          </Badge>
        )}
      </Group>
    )
  }

  const renderMeasurement = (key: string) => {
    const m = measurementsByKey.get(key)
    if (!m) return null
    const gid = assignment.get(key) ?? null
    const revealed = isRevealed(m.source)
    return (
      <Group
        key={key}
        gap={6}
        wrap="nowrap"
        py={2}
        px={4}
        style={{
          borderRadius: 4,
          background: revealed
            ? "var(--mantine-color-yellow-light)"
            : undefined,
        }}
      >
        <Tooltip label={m.source} withArrow multiline maw={480}>
          <Code fz="xs" block={false}>
            {shortSource(m.source)}
          </Code>
        </Tooltip>
        <Text size="xs" c="dimmed">
          {sampleLabel(m)}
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
        <SectionLabel>Recommended organization</SectionLabel>
        <Group gap="sm" wrap="wrap" mb="xs">
          <Badge variant="light" color="indigo">
            {groups.length} experimental group{groups.length === 1 ? "" : "s"}
          </Badge>
          <Badge variant="light">
            {totalSamples} sample{totalSamples === 1 ? "" : "s"}
          </Badge>
          <Badge variant="light" color="blue">
            {measurements.length} measurement record
            {measurements.length === 1 ? "" : "s"}
          </Badge>
        </Group>
        <Text size="xs" c="dimmed" mb="xs">
          Devices are grouped by experimental identity; distinct cells and
          samples stay separate within each group. Nothing is merged silently.
        </Text>

        {ambiguities.length > 0 && (
          <Paper
            withBorder
            p="xs"
            mb="xs"
            style={{ borderColor: "var(--mantine-color-yellow-5)" }}
          >
            <Text size="xs" fw={600} c="yellow.7">
              Unresolved identities
            </Text>
            <Stack gap={2} mt={4}>
              {ambiguities.map((a) => (
                <Group key={a.id} gap={6} wrap="nowrap">
                  <Text size="xs">
                    {a.rawLabels.join(" and ")} → “{a.name}”
                  </Text>
                  <Text size="xs" c="dimmed">
                    may be the same sample — review in Edit organization.
                  </Text>
                </Group>
              ))}
            </Stack>
          </Paper>
        )}

        <Stack gap="xs">
          {groups.length === 0 && (
            <Text size="xs" c="dimmed">
              No groups yet.
            </Text>
          )}
          {groups.map((g) => {
            const isOpen = expanded.has(g.id)
            const ev = evidenceByGroup.get(g.id)
            const evText = ev ? evidenceText(ev) : null
            const samples = samplesByGroup.get(g.id) ?? []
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
                  <Text size="sm" fw={600} style={{ flex: 1 }} truncate>
                    {g.name}
                  </Text>
                  <Badge size="sm" variant="outline">
                    {samples.length} sample{samples.length === 1 ? "" : "s"}
                  </Badge>
                  <Badge size="sm" variant="light">
                    {g.memberKeys.length} record
                    {g.memberKeys.length === 1 ? "" : "s"}
                  </Badge>
                </Group>
                {evText && (
                  <Text size="xs" c="dimmed" mt={2} ml={30}>
                    {evText}
                  </Text>
                )}
                <Collapse in={isOpen}>
                  <Stack gap="xs" mt="xs" ml={30}>
                    {samples.map((s) => (
                      <Stack key={s.label} gap={0}>
                        <Text size="xs" fw={600} c="dimmed">
                          {s.label}
                        </Text>
                        {visibleKeys(s.keys).map(renderReadOnlyMeasurement)}
                      </Stack>
                    ))}
                  </Stack>
                </Collapse>
              </Paper>
            )
          })}
        </Stack>
      </Box>

      <Box>
        <Button
          variant="subtle"
          size="xs"
          leftSection={<IconEdit size={14} />}
          onClick={() => setEditOpen((v) => !v)}
        >
          {editOpen ? "Hide" : "Edit"} organization
        </Button>
        {editOpen && (
          <Stack gap="md" mt="sm">
            <Box>
              <SectionLabel>Grouping</SectionLabel>
              <SegmentedControl
                value={groupingMode}
                onChange={(v) => actions.applyGroupingMode(v as GroupingMode)}
                data={[
                  { label: "Recommended", value: "recommended" },
                  { label: "Device labels", value: "device" },
                  { label: "Parent folders", value: "folder" },
                  { label: "Single group", value: "single" },
                  { label: "Manual", value: "manual" },
                ]}
                mb="sm"
              />
              <Group gap="xs">
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconRestore size={14} />}
                  onClick={onResetToRecommended}
                >
                  Reset to recommended
                </Button>
              </Group>
            </Box>

            {consolidations.length > 0 && (
              <Box>
                <SectionLabel>Suggested merges</SectionLabel>
                <Stack gap="xs">
                  {consolidations.map((c) => (
                    <Paper key={c.id} withBorder p="xs">
                      <Group gap="xs" wrap="nowrap">
                        <IconLink
                          size={14}
                          color="var(--mantine-color-violet-6)"
                        />
                        <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                          <Text size="xs" fw={600}>
                            {c.rawLabels.join("  +  ")} → {c.name}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {c.evidence} · {c.memberKeys.length} record
                            {c.memberKeys.length === 1 ? "" : "s"}
                          </Text>
                        </Stack>
                        <Button
                          size="xs"
                          variant="light"
                          color="violet"
                          onClick={() => actions.consolidate(c)}
                        >
                          Merge
                        </Button>
                      </Group>
                    </Paper>
                  ))}
                </Stack>
              </Box>
            )}

            <Box>
              <SectionLabel>Groups</SectionLabel>
              <TextInput
                size="xs"
                placeholder="Search measurements…"
                leftSection={<IconSearch size={14} />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                mb="xs"
              />
              {revealActive && (
                <Group gap="xs" mb="xs">
                  <Badge variant="light" color="yellow">
                    Focusing on {revealSources?.size ?? 0} source file
                    {(revealSources?.size ?? 0) === 1 ? "" : "s"}
                  </Badge>
                  <Button size="xs" variant="subtle" onClick={onClearReveal}>
                    Clear focus
                  </Button>
                </Group>
              )}
              {selectedGroups.size > 0 && (
                <Paper withBorder p="xs" mb="xs">
                  <Group gap="xs" wrap="nowrap">
                    <Text size="xs" fw={600}>
                      {selectedGroups.size} group
                      {selectedGroups.size === 1 ? "" : "s"} ·{" "}
                      {selectedKeys.length} record
                      {selectedKeys.length === 1 ? "" : "s"}
                    </Text>
                    <Select
                      size="xs"
                      style={{ flex: 1 }}
                      placeholder="Move into…"
                      searchable
                      data={groups
                        .filter((g) => !selectedGroups.has(g.id))
                        .map((g) => ({
                          value: g.id,
                          label: g.name || "Unnamed group",
                        }))}
                      value={batchTarget}
                      onChange={setBatchTarget}
                    />
                    <Button
                      size="xs"
                      variant="light"
                      rightSection={<IconArrowRight size={14} />}
                      disabled={!canBatchMove}
                      onClick={doBatchMove}
                    >
                      Move
                    </Button>
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      onClick={() => setSelectedGroups(new Set())}
                      aria-label="Clear selection"
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Group>
                </Paper>
              )}
              <Stack gap="xs">
                {groups.map((g) => {
                  const isOpen = expanded.has(g.id)
                  return (
                    <Paper key={g.id} withBorder p="xs">
                      <Group gap="xs" wrap="nowrap">
                        <Checkbox
                          size="xs"
                          checked={selectedGroups.has(g.id)}
                          onChange={() => toggleGroupSelection(g.id)}
                          aria-label={`Select group ${g.name}`}
                        />
                        <ActionIcon
                          size="sm"
                          variant="subtle"
                          onClick={() => toggle(g.id)}
                          aria-label={
                            isOpen ? "Collapse group" : "Expand group"
                          }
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
                          {visibleKeys(g.memberKeys).map(renderMeasurement)}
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
          </Stack>
        )}
      </Box>

      {unassignedKeys.length > 0 && (
        <Box>
          <SectionLabel>Unassigned</SectionLabel>
          <Paper withBorder p="xs">
            <Stack gap={0}>
              {visibleKeys(unassignedKeys).map(renderMeasurement)}
            </Stack>
          </Paper>
        </Box>
      )}
    </Stack>
  )
}
