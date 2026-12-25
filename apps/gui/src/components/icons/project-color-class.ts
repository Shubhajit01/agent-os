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
  orange: "bg-project-orange ring-project-orange",
  red: "bg-project-red ring-project-red",
  amber: "bg-project-amber ring-project-amber",
  green: "bg-project-green ring-project-green",
  teal: "bg-project-teal ring-project-teal",
  blue: "bg-project-blue ring-project-blue",
  indigo: "bg-project-indigo ring-project-indigo",
  purple: "bg-project-purple ring-project-purple",
  pink: "bg-project-pink ring-project-pink",
  gray: "bg-project-gray ring-project-gray",
}
