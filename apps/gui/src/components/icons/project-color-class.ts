import type { ProjectColor } from "@agent-os/domain"

/** The text color class of each project color, written out so that Tailwind finds each one. */
export const projectColorClass: Record<ProjectColor, string> = {
  orange: "text-project-orange",
  red: "text-project-red",
  amber: "text-project-amber",
  green: "text-project-green",
  teal: "text-project-teal",
  blue: "text-project-blue",
  indigo: "text-project-indigo",
  purple: "text-project-purple",
  pink: "text-project-pink",
  gray: "text-project-gray",
}

/** The swatch of each project color: its fill and its ring when chosen. */
export const projectColorSwatchClass: Record<ProjectColor, string> = {
  orange: "bg-project-orange has-checked:ring-project-orange",
  red: "bg-project-red has-checked:ring-project-red",
  amber: "bg-project-amber has-checked:ring-project-amber",
  green: "bg-project-green has-checked:ring-project-green",
  teal: "bg-project-teal has-checked:ring-project-teal",
  blue: "bg-project-blue has-checked:ring-project-blue",
  indigo: "bg-project-indigo has-checked:ring-project-indigo",
  purple: "bg-project-purple has-checked:ring-project-purple",
  pink: "bg-project-pink has-checked:ring-project-pink",
  gray: "bg-project-gray has-checked:ring-project-gray",
}
