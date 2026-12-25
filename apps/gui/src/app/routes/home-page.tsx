import { HomeOverview } from "@/features/requirements/components/home-overview.tsx"

/** Home: what needs the user, and how each requirement goes. */
export function HomePage() {
  return (
    <main class="mx-auto flex w-full max-w-215 grow flex-col gap-14 px-8 pt-20 pb-8">
      <HomeOverview />
    </main>
  )
}
