import { type SolarIconName, solarIcons } from "./solarIcons.ts"

export function SolarIcon(props: { name: SolarIconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      innerHTML={solarIcons[props.name]}
    />
  )
}
