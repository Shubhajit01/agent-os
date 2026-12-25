import { Schema } from "effect"

// Setup from the GUI (docs/plans/local-gui.md, D7). Sent by `setup.status` and `setup.accept`.

/** Where setup is, as the Setup page shows it. `home` is the folder that setup makes. */
export const SetupStatus = Schema.Union([
  /** No home folder yet. The page shows what setup makes, and a button to accept. */
  Schema.TaggedStruct("WaitingForConsent", { home: Schema.String }),
  /**
   * The folder is there, is not empty, and Agent OS did not make it, for example what is left
   * after `agent-os uninstall` kept the forge data. The page shows what is in it
   * (`firstEntries`, at most `MOST_HOME_ENTRIES_SHOWN`, of `entryCount`) and asks before Agent OS
   * uses it, as the prompt of `agent-os setup` does.
   */
  Schema.TaggedStruct("HomeNotOurs", {
    home: Schema.String,
    firstEntries: Schema.Array(Schema.String),
    entryCount: Schema.Int,
  }),
  /** The home folder is made. The daemon starts in full. */
  Schema.TaggedStruct("Ready", { home: Schema.String }),
])
export type SetupStatus = typeof SetupStatus.Type

/** How many names of a folder that Agent OS did not make the Setup page lists. */
export const MOST_HOME_ENTRIES_SHOWN = 20

/**
 * The user's yes on the Setup page. `adoptExisting`: the page showed a folder that Agent OS did
 * not make (`HomeNotOurs`), and the yes also takes it over. Same as `Consent.adoptExisting`.
 */
export const SetupAnswer = Schema.Struct({ adoptExisting: Schema.Boolean })
export type SetupAnswer = typeof SetupAnswer.Type
