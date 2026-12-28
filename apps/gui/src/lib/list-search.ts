import { createSignal } from "solid-js"

/**
 * Makes the `create...` function of one tab's search. The text stays for each project while the app
 * is open, so it is the same after a look at one item.
 */
export const defineListSearch = () => {
  const [searchOfProject, setSearchOfProject] = createSignal<ReadonlyMap<string, string>>(new Map())
  return (project: () => string) => ({
    searchText: () => searchOfProject().get(project()) ?? "",
    searchFor: (text: string) =>
      setSearchOfProject((searches) => new Map(searches).set(project(), text)),
  })
}
