import { Context } from "effect"

/**
 * The built GUI inside a `bun build --compile` binary (docs/plans/local-gui.md, D9): for each file,
 * its path in the GUI folder (`index.html`, `assets/app-1a2b.js`) and where the binary keeps it
 * (`/$bunfs/root/...`). The binary's entry gives it; without it the daemon serves the folder in
 * `AGENT_OS_GUI_FILES`, or nothing. `AGENT_OS_GUI_FILES` wins, so a developer can try new files
 * with an old binary.
 */
export class EmbeddedGuiFiles extends Context.Service<
  EmbeddedGuiFiles,
  { readonly pathInBinaryOf: Readonly<Record<string, string>> }
>()("@agent-os/daemon/gui/EmbeddedGuiFiles") {}
