import {
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core"
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconFlask,
  IconFolder,
  IconInfoCircle,
  IconSearch,
} from "@tabler/icons-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { type ImportFindings, supportingFilesFor } from "@/lib/importFindings"
import {
  allFilePaths,
  buildTree,
  filePathsUnder,
  type TreeNode,
} from "@/lib/importTree"
import type { ParseResult, ServerMeasurement } from "@/lib/parseMeasurements"
import { SectionLabel } from "../SectionLabel"

type Kind = "data" | "supporting" | "unsupported"

function kindOf(node: TreeNode, hasMeasurements: Set<string>): Kind {
  if (hasMeasurements.has(node.path)) return "data"
  if (node.recognized) return "supporting"
  return "unsupported"
}

const KIND_STYLE: Record<Kind, { color: string; label: string }> = {
  data: { color: "blue", label: "measurements" },
  supporting: { color: "grape", label: "supporting" },
  unsupported: { color: "gray", label: "unsupported" },
}

function TreeRow({
  node,
  depth,
  selected,
  expanded,
  focused,
  hasMeasurements,
  onToggleFile,
  onToggleFolder,
  onToggleExpand,
  onFocus,
}: {
  node: TreeNode
  depth: number
  selected: Set<string>
  expanded: Set<string>
  focused: string | null
  hasMeasurements: Set<string>
  onToggleFile: (path: string) => void
  onToggleFolder: (paths: string[]) => void
  onToggleExpand: (path: string) => void
  onFocus: (path: string) => void
}) {
  const files = node.directory ? filePathsUnder(node) : [node.path]
  const selectedCount = files.filter((p) => selected.has(p)).length
  const checked = node.directory
    ? selectedCount === files.length && files.length > 0
    : selected.has(node.path)
  const indeterminate =
    node.directory && selectedCount > 0 && selectedCount < files.length
  const isExpanded = expanded.has(node.path)
  const isFocused = focused === node.path
  const kind = node.directory ? null : kindOf(node, hasMeasurements)
  const style = kind ? KIND_STYLE[kind] : null

  return (
    <Box>
      <Group
        gap={6}
        wrap="nowrap"
        pl={depth * 16}
        py={2}
        style={{
          cursor: "pointer",
          borderRadius: 4,
          background: isFocused
            ? "var(--mantine-color-default-hover)"
            : undefined,
        }}
        onClick={() => {
          onFocus(node.path)
          if (node.directory) onToggleExpand(node.path)
          else onToggleFile(node.path)
        }}
      >
        {node.directory ? (
          isExpanded ? (
            <IconChevronDown size={14} />
          ) : (
            <IconChevronRight size={14} />
          )
        ) : (
          <Box w={14} />
        )}
        <Checkbox
          size="xs"
          checked={checked}
          indeterminate={indeterminate}
          aria-label={`Select ${node.path}`}
          onClick={(e) => e.stopPropagation()}
          onChange={() => {
            if (node.directory) onToggleFolder(files)
            else onToggleFile(node.path)
          }}
        />
        {node.directory ? (
          <IconFolder size={14} color="var(--mantine-color-gray-5)" />
        ) : (
          <IconFile size={14} color="var(--mantine-color-gray-5)" />
        )}
        <Text size="xs" style={{ flex: 1 }} truncate>
          {node.name}
        </Text>
        {!node.directory && style && (
          <Badge size="xs" variant="light" color={style.color}>
            {style.label}
          </Badge>
        )}
      </Group>
      {node.directory &&
        isExpanded &&
        node.children.map((c) => (
          <TreeRow
            key={c.path}
            node={c}
            depth={depth + 1}
            selected={selected}
            expanded={expanded}
            focused={focused}
            hasMeasurements={hasMeasurements}
            onToggleFile={onToggleFile}
            onToggleFolder={onToggleFolder}
            onToggleExpand={onToggleExpand}
            onFocus={onFocus}
          />
        ))}
    </Box>
  )
}

