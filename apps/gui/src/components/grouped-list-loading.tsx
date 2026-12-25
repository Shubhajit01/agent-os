import { For } from "solid-js"
import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"

/**
 * The shape of a list grouped by status (Home, Requirements, Tasks) while it loads, so the page
 * does not jump when the content comes.
 */
export function GroupedListLoading(props: { label: string; groupCount: number }) {
  const groups = () => Array.from({ length: props.groupCount }, (_, index) => index)
  return (
    <LoadingPlaceholder label={props.label} class="flex flex-col gap-4">
      <For each={groups()}>
        {() => (
          <div class="flex flex-col gap-1">
            <Skeleton class="my-2 h-5 w-36" />
            <Skeleton class="h-14" />
            <Skeleton class="h-14" />
          </div>
        )}
      </For>
    </LoadingPlaceholder>
  )
}
