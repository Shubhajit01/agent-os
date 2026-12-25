import { Schema } from "effect"

/** The line icons a project can show in the sidebar. Names of the Solar icon set. */
export const ProjectIcon = Schema.Literals([
  "programming",
  "shop",
  "pen-2",
  "rocket-2",
  "global",
  "box",
  "book",
  "bolt",
  "leaf",
  "test-tube",
  "chart-2",
  "heart",
  "camera",
  "music-note",
  "gamepad",
  "ghost",
])
export type ProjectIcon = typeof ProjectIcon.Type

/** The colors a project icon can have. */
export const ProjectColor = Schema.Literals([
  "orange",
  "red",
  "amber",
  "green",
  "teal",
  "blue",
  "indigo",
  "purple",
  "pink",
  "gray",
])
export type ProjectColor = typeof ProjectColor.Type

/** How a project looks in the GUI: a line icon in a color, picked by the user. */
export const ProjectAppearance = Schema.Struct({ icon: ProjectIcon, color: ProjectColor })
export type ProjectAppearance = typeof ProjectAppearance.Type
