import type { JSX } from "@solidjs/web"

/** The frame of every drawing: the same size, thin gray lines, and orange for one thing only. */
function Drawing(props: { children: JSX.Element }) {
  return (
    <svg
      viewBox="0 0 240 132"
      aria-hidden="true"
      class="h-33 w-60 fill-none stroke-zinc-300 stroke-[1.5]"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {props.children}
    </svg>
  )
}

/** Words that the drawing does not spell out. */
function TextLine(props: { x: number; y: number; width: number; isStrong?: boolean }) {
  return (
    <path
      d={`M${props.x} ${props.y}h${props.width}`}
      class={["stroke-4", props.isStrong ? "stroke-zinc-300" : "stroke-zinc-200"]}
    />
  )
}

/** "No project yet": a folder with its code, ready to be opened. */
export function FolderWithCodeDrawing() {
  return (
    <Drawing>
      <path
        class="fill-zinc-100"
        d="M66 36a8 8 0 0 1 8-8h26a8 8 0 0 1 6 2.700l6 6.600a8 8 0 0 0 6 2.700h48a8 8 0 0 1 8 8v60a8 8 0 0 1-8 8H74a8 8 0 0 1-8-8z"
      />
      <rect class="fill-white" x="84" y="14" width="72" height="80" rx="8" />
      <path class="stroke-brand stroke-2" d="m98 28-5 5 5 5M106 28l5 5-5 5" />
      <TextLine x={95} y={50} width={34} isStrong />
      <TextLine x={103} y={60} width={40} />
      <path
        class="fill-white"
        d="M59.5 77a8 8 0 0 1 7.9-9.300h105.200a8 8 0 0 1 7.9 9.300l-5.6 35.500a8 8 0 0 1-7.9 6.700H73a8 8 0 0 1-7.9-6.700z"
      />
    </Drawing>
  )
}

/** Setup is not finished, or something stopped: a plug that is not in its socket yet. */
export function PlugBesideSocketDrawing() {
  return (
    <Drawing>
      <path d="M8 98c26 0 22-32 48-32h14" />
      <path class="fill-white" d="M70 50h18a16 16 0 0 1 0 32H70a6 6 0 0 1-6-6V56a6 6 0 0 1 6-6z" />
      <path class="stroke-zinc-400 stroke-3" d="M106 60h12M106 72h12" />
      <rect class="fill-white" x="146" y="42" width="40" height="48" rx="10" />
      <path class="stroke-zinc-400 stroke-3" d="M157 60h6M157 72h6" />
      <path d="M186 66h14c26 0 14-32 32-32" />
      <path class="stroke-brand stroke-2" d="M132 48v-9M124 51l-5-7M140 51l5-7" />
    </Drawing>
  )
}

/** "No requirement yet": what the user writes becomes a requirement with its points. */
export function MessageToRequirementDrawing() {
  return (
    <Drawing>
      <path
        class="fill-zinc-100"
        d="M112 12h88a10 10 0 0 1 10 10v30l-10-6h-88a10 10 0 0 1-10-10V22a10 10 0 0 1 10-10z"
      />
      <TextLine x={116} y={24} width={78} isStrong />
      <TextLine x={116} y={34} width={48} isStrong />
      <rect class="fill-white" x="30" y="58" width="128" height="66" rx="10" />
      <circle class="stroke-brand stroke-2" cx="47" cy="75" r="4" />
      <TextLine x={60} y={75} width={76} isStrong />
      <circle cx="47" cy="91" r="4" />
      <TextLine x={60} y={91} width={56} />
      <circle cx="47" cy="107" r="4" />
      <TextLine x={60} y={107} width={66} />
    </Drawing>
  )
}

function TaskCard(props: { x: number; y: number; isFirst?: boolean }) {
  return (
    <>
      <rect class="fill-white" x={props.x} y={props.y} width="76" height="34" rx="9" />
      <circle
        class={["stroke-none", props.isFirst ? "fill-brand" : "fill-zinc-300"]}
        cx={props.x + 15}
        cy={props.y + 17}
        r="4"
      />
      <TextLine x={props.x + 28} y={props.y + 17} width={34} isStrong={props.isFirst === true} />
    </>
  )
}

/** "No task yet": a plan, where two tasks wait for the first one. */
export function TaskPlanDrawing() {
  return (
    <Drawing>
      <path d="M120 44v12a10 10 0 0 1-10 10H78a10 10 0 0 0-10 10v12M120 44v12a10 10 0 0 0 10 10h32a10 10 0 0 1 10 10v12" />
      <TaskCard x={82} y={10} isFirst />
      <TaskCard x={30} y={88} />
      <TaskCard x={134} y={88} />
    </Drawing>
  )
}

/** "Nothing happened yet": a time line, the newest event at the top. */
export function TimeLineDrawing() {
  return (
    <Drawing>
      <path d="M62 30v24M62 78v24" />
      <circle class="fill-white stroke-brand stroke-2" cx="62" cy="20" r="6" />
      <TextLine x={84} y={15} width={96} isStrong />
      <TextLine x={84} y={26} width={52} />
      <circle class="fill-white" cx="62" cy="66" r="6" />
      <TextLine x={84} y={61} width={76} />
      <TextLine x={84} y={72} width={44} />
      <circle class="fill-white stroke-zinc-200" cx="62" cy="112" r="6" />
      <TextLine x={84} y={107} width={88} />
      <TextLine x={84} y={118} width={36} />
    </Drawing>
  )
}

/** "No agent worked": an empty chart, and the first coin. */
export function CoinOverChartDrawing() {
  return (
    <Drawing>
      <path d="M44 116h152" class="stroke-zinc-400" />
      <path class="fill-zinc-100" d="M60 116V84a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v32" />
      <path class="fill-white" d="M96 116V66a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v50" />
      <path class="fill-zinc-100" d="M132 116V74a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v42" />
      <path class="fill-white" d="M168 116V96a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v20" />
      <circle class="fill-white stroke-brand stroke-2" cx="108" cy="32" r="16" />
      <path
        class="stroke-brand stroke-2"
        d="M108 21v22M113 27.500c-1-2-3-2.500-5-2.500-3 0-5 1.300-5 3.500s2 3 5 3.500 5 1.300 5 3.500-2 3.500-5 3.500c-2 0-4-.5-5-2.500"
      />
    </Drawing>
  )
}
