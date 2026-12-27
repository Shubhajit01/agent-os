import type { ProjectId } from "@agent-os/domain"
import { Loading, Show } from "solid-js"
import { DEFAULT_PROJECT_APPEARANCE } from "@/components/icons/project-icon.tsx"
import { PageSectionsLoading } from "@/components/page-sections-loading.tsx"
import { ProjectLookPicker } from "@/components/project-look-picker.tsx"
import { Button } from "@/ui/button.tsx"
import { createProjectOfSettings } from "../api/project-of-settings.ts"
import { createConfirmation } from "../stores/confirmation.ts"
import { createProjectLookEditing } from "../stores/project-look-editing.ts"
import { createSettingsChange } from "../stores/settings-change.ts"
import { ProjectCommandsSection } from "./project-commands-section.tsx"
import {
  ChangeNotSavedAlert,
  ConfirmedButton,
  SettingRow,
  SettingsSection,
} from "./setting-parts.tsx"

/**
 * A project's Settings tab: its folder, its icon and color, and Forget. After Forget, the project's
 * page says that the project is not in Agent OS.
 */
export function ProjectSettingsOverview(props: { project: ProjectId }) {
  const change = createSettingsChange()
  const confirmation = createConfirmation()
  const lookEditing = createProjectLookEditing()
  const shownProject = createProjectOfSettings(props.project, change.savedChangeCount)
  return (
    <Loading fallback={<PageSectionsLoading label="Loading settings" sectionCount={1} />}>
      <ChangeNotSavedAlert change={change} />
      <Show when={shownProject()}>
        {(project) => (
          <>
            <SettingsSection title="Project">
              <SettingRow
                name="Folder"
                value={
                  <>
                    <span class="truncate font-mono text-xs">{project().path}</span>
                    <Show when={project().status === "missing"}>
                      <span class="text-xs text-amber-700">Folder missing</span>
                    </Show>
                  </>
                }
              />
              <SettingRow name="Icon and color" description="How the project shows in the app.">
                <Show when={lookEditing.pickedLook() === undefined}>
                  <Button
                    onClick={() =>
                      lookEditing.start(project().appearance ?? DEFAULT_PROJECT_APPEARANCE)
                    }
                  >
                    Change icon and color
                  </Button>
                </Show>
              </SettingRow>
              <Show when={lookEditing.pickedLook()}>
                {(pickedLook) => (
                  <div class="flex flex-col gap-6 pb-6">
                    <ProjectLookPicker
                      appearance={pickedLook()}
                      onChange={(appearance) => lookEditing.pick(appearance)}
                    />
                    <div class="flex gap-2">
                      <Button
                        busy={change.changeState()._tag === "Saving"}
                        onClick={() => {
                          change.setProjectAppearance(project().id, pickedLook())
                          lookEditing.stop()
                        }}
                      >
                        Save icon and color
                      </Button>
                      <Button variant="quiet" onClick={() => lookEditing.stop()}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </Show>
              <SettingRow
                name="Forget project"
                description="Agent OS stops working on it. Its folder and the forge stay as they are."
              >
                <ConfirmedButton
                  variant="danger"
                  confirmation={confirmation}
                  change={change}
                  confirmationKey={`project:${project().id}`}
                  label="Forget"
                  askAgain="Forget it?"
                  onConfirmed={() => change.forgetProject(project().id)}
                />
              </SettingRow>
            </SettingsSection>
            <ProjectCommandsSection project={project().id} change={change} />
          </>
        )}
      </Show>
    </Loading>
  )
}
