import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browser, chromium, type Page } from "playwright"

const guiFolder = join(import.meta.dir, "..")
let galleryFiles: string
let galleryServer: Bun.Server<undefined>
let browser: Browser
let page: Page
let browserProblems: Array<string>

beforeAll(async () => {
  galleryFiles = await mkdtemp(join(tmpdir(), "agent-os-gallery-"))
  const build = Bun.spawnSync(
    [
      ...["bunx", "vite", "build", "gallery", "--config", "vite.config.ts"],
      ...["--outDir", galleryFiles, "--emptyOutDir", "--logLevel", "error"],
    ],
    { cwd: guiFolder },
  )
  if (build.exitCode !== 0) throw new Error(build.stderr.toString())
  galleryServer = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      const { pathname } = new URL(request.url)
      return new Response(Bun.file(join(galleryFiles, pathname === "/" ? "index.html" : pathname)))
    },
  })
  browser = await chromium.launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await galleryServer?.stop(true)
  await rm(galleryFiles, { recursive: true, force: true })
})

beforeEach(async () => {
  await page?.close()
  page = await browser.newPage()
  browserProblems = []
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) browserProblems.push(message.text())
  })
  page.on("pageerror", (error) => browserProblems.push(error.message))
  await page.goto(galleryServer.url.href)
  await page.getByRole("heading", { name: "Agent OS design system" }).waitFor()
})

/** The CSS properties that start to move in the parts that match `selector`, from now on. */
const watchMovingProperties = async (selector: string) => {
  const movingProperties = new Set<string>()
  const functionName = `reportMovingProperty${Math.random().toString(36).slice(2)}`
  await page.exposeFunction(functionName, (property: string) => movingProperties.add(property))
  await page.evaluate(
    ([matching, report]) =>
      document.addEventListener("transitionrun", (event) => {
        if (event.target instanceof Element && event.target.matches(matching)) {
          ;(window as unknown as Record<string, (property: string) => void>)[report]?.(
            event.propertyName,
          )
        }
      }),
    [selector, functionName] as const,
  )
  return movingProperties
}

const DIALOG = '[data-slot="dialog-content"]'

const part = (name: string) => page.getByRole("region", { name, exact: true })

