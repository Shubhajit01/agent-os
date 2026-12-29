import { Dynamic, type JSX } from "@solidjs/web"
import { createMemo, For, Match, Show, Switch } from "solid-js"
import {
  isSafeLinkAddress,
  markdownPartsOf,
  markdownPartsOfOneLine,
  type Token,
  type Tokens,
  withCharactersForEntities,
} from "@/lib/markdown.ts"

const HEADING_CLASS = ["text-lg", "text-base", "text-sm"] as const

const ALIGN_CLASS = { left: "text-left", center: "text-center", right: "text-right" } as const

/** The part as `type`, or nothing. A part's type changes while the agent writes it. */
const partOfType = <Type extends Token>(part: Token, type: string): Type | undefined =>
  part.type === type ? (part as Type) : undefined

function Parts(props: { parts: ReadonlyArray<Token> }) {
  return (
    <For each={props.parts} keyed={false}>
      {(part) => <Part part={part()} />}
    </For>
  )
}

function LinkToAddress(props: { address: string; children: JSX.Element }) {
  return (
    <Show when={isSafeLinkAddress(props.address)} fallback={props.children}>
      <a
        href={props.address}
        target="_blank"
        rel="noopener noreferrer"
        class="focus-ring rounded-sm underline decoration-current/30 underline-offset-3 hover:decoration-current"
      >
        {props.children}
      </a>
    </Show>
  )
}

function ListPart(props: { list: Tokens.List }) {
  return (
    <Dynamic
      component={props.list.ordered ? "ol" : "ul"}
      start={props.list.ordered && props.list.start !== "" ? props.list.start : undefined}
      class={["flex flex-col gap-1 pl-5", props.list.ordered ? "list-decimal" : "list-disc"]}
    >
      <For each={props.list.items} keyed={false}>
        {(item) => (
          <li class={{ "list-none": item().task }}>
            <Parts parts={item().tokens} />
          </li>
        )}
      </For>
    </Dynamic>
  )
}

function TableCell(props: { cell: Tokens.TableCell; heading?: boolean }) {
  return (
    <Dynamic
      component={props.heading ? "th" : "td"}
      class={[
        "border border-line px-2 py-1 align-top",
        ALIGN_CLASS[props.cell.align ?? "left"],
        { "bg-zinc-50 font-semibold": props.heading ?? false },
      ]}
    >
      <Parts parts={props.cell.tokens} />
    </Dynamic>
  )
}

function TablePart(props: { table: Tokens.Table }) {
  return (
    <div class="overflow-x-auto">
      <table class="border-collapse">
        <thead>
          <tr>
            <For each={props.table.header} keyed={false}>
              {(cell) => <TableCell cell={cell()} heading />}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={props.table.rows} keyed={false}>
            {(row) => (
              <tr>
                <For each={row()} keyed={false}>
                  {(cell) => <TableCell cell={cell()} />}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}

/** Words, or words with marks in them (the words of a list item). */
function WordsPart(props: { words: Tokens.Text | Tokens.Escape }) {
  const marked = () => ("tokens" in props.words ? props.words.tokens : undefined)
  return (
    <Show when={marked()} fallback={withCharactersForEntities(props.words.text)}>
      {(parts) => <Parts parts={parts()} />}
    </Show>
  )
}

/** One part of the markdown. A part that has no look here, such as HTML, shows as the agent wrote it. */
function Part(props: { part: Token }) {
  const as = <Type extends Token>(type: string) => partOfType<Type>(props.part, type)
  const type = createMemo(() => props.part.type)
  return (
    <Switch
      fallback={<span class="whitespace-pre-wrap">{props.part.raw.replace(/\n+$/, "")}</span>}
    >
      <Match when={type() === "space" || type() === "def"}>{null}</Match>
      <Match when={as<Tokens.Paragraph>("paragraph")}>
        {(paragraph) => (
          <p>
            <Parts parts={paragraph().tokens} />
          </p>
        )}
      </Match>
      <Match when={as<Tokens.Text>("text") ?? as<Tokens.Escape>("escape")}>
        {(words) => <WordsPart words={words()} />}
      </Match>
      <Match when={as<Tokens.Strong>("strong")}>
        {(strong) => (
          <strong class="font-semibold">
            <Parts parts={strong().tokens} />
          </strong>
        )}
      </Match>
      <Match when={as<Tokens.Em>("em")}>
        {(emphasis) => (
          <em>
            <Parts parts={emphasis().tokens} />
          </em>
        )}
      </Match>
      <Match when={as<Tokens.Del>("del")}>
        {(deleted) => (
          <del>
            <Parts parts={deleted().tokens} />
          </del>
        )}
      </Match>
      <Match when={as<Tokens.Codespan>("codespan")}>
        {(code) => (
          <code class="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[0.9em] wrap-anywhere">
            {code().text}
          </code>
        )}
      </Match>
      <Match when={as<Tokens.Code>("code")}>
        {(code) => (
          <pre class="overflow-x-auto rounded-lg border border-line bg-zinc-50 p-3 font-mono text-xs leading-5 whitespace-pre">
            <code>{code().text}</code>
          </pre>
        )}
      </Match>
      <Match when={type() === "br"}>
        <br />
      </Match>
      <Match when={type() === "hr"}>
        <hr class="border-line" />
      </Match>
      <Match when={as<Tokens.Heading>("heading")}>
        {(heading) => (
          <Dynamic
            component={`h${heading().depth}`}
            class={["font-semibold", HEADING_CLASS[Math.min(heading().depth, 3) - 1]]}
          >
            <Parts parts={heading().tokens} />
          </Dynamic>
        )}
      </Match>
      <Match when={as<Tokens.Blockquote>("blockquote")}>
        {(quote) => (
          <blockquote class="flex flex-col gap-2 border-l-2 border-line pl-3 text-zinc-600">
            <Parts parts={quote().tokens} />
          </blockquote>
        )}
      </Match>
      <Match when={as<Tokens.List>("list")}>{(list) => <ListPart list={list()} />}</Match>
      <Match when={as<Tokens.Checkbox>("checkbox")}>
        {(checkbox) => (
          <span role="img" aria-label={checkbox().checked ? "Done" : "Not done"} class="mr-1.5">
            {checkbox().checked ? "☑" : "☐"}
          </span>
        )}
      </Match>
      <Match when={as<Tokens.Table>("table")}>{(table) => <TablePart table={table()} />}</Match>
      <Match when={as<Tokens.Link>("link")}>
        {(link) => (
          <LinkToAddress address={withCharactersForEntities(link().href)}>
            <Parts parts={link().tokens} />
          </LinkToAddress>
        )}
      </Match>
      {/* A link, not the picture: the app loads nothing from an address that an agent wrote. */}
      <Match when={as<Tokens.Image>("image")}>
        {(image) => <LinkToAddress address={image().href}>{image().text}</LinkToAddress>}
      </Match>
    </Switch>
  )
}

/** An agent's text, with its markdown marks as headings, lists, code and so on. */
export function Markdown(props: { text: string; stillBeingWritten?: boolean | undefined }) {
  const parts = createMemo(() => markdownPartsOf(props.text, props.stillBeingWritten ?? false))
  return (
    <div class="flex min-w-0 flex-col gap-2 wrap-anywhere">
      <Parts parts={parts()} />
    </div>
  )
}

/** An agent's one line, such as a question: bold, code and links, without blocks. */
export function InlineMarkdown(props: { text: string }) {
  const parts = createMemo(() => markdownPartsOfOneLine(props.text))
  return <Parts parts={parts()} />
}
