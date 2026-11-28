import {
  Alert,
  Badge,
  Button,
  Code,
  Divider,
  Group,
  List,
  Stack,
  Text,
} from "@mantine/core"
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCheck,
  IconInfoCircle,
} from "@tabler/icons-react"
import type { ImportFinding, ImportFindings } from "@/lib/importFindings"
import type { ProposedGroup } from "@/lib/importGrouping"
import type { ParseResult } from "@/lib/parseMeasurements"
import type { Experiment } from "@/store/AppContext"
import { SectionLabel } from "../SectionLabel"

function dedupeFindings(findings: ImportFinding[]): ImportFinding[] {
  const seen = new Set<string>()
  const out: ImportFinding[] = []
  for (const f of findings) {
    const k = `${f.type}|${f.title}|${f.detail}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
  }
  return out
}

function shortSource(source: string): string {
  const parts = source.replace(/\\/g, "/").split("/")
  return parts.slice(-1)[0] || source
}

/**
 * Step 4 — Review & import. Summarize exactly what will be persisted before the
 * explicit confirmation. Blocking problems are separated from non-blocking
 * scientific notes and unsupported data.
 */
export function StepReview({
  parseResult,
  measurementCount,
  jvCurveCount,
  curvePointCount,
  selectedFileCount,
  groups,
  unassignedCount,
  skippedCount,
  deselectedCount,
  duplicateCount,
  destinationMode,
  destination,
  newExperimentName,
  importFindings,
  onReveal,
}: {
  parseResult: ParseResult
  measurementCount: number
  jvCurveCount: number
  curvePointCount: number
  selectedFileCount: number
  groups: ProposedGroup[]
  unassignedCount: number
  skippedCount: number
  deselectedCount: number
  duplicateCount: number
  destinationMode: "existing" | "new"
  destination: Experiment | null
  newExperimentName: string
  importFindings: ImportFindings
  onReveal: (finding: ImportFinding) => void
}) {
  const destinationLabel =
    destinationMode === "new"
      ? `“${newExperimentName.trim() || "Imported Experiment"}”`
      : `“${destination?.name ?? "…"}”`
  const warnings = parseResult.warnings ?? []

  return (
    <Stack gap="md">
      <Alert color="blue" variant="light" icon={<IconCheck size={16} />}>
        {destinationMode === "new" ? (
          <Text size="sm">
            A new experiment {destinationLabel} will be created from the
            imported data, with the selected measurements added to it.
          </Text>
        ) : (
          <Text size="sm">
            The selected measurements will be added to the existing experiment{" "}
            {destinationLabel}.
          </Text>
        )}
      </Alert>

      <Group gap="sm" wrap="wrap">
        <Badge variant="light" color="blue">
          {measurementCount} measurement{measurementCount === 1 ? "" : "s"}
        </Badge>
        <Badge variant="light" color="cyan">
          {jvCurveCount} JV curve{jvCurveCount === 1 ? "" : "s"}
        </Badge>
        <Badge variant="light" color="teal">
          {curvePointCount} curve point{curvePointCount === 1 ? "" : "s"}
        </Badge>
        <Badge variant="light">
          {selectedFileCount} original file
          {selectedFileCount === 1 ? "" : "s"}
        </Badge>
        <Badge variant="light" color="indigo">
          {groups.length} device group{groups.length === 1 ? "" : "s"}
        </Badge>
        {unassignedCount > 0 && (
          <Badge variant="light" color="gray">
            {unassignedCount} unassigned
          </Badge>
        )}
      </Group>

      {groups.length > 0 && (
        <Stack gap={4}>
          <SectionLabel>Device groups</SectionLabel>
          {groups.map((g) => (
            <Group key={g.id} gap={6} wrap="nowrap">
              <Text size="sm">{g.name || "Unnamed group"}</Text>
              <Badge size="xs" variant="outline">
                {g.memberKeys.length} record
                {g.memberKeys.length === 1 ? "" : "s"}
              </Badge>
              {g.assignedSubstrateId && (
                <Text size="xs" c="dimmed">
                  → assigned to substrate
                </Text>
              )}
            </Group>
          ))}
        </Stack>
      )}

      {(importFindings.attention > 0 || importFindings.info > 0) && (
        <Stack gap={4}>
          <SectionLabel>Scientific review</SectionLabel>
          {importFindings.attention > 0 && (
            <Alert
              color="yellow"
              variant="light"
              icon={<IconAlertTriangle size={16} />}
              title={`${importFindings.attention} finding${
                importFindings.attention === 1 ? "" : "s"
              } need${importFindings.attention === 1 ? "s" : ""} attention`}
            >
              <List size="xs">
                {dedupeFindings(
                  importFindings.findings.filter(
                    (f) => f.severity === "attention",
                  ),
                )
                  .slice(0, 8)
                  .map((f) => (
                    <List.Item key={`${f.type}|${f.title}|${f.detail}`}>
                      <Text size="xs" fw={600} span>
                        {f.title}:{" "}
                      </Text>
                      {f.detail}
                      <Group gap={4} mt={2}>
                        {f.sources.slice(0, 3).map((s) => (
                          <Code key={s} fz={10} block={false}>
                            {shortSource(s)}
                          </Code>
                        ))}
                        {f.sources.length > 3 && (
                          <Text size="xs" c="dimmed" span>
                            +{f.sources.length - 3} more
                          </Text>
                        )}
                        <Button
                          size="xs"
                          variant="subtle"
                          leftSection={<IconArrowLeft size={12} />}
                          onClick={() => onReveal(f)}
                        >
                          Review in Organize
                        </Button>
                      </Group>
                    </List.Item>
                  ))}
                {importFindings.attention > 8 && (
                  <List.Item>
                    <Text size="xs" c="dimmed">
                      …and {importFindings.attention - 8} more.
                    </Text>
                  </List.Item>
                )}
              </List>
            </Alert>
          )}
          {importFindings.info > 0 && (
            <Text size="xs" c="dimmed">
              {importFindings.info} informational note
              {importFindings.info === 1 ? "" : "s"} (e.g. missing metrics).
            </Text>
          )}
          {importFindings.references.size > 0 && (
            <Text size="xs" c="violet.7">
              Reference sample{importFindings.references.size === 1 ? "" : "s"}:{" "}
              {[...importFindings.references].join(", ")}
            </Text>
          )}
        </Stack>
      )}

      {duplicateCount > 0 && (
        <Alert
          color="yellow"
          variant="light"
          icon={<IconAlertTriangle size={16} />}
        >
          <Text size="sm">
            {duplicateCount} record{duplicateCount === 1 ? "" : "s"} share the
            same source and scan direction as measurements already in this
            experiment. You will be asked to confirm before they are added.
          </Text>
        </Alert>
      )}

      {deselectedCount > 0 && (
        <Text size="sm">
          <strong>
            {deselectedCount} file{deselectedCount === 1 ? "" : "s"}
          </strong>{" "}
          will not be imported (left out in the explorer).
        </Text>
      )}

      {skippedCount > 0 && (
        <Alert
          color="yellow"
          variant="light"
          icon={<IconAlertTriangle size={16} />}
          title="Unsupported data"
        >
          <Text size="sm">
            {skippedCount} file{skippedCount === 1 ? "" : "s"} could not be
            parsed and will not produce measurements.
          </Text>
        </Alert>
      )}

      {warnings.length > 0 && (
        <Alert
          color="gray"
          variant="light"
          icon={<IconInfoCircle size={16} />}
          title="Notes"
        >
          <List size="xs">
            {warnings.map((w) => (
              <List.Item key={w}>
                <Code>{w}</Code>
              </List.Item>
            ))}
          </List>
        </Alert>
      )}

      {measurementCount === 0 && (
        <Alert
          color="red"
          variant="light"
          icon={<IconAlertTriangle size={16} />}
          title="Nothing to import"
        >
          No measurements are selected. Go back and select at least one
          recognized measurement file.
        </Alert>
      )}

      <Divider />
      <Text size="xs" c="dimmed">
        Scientific review, fabrication details and NOMAD preparation can be
        completed later from the Results page. Importing never triggers a NOMAD
        upload.
      </Text>
    </Stack>
  )
}
