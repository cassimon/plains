import { MantineProvider } from "@mantine/core"
import { ModalsProvider } from "@mantine/modals"
import { Notifications } from "@mantine/notifications"
import { createFileRoute } from "@tanstack/react-router"
import { AppLayout } from "@/components/AppLayout"
import { useTheme } from "@/components/theme-provider"
import { theme } from "@/gui/theme"
import { ensureAuthenticated } from "@/lib/auth"
import { AppProvider } from "@/store/AppContext"

export const Route = createFileRoute("/_gui")({
  component: GuiLayout,
  beforeLoad: ensureAuthenticated,
})

function GuiLayout() {
  const { resolvedTheme } = useTheme()

  return (
    // `forceColorScheme` makes Mantine follow the authoritative shadcn preference
    // (already resolved from light/dark/system) on every render, without Mantine's
    // own storage manager. Mantine never writes `mantine-color-scheme-value`, so
    // the legacy key cannot re-assert itself against `vite-ui-theme`.
    <MantineProvider theme={theme} forceColorScheme={resolvedTheme}>
      {/* Renders Mantine `notifications.show(...)` toasts — without this the
          upload-flow warnings (e.g. "Upload already in progress") fire into the
          void. zIndex sits above modals (1000) so warnings stay visible. */}
      <Notifications position="top-center" zIndex={2000} />
      <AppProvider>
        {/* Mantine's default modal z-index (200) is below Popover's (300), so a
            confirm modal opened from inside a Popover.Dropdown (e.g. the upload
            flow panel) would render behind it without this override. */}
        <ModalsProvider modalProps={{ zIndex: 1000 }}>
          <AppLayout />
        </ModalsProvider>
      </AppProvider>
    </MantineProvider>
  )
}
