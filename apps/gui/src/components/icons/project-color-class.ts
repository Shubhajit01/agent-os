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
