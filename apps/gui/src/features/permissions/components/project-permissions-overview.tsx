import { DEFAULT_AUTONOMY_LEVEL, type ProjectId } from "@agent-os/domain"
import { For, Loading, Show } from "solid-js"
import { PageSectionsLoading } from "@/components/page-sections-loading.tsx"
import { TextWithNumberLinks } from "@/components/work-number-link.tsx"
import { AlertText } from "@/ui/alert-text.tsx"
import { Button } from "@/ui/button.tsx"
import { InfoTip } from "@/ui/info-tip.tsx"
import { ListRow } from "@/ui/list-row.tsx"
import { SectionHeading } from "@/ui/page-header.tsx"
import { RadioGroup, RadioOption } from "@/ui/radio-group.tsx"
import { StatusPill, type StatusPillTone } from "@/ui/status-pill.tsx"
import {
  createProjectPermissions,
  numberOfTask,
  type ProjectPermissions,
} from "../api/permission-overviews.ts"
import {
  createPermissionSettingsChange,
  type PermissionSettingsChange,
} from "../stores/permission-settings-change.ts"
import {
  AUTONOMY_LEVEL_CHOICES,
  groupPermissionRules,
  type PermissionRuleGroup,
} from "../utils/permission-rule-rows.ts"

const GROUP_TONE: Record<PermissionRuleGroup["name"], StatusPillTone> = {
  Allowed: "green",
  Denied: "red",
}

function AutonomyLevelRadios(props: {
  permissions: ProjectPermissions
  change: PermissionSettingsChange
}) {
  return (
    <section aria-labelledby="autonomy-level-heading" class="flex flex-col gap-3">
      <SectionHeading id="autonomy-level-heading">Autonomy level</SectionHeading>
      <RadioGroup
        label="Autonomy level"
        value={props.permissions.overview.autonomy}
        disabled={props.change.changeState()._tag === "Saving"}
        onValueChange={(level) => props.change.chooseAutonomy(props.permissions.project.id, level)}
        class="flex flex-col"
      >
        <For each={AUTONOMY_LEVEL_CHOICES}>
          {(choice) => (
            <RadioOption
              value={choice.level}
              title={choice.name}
              note={choice.level === DEFAULT_AUTONOMY_LEVEL ? "default" : undefined}
              description={choice.meaning}
              size="large"
            />
          )}
        </For>
      </RadioGroup>
    </section>
  )
}

function RulesYouGave(props: {
  permissions: ProjectPermissions
  change: PermissionSettingsChange
}) {
  const groups = () =>
    groupPermissionRules(props.permissions.overview.rules, props.permissions.project.name, (task) =>
      numberOfTask(props.permissions, task),
    )
  return (
    <section aria-labelledby="rules-heading" class="flex flex-col">
      <div class="mb-2 flex items-center gap-2">
        <SectionHeading id="rules-heading">Rules you gave</SectionHeading>
        <InfoTip
          label="Rules you gave"
          text='Your answer to an agent that waits adds a rule: "Allow for this task", "Always allow" or "Always deny".'
        />
      </div>
      <Show
        when={groups().length > 0}
        fallback={<p class="text-sm text-zinc-500">No rules yet.</p>}
      >
        <For each={groups()}>
          {(group) => (
            <section aria-label={group.name} class="flex flex-col">
              <div class="flex items-center gap-2 px-1 pt-3 pb-2">
                <StatusPill tone={GROUP_TONE[group.name]}>{group.name}</StatusPill>
                <span class="text-xs text-zinc-500">
                  {group.rows.length} {group.rows.length === 1 ? "rule" : "rules"}
                </span>
              </div>
              <For each={group.rows}>
                {(row) => (
                  <ListRow class="grid-cols-[minmax(0,1fr)_150px_120px_84px]">
                    <span class="flex min-w-0 flex-col gap-0.5">
                      <span class="text-sm">{row.whatItCovers}</span>
                      <span class="truncate font-mono text-xs text-zinc-500">
                        {row.rule.subjectPattern}
                      </span>
                    </span>
                    <span class="text-xs text-zinc-700">
                      <TextWithNumberLinks text={row.scope} links={props.permissions.numberLinks} />
                    </span>
                    <span class="text-xs text-zinc-500">{row.givenOn}</span>
                    <Button
                      disabled={props.change.changeState()._tag === "Saving"}
                      onClick={() => props.change.revokeRule(row.rule.id)}
                    >
                      Revoke
                    </Button>
                  </ListRow>
                )}
              </For>
            </section>
          )}
        </For>
      </Show>
    </section>
  )
}

/** A project's Permissions tab: its level, its rules, and the fixed limits. */
export function ProjectPermissionsOverview(props: { project: ProjectId }) {
  const allPermissions = createProjectPermissions()
  const change = createPermissionSettingsChange()
  const projectPermissions = () =>
    allPermissions().find((permissions) => permissions.project.id === props.project)
  return (
    <Loading fallback={<PageSectionsLoading label="Loading permissions" sectionCount={3} />}>
      <Show when={projectPermissions()}>
        {(permissions) => (
          <div class="flex flex-col gap-8">
            <p class="text-base text-zinc-600">
              What agents may do in this project. At every level, they work only in their own copy
              of your code.
            </p>
            <AutonomyLevelRadios permissions={permissions()} change={change} />
            <Show when={change.changeState()._tag === "SaveFailed"}>
              <AlertText>The change was not saved. Try again.</AlertText>
            </Show>
            <RulesYouGave permissions={permissions()} change={change} />
          </div>
        )}
      </Show>
    </Loading>
  )
}