function filterTree(roots: TreeNode[], query: string): TreeNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return roots
  const match = (n: TreeNode): TreeNode | null => {
    if (!n.directory) {
      return n.name.toLowerCase().includes(q) ||
        n.path.toLowerCase().includes(q)
        ? n
        : null
    }
    const children = n.children
      .map(match)
      .filter((x): x is TreeNode => x !== null)
    if (children.length > 0 || n.name.toLowerCase().includes(q)) {
      return { ...n, children }
    }
    return null
  }
  return roots.map(match).filter((x): x is TreeNode => x !== null)
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function findNode(roots: TreeNode[], path: string): TreeNode | null {
  for (const n of roots) {
    if (n.path === path) return n
    if (n.directory) {
      const found = findNode(n.children, path)
      if (found) return found
    }
  }
  return null
}

function DetailMetric({
  label,
  value,
  unit,
}: {
  label: string
  value: number | null
  unit: string
}) {
  if (value == null) return null
  return (
    <Group justify="space-between" wrap="nowrap">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="xs" fw={600}>
        {value} {unit}
      </Text>
    </Group>
  )
}

/**
 * Step 2 — Explore & select. A two-panel layout: an expandable, selectable
 * archive tree on the left and scientific details of the focused node on the
 * right. Selections are complete original paths, never basenames.
 */
