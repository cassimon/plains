import { createTheme } from "@mantine/core"

/**
 * Plains scientific-GUI theme. The primary accent is Mantine's blue
 * (`--mantine-color-blue-6`, #228be6); the shadcn/Tailwind area is aligned to
 * the same hue via `--primary` in index.css, so the two areas share one accent.
 * Everything else stays on Mantine defaults to preserve the restrained,
 * neutral-surfaced scientific workspace.
 */
export const theme = createTheme({
  primaryColor: "blue",
})
