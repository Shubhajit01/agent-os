package trial

import (
	"context"
	"time"
)

// StateAccess is the reads and writes that both the store and an open transaction have. A step
// that must join a transaction takes a StateAccess argument.
type StateAccess interface {
	// Apply returns *ChangeError when the change is refused.
	Apply(ctx context.Context, project ProjectID, change Change) error
	// Requirement returns *RequirementNotFoundError when there is none.
	Requirement(ctx context.Context, project ProjectID, id RequirementID) (Requirement, error)
	TasksOf(ctx context.Context, project ProjectID, requirement RequirementID) ([]Task, error)
}

type ProjectStateStore interface {
	StateAccess
	// Transaction runs body in one transaction. An error from body rolls back all of it. Body must
	// use the StateAccess it gets: a call to the store inside would wait forever.
	Transaction(ctx context.Context, body func(transaction StateAccess) error) error
	// Heartbeat returns *ClaimLostError when this device no longer holds the claim.
	Heartbeat(ctx context.Context, project ProjectID, task TaskID) error
}

type ChangeManager interface {
	// DiscardWorkOfReplacedRequirement runs inside the lock's transaction.
	// Errors: *RequirementCannotBeReplacedError, *ChangeError.
	DiscardWorkOfReplacedRequirement(ctx context.Context, transaction StateAccess, project ProjectID, replacement Requirement) ([]TaskID, error)
}

type Workspace struct{ Path, Branch string }

type Workspaces interface {
	Prepare(ctx context.Context, project ProjectID, task Task) (Workspace, error)
	Remove(ctx context.Context, project ProjectID, workspace Workspace) error
}

type AgentSession interface {
	// Prompt sends one prompt. Updates come on the channel, which closes at the end of the turn.
	// A cancel of ctx cancels the turn. The error function gives the stream's error, if any,
	// after the channel closes.
	Prompt(ctx context.Context, text string) (<-chan AgentUpdate, func() error)
	// Close stops the agent process. Safe to call more than once.
	Close() error
}

type AgentRuntime interface {
	// Open starts the agent in cwd. The caller must Close the session. Error: *AgentStartError.
	Open(ctx context.Context, cwd string, access string) (AgentSession, error)
}

type RunLog interface {
	Write(project ProjectID, task TaskID, attempt int, update AgentUpdate) error
	Finish(project ProjectID, task TaskID, attempt int) error
}

// Clock is time, given as a service so that tests do not wait.
type Clock interface {
	// After is like time.After.
	After(duration time.Duration) <-chan time.Time
}

type Logger interface {
	Warning(message string, err error)
}
