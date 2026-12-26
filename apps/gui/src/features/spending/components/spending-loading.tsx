import { LoadingPlaceholder, Skeleton } from "@/ui/skeleton.tsx"

/** The shape of the Spending page while it loads. */
export function SpendingLoading() {
  return (
    <LoadingPlaceholder label="Loading spending" class="flex flex-col gap-10">
      <Skeleton class="h-8 w-64" />
      <Skeleton class="h-16 w-96 max-w-full" />
      <Skeleton class="h-72" />
      <div class="grid gap-16 md:grid-cols-2">
        <Skeleton class="h-32" />
        <Skeleton class="h-32" />
      </div>
    </LoadingPlaceholder>
  )
}
