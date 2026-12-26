import type { JSX } from "@solidjs/web"
import { Show } from "solid-js"

function Picture(props: { children: JSX.Element }) {
  return (
    <svg
      viewBox="0 0 440 208"
      aria-hidden="true"
      class="h-52 w-110 max-w-full fill-none"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <defs>
        <linearGradient id="robot-head" x2="1" y2=".6">
          <stop stop-color="#5557ab" />
          <stop offset=".55" stop-color="#43227a" />
          <stop offset="1" stop-color="#4b0f7a" />
        </linearGradient>
        <radialGradient id="robot-antenna" cx=".35" cy=".3" r=".75">
          <stop stop-color="#d9daf2" />
          <stop offset="1" stop-color="#9089d6" />
        </radialGradient>
        <radialGradient id="robot-eye">
          <stop offset=".7" stop-color="#eeedfa" />
          <stop offset="1" stop-color="#a49ddd" />
        </radialGradient>
        <linearGradient id="robot-pupil" x2="0" y2="1">
          <stop stop-color="#181238" />
          <stop offset="1" stop-color="#3f3085" />
        </linearGradient>
        <radialGradient id="robot-shadow">
          <stop stop-color="#4338ff" stop-opacity=".28" />
          <stop offset="1" stop-color="#4338ff" stop-opacity="0" />
        </radialGradient>
      </defs>
      {props.children}
    </svg>
  )
}

function OpenEye(props: { x: number; pupilX: number }) {
  return (
    <>
      <ellipse cx={props.x} cy="104" rx="29" ry="38" fill="url(#robot-eye)" />
      <ellipse cx={props.pupilX} cy="104" rx="21" ry="28" fill="url(#robot-pupil)" />
      <ellipse class="fill-white" cx={props.pupilX - 8} cy="92" rx="7.5" ry="9" />
      <circle cx={props.pupilX + 10} cy="119" r="4" fill="#ada2e0" />
    </>
  )
}

function ClosedEye(props: { x: number }) {
  return <path d={`M${props.x - 24} 104q24 22 48 0`} stroke="#b9b3e6" stroke-width="6" />
}

/** The robot of the logo, about 200 wide and 180 high, with its whole head. */
function Robot(props: { eyes: "Open" | "OneOpen" | "Closed" }) {
  return (
    <>
      <ellipse cx="98" cy="186" rx="98" ry="14" fill="url(#robot-shadow)" />
      <path d="m36 20 5 18M160 20l-5 18" stroke="#8f88d2" stroke-width="5" />
      <circle cx="34" cy="13" r="8" fill="url(#robot-antenna)" />
      <circle cx="162" cy="13" r="8" fill="url(#robot-antenna)" />
      <path
        d="M98 30c30 0 50 3 66 6 14 3 22 13 24 26 4 28 4 56 0 84-3 20-14 32-34 34-37 4-75 4-112 0-20-2-31-14-34-34-4-28-4-56 0-84 2-13 10-23 24-26 16-3 36-6 66-6z"
        fill="url(#robot-head)"
        stroke="#8a86cc"
        stroke-width="2.5"
      />
      <Show when={props.eyes !== "Closed"} fallback={<ClosedEye x={50} />}>
        <path d="M30 57q11-9 23-7" stroke="#8d83cc" stroke-width="5" />
        <OpenEye x={50} pupilX={54} />
      </Show>
      <Show when={props.eyes === "Open"} fallback={<ClosedEye x={146} />}>
        <path d="M166 57q-11-9-23-7" stroke="#8d83cc" stroke-width="5" />
        <OpenEye x={146} pupilX={144} />
      </Show>
      <path d="M90 126c0-5 16-5 16 0 0 3-5 8-8 8s-8-5-8-8z" fill="#8b8bd2" />
      <path
        d={props.eyes !== "Closed" ? "M80 145q18 15 36 0" : "M88 149q10 7 20 0"}
        stroke="#cfcfec"
        stroke-width="5"
      />
      <g fill="#8e84c9">
        <ellipse cx="32" cy="152" rx="10" ry="5" />
        <ellipse cx="164" cy="152" rx="10" ry="5" />
      </g>
    </>
  )
}

/** "Connect": the robot has a new key for the window that is locked. */
export function RobotBesideLockedWindowPicture() {
  return (
    <Picture>
      <g transform="translate(20 28) scale(.8)">
        <Robot eyes="Open" />
      </g>
      <g class="stroke-indigo-500 stroke-[3.5]">
        <circle cx="211" cy="104" r="9" class="fill-white" />
        <path d="M220 104h28M240 104v8M248 104v6" />
      </g>
      <g class="stroke-zinc-300 stroke-[1.5]">
        <rect class="fill-white" x="280" y="44" width="140" height="120" rx="12" />
        <path d="M280 68h140" />
      </g>
      <g class="fill-zinc-300">
        <circle cx="294" cy="56" r="3" />
        <circle cx="305" cy="56" r="3" />
        <circle cx="316" cy="56" r="3" />
      </g>
      <path class="stroke-zinc-400 stroke-3" d="M340 112v-8a10 10 0 0 1 20 0v8" />
      <rect class="fill-zinc-400" x="333" y="111" width="34" height="27" rx="6" />
      <path class="stroke-white stroke-3" d="M350 122v5" />
    </Picture>
  )
}

/** "Restarting": the robot has one eye open already, and the ring turns while the page waits. */
export function RobotWakingUpPicture() {
  return (
    <Picture>
      <circle cx="220" cy="104" r="98" class="stroke-zinc-200 stroke-4" />
      <path
        d="M220 6a98 98 0 0 1 98 98"
        class="origin-[220px_104px] animate-spin stroke-indigo-500 stroke-4 [animation-duration:1.6s] motion-reduce:[animation-duration:6s]"
      />
      <g transform="translate(157 42) scale(.64)">
        <Robot eyes="OneOpen" />
      </g>
    </Picture>
  )
}

/** "Stopped": the robot sleeps until the user opens Agent OS again. */
export function RobotAsleepPicture() {
  return (
    <Picture>
      <g transform="translate(142 28) scale(.8)">
        <Robot eyes="Closed" />
      </g>
      <g class="stroke-indigo-400">
        <path class="stroke-3" d="M312 66h12l-12 14h12" />
        <path class="stroke-[3.5]" d="M334 38h16l-16 18h16" />
        <path class="stroke-4" d="M362 6h20l-20 23h20" />
      </g>
      <path class="fill-zinc-200" d="M84 30a26 26 0 1 0 26 36 22 22 0 0 1-26-36z" />
      <g class="fill-zinc-300">
        <circle cx="42" cy="104" r="2.5" />
        <circle cx="112" cy="24" r="2" />
        <circle cx="398" cy="96" r="2.5" />
        <circle cx="356" cy="122" r="2" />
      </g>
    </Picture>
  )
}
