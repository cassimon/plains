import { Box, Button, Group, Modal, Stepper, Text } from "@mantine/core"
import { modals } from "@mantine/modals"
import { notifications } from "@mantine/notifications"
import { IconArrowLeft, IconArrowRight, IconCheck } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { buildImportFindings, type ImportFinding } from "@/lib/importFindings"
import {
  type ConsolidationProposal,
  consolidationProposals,
  type GroupingMode,
  groupLabel,
  measurementKey,
  type ProposedGroup,
  proposeGroups,
  recommendOrganization,
} from "@/lib/importGrouping"
import { allFilePaths, buildTree } from "@/lib/importTree"
import {
  importMeasurementSources,
  type ParseResult,
  parseMeasurementFilesPreview,
  type ServerMeasurement,
  serverMeasurementToFile,
} from "@/lib/parseMeasurements"
import {
  type DeviceGroup,
  type MeasurementFile,
  newExperimentResults,
  newImportedExperiment,
  useAppContext,
} from "@/store/AppContext"
import { reconcileGroupIds } from "@/store/resultLifecycle"
import { syncResultRefsForExperiment } from "@/store/resultRefs"
import { StepExplore } from "./import/StepExplore"
import { StepLoad } from "./import/StepLoad"
import { StepOrganize } from "./import/StepOrganize"
import { StepReview } from "./import/StepReview"

type FileWithPath = File & { webkitRelativePath?: string }

function relativePaths(files: File[]): string[] {
  return files.map((f) => (f as FileWithPath).webkitRelativePath || f.name)
}

function sameKeys(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const k of a) if (!b.has(k)) return false
  return true
}

/**
 * Guided scientific import — a four-step wizard over the existing preview and
 * persistence mechanisms. Selections and groupings are ordinary local state;
 * nothing is persisted until the final confirmation.
 */