export function StepExplore({
  parseResult,
  selectedPaths,
  onSelectionChange,
  importFindings,
}: {
  parseResult: ParseResult
  selectedPaths: Set<string>
  onSelectionChange: (paths: Set<string>) => void
  importFindings: ImportFindings
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState("")
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const expandedInitRef = useRef(false)

  const inventory = parseResult.inventory
  const tree = useMemo(() => buildTree(inventory), [inventory])
  const allFiles = useMemo(() => allFilePaths(tree), [tree])
  const hasMeasurements = useMemo(
    () => new Set(parseResult.measurements.map((m) => m.source)),
    [parseResult.measurements],
  )
  const measurementsBySource = useMemo(() => {
    const map = new Map<string, ServerMeasurement[]>()
    for (const m of parseResult.measurements) {
      const arr = map.get(m.source) ?? []
      arr.push(m)
      map.set(m.source, arr)
    }
    return map
  }, [parseResult.measurements])
  const filtered = useMemo(() => filterTree(tree, query), [tree, query])

  // Expand the first top-level directory once, so the archive isn't collapsed.
  useEffect(() => {
    if (expandedInitRef.current || tree.length === 0) return
    const firstRoot = tree[0]
    if (firstRoot?.directory) setExpanded(new Set([firstRoot.path]))
    expandedInitRef.current = true
  }, [tree])

  const selectedMeasurements = parseResult.measurements.filter((m) =>
    selectedPaths.has(m.source),
  )
  const measurementCount = selectedMeasurements.length
  const jvCurveCount = selectedMeasurements.filter(
    (m) => (m.curve?.length ?? 0) > 0,
  ).length
  const curvePointCount = selectedMeasurements.reduce(
    (sum, m) => sum + (m.curve?.length ?? 0),
    0,
  )

  const toggleFile = (path: string) => {
    const next = new Set(selectedPaths)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    onSelectionChange(next)
  }
  const toggleFolder = (paths: string[]) => {
    const next = new Set(selectedPaths)
    const allSelected = paths.every((p) => next.has(p))
    for (const p of paths) {
      if (allSelected) next.delete(p)
      else next.add(p)
    }
    onSelectionChange(next)
  }
  const toggleExpand = (path: string) => {
    const next = new Set(expanded)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setExpanded(next)
  }
  const selectAll = () => onSelectionChange(new Set(allFiles))
  const selectNone = () => onSelectionChange(new Set())

  const allSelected =
    allFiles.length > 0 && selectedPaths.size === allFiles.length

  const focused = focusedPath ? findNode(tree, focusedPath) : null
  const focusedMeasurements = focusedPath
    ? (measurementsBySource.get(focusedPath) ?? [])
    : []
  const focusedSupporting =
    focusedPath && focused && !focused.directory
      ? supportingFilesFor(focusedPath, inventory)
      : []
  const focusedSummaryCoverage = focusedMeasurements.some(
    (m) => m.in_summary === true,
  )
  const focusedReference =
    focusedMeasurements.length > 0 &&
    importFindings.references.has(
      focusedMeasurements[0].device || focusedMeasurements[0].substrate_group,
    )

  return (
    <Group align="stretch" gap="md" wrap="nowrap">
      <Box
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Group gap="sm" wrap="wrap" mb="xs">
          <Tooltip
            label="Physical files from the archive that will be imported."
            withArrow
          >
            <Badge variant="light">
              {selectedPaths.size} / {allFiles.length} original file
              {allFiles.length === 1 ? "" : "s"}
            </Badge>
          </Tooltip>
          <Tooltip
            label="Parsed scientific records (a file can produce FW and RV)."
            withArrow
          >
            <Badge variant="light" color="blue">
              {measurementCount} measurement{measurementCount === 1 ? "" : "s"}
            </Badge>
          </Tooltip>
          <Tooltip label="Measurements that carry a raw JV sweep." withArrow>
            <Badge variant="light" color="cyan">
              {jvCurveCount} JV curve{jvCurveCount === 1 ? "" : "s"}
            </Badge>
          </Tooltip>
          <Tooltip
            label="Total raw voltage/current points across the selected curves."
            withArrow
          >
            <Badge variant="light" color="teal">
              {curvePointCount} curve point{curvePointCount === 1 ? "" : "s"}
            </Badge>
          </Tooltip>
          {importFindings.attention > 0 && (
            <Tooltip
              label="Scientific findings that need your attention."
              withArrow
            >
              <Badge
                variant="light"
                color="yellow"
                leftSection={<IconAlertTriangle size={12} />}
              >
                {importFindings.attention} need attention
              </Badge>
            </Tooltip>
          )}
          {importFindings.info > 0 && (
            <Tooltip
              label="Informational notes (e.g. missing metrics)."
              withArrow
            >
              <Badge
                variant="light"
                color="gray"
                leftSection={<IconInfoCircle size={12} />}
              >
                {importFindings.info} note{importFindings.info === 1 ? "" : "s"}
              </Badge>
            </Tooltip>
          )}
          {importFindings.references.size > 0 && (
            <Tooltip
              label="Reference samples recognized by their label."
              withArrow
            >
              <Badge
                variant="light"
                color="violet"
                leftSection={<IconFlask size={12} />}
              >
                {importFindings.references.size} reference
                {importFindings.references.size === 1 ? "" : "s"}
              </Badge>
            </Tooltip>
          )}
        </Group>

        <Group gap="xs" mb="xs">
          <TextInput
            size="xs"
            placeholder="Filter files…"
            leftSection={<IconSearch size={14} />}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button
            variant="subtle"
            size="xs"
            onClick={selectAll}
            disabled={allSelected}
          >
            Select all
          </Button>
          <Button
            variant="subtle"
            size="xs"
            onClick={selectNone}
            disabled={selectedPaths.size === 0}
          >
            Deselect all
          </Button>
        </Group>

        <ScrollArea.Autosize mah={420}>
          <Stack gap={0}>
            {filtered.length === 0 ? (
              <Text size="xs" c="dimmed">
                No files match the filter.
              </Text>
            ) : (
              filtered.map((node) => (
                <TreeRow
                  key={node.path}
                  node={node}
                  depth={0}
                  selected={selectedPaths}
                  expanded={expanded}
                  focused={focusedPath}
                  hasMeasurements={hasMeasurements}
                  onToggleFile={toggleFile}
                  onToggleFolder={toggleFolder}
                  onToggleExpand={toggleExpand}
                  onFocus={setFocusedPath}
                />
              ))
            )}
          </Stack>
        </ScrollArea.Autosize>

        <Text size="xs" c="dimmed" mt="xs">
          Deselect files to import only part of the archive. Supporting and
          unsupported files can be included or left out.
        </Text>
      </Box>

      <Box
        style={{
          width: 320,
          flexShrink: 0,
          borderLeft: "1px solid var(--mantine-color-default-border)",
          paddingLeft: 16,
        }}
      >
        <SectionLabel>Details</SectionLabel>
        {!focused ? (
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap">
              <Text size="xs" c="dimmed">
                Files
              </Text>
              <Text size="xs" fw={600}>
                {parseResult.original_file_count}
              </Text>
            </Group>
            <Group justify="space-between" wrap="nowrap">
              <Text size="xs" c="dimmed">
                Recognized
              </Text>
              <Text size="xs" fw={600}>
                {parseResult.recognized_file_count}
              </Text>
            </Group>
            <Group justify="space-between" wrap="nowrap">
              <Text size="xs" c="dimmed">
                Measurements
              </Text>
              <Text size="xs" fw={600}>
                {parseResult.measurements.length}
              </Text>
            </Group>
            <Divider />
            <Text size="xs" fw={600}>
              Inspection
            </Text>
            {importFindings.attention > 0 && (
              <Text size="xs" c="yellow.7">
                {importFindings.attention} finding
                {importFindings.attention === 1 ? "" : "s"} need
                {importFindings.attention === 1 ? "s" : ""} attention
              </Text>
            )}
            {importFindings.info > 0 && (
              <Text size="xs" c="dimmed">
                {importFindings.info} informational note
                {importFindings.info === 1 ? "" : "s"}
              </Text>
            )}
            {importFindings.references.size > 0 && (
              <Text size="xs" c="violet.7">
                Reference sample
                {importFindings.references.size === 1 ? "" : "s"}:{" "}
                {[...importFindings.references].join(", ")}
              </Text>
            )}
            <Text size="xs" c="dimmed">
              Select a file or folder in the tree to see its scientific details
              and its related supporting files.
            </Text>
          </Stack>
        ) : (
          <Stack gap="xs">
            <Group gap={6} wrap="nowrap">
              {focused.directory ? (
                <IconFolder size={16} color="var(--mantine-color-gray-5)" />
              ) : (
                <IconFile size={16} color="var(--mantine-color-gray-5)" />
              )}
              <Text size="sm" fw={600} truncate>
                {focused.name}
              </Text>
            </Group>
            <Text size="xs" c="dimmed">
              {focused.path}
            </Text>
            <Divider />
            {focused.directory ? (
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    Files
                  </Text>
                  <Text size="xs" fw={600}>
                    {filePathsUnder(focused).length}
                  </Text>
                </Group>
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    Measurements
                  </Text>
                  <Text size="xs" fw={600}>
                    {
                      filePathsUnder(focused).filter((p) =>
                        hasMeasurements.has(p),
                      ).length
                    }
                  </Text>
                </Group>
              </Stack>
            ) : (
              <Stack gap={4}>
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    Size
                  </Text>
                  <Text size="xs" fw={600}>
                    {fmtBytes(focused.size)}
                  </Text>
                </Group>
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed">
                    Type
                  </Text>
                  <Badge
                    size="xs"
                    variant="light"
                    color={KIND_STYLE[kindOf(focused, hasMeasurements)].color}
                  >
                    {KIND_STYLE[kindOf(focused, hasMeasurements)].label}
                  </Badge>
                </Group>
                {focusedSummaryCoverage && (
                  <Text size="xs" c="dimmed">
                    Referenced by a JV Summary file.
                  </Text>
                )}
                {focusedReference && (
                  <Text size="xs" c="violet.7">
                    Reference sample.
                  </Text>
                )}
                {focusedSupporting.length > 0 && (
                  <Stack gap={2} mt={2}>
                    <Text size="xs" c="dimmed">
                      Supporting files
                    </Text>
                    {focusedSupporting.map((p) => (
                      <Text key={p} size="xs" truncate>
                        {p.split("/").pop()}
                      </Text>
                    ))}
                  </Stack>
                )}
                {focusedMeasurements.map((m, i) => {
                  const key = `${m.direction ?? "?"}-${i}`
                  return (
                    <Stack key={key} gap={2} mt={4}>
                      <Group gap={6} wrap="nowrap">
                        <Text size="xs" fw={600}>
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
                      </Group>
                      <DetailMetric label="Efficiency" value={m.eff} unit="%" />
                      <DetailMetric label="Voc" value={m.voc} unit="V" />
                      <DetailMetric label="Jsc" value={m.jsc} unit="mA/cm²" />
                      <DetailMetric label="FF" value={m.ff} unit="%" />
                      <DetailMetric
                        label="Curve points"
                        value={m.curve ? m.curve.length : null}
                        unit="pts"
                      />
                    </Stack>
                  )
                })}
                {focusedMeasurements.length === 0 && (
                  <Text size="xs" c="dimmed">
                    No parsed measurements in this file.
                  </Text>
                )}
              </Stack>
            )}
          </Stack>
        )}
      </Box>
    </Group>
  )
}
