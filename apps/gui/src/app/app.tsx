import { ConnectionGate } from "@/features/connection/components/connection-gate.tsx"
import { AppLayout } from "./layout/app-layout.tsx"
import { Router } from "./router.tsx"

/** The app: once connected to the daemon, the screens inside the sidebar layout. */
export function App(props: { whileConnecting: Element | null }) {
  return (
    <ConnectionGate whileConnecting={props.whileConnecting}>
      <Router>{(page) => <AppLayout>{page.children}</AppLayout>}</Router>
    </ConnectionGate>
  )
}
