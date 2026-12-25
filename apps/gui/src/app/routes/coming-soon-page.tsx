/** A screen that is not built yet. */
export function ComingSoonPage(props: { title: string }) {
  return (
    <main class="mx-auto max-w-5xl grow px-8 pt-16 pb-12">
      <h1 class="mb-2 text-3xl font-semibold tracking-tight">{props.title}</h1>
      <p class="text-base text-zinc-500">This screen is not built yet.</p>
    </main>
  )
}
