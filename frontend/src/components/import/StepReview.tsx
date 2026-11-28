import {
  Alert,
  Badge,
  Code,
  Divider,
  Group,
  List,
  Stack,
  Text,
} from "@mantine/core"
import {
  IconAlertTriangle,
  IconCheck,
  IconInfoCircle,
} from "@tabler/icons-react"
import type { ProposedGroup } from "@/lib/importGrouping"
import type { ParseResult } from "@/lib/parseMeasurements"
import type { Experiment } from "@/store/AppContext"
import { SectionLabel } from "../SectionLabel"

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