describe("the design system in a browser", () => {
  test("a notice shows over the page with its link; a problem stays until the user closes it", async () => {
    await page.getByRole("button", { name: "Show a problem" }).click()
    await page.getByText("shop-api is paused").first().waitFor()
    expect(await page.getByRole("link", { name: "See why" }).getAttribute("href")).toBe("#why")
    const notice = await page.locator('[data-slot="toast"]').boundingBox()
    const pageWidth = await page.evaluate(() => document.documentElement.clientWidth)
    expect(notice?.x).toBeCloseTo((pageWidth - 360) / 2, 0)
    await page.getByRole("button", { name: "Close" }).click()
    await page.getByRole("link", { name: "See why" }).waitFor({ state: "detached" })
    expect(browserProblems).toEqual([])
  })

  test("a long list has only the rows near the window on the page, and a scroll reaches the last", async () => {
    const list = part("Virtual rows")
    await list.scrollIntoViewIfNeeded()
    await list.getByText("Row 1", { exact: true }).waitFor()
    expect(await list.getByText(/^Row \d+$/).count()).toBeLessThan(100)
    await list.getByText("Row 1", { exact: true }).evaluate((row) => {
      const box = row.closest(".overflow-y-auto")
      if (box !== null) box.scrollTop = box.scrollHeight
    })
    await list.getByText("Row 1000", { exact: true }).waitFor()
    expect(browserProblems).toEqual([])
  })

  test("the gallery shows every part with no error in the console", () => {
    expect(browserProblems).toEqual([])
  })

  test("content that is late keeps its space, and shows the line at the top only after 1 s", async () => {
    const waiting = part("Loading and empty").getByRole("status", { name: "Loading requirements" })
    const newWait = await waiting.evaluate((shownWait) => {
      const wait = shownWait.cloneNode(true) as Element
      shownWait.after(wait)
      const line = wait.firstElementChild
      if (line === null) throw new Error("The part that waits has no line")
      const visibilityAtFirst = getComputedStyle(line).visibility
      const stayHidden = line
        .getAnimations()
        .find((motion) => motion instanceof CSSAnimation && motion.animationName === "stay-hidden")
      const hiddenMilliseconds = stayHidden?.effect?.getComputedTiming().endTime
      stayHidden?.finish()
      const visibilityAtTheEnd = getComputedStyle(line).visibility
      const height = wait.getBoundingClientRect().height
      wait.remove()
      return { height, visibilityAtFirst, hiddenMilliseconds, visibilityAtTheEnd }
    })
    expect(newWait).toEqual({
      height: 56,
      visibilityAtFirst: "hidden",
      hiddenMilliseconds: 1000,
      visibilityAtTheEnd: "visible",
    })
  })

  test("an info tip shows its text on hover and hides it on Escape", async () => {
    await part("Info tip").getByRole("button", { name: "About Agents at once" }).hover()
    const tip = page
      .getByRole("tooltip")
      .filter({ hasText: "On this computer, over all projects." })
    await tip.waitFor()
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
  })

  test("the text of a tip stays in its box, also beside text that does not wrap", async () => {
    await part("Info tip").getByRole("button", { name: "About a long text" }).hover()
    const tip = page.getByRole("tooltip").filter({ hasText: "more than one line" })
    await tip.waitFor()
    expect(await tip.evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true)
  })

  test("a button runs its action from the keyboard, and Tab skips a disabled one", async () => {
    await part("Button").getByRole("button", { name: "Primary" }).focus()
    await page.keyboard.press("Enter")
    await part("Button").getByText("1", { exact: true }).waitFor()
    await part("Button").getByRole("button", { name: "Large" }).focus()
    await page.keyboard.press("Tab")
    const link = part("Button").getByRole("link", { name: "Link" })
    expect(await link.evaluate((element) => element === document.activeElement)).toBe(true)
    expect(await link.getAttribute("href")).toBe("#next")
  })

  test("a field ties its label and error to the input", async () => {
    await part("Field").getByLabel("Name").fill("notes")
    const address = part("Field").getByLabel("Address")
    expect(await address.getAttribute("aria-invalid")).toBe("true")
    const errorId = (await address.getAttribute("aria-describedby")) ?? ""
    expect(await page.locator(`[id="${errorId}"]`).textContent()).toContain("https://host")
  })

  test("Enter sends the message, Shift+Enter starts a new line", async () => {
    const message = part("Composer").getByRole("textbox", { name: "Message", exact: true })
    await message.fill("Log in")
    await message.press("Shift+Enter")
    expect(await message.inputValue()).toBe("Log in\n")
    await part("Composer").getByText("nothing").waitFor()
    await message.fill("Log in by email")
    await message.press("Enter")
    await part("Composer").locator("output", { hasText: "Log in by email" }).waitFor()
  })

  test("an empty message is not sent, not with Enter and not with the button", async () => {
    const message = part("Composer").getByRole("textbox", { name: "Message", exact: true })
    await message.fill("Log in")
    await message.press("Enter")
    await part("Composer").locator("output", { hasText: "Log in" }).waitFor()
    await message.fill("   ")
    await message.press("Enter")
    expect(await part("Composer").locator("output").textContent()).toBe("Log in")
    const sendButton = part("Composer").getByRole("button", { name: "Send" }).first()
    expect(await sendButton.isDisabled()).toBe(true)
  })

  test("a short reply sends with Enter or its button, and never empty", async () => {
    const reply = part("Short reply")
    const answer = reply.getByRole("textbox", { name: "Your answer" })
    expect(await reply.getByRole("button", { name: "Answer" }).isDisabled()).toBe(true)
    await answer.fill("Keep it")
    await answer.press("Enter")
    await reply.locator("output", { hasText: "Keep it" }).waitFor()
    await answer.fill("Delete it")
    await reply.getByRole("button", { name: "Answer" }).click()
    await reply.locator("output", { hasText: "Delete it" }).waitFor()
  })

  test("arrow keys move in a radio group, a segmented control and tabs", async () => {
    const balanced = page.getByRole("radio", { name: /Balanced/ })
    await page.getByRole("radio", { name: /Careful/ }).focus()
    await page.keyboard.press("ArrowDown")
    expect(await balanced.isChecked()).toBe(true)
    await page.getByRole("radio", { name: "orange" }).focus()
    await page.keyboard.press("ArrowRight")
    expect(await page.getByRole("radio", { name: "blue" }).isChecked()).toBe(true)
    await page.getByRole("radio", { name: "Agent OS, when checks pass" }).focus()
    await page.keyboard.press("ArrowRight")
    expect(await page.getByRole("radio", { name: "You, in the forge" }).isChecked()).toBe(true)
    await page.getByRole("tab", { name: "All projects" }).focus()
    await page.keyboard.press("ArrowRight")
    await page.getByRole("tabpanel", { name: "shop-api" }).getByText("Rows of shop-api").waitFor()
  })

  test("a select opens, moves and picks from the keyboard", async () => {
    await part("Select").getByRole("combobox", { name: "Project" }).focus()
    await page.keyboard.press("Enter")
    await page.getByRole("option", { name: "notes" }).waitFor()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await part("Select").getByRole("combobox").getByText("notes").waitFor()
  })

  test("the number stepper reports a number once it is ready, and never one below the minimum", async () => {
    const stepper = part("Switch and number stepper")
    const saved = async () =>
      Number(await stepper.locator('output[aria-label="Saved agents at once"]').textContent())
    await stepper.getByRole("button", { name: "More" }).click()
    expect(await saved()).toBe(3)
    const typed = stepper.getByRole("textbox", { name: "Agents at once" })
    await typed.fill("5")
    expect(await saved()).toBe(3)
    await typed.press("Enter")
    expect(await saved()).toBe(5)
    await typed.fill("0")
    await typed.press("Enter")
    expect(await saved()).toBe(1)
    expect(await typed.inputValue()).toBe("1")
  })

  test("a switch turns on with a click on its label, and off with Space", async () => {
    const alerts = page.getByRole("switch", { name: "Desktop alerts" })
    await page.getByText("Desktop alerts", { exact: true }).click()
    expect(await alerts.isChecked()).toBe(true)
    await alerts.press("Space")
    expect(await alerts.isChecked()).toBe(false)
  })

  test("a dialog keeps the focus, closes with Escape and gives the focus back", async () => {
    for (const size of ["dialog", "page dialog"]) {
      const opener = page.getByRole("button", { name: `Open the ${size}`, exact: true })
      await opener.click()
      const dialog = page.getByRole("dialog")
      await dialog.waitFor()
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      )
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "detached" })
      expect(await opener.evaluate((element) => element === document.activeElement)).toBe(true)
    }
  })

  test("a dialog fades and grows in, and fades out when its own button closes it", async () => {
    const whileOpening = await watchMovingProperties(DIALOG)
    await page.getByRole("button", { name: "Open the dialog", exact: true }).click()
    const cancel = page.getByRole("dialog").getByRole("button", { name: "Cancel" })
    await cancel.waitFor()
    while (whileOpening.size < 2) await page.waitForTimeout(10)
    expect([...whileOpening].sort()).toEqual(["opacity", "scale"])
    const whileClosing = await watchMovingProperties(DIALOG)
    await cancel.click()
    await page.getByRole("dialog").waitFor({ state: "detached" })
    expect([...whileClosing].sort()).toEqual(["opacity", "scale"])
  })

  test("with reduced motion a dialog and a group only fade", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const moving = await watchMovingProperties(`${DIALOG}, [data-slot="collapsible-panel"]`)
    await page.getByRole("button", { name: "Open the dialog", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click()
    await page.getByRole("dialog").waitFor({ state: "detached" })
    await page.getByRole("button", { name: /ON TRACK/ }).click()
    await part("Collapsible group")
      .locator('[data-slot="collapsible-panel"]')
      .waitFor({ state: "detached" })
    expect([...moving]).toEqual(["opacity"])
  })

  test("a press on the title of a card folds its content, and a second press shows it", async () => {
    const card = part("Collapsible card").getByRole("region", { name: "Done when" })
    const content = card.getByText("The form shows a sent message")
    await content.waitFor()
    await card.getByRole("button", { name: "Done when" }).click()
    await content.waitFor({ state: "detached" })
    await card.getByRole("button", { name: "Done when" }).click()
    await content.waitFor()
  })

  test("a list row is a link only when it opens a page", async () => {
    const rows = part("List row")
    await rows.getByRole("link", { name: "A row that opens a page" }).waitFor()
    expect(await rows.getByRole("link").count()).toBe(2)
    expect(await rows.getByRole("link", { name: "A row with nothing to open" }).count()).toBe(0)
  })

  test("each row of a link stack is one link, named by its text, and opens its page", async () => {
    const stack = part("Link stack").getByRole("navigation", { name: "Things that wait" })
    expect(await stack.getByRole("link").count()).toBe(2)
    await stack.getByRole("link", { name: "A row that opens a page" }).focus()
    await page.keyboard.press("Enter")
    await page.waitForURL(/#link-stack$/)
  })

  test("a column of a board scrolls on its own, and a button on a card does not open the card", async () => {
    const board = page.getByRole("region", { name: "Work by state" })
    const lastCard = board.getByRole("link", { name: "Card 12" })
    const nextColumn = board.getByRole("region", { name: "Next" })
    await board.scrollIntoViewIfNeeded()
    const placeOfNextColumn = await nextColumn.boundingBox()
    await lastCard.scrollIntoViewIfNeeded()
    expect(await nextColumn.boundingBox()).toEqual(placeOfNextColumn)
    await nextColumn.getByRole("button", { name: "Start" }).click()
    expect(new URL(page.url()).hash).toBe("")
    await lastCard.click()
    expect(new URL(page.url()).hash).toBe("#board-card-12")
  })

  test("a long word on a card breaks, so a board that fits does not scroll sideways", async () => {
    const board = page.getByRole("region", { name: "Work by state" })
    await board.getByText("ProjectStateStoreSqlite").waitFor()
    expect(await board.evaluate((area) => area.scrollWidth - area.clientWidth)).toBe(0)
  })

  test("a group folds, and says so to a screen reader", async () => {
    const name = page.getByRole("button", { name: /ON TRACK/ })
    expect(await name.getAttribute("aria-expanded")).toBe("true")
    await name.click()
    await page.getByRole("region", { name: "ON TRACK" }).getByText("Log in by email").waitFor({
      state: "detached",
    })
    expect(await name.getAttribute("aria-expanded")).toBe("false")
  })

  test("the label of a checkbox checks it, and a disabled one stays", async () => {
    const codex = page.getByRole("checkbox", { name: "Codex" })
    await page.getByText("Codex", { exact: true }).click()
    expect(await codex.isChecked()).toBe(true)
    await codex.press("Space")
    expect(await codex.isChecked()).toBe(false)
    expect(await page.getByRole("checkbox", { name: "Disabled" }).isDisabled()).toBe(true)
  })

  test("a chart shows what a bar is made of on hover, and the arrow keys move between bars", async () => {
    const chart = part("Stacked bar chart")
    const details = page.getByRole("tooltip")
    await chart.getByRole("img", { name: "Monday: 7 kg, Apples 4 kg, Pears 1 kg" }).hover()
    await details.filter({ hasText: "Monday" }).waitFor()
    await chart.getByRole("img", { name: "Wednesday: 8 kg" }).focus()
    await page.keyboard.press("ArrowLeft")
    await details.filter({ hasText: "Tuesday" }).getByText("Not weighed").first().waitFor()
    await page.keyboard.press("Home")
    await details.filter({ hasText: "Monday" }).waitFor()
    expect(browserProblems).toEqual([])
  })

  test("the parts of a bar fill it, also when they add up to less than one", async () => {
    const thursday = part("Stacked bar chart").getByRole("img", { name: "Thursday" })
    const { barHeight, partsHeight } = await thursday.evaluate((trigger) => {
      const bar = trigger.firstElementChild as Element
      const heights = [...bar.children].map((child) => child.getBoundingClientRect().height)
      return {
        barHeight: bar.getBoundingClientRect().height,
        partsHeight: heights.reduce((sum, height) => sum + height, 0),
      }
    })
    const gapBetweenTwoParts = 2
    expect(partsHeight).toBeCloseTo(barHeight - gapBetweenTwoParts, 0)
  })

  test("a list of 100,000 lines has only the lines in view in the page, and follows its end", async () => {
    const example = part("Line list")
    const list = example.getByRole("log", { name: "Example log" })
    await list.scrollIntoViewIfNeeded()
    await list.getByText("Line 100000", { exact: true }).waitFor()
    expect(await list.getByText(/^Line \d+$/).count()).toBeLessThan(80)
    const addLine = example.getByRole("button", { name: "Add a line" })
    await addLine.click()
    await list.getByText("Line 100001", { exact: true }).waitFor()

    await list.focus()
    await page.keyboard.press("Home")
    await list.getByText("Line 1", { exact: true }).waitFor()
    await addLine.click()
    expect(await list.evaluate((element) => element.scrollTop)).toBe(0)
    await example.getByRole("button", { name: "Go to the newest" }).click()
    await list.getByText("Line 100002", { exact: true }).waitFor()
    await example.getByRole("button", { name: "Go to the newest" }).waitFor({ state: "detached" })
  })

  test("a line list says how many characters fit, also after its width changed", async () => {
    const example = part("Line list")
    const characters = async () =>
      Number(await example.getByLabel("Characters in a line").textContent())
    const before = await characters()
    expect(before).toBeGreaterThan(40)
    await page.setViewportSize({ width: 500, height: 800 })
    await page.waitForFunction(
      (charactersBefore) =>
        Number(document.querySelector('[aria-label="Characters in a line"]')?.textContent) <
        charactersBefore,
      before,
    )
  })

  test("a progress bar says how far the work is; a spinner says only that it runs", async () => {
    const download = page.getByRole("progressbar", { name: "Download of Gitea" })
    expect(await download.getAttribute("aria-valuenow")).toBe("312")
    const spinner = page.getByRole("progressbar", { name: "Installing Claude Code" })
    expect(await spinner.getAttribute("aria-valuenow")).toBeNull()
  })

  test("a limit bar draws its mark at the pace, and a reached one is red", async () => {
    const lookOf = (name: string) =>
      page.getByRole("progressbar", { name }).evaluate((bar) => {
        const track = bar.firstElementChild as HTMLElement
        const mark = bar.parentElement?.querySelector<HTMLElement>("[aria-hidden]")
        return { color: getComputedStyle(track).backgroundColor, markAt: mark?.style.left }
      })
    const withinLimit = await lookOf("5-hour limit")
    const reached = await lookOf("Monthly limit")
    expect(withinLimit.markAt).toBe("80%")
    expect(reached.markAt).toBeUndefined()
    expect(reached.color).not.toBe(withinLimit.color)
  })

  test("the writing dots jump one after the other; with reduced motion they fade in place", async () => {
    const animationsOfTheDots = () =>
      page
        .locator(".writing-dot")
        .evaluateAll((dots) =>
          dots.map((dot) => [
            getComputedStyle(dot).animationName,
            getComputedStyle(dot).animationDelay,
          ]),
        )
    expect(await animationsOfTheDots()).toEqual([
      ["writing-dot-jump", "0s"],
      ["writing-dot-jump", "0.1s"],
      ["writing-dot-jump", "0.2s"],
    ])
    await page.emulateMedia({ reducedMotion: "reduce" })
    expect(await animationsOfTheDots()).toEqual([
      ["writing-dot-fade", "0s"],
      ["writing-dot-fade", "0.1s"],
      ["writing-dot-fade", "0.2s"],
    ])
  })

  test("the actions of a row open by keyboard, run, and do not open the row's page", async () => {
    const row = part("List row")
    await row.getByRole("button", { name: "Actions of the row" }).focus()
    await page.keyboard.press("Enter")
    await page.getByRole("menuitem", { name: "Rename" }).waitFor()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await row.getByText("The last one: Discard draft").waitFor()
    expect(new URL(page.url()).hash).toBe("")
  })
})