export function ImportDataModal({
  opened,
  onClose,
}: {
  opened: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const {
    experiments,
    results,
    planes,
    setResults,
    setExperiments,
    updateElement,
    setEntityPlaneId,
    flushSave,
    setActiveEntity,
    updateLastSelected,
    lastSelectedByKind,
  } = useAppContext()

  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const [paths, setPaths] = useState<string[]>([])
  const [parseResult, setParseResult] = useState<ParseResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [groupingMode, setGroupingMode] = useState<GroupingMode>("recommended")
  const [groups, setGroups] = useState<ProposedGroup[]>([])
  const [assignment, setAssignment] = useState<Map<string, string | null>>(
    new Map(),
  )
  const [hasManualEdits, setHasManualEdits] = useState(false)
  const [destinationMode, setDestinationMode] = useState<"existing" | "new">(
    "existing",
  )
  const [destinationId, setDestinationId] = useState<string | null>(null)
  const [newExperimentName, setNewExperimentName] = useState("")
  const [importing, setImporting] = useState(false)
  const [revealSources, setRevealSources] = useState<Set<string> | null>(null)
  const previewRequestIdRef = useRef(0)
  const importIdRef = useRef<string | null>(null)
  const createdExperimentIdRef = useRef<string | null>(null)
  /** Measurement keys the current groups/assignment were built from — used to
   *  detect selection changes so Back → Continue preserves edits. */
  const organizedKeysRef = useRef<Set<string>>(new Set())

  // Preselect the current experiment when opened (e.g. via Results "Add Data");
  // otherwise default to a new experiment when none exist yet.
  useEffect(() => {
    if (!opened) return
    const last = lastSelectedByKind.experiment
    if (last && experiments.some((e) => e.id === last)) {
      setDestinationMode("existing")
      setDestinationId(last)
    } else if (experiments.length === 0) {
      setDestinationMode("new")
      setDestinationId(null)
    }
  }, [opened, lastSelectedByKind.experiment, experiments])

  const reset = () => {
    setStep(0)
    setFiles([])
    setPaths([])
    setParseResult(null)
    setError(null)
    setSelectedPaths(new Set())
    setGroupingMode("recommended")
    setGroups([])
    setAssignment(new Map())
    setHasManualEdits(false)
    setDestinationId(null)
    setNewExperimentName("")
    setRevealSources(null)
    importIdRef.current = null
    createdExperimentIdRef.current = null
  }

  const handleClose = () => {
    if (!importing) reset()
    onClose()
  }

  const runPreview = async (nextFiles: File[]) => {
    if (nextFiles.length === 0) return
    const requestId = ++previewRequestIdRef.current
    setFiles(nextFiles)
    setPaths(relativePaths(nextFiles))
    setParseResult(null)
    setError(null)
    setLoading(true)
    try {
      const result = await parseMeasurementFilesPreview(
        nextFiles,
        relativePaths(nextFiles),
      )
      if (requestId !== previewRequestIdRef.current) return
      setParseResult(result)
      // Default selection: every original file in the archive.
      const all = allFilePaths(buildTree(result.inventory))
      setSelectedPaths(new Set(all))
      setStep(1)
    } catch (err) {
      if (requestId !== previewRequestIdRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (requestId === previewRequestIdRef.current) setLoading(false)
    }
  }

  const selectedMeasurements = useMemo(
    () =>
      (parseResult?.measurements ?? []).filter((m) =>
        selectedPaths.has(m.source),
      ),
    [parseResult, selectedPaths],
  )

  const importFindings = useMemo(
    () => buildImportFindings(selectedMeasurements),
    [selectedMeasurements],
  )
  const recommendation = useMemo(
    () => recommendOrganization(selectedMeasurements),
    [selectedMeasurements],
  )
  const consolidations = useMemo(
    () => consolidationProposals(selectedMeasurements),
    [selectedMeasurements],
  )

  // Only surface consolidation proposals that would actually change the current
  // assignment (members spread across different groups, or unassigned). A
  // proposal whose members already share one group is already satisfied.
  const actionableConsolidations = useMemo(
    () =>
      consolidations.filter((c) => {
        const ids = new Set<string>()
        let hasUnassigned = false
        for (const k of c.memberKeys) {
          const gid = assignment.get(k)
          if (gid == null) hasUnassigned = true
          else ids.add(gid)
        }
        return ids.size > 1 || hasUnassigned
      }),
    [consolidations, assignment],
  )

  const destination =
    destinationMode === "existing"
      ? (experiments.find((e) => e.id === destinationId) ?? null)
      : null
  const destinationSubstrates = destination?.substrates ?? []

  /** Apply the recommended organization (resets manual edits). */
  const applyRecommended = () => {
    setGroupingMode("recommended")
    setGroups(recommendation.groups)
    setAssignment(new Map(recommendation.assignment))
    setHasManualEdits(false)
    organizedKeysRef.current = new Set(selectedMeasurements.map(measurementKey))
  }

  const doPropose = (mode: GroupingMode) => {
    const { groups: nextGroups, assignment: nextAssignment } = proposeGroups(
      selectedMeasurements,
      mode,
    )
    setGroupingMode(mode)
    setGroups(nextGroups)
    setAssignment(nextAssignment)
    setHasManualEdits(false)
    organizedKeysRef.current = new Set(selectedMeasurements.map(measurementKey))
  }

  const applyGroupingMode = (mode: GroupingMode) => {
    if (mode === groupingMode) return
    if (hasManualEdits) {
      modals.openConfirmModal({
        title: "Change grouping?",
        children: (
          <Text size="sm">
            Changing the grouping mode will discard your manual group edits.
          </Text>
        ),
        labels: { confirm: "Change grouping", cancel: "Keep my edits" },
        confirmProps: { color: "orange" },
        onConfirm: () => doPropose(mode),
      })
    } else {
      doPropose(mode)
    }
  }

  /** Reconcile the existing organization with a changed selection: preserve
   *  compatible groups/assignments, drop removed records, and assign newly
   *  selected records by the current grouping mode (manual → unassigned). */
  const reconcileOrganization = (nextKeys: Set<string>) => {
    const kept: ProposedGroup[] = []
    const nameToId = new Map<string, string>()
    const nextAssign = new Map<string, string | null>()
    for (const g of groups) {
      const memberKeys = g.memberKeys.filter((k) => nextKeys.has(k))
      if (memberKeys.length === 0) continue
      kept.push({ ...g, memberKeys })
      nameToId.set(g.name, g.id)
      for (const k of memberKeys) nextAssign.set(k, g.id)
    }
    const result = [...kept]
    const assigned = new Set(nextAssign.keys())
    for (const m of selectedMeasurements) {
      const key = measurementKey(m)
      if (assigned.has(key)) continue
      if (groupingMode === "manual") {
        nextAssign.set(key, null)
        continue
      }
      const label = groupLabel(m, groupingMode)
      let gid = nameToId.get(label)
      if (!gid) {
        gid = crypto.randomUUID()
        nameToId.set(label, gid)
        result.push({
          id: gid,
          name: label,
          memberKeys: [],
          assignedSubstrateId: null,
        })
      }
      const g = result.find((x) => x.id === gid)!
      g.memberKeys.push(key)
      nextAssign.set(key, gid)
    }
    setGroups(result)
    setAssignment(nextAssign)
    organizedKeysRef.current = nextKeys
  }

  const enterOrganize = () => {
    const nextKeys = new Set(selectedMeasurements.map(measurementKey))
    if (groups.length === 0) {
      applyRecommended()
    } else if (!sameKeys(nextKeys, organizedKeysRef.current)) {
      reconcileOrganization(nextKeys)
    }
    setStep(2)
  }

  /** Restore the recommended organization, confirming before discarding edits. */
  const resetToRecommended = () => {
    if (groupingMode === "recommended" && !hasManualEdits) return
    if (hasManualEdits) {
      modals.openConfirmModal({
        title: "Reset to recommended?",
        children: (
          <Text size="sm">
            This discards your manual edits and restores the recommended
            organization.
          </Text>
        ),
        labels: { confirm: "Reset", cancel: "Keep my edits" },
        confirmProps: { color: "orange" },
        onConfirm: () => applyRecommended(),
      })
    } else {
      applyRecommended()
    }
  }

  const markEdited = () => setHasManualEdits(true)

  const renameGroup = (id: string, name: string) => {
    markEdited()
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name } : g)))
  }
  const createGroup = (name: string) => {
    markEdited()
    setGroups((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name,
        memberKeys: [],
        assignedSubstrateId: null,
      },
    ])
  }
  const removeGroup = (id: string) => {
    markEdited()
    setGroups((prev) => prev.filter((g) => g.id !== id))
    setAssignment((prev) => {
      const next = new Map(prev)
      for (const [k, v] of prev) if (v === id) next.set(k, null)
      return next
    })
  }
  const assign = (key: string, groupId: string | null) => {
    markEdited()
    setAssignment((prev) => {
      const next = new Map(prev)
      next.set(key, groupId)
      return next
    })
    setGroups((prev) =>
      prev.map((g) => {
        const isMember = g.memberKeys.includes(key)
        const shouldBeMember = groupId === g.id
        if (isMember === shouldBeMember) return g
        return {
          ...g,
          memberKeys: shouldBeMember
            ? [...g.memberKeys, key]
            : g.memberKeys.filter((k) => k !== key),
        }
      }),
    )
  }
  const setSubstrate = (groupId: string, substrateId: string | null) => {
    markEdited()
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, assignedSubstrateId: substrateId } : g,
      ),
    )
  }

  /** Merge a consolidation proposal into a single group (explicit confirm —
   *  normalization alone never establishes identity). */
  const consolidateProposal = (proposal: ConsolidationProposal) => {
    markEdited()
    const existing = groups.find((g) => g.name === proposal.name)
    const targetId = existing?.id ?? crypto.randomUUID()
    setGroups((prev) => {
      const memberSet = new Set(proposal.memberKeys)
      const hasTarget = prev.some((g) => g.id === targetId)
      const next = prev.map((g) => {
        if (g.id === targetId) {
          const keys = new Set([...g.memberKeys, ...memberSet])
          return { ...g, memberKeys: [...keys] }
        }
        return {
          ...g,
          memberKeys: g.memberKeys.filter((k) => !memberSet.has(k)),
        }
      })
      if (hasTarget) return next
      return [
        ...next,
        {
          id: targetId,
          name: proposal.name,
          memberKeys: [...memberSet],
          assignedSubstrateId: null,
        },
      ]
    })
    setAssignment((prev) => {
      const next = new Map(prev)
      for (const k of proposal.memberKeys) next.set(k, targetId)
      return next
    })
  }

  /** Batch reassignment: move several measurement keys into one target group
   *  (reuses the local assignment state — no persistence). */
  const batchAssign = (keys: string[], targetGroupId: string | null) => {
    markEdited()
    const memberSet = new Set(keys)
    setAssignment((prev) => {
      const next = new Map(prev)
      for (const k of keys) next.set(k, targetGroupId)
      return next
    })
    setGroups((prev) =>
      prev.map((g) => {
        const isTarget = g.id === targetGroupId
        const nextKeys = isTarget
          ? [...new Set([...g.memberKeys, ...memberSet])]
          : g.memberKeys.filter((k) => !memberSet.has(k))
        return { ...g, memberKeys: nextKeys }
      }),
    )
  }

  /** Reveal a finding's affected measurements in the Organize step. */
  const revealFinding = (finding: ImportFinding) => {
    if (finding.sources.length === 0) return
    setRevealSources(new Set(finding.sources))
    setStep(2)
  }

  const duplicatesFor = (targetId: string | null): number => {
    if (!parseResult || targetId == null) return 0
    const existing = results.find((r) => r.experimentId === targetId)
    if (!existing) return 0
    const seen = new Set(
      existing.files
        .map((f) => `${f.sourcePath ?? ""}|${f.direction ?? ""}`)
        .filter((k) => k !== "|"),
    )
    return selectedMeasurements.filter(
      (m) => seen.has(`${m.source}|${m.direction ?? ""}`) && m.source,
    ).length
  }

  const selectedFileCount = selectedPaths.size
  const jvCurveCount = selectedMeasurements.filter(
    (m) => (m.curve?.length ?? 0) > 0,
  ).length
  const curvePointCount = selectedMeasurements.reduce(
    (sum, m) => sum + (m.curve?.length ?? 0),
    0,
  )
  const unassignedCount = selectedMeasurements.filter((m) => {
    const gid = assignment.get(measurementKey(m))
    return gid == null
  }).length
  const skippedCount = (parseResult?.skipped ?? []).filter((s) =>
    selectedPaths.has(s.file),
  ).length
  const allFileCount = parseResult
    ? allFilePaths(buildTree(parseResult.inventory)).length
    : 0
  const deselectedCount = Math.max(0, allFileCount - selectedFileCount)
  const duplicateCount = duplicatesFor(destinationId)

  const performImport = async () => {
    if (!parseResult || selectedMeasurements.length === 0 || files.length === 0)
      return
    const targetId = destinationMode === "existing" ? destinationId : null
    if (targetId != null && !experiments.some((e) => e.id === targetId)) {
      notifications.show({
        title: "Destination missing",
        message: "The selected experiment no longer exists.",
        color: "red",
      })
      return
    }

    const dupes = duplicatesFor(targetId)
    if (dupes > 0) {
      const proceed = await new Promise<boolean>((resolve) => {
        modals.openConfirmModal({
          title: "Possible duplicate import",
          children: (
            <Text size="sm">
              {dupes} record{dupes === 1 ? "" : "s"} appear to share the same
              source and scan direction as measurements already in this
              experiment. Append them anyway?
            </Text>
          ),
          labels: { confirm: "Append anyway", cancel: "Cancel" },
          confirmProps: { color: "orange" },
          onConfirm: () => resolve(true),
          onCancel: () => resolve(false),
          onClose: () => resolve(false),
        })
      })
      if (!proceed) return
    }

    setImporting(true)
    try {
      let destinationIdLocal: string
      if (targetId == null) {
        destinationIdLocal =
          createdExperimentIdRef.current ?? crypto.randomUUID()
        createdExperimentIdRef.current = destinationIdLocal
        if (!experiments.some((e) => e.id === destinationIdLocal)) {
          const exp = newImportedExperiment(
            newExperimentName.trim() || "Imported Experiment",
          )
          flushSync(() => {
            setExperiments((prev) => [
              ...prev,
              { ...exp, id: destinationIdLocal },
            ])
          })
          const expSaved = await flushSave()
          if (!expSaved) {
            notifications.show({
              title: "Could not create experiment",
              message: "The destination experiment could not be saved.",
              color: "red",
            })
            return
          }
        }
      } else {
        destinationIdLocal = targetId
      }

      const importId = importIdRef.current ?? crypto.randomUUID()
      importIdRef.current = importId

      const imported = await importMeasurementSources(
        destinationIdLocal,
        importId,
        files,
        paths,
        [...selectedPaths],
      )

      const existing = results.find(
        (r) => r.experimentId === destinationIdLocal,
      )
      const hadUpload = !!existing?.nomad?.upload_id
      const existingObservations = new Set(
        (existing?.files ?? [])
          .map((f) => `${f.sourceFileId ?? ""}|${f.sourceRecordLocator ?? ""}`)
          .filter((k) => k !== "|"),
      )

      const keyOf = (m: ServerMeasurement) => measurementKey(m)
      const filesByKey = new Map<string, MeasurementFile>()
      const newFiles: MeasurementFile[] = imported.measurements
        .map((m) => {
          const f = { ...serverMeasurementToFile(m), localOnly: true }
          filesByKey.set(keyOf(m), f)
          return f
        })
        .filter(
          (f) =>
            !f.sourceFileId ||
            !existingObservations.has(
              `${f.sourceFileId}|${f.sourceRecordLocator ?? ""}`,
            ),
        )

      const newGroups: DeviceGroup[] = groups.map((g) => ({
        id: g.id,
        deviceName: g.name,
        files: g.memberKeys
          .map((k) => filesByKey.get(k))
          .filter((f): f is MeasurementFile => !!f),
        assignedSubstrateId: g.assignedSubstrateId,
      }))

      const updated = existing
        ? {
            ...existing,
            files: [...existing.files, ...newFiles],
            deviceGroups: [...existing.deviceGroups, ...newGroups],
            groupingStrategy: "import" as const,
          }
        : {
            ...newExperimentResults(destinationIdLocal),
            files: newFiles,
            deviceGroups: newGroups,
            groupingStrategy: "import" as const,
          }
      const reconciled = reconcileGroupIds(updated)

      if (newFiles.length > 0) {
        flushSync(() => {
          setResults((prev) => {
            const idx = prev.findIndex(
              (r) => r.experimentId === destinationIdLocal,
            )
            if (idx >= 0) {
              return prev.map((r, i) => (i === idx ? reconciled : r))
            }
            return [...prev, reconciled]
          })
          setExperiments((prev) =>
            prev.map((e) =>
              e.id === destinationIdLocal ? { ...e, hasResults: true } : e,
            ),
          )
          syncResultRefsForExperiment(
            destinationIdLocal,
            [reconciled.id],
            reconciled.id,
            planes,
            updateElement,
            setEntityPlaneId,
          )
        })
      }

      const saved = await flushSave()
      if (!saved) {
        notifications.show({
          title: "Import not saved",
          message:
            "Measurements are kept locally and will be retried automatically. Click Import again to retry.",
          color: "red",
        })
        return
      }

      notifications.show({
        title: "Import complete",
        message: `${imported.measurements.length} measurement record${
          imported.measurements.length === 1 ? "" : "s"
        } imported (${imported.source_files.length} source file${
          imported.source_files.length === 1 ? "" : "s"
        } stored).`,
        color: "green",
      })
      if (hadUpload) {
        notifications.show({
          title: "Local-only measurements",
          message:
            "This experiment already has a NOMAD upload. The new measurements are local-only and were not uploaded.",
          color: "yellow",
        })
      }
      reset()
      onClose()
      setActiveEntity({ kind: "experiment", id: destinationIdLocal })
      updateLastSelected("experiment", destinationIdLocal)
      void navigate({ to: "/results" })
    } catch (err) {
      notifications.show({
        title: "Import failed",
        message: err instanceof Error ? err.message : String(err),
        color: "red",
      })
    } finally {
      setImporting(false)
    }
  }

  const canContinue =
    step === 0
      ? false
      : step === 1
        ? selectedMeasurements.length > 0
        : step === 2
          ? destinationMode === "new" || destinationId != null
          : false

  const finalActionLabel =
    destinationMode === "new"
      ? "Create experiment & import"
      : "Append measurements"

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      title="Import Data"
      size="min(96vw, 1440px)"
      styles={{
        content: {
          display: "flex",
          flexDirection: "column",
          height: "min(88vh, 900px)",
        },
        body: {
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          paddingTop: 0,
        },
      }}
    >
      <Stepper
        active={step}
        onStepClick={(s) => {
          if (s < step) setStep(s)
        }}
        allowNextStepsSelect={false}
        size="xs"
        mb="md"
      >
        <Stepper.Step label="Load" description="Choose files" />
        <Stepper.Step label="Explore" description="Select data" />
        <Stepper.Step label="Organize" description="Groups & destination" />
        <Stepper.Step label="Review" description="Confirm & import" />
      </Stepper>

      <Box
        style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 4 }}
      >
        {step === 0 && (
          <StepLoad loading={loading} error={error} onFiles={runPreview} />
        )}

        {step === 1 && parseResult && (
          <StepExplore
            parseResult={parseResult}
            selectedPaths={selectedPaths}
            onSelectionChange={setSelectedPaths}
            importFindings={importFindings}
          />
        )}

        {step === 2 && parseResult && (
          <StepOrganize
            measurements={selectedMeasurements}
            groupingMode={groupingMode}
            groups={groups}
            assignment={assignment}
            destinationMode={destinationMode}
            destinationId={destinationId}
            newExperimentName={newExperimentName}
            experiments={experiments}
            substrates={destinationSubstrates}
            consolidations={actionableConsolidations}
            ambiguities={recommendation.ambiguities}
            revealSources={revealSources}
            onClearReveal={() => setRevealSources(null)}
            onResetToRecommended={resetToRecommended}
            actions={{
              applyGroupingMode,
              renameGroup,
              createGroup,
              removeGroup,
              assign,
              setSubstrate,
              consolidate: consolidateProposal,
              batchAssign,
            }}
            onDestinationModeChange={setDestinationMode}
            onDestinationIdChange={setDestinationId}
            onNewExperimentNameChange={setNewExperimentName}
          />
        )}

        {step === 3 && parseResult && (
          <StepReview
            parseResult={parseResult}
            measurementCount={selectedMeasurements.length}
            jvCurveCount={jvCurveCount}
            curvePointCount={curvePointCount}
            selectedFileCount={selectedFileCount}
            groups={groups}
            unassignedCount={unassignedCount}
            skippedCount={skippedCount}
            deselectedCount={deselectedCount}
            duplicateCount={duplicateCount}
            destinationMode={destinationMode}
            destination={destination}
            newExperimentName={newExperimentName}
            importFindings={importFindings}
            onReveal={revealFinding}
          />
        )}
      </Box>

      <Group justify="space-between" pt="md">
        <Button
          variant="subtle"
          color="gray"
          onClick={handleClose}
          disabled={importing}
        >
          Cancel
        </Button>
        <Group gap="sm">
          {step > 0 && (
            <Button
              variant="default"
              leftSection={<IconArrowLeft size={16} />}
              onClick={() => setStep(step - 1)}
              disabled={importing}
            >
              Back
            </Button>
          )}
          {step >= 1 && step < 3 && (
            <Button
              rightSection={<IconArrowRight size={16} />}
              onClick={() => {
                if (step === 1) enterOrganize()
                else setStep(3)
              }}
              disabled={!canContinue || importing}
            >
              {step === 2 ? "Accept & continue" : "Continue"}
            </Button>
          )}
          {step === 3 && (
            <Button
              leftSection={<IconCheck size={16} />}
              onClick={() => void performImport()}
              loading={importing}
              disabled={
                importing ||
                selectedMeasurements.length === 0 ||
                (destinationMode === "existing" && destinationId == null)
              }
            >
              {finalActionLabel}
            </Button>
          )}
        </Group>
      </Group>
    </Modal>
  )
}
