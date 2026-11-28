import { Alert, Button, Group, List, Stack, Text } from "@mantine/core"
import { Dropzone, MIME_TYPES } from "@mantine/dropzone"
import {
  IconFile,
  IconFolder,
  IconInfoCircle,
  IconUpload,
} from "@tabler/icons-react"
import { useRef } from "react"

/**
 * Step 1 — Load data. A clean initial screen with the supported input methods.
 * No fabrication metadata is requested before the archive is inspected.
 */
export function StepLoad({
  loading,
  error,
  onFiles,
}: {
  loading: boolean
  error: string | null
  onFiles: (files: File[]) => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dirInputRef = useRef<HTMLInputElement>(null)

  const handleFiles = (list: File[]) => {
    if (list.length === 0) return
    onFiles(list)
  }

  return (
    <Stack gap="md">
      <Dropzone
        onDrop={handleFiles}
        loading={loading}
        accept={[
          "application/zip",
          "application/x-zip-compressed",
          MIME_TYPES.csv,
          "text/plain",
          "text/tab-separated-values",
        ]}
        maxSize={128 * 1024 ** 2}
        style={{
          borderStyle: "dashed",
          borderWidth: 2,
          borderColor: "var(--mantine-color-gray-4)",
          padding: 32,
        }}
      >
        <Group
          justify="center"
          gap="xl"
          mih={120}
          style={{ pointerEvents: "none" }}
        >
          <div>
            <Text ta="center" c="dimmed" mb={4}>
              <IconUpload size={32} stroke={1.5} />
            </Text>
            <Text size="sm" fw={500} ta="center">
              Drop measurement files here
            </Text>
            <Text size="xs" c="dimmed" ta="center" mt={4}>
              A ZIP archive, an extracted folder, or individual CHOSE
              measurement files. The data is inspected before anything is
              created.
            </Text>
          </div>
        </Group>
      </Dropzone>

      <Group gap="xs">
        <Button
          variant="default"
          leftSection={<IconFile size={14} />}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose files
        </Button>
        <Button
          variant="default"
          leftSection={<IconFolder size={14} />}
          onClick={() => dirInputRef.current?.click()}
        >
          Choose folder
        </Button>
      </Group>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const list = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ""
          handleFiles(list)
        }}
      />
      <input
        ref={dirInputRef}
        type="file"
        multiple
        hidden
        // @ts-expect-error webkitdirectory is not in the TS DOM typings
        webkitdirectory=""
        onChange={(e) => {
          const list = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ""
          handleFiles(list)
        }}
      />

      <Text size="xs" c="dimmed">
        Supported: CHOSE <em>Stability (JV)</em> files, JV summaries, Dark JV,
        IPCE, stability parameters/tracking and UV-Vis.
      </Text>

      {error && (
        <Alert
          icon={<IconInfoCircle size={16} />}
          color="red"
          title="Could not inspect files"
        >
          <Stack gap={4}>
            <Text size="sm">{error}</Text>
            <List size="xs" c="dimmed">
              <List.Item>
                Check the archive is a valid ZIP or supported text file.
              </List.Item>
              <List.Item>
                Large or malformed archives may be rejected for safety.
              </List.Item>
            </List>
          </Stack>
        </Alert>
      )}
    </Stack>
  )
}
