import { Schema } from "effect"

// Setup from the GUI (docs/plans/local-gui.md, D7). Sent by `setup.status` and `setup.accept`.

/** Where setup is, as the Setup page shows it. `home` is the folder that setup makes. */
export const SetupStatus = Schema.Union([
  /** No home folder yet. The page shows what setup makes, and a button to accept. */
  Schema.TaggedStruct("WaitingForConsent", { home: Schema.String }),
  /**
   * The folder is there, is not empty, and Agent OS did not make it. The GUI never takes it over:
   * the page tells the user to run `agent-os setup`, which asks before it adopts a folder.
   */
  Schema.TaggedStruct("FolderNotOurs", { home: Schema.String }),
  /** The home folder is made. The daemon starts in full. */
  Schema.TaggedStruct("Ready", { home: Schema.String }),
])
export type SetupStatus = typeof SetupStatus.Type
