import { type SolarIconName, solarIcons } from "@/assets/icons/solar-icons.ts"

/** The inner SVG of a 24 x 24 icon, drawn in the color of the text around it. */
export function IconDrawing(props: { body: string; size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      innerHTML={props.body}
    />
  )
}

export function SolarIcon(props: { name: SolarIconName; size?: number }) {
  return <IconDrawing body={solarIcons[props.name]} size={props.size ?? 20} />
}
