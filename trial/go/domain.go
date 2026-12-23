// Package trial is req lock and one agent run of Agent OS, written in Go to compare styles.
// A trial only, not for merge.
package trial

type ProjectID string
type RequirementID string
type TaskID string

type RequirementStatus string

const (
	RequirementDraft    RequirementStatus = "draft"
	RequirementLocked   RequirementStatus = "locked"
	RequirementPlanned  RequirementStatus = "planned"
	RequirementDone     RequirementStatus = "done"
	RequirementReplaced RequirementStatus = "replaced"
)

type Requirement struct {
	ID         RequirementID
	Status     RequirementStatus
	Text       string
	Structured *StructuredRequirement
	Replaces   *RequirementID
}

type StructuredRequirement struct{ Goal string }

type TaskStatus string

const (
	TaskPlanned   TaskStatus = "planned"
	TaskClaimed   TaskStatus = "claimed"
	TaskRunning   TaskStatus = "running"
	TaskVerified  TaskStatus = "verified"
	TaskInReview  TaskStatus = "in_review"
	TaskDone      TaskStatus = "done"
	TaskFailed    TaskStatus = "failed"
	TaskDiscarded TaskStatus = "discarded"
)

type Task struct {
	ID            TaskID
	RequirementID RequirementID
	Status        TaskStatus
	Attempts      int
	Title         string
}

// Change is one write to the Core state. Exactly one field is set.
type Change struct {
	RequirementLocked   *RequirementID
	RequirementReplaced *struct{ Requirement, By RequirementID }
	TaskDiscarded       *TaskID
	TaskStarted         *struct {
		Task    TaskID
		Attempt int
	}
}

type AgentUpdate struct {
	Message    string
	TurnEnded  bool
	StopReason string
	Result     string
}

// RunOutcome is the agent's final answer of one attempt (a part of the real one).
type RunOutcome struct {
	Outcome string `json:"outcome"`
	Summary string `json:"summary"`
}

func isUnfinished(status TaskStatus) bool {
	switch status {
	case TaskPlanned, TaskClaimed, TaskRunning, TaskVerified, TaskInReview:
		return true
	}
	return false
}

func isReplaceable(status RequirementStatus) bool {
	return status == RequirementLocked || status == RequirementPlanned
}
