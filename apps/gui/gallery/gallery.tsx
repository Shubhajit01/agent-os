import type { JSX } from "@solidjs/web"
import { createSignal, For } from "solid-js"
import { ActionsMenu } from "@/ui/actions-menu.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Board, BoardCard, BoardColumn } from "@/ui/board.tsx"
import { Button, ButtonLink, IconButton, RowButton } from "@/ui/button.tsx"
import { Checkbox } from "@/ui/checkbox.tsx"
import { CollapsibleCard, CollapsibleGroup } from "@/ui/collapsible-group.tsx"
import { ColorGlow } from "@/ui/color-glow.tsx"
import { CommandText } from "@/ui/command-text.tsx"
import {
  Composer,
  ComposerActions,
  ComposerContextItem,
  ComposerFrame,
  ComposerSendButton,
  ComposerTextBox,
  ShortReply,
} from "@/ui/composer.tsx"
import { DetailsTip } from "@/ui/details-tip.tsx"
import {
  Dialog,
  DialogActions,
  DialogCloseButton,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog.tsx"
import { EmptyState } from "@/ui/empty-state.tsx"
import { Field, FieldError, FieldLabel } from "@/ui/field.tsx"
import { GuideCard, GuideCardFocus } from "@/ui/guide-card.tsx"
import { InfoTip } from "@/ui/info-tip.tsx"
import { Input, InputGroup } from "@/ui/input.tsx"
import { Label } from "@/ui/label.tsx"
import { LimitBar } from "@/ui/limit-bar.tsx"
import { LineList } from "@/ui/line-list.tsx"
import { LinkStack, LinkStackRow } from "@/ui/link-stack.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { createNoticeQueue, NoticeRegion } from "@/ui/notice-region.tsx"
import { NumberStepper } from "@/ui/number-stepper.tsx"
import { PageHeader, PageTop, SectionHeading } from "@/ui/page-header.tsx"
import { ProgressBar } from "@/ui/progress-bar.tsx"
import { RadioGroup, RadioOption, RadioSwatch, RadioTile } from "@/ui/radio-group.tsx"
import { RankedBars } from "@/ui/ranked-bars.tsx"
import { SegmentedControl } from "@/ui/segmented-control.tsx"
import { Select } from "@/ui/select.tsx"
import { SolarIcon } from "@/ui/solar-icon.tsx"
import { Spinner } from "@/ui/spinner.tsx"
import { ChartLegend, StackedBarChart } from "@/ui/stacked-bar-chart.tsx"
import { Stat, Stats } from "@/ui/stats.tsx"
import { StatusDot, type StatusDotTone } from "@/ui/status-dot.tsx"
import { StatusPill, type StatusPillTone } from "@/ui/status-pill.tsx"
import { StepCount } from "@/ui/step-count.tsx"
import { Switch } from "@/ui/switch.tsx"
import { TabLink, TabLinkList } from "@/ui/tab-links.tsx"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/ui/tabs.tsx"
import { VirtualRows } from "@/ui/virtual-rows.tsx"
import { WaitingForContent } from "@/ui/waiting-for-content.tsx"
import { WritingDots } from "@/ui/writing-dots.tsx"

const PILL_TONES: ReadonlyArray<StatusPillTone> = [
  "orange",
  "green",
  "blue",
  "violet",
  "red",
  "gray",
]
const DOT_TONES: ReadonlyArray<StatusDotTone> = [
  "brand",
  "amber",
  "green",
  "blue",
  "violet",
  "gray",
]

function Example(props: { part: string; children: JSX.Element }) {
  return (
    <section aria-label={props.part} class="flex flex-col gap-4 border-t border-line pt-6">
      <SectionHeading>{props.part}</SectionHeading>
      <div class="flex flex-wrap items-center gap-4">{props.children}</div>
    </section>
  )
}

function Buttons() {
  const [pressCount, setPressCount] = createSignal(0)
  return (
    <Example part="Button">
      <Button variant="primary" onClick={() => setPressCount((count) => count + 1)}>
        Primary
      </Button>
      <Button>Outline</Button>
      <Button variant="quiet">Quiet</Button>
      <Button variant="danger">Danger</Button>
      <Button variant="primary" size="large">
        Large
      </Button>
      <Button variant="primary" disabled onClick={() => setPressCount((count) => count + 1)}>
        Disabled
      </Button>
      <ButtonLink href="#next">Link</ButtonLink>
      <IconButton label="Add">
        <SolarIcon name="add" />
      </IconButton>
      <IconButton label="Add, small" size="small">
        <SolarIcon name="add" size={16} />
      </IconButton>
      <RowButton>
        <SolarIcon name="folder" size={18} />A row of a list
      </RowButton>
      <RowButton place="sidebar">
        <SolarIcon name="info" />A row of the sidebar
      </RowButton>
      <output aria-label="Presses">{pressCount()}</output>
    </Example>
  )
}

function TextFields() {
  return (
    <Example part="Field">
      <Field>
        <FieldLabel>Name</FieldLabel>
        <InputGroup>
          <SolarIcon name="folder" />
          <Input defaultValue="shop-api" />
          <span class="font-mono text-xs text-zinc-500">~/code/shop-api</span>
        </InputGroup>
      </Field>
      <Field invalid>
        <FieldLabel>Address</FieldLabel>
        <Input defaultValue="not an address" />
        <FieldError>Write the address as https://host.</FieldError>
      </Field>
      <Input variant="search" type="search" aria-label="Search rows" placeholder="Search rows" />
    </Example>
  )
}

const MANY_ROWS = Array.from({ length: 1000 }, (_, index) => `Row ${index + 1}`)

function LongList() {
  return (
    <Example part="Virtual rows">
      <div class="h-64 overflow-y-auto">
        <VirtualRows rows={MANY_ROWS} keyOf={(row) => row}>
          {(row) => (
            <ListRow class="grid-cols-1">
              <span class="text-sm">{row()}</span>
            </ListRow>
          )}
        </VirtualRows>
      </div>
    </Example>
  )
}

function MessageComposer() {
  const [text, setText] = createSignal("")
  const [sentText, setSentText] = createSignal("nothing")
  const canSend = () => text().trim() !== ""
  const send = () => setSentText(text())
  return (
    <Example part="Composer">
      <Composer class="w-100" canSend={canSend()} onSend={send}>
        <ComposerTextBox
          label="Message"
          placeholder="Say what you want built…"
          value={text()}
          onValueChange={setText}
          enterSends
        />
        <ComposerActions>
          <span class="text-xs text-zinc-500">Enter to send</span>
          <ComposerSendButton />
        </ComposerActions>
      </Composer>
      <div class="w-100">
        <ComposerFrame
          context={
            <ComposerContextItem icon={<SolarIcon name="folder" size={16} />}>
              shop-api
            </ComposerContextItem>
          }
        >
          <Composer canSend={canSend()} onSend={send}>
            <ComposerTextBox
              label="Message in a frame"
              placeholder="Say what you want built…"
              value={text()}
              onValueChange={setText}
            />
            <ComposerActions>
              <ComposerSendButton />
            </ComposerActions>
          </Composer>
        </ComposerFrame>
      </div>
      <output aria-label="Sent">{sentText()}</output>
    </Example>
  )
}

function ShortReplyExample() {
  const [text, setText] = createSignal("")
  const [sentText, setSentText] = createSignal("nothing")
  return (
    <Example part="Short reply">
      <div class="w-100">
        <ShortReply
          label="Your answer"
          placeholder="Your answer"
          sendLabel="Answer"
          value={text()}
          onValueChange={setText}
          canSend={text().trim() !== ""}
          onSend={() => {
            setSentText(text())
            setText("")
          }}
        />
      </div>
      <output aria-label="Sent answer">{sentText()}</output>
    </Example>
  )
}

function Choices() {
  const [level, setLevel] = createSignal<"careful" | "balanced">("careful")
  const [homeFolder, setHomeFolder] = createSignal<"default" | "other">("default")
  const [color, setColor] = createSignal<"orange" | "blue">("orange")
  const [icon, setIcon] = createSignal<"home" | "folder">("home")
  const [whoMerges, setWhoMerges] = createSignal<"auto" | "manual">("auto")
  const [project, setProject] = createSignal<"shop-api" | "notes">("shop-api")
  return (
    <>
      <Example part="Radio group">
        <RadioGroup label="Autonomy level" value={level()} onValueChange={setLevel}>
          <RadioOption
            value="careful"
            title="Careful"
            description="You approve the plan and each merge."
            size="large"
          />
          <RadioOption
            value="balanced"
            title="Balanced"
            note="default"
            description="Locking is your approval."
            size="large"
          />
        </RadioGroup>
        <RadioGroup label="Home folder" value={homeFolder()} onValueChange={setHomeFolder}>
          <RadioOption value="default" title="The usual place" info="~/.agent-os" />
          <RadioOption value="other" title="Another folder" info="You pick it next." />
        </RadioGroup>
        <RadioGroup label="Color" value={color()} onValueChange={setColor} class="flex gap-3">
          <RadioSwatch value="orange" label="orange" colorClass="bg-orange-500 ring-orange-500" />
          <RadioSwatch value="blue" label="blue" colorClass="bg-blue-500 ring-blue-500" />
        </RadioGroup>
        <RadioGroup label="Icon" value={icon()} onValueChange={setIcon} class="flex gap-1">
          <RadioTile value="home" label="home" class="w-12">
            <SolarIcon name="home" />
          </RadioTile>
          <RadioTile value="folder" label="folder" class="w-12">
            <SolarIcon name="folder" />
          </RadioTile>
        </RadioGroup>
      </Example>
      <Example part="Segmented control">
        <SegmentedControl
          label="Who merges"
          items={[
            { value: "auto", label: "Agent OS, when checks pass" },
            { value: "manual", label: "You, in the forge" },
          ]}
          value={whoMerges()}
          onValueChange={setWhoMerges}
        />
      </Example>
      <Example part="Select">
        <Select
          label="Project"
          items={[
            { value: "shop-api", label: "shop-api" },
            { value: "notes", label: "notes" },
          ]}
          value={project()}
          onValueChange={setProject}
        />
      </Example>
    </>
  )
}

function SwitchAndStepper() {
  const [alertsAreOn, setAlertsAreOn] = createSignal(false)
  const [savedAgentsAtOnce, setSavedAgentsAtOnce] = createSignal(2)
  return (
    <Example part="Switch and number stepper">
      <Label for="desktop-alerts">Desktop alerts</Label>
      <Switch
        id="desktop-alerts"
        label="Desktop alerts"
        checked={alertsAreOn()}
        onCheckedChange={setAlertsAreOn}
      />
      <Switch label="Disabled" checked onCheckedChange={setAlertsAreOn} disabled />
      <NumberStepper
        label="Agents at once"
        value={savedAgentsAtOnce()}
        min={1}
        onValueCommit={setSavedAgentsAtOnce}
      />
      <output aria-label="Saved agents at once">{savedAgentsAtOnce()}</output>
    </Example>
  )
}

function Checkboxes() {
  const [codexIsChosen, setCodexIsChosen] = createSignal(false)
  return (
    <Example part="Checkbox">
      <span class="flex items-center gap-3">
        <Checkbox id="codex" checked={codexIsChosen()} onCheckedChange={setCodexIsChosen} />
        <Label for="codex" size="large">
          Codex
        </Label>
      </span>
      <Checkbox id="chosen-already" checked disabled onCheckedChange={setCodexIsChosen} />
      <Label for="chosen-already">Disabled</Label>
    </Example>
  )
}

function WorkInProgress() {
  return (
    <Example part="Progress">
      <Spinner label="Installing Claude Code" />
      <div class="flex w-80 flex-col gap-3">
        <ProgressBar label="Download of Gitea" value={312} max={640} />
        <LimitBar label="5-hour limit" left={58} mark={80} note="Resets in 3h 59m" color="orange" />
        <LimitBar label="Weekly limit" left={14} color="indigo" />
        <LimitBar label="Monthly limit" left={0} isReached note="Resets in 2d 4h" />
      </div>
      <div class="w-80">
        <StepCount ready={2} total={4} />
      </div>
      <div class="flex items-center gap-2 text-xs text-zinc-500">
        <span>Claude Code is writing</span>
        <WritingDots />
      </div>
    </Example>
  )
}

function ProjectTabs() {
  const [tab, setTab] = createSignal<string | null>("all")
  return (
    <Example part="Tabs">
      <Tabs value={tab()} onValueChange={setTab}>
        <TabsList aria-label="Project">
          <TabsTab value="all">All projects</TabsTab>
          <TabsTab value="shop-api">shop-api</TabsTab>
        </TabsList>
        <TabsPanel value={tab() ?? "all"}>Rows of {tab()}</TabsPanel>
      </Tabs>
    </Example>
  )
}

function ProjectPageTabLinks() {
  return (
    <Example part="Page top with tab links">
      <PageTop
        title="shop-api"
        tabs={
          <TabLinkList label="Project">
            <TabLink href="#requirements">Requirements</TabLink>
            <TabLink href="#tasks">Tasks</TabLink>
          </TabLinkList>
        }
      />
    </Example>
  )
}

function ListRows() {
  const [lastAction, setLastAction] = createSignal("None yet")
  return (
    <Example part="List row">
      <div class="w-full">
        <ListRow href="#task" class="grid-cols-[minmax(0,1fr)_auto]">
          <span class="text-sm">A row that opens a page</span>
          <span class="text-xs text-zinc-500">0 of 2 tasks done</span>
        </ListRow>
        <ListRow
          href="#requirement"
          class="grid-cols-[minmax(0,1fr)]"
          actions={
            <ActionsMenu
              label="Actions of the row"
              actions={[
                { name: "Rename", run: () => setLastAction("Rename") },
                { name: "Discard draft", danger: true, run: () => setLastAction("Discard draft") },
              ]}
            />
          }
        >
          <span class="text-sm">A row with actions. The last one: {lastAction()}</span>
        </ListRow>
        <ListRow class="grid-cols-[minmax(0,1fr)_auto]">
          <span class="text-sm">A row with nothing to open</span>
        </ListRow>
      </div>
    </Example>
  )
}

function Dialogs() {
  const [openDialog, setOpenDialog] = createSignal<"none" | "default" | "page">("none")
  const close = () => setOpenDialog("none")
  return (
    <Example part="Dialog">
      <Button onClick={() => setOpenDialog("default")}>Open the dialog</Button>
      <Button onClick={() => setOpenDialog("page")}>Open the page dialog</Button>
      <Dialog open={openDialog() === "default"} onClose={close}>
        <DialogHeader title="Install the Claude adapter?" />
        <DialogDescription>
          Agent OS runs one command on this computer. Nothing else changes.
        </DialogDescription>
        <DialogActions>
          <Button variant="quiet" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={close}>
            Install
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={openDialog() === "page"} onClose={close} size="page">
        <header class="flex h-14 items-center gap-3 border-b border-line px-5">
          <div class="min-w-0 grow">
            <DialogTitle size="small">Log in by email</DialogTitle>
          </div>
          <DialogCloseButton />
        </header>
      </Dialog>
    </Example>
  )
}

function Groups() {
  const [isOpen, setIsOpen] = createSignal(true)
  return (
    <Example part="Collapsible group">
      <div class="w-full">
        <CollapsibleGroup
          name="ON TRACK"
          tone="green"
          count="· 1 requirement"
          open={isOpen()}
          onOpenChange={setIsOpen}
        >
          <p class="border-t border-zinc-100 px-3 py-4">Log in by email</p>
        </CollapsibleGroup>
      </div>
    </Example>
  )
}

function DetailCard() {
  const [isOpen, setIsOpen] = createSignal(true)
  return (
    <Example part="Collapsible card">
      <div class="w-100">
        <CollapsibleCard title="Done when" open={isOpen()} onOpenChange={setIsOpen}>
          The form shows a sent message
        </CollapsibleCard>
      </div>
    </Example>
  )
}

function NoticeExample() {
  const queue = createNoticeQueue()
  return (
    <Example part="Notice">
      <Button
        onClick={() =>
          queue.show({
            kind: "GoodNews",
            title: "3 tasks planned",
            description: "Log in by email",
            link: { label: "See the tasks", href: "#tasks" },
          })
        }
      >
        Show good news
      </Button>
      <Button
        onClick={() =>
          queue.show({
            kind: "Problem",
            title: "shop-api is paused",
            description: "No new task starts before you resume.",
            link: { label: "See why", href: "#why" },
          })
        }
      >
        Show a problem
      </Button>
      <NoticeRegion queue={queue} />
    </Example>
  )
}

function StatusAndFeedback() {
  return (
    <>
      <NoticeExample />
      <Example part="Info tip">
        <span class="flex items-center gap-2 text-sm font-medium">
          Agents at once
          <InfoTip label="Agents at once" text="On this computer, over all projects." />
        </span>
        <span class="flex items-center gap-2 text-sm whitespace-nowrap">
          Long
          <InfoTip
            label="a long text"
            text={"A tip with a long text has more than one line. ".repeat(3)}
          />
        </span>
      </Example>
      <Example part="Link stack">
        <LinkStack label="Things that wait">
          <LinkStackRow href="#link-stack">A row that opens a page</LinkStackRow>
          <LinkStackRow href="#link-stack-more">2 more</LinkStackRow>
        </LinkStack>
      </Example>
      <Example part="Board">
        <div class="flex h-96 w-full flex-col">
          <Board label="Work by state">
            <BoardColumn name="Now" tone="green" count={12}>
              <For each={Array.from({ length: 12 }, (_, index) => index + 1)}>
                {(number) => (
                  <BoardCard href={`#board-card-${number}`}>
                    <span class="text-sm font-medium">Card {number}</span>
                  </BoardCard>
                )}
              </For>
            </BoardColumn>
            <BoardColumn name="Next" tone="gray" count={1}>
              <BoardCard
                href="#board-card-with-footer"
                footer={<Button variant="outline">Start</Button>}
              >
                <span class="text-sm font-medium">Card with a button</span>
                <span class="text-xs text-zinc-500">{"ProjectStateStoreSqlite".repeat(4)}</span>
              </BoardCard>
            </BoardColumn>
            <BoardColumn name="Later" tone="violet" count={0}>
              {null}
            </BoardColumn>
          </Board>
        </div>
      </Example>
      <Example part="Details tip">
        <span class="text-sm">
          <DetailsTip details="Requirement chats $0.25, Tasks $3.00." isFocusable>
            $3.25 spent
          </DetailsTip>
        </span>
      </Example>
      <Example part="Status">
        <For each={PILL_TONES}>{(tone) => <StatusPill tone={tone}>{tone}</StatusPill>}</For>
        <For each={DOT_TONES}>{(tone) => <StatusDot tone={tone} label={tone} />}</For>
        <AlertText>Not saved: the daemon did not answer.</AlertText>
        <AlertText tone="warning">agent-os/shop-api exists on the forge.</AlertText>
      </Example>
      <Example part="Loading and empty">
        <WaitingForContent label="Loading requirements" class="h-14 w-full" />
        <div class="w-full">
          <EmptyState
            drawing={<SolarIcon name="folder" size={32} />}
            title="No project yet"
            action={<Button variant="primary">Add a project</Button>}
          />
        </div>
        <div class="w-62">
          <EmptyState
            size="compact"
            title="No project yet"
            action={<Button variant="outline">Add a project</Button>}
          />
        </div>
      </Example>
    </>
  )
}

function ColorAndCommands() {
  return (
    <>
      <Example part="Color glow">
        <ColorGlow class="flex h-60 w-full items-center justify-center rounded-2xl border border-line">
          <p class="text-xl font-medium">A short message</p>
        </ColorGlow>
      </Example>
      <Example part="Guide card">
        <div class="w-full">
          <GuideCard top="1 of 2 ready">
            <GuideCardFocus>
              What the user does now
              <div>
                <Button variant="primary">Create the folder</Button>
              </div>
            </GuideCardFocus>
          </GuideCard>
        </div>
      </Example>
      <Example part="Command">
        <CommandText command="agent-os open" />
      </Example>
      <Example part="Centered page header and command on gray">
        <div class="flex flex-col items-center gap-6 rounded-3xl bg-zinc-100/70 px-8 py-10">
          <PageHeader title="A page in one card" lead="Its title is in the middle." isCentered />
          <CommandText command="agent-os open" on="gray" />
        </div>
      </Example>
    </>
  )
}

function LinesOfText() {
  const [lineCount, setLineCount] = createSignal(100_000)
  const [charactersPerLine, setCharactersPerLine] = createSignal(0)
  return (
    <Example part="Line list">
      <div class="flex h-80 w-full">
        <LineList
          label="Example log"
          goToEndLabel="Go to the newest"
          lineCount={lineCount()}
          onWidthChange={setCharactersPerLine}
        >
          {(index) => <>Line {index + 1}</>}
        </LineList>
      </div>
      <Button onClick={() => setLineCount((count) => count + 1)}>Add a line</Button>
      <output aria-label="Characters in a line">{charactersPerLine()}</output>
    </Example>
  )
}

const FRUIT = ["Apples", "Pears", "Plums"]

const PICKED_FRUIT = [
  { name: "Monday", label: "Mon", amounts: [4, 1, 2] },
  { name: "Tuesday", label: "Tue", amounts: [0, undefined, 0] },
  { name: "Wednesday", label: "Wed", amounts: [7, 0, 1] },
  { name: "Thursday", label: "Thu", amounts: [0.4, 0, 0.3] },
]

const kilogramsInWords = (amount: number | undefined) =>
  amount === undefined ? "Not weighed" : `${amount} kg`

function NumbersAndCharts() {
  return (
    <>
      <Example part="Stats">
        <Stats>
          <Stat name="Fruit" value="15.7 kg" info="Everything picked this week." />
          <Stat name="Days" value="4" />
        </Stats>
      </Example>
      <Example part="Stacked bar chart">
        <ChartLegend
          parts={[
            { name: "Apples", amount: "11.4 kg" },
            { name: "Pears", amount: "1 kg" },
            { name: "Plums", amount: "3.3 kg" },
          ]}
        />
        <div class="w-full">
          <StackedBarChart
            label="Fruit each day"
            parts={FRUIT}
            bars={PICKED_FRUIT}
            nameAmount={kilogramsInWords}
            nameScaleAmount={kilogramsInWords}
          />
        </div>
      </Example>
      <Example part="Ranked bars">
        <div class="w-full">
          <RankedBars
            label="Fruit"
            bars={[
              { name: "Apples", amount: 11.4, amountInWords: "11.4 kg" },
              { name: "Plums", amount: 3.3, amountInWords: "3.3 kg" },
            ]}
          />
        </div>
      </Example>
    </>
  )
}

/** Every part of the design system on one page, to look at and to test in a browser. */
export function Gallery() {
  return (
    <main class="mx-auto flex max-w-220 flex-col gap-10 px-8 py-16">
      <PageHeader
        title="Agent OS design system"
        lead="The parts in src/ui, in every look they have."
        actions={<Button variant="primary">The first action</Button>}
      />
      <Buttons />
      <ColorAndCommands />
      <TextFields />

      <MessageComposer />
      <ShortReplyExample />
      <Choices />
      <Checkboxes />
      <SwitchAndStepper />
      <WorkInProgress />
      <ProjectTabs />
      <ProjectPageTabLinks />
      <Dialogs />
      <Groups />
      <DetailCard />
      <ListRows />
      <LongList />
      <StatusAndFeedback />
      <NumbersAndCharts />
      <LinesOfText />
    </main>
  )
}
