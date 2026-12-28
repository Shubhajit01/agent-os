import type {
  DiscussionId,
  ProjectId,
  Requirement,
  RequirementId,
  RequirementName,
} from "@agent-os/domain"
import { type ExpectedChange, expectedChangeOf } from "@/lib/expected-changes.ts"
import { requirementOverviewQuestion } from "../api/requirement-overview.ts"
import { requirementPanelQuestion } from "../api/requirement-panel-data.ts"

const changeInListAndPanel = (
  project: ProjectId,
  id: RequirementId,
  change: (requirement: Requirement) => Requirement,
): ReadonlyArray<ExpectedChange> => [
  expectedChangeOf(requirementOverviewQuestion(project), ({ rows }) => ({
    rows: rows.map((row) =>
      row.requirement.id === id ? { ...row, requirement: change(row.requirement) } : row,
    ),
  })),
  expectedChangeOf(requirementPanelQuestion(project, id), (panel) => ({
    ...panel,
    detail: { ...panel.detail, requirement: change(panel.detail.requirement) },
  })),
]

export const renamedRequirement = (project: ProjectId, id: RequirementId, name: RequirementName) =>
  changeInListAndPanel(project, id, (requirement) => ({ ...requirement, name }))

/** Only a plan that still waits: a newer status stays. */
export const approvedPlan = (project: ProjectId, id: RequirementId) =>
  changeInListAndPanel(project, id, (requirement) =>
    requirement.status === "waiting_for_approval"
      ? { ...requirement, status: "planned" }
      : requirement,
  )

export const withoutDraft = (
  project: ProjectId,
  id: RequirementId,
): ReadonlyArray<ExpectedChange> => [
  expectedChangeOf(requirementOverviewQuestion(project), ({ rows }) => ({
    rows: rows.filter((row) => row.requirement.id !== id),
  })),
]

export const withoutOpenQuestion = (
  project: ProjectId,
  id: RequirementId,
  answered: DiscussionId,
): ReadonlyArray<ExpectedChange> => [
  expectedChangeOf(requirementOverviewQuestion(project), ({ rows }) => ({
    rows: rows.map((row) => ({
      ...row,
      openQuestions: row.openQuestions.filter((question) => question.id !== answered),
    })),
  })),
  expectedChangeOf(requirementPanelQuestion(project, id), (panel) => ({
    ...panel,
    detail: {
      ...panel.detail,
      openDiscussions: panel.detail.openDiscussions.filter(({ id }) => id !== answered),
    },
  })),
]
