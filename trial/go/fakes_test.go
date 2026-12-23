package trial

import (
	"context"
	"errors"
	"maps"
	"sync"
	"time"
)

type rows struct {
	requirements map[RequirementID]Requirement
	tasks        map[TaskID]Task
	claimed      map[TaskID]bool
}

func (r rows) copy() rows {
	return rows{maps.Clone(r.requirements), maps.Clone(r.tasks), maps.Clone(r.claimed)}
}

// inMemoryStore works on a copy of the rows in a transaction and keeps it only when body
// returns no error. One transaction at a time, like SQLite.
type inMemoryStore struct {
	mutex          sync.Mutex
	transactionMux sync.Mutex
	rows           rows
	applied        []Change
}

func newInMemoryStore(requirements []Requirement, tasks []Task) *inMemoryStore {
	store := &inMemoryStore{rows: rows{map[RequirementID]Requirement{}, map[TaskID]Task{}, map[TaskID]bool{}}}
	for _, requirement := range requirements {
		store.rows.requirements[requirement.ID] = requirement
	}
	for _, task := range tasks {
		store.rows.tasks[task.ID] = task
		if task.Status == TaskClaimed {
			store.rows.claimed[task.ID] = true
		}
	}
	return store
}

type rowsAccess struct {
	store  *inMemoryStore
	target *rows
}

func applyTo(target *rows, change Change) error {
	setRequirement := func(id RequirementID, status RequirementStatus) error {
		row, found := target.requirements[id]
		if !found {
			return &ChangeError{Reason: "no " + string(id)}
		}
		row.Status = status
		target.requirements[id] = row
		return nil
	}
	setTask := func(id TaskID, status TaskStatus) error {
		row, found := target.tasks[id]
		if !found {
			return &ChangeError{Reason: "no " + string(id)}
		}
		row.Status = status
		target.tasks[id] = row
		if status == TaskDiscarded {
			delete(target.claimed, id)
		}
		return nil
	}
	switch {
	case change.RequirementLocked != nil:
		return setRequirement(*change.RequirementLocked, RequirementLocked)
	case change.RequirementReplaced != nil:
		return setRequirement(change.RequirementReplaced.Requirement, RequirementReplaced)
	case change.TaskDiscarded != nil:
		return setTask(*change.TaskDiscarded, TaskDiscarded)
	case change.TaskStarted != nil:
		return setTask(change.TaskStarted.Task, TaskRunning)
	}
	return &ChangeError{Reason: "empty change"}
}

func (access rowsAccess) Apply(_ context.Context, _ ProjectID, change Change) error {
	access.store.mutex.Lock()
	defer access.store.mutex.Unlock()
	if err := applyTo(access.target, change); err != nil {
		return err
	}
	access.store.applied = append(access.store.applied, change)
	return nil
}

func (access rowsAccess) Requirement(_ context.Context, _ ProjectID, id RequirementID) (Requirement, error) {
	access.store.mutex.Lock()
	defer access.store.mutex.Unlock()
	row, found := access.target.requirements[id]
	if !found {
		return Requirement{}, &RequirementNotFoundError{Requirement: id}
	}
	return row, nil
}

func (access rowsAccess) TasksOf(_ context.Context, _ ProjectID, requirement RequirementID) ([]Task, error) {
	access.store.mutex.Lock()
	defer access.store.mutex.Unlock()
	var tasks []Task
	for _, task := range access.target.tasks {
		if task.RequirementID == requirement {
			tasks = append(tasks, task)
		}
	}
	return tasks, nil
}

func (store *inMemoryStore) access() rowsAccess { return rowsAccess{store, &store.rows} }

func (store *inMemoryStore) Apply(ctx context.Context, project ProjectID, change Change) error {
	return store.access().Apply(ctx, project, change)
}
func (store *inMemoryStore) Requirement(ctx context.Context, project ProjectID, id RequirementID) (Requirement, error) {
	return store.access().Requirement(ctx, project, id)
}
func (store *inMemoryStore) TasksOf(ctx context.Context, project ProjectID, requirement RequirementID) ([]Task, error) {
	return store.access().TasksOf(ctx, project, requirement)
}

func (store *inMemoryStore) Transaction(_ context.Context, body func(StateAccess) error) error {
	store.transactionMux.Lock()
	defer store.transactionMux.Unlock()
	store.mutex.Lock()
	working := store.rows.copy()
	appliedBefore := len(store.applied)
	store.mutex.Unlock()
	if err := body(rowsAccess{store, &working}); err != nil {
		store.mutex.Lock()
		store.applied = store.applied[:appliedBefore]
		store.mutex.Unlock()
		return err
	}
	store.mutex.Lock()
	store.rows = working
	store.mutex.Unlock()
	return nil
}

func (store *inMemoryStore) Heartbeat(_ context.Context, _ ProjectID, task TaskID) error {
	store.mutex.Lock()
	defer store.mutex.Unlock()
	if !store.rows.claimed[task] {
		return &ClaimLostError{Task: task}
	}
	return nil
}

func (store *inMemoryStore) discardTask(task TaskID) {
	store.mutex.Lock()
	defer store.mutex.Unlock()
	_ = applyTo(&store.rows, Change{TaskDiscarded: &task})
}

func (store *inMemoryStore) snapshot() rows {
	store.mutex.Lock()
	defer store.mutex.Unlock()
	return store.rows.copy()
}

type instantClock struct{}

func (instantClock) After(time.Duration) <-chan time.Time { return time.After(time.Millisecond) }

type agentBehaviour int

const (
	agentAnswers agentBehaviour = iota
	agentWorksUntilStopped
	agentBreaks
)

type fakeAgentRuntime struct {
	behaviour agentBehaviour
	result    string
	mutex     sync.Mutex
	opened    int
	closed    int
}

type fakeSession struct {
	runtime *fakeAgentRuntime
	once    sync.Once
}

func (runtime *fakeAgentRuntime) Open(context.Context, string, string) (AgentSession, error) {
	runtime.mutex.Lock()
	defer runtime.mutex.Unlock()
	runtime.opened++
	return &fakeSession{runtime: runtime}, nil
}

func (session *fakeSession) Close() error {
	session.once.Do(func() {
		session.runtime.mutex.Lock()
		session.runtime.closed++
		session.runtime.mutex.Unlock()
	})
	return nil
}

func (session *fakeSession) Prompt(ctx context.Context, _ string) (<-chan AgentUpdate, func() error) {
	updates := make(chan AgentUpdate)
	var streamError error
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer close(updates)
		send := func(update AgentUpdate) bool {
			select {
			case updates <- update:
				return true
			case <-ctx.Done():
				return false
			}
		}
		if !send(AgentUpdate{Message: "working"}) {
			return
		}
		switch session.runtime.behaviour {
		case agentBreaks:
			streamError = errors.New("the agent process died")
		case agentAnswers:
			send(AgentUpdate{TurnEnded: true, StopReason: "end_turn", Result: session.runtime.result})
		case agentWorksUntilStopped:
			for send(AgentUpdate{Message: "still working"}) {
				time.Sleep(time.Millisecond)
			}
		}
	}()
	return updates, func() error { <-done; return streamError }
}

type fakeWorkspaces struct {
	mutex   sync.Mutex
	removed []string
}

func (*fakeWorkspaces) Prepare(_ context.Context, _ ProjectID, task Task) (Workspace, error) {
	return Workspace{Path: "/tmp/work/" + string(task.ID), Branch: "agent-os/" + string(task.ID)}, nil
}

func (workspaces *fakeWorkspaces) Remove(_ context.Context, _ ProjectID, workspace Workspace) error {
	workspaces.mutex.Lock()
	defer workspaces.mutex.Unlock()
	workspaces.removed = append(workspaces.removed, workspace.Path)
	return nil
}

type fakeRunLog struct {
	mutex    sync.Mutex
	lines    []AgentUpdate
	finished []TaskID
}

func (log *fakeRunLog) Write(_ ProjectID, _ TaskID, _ int, update AgentUpdate) error {
	log.mutex.Lock()
	defer log.mutex.Unlock()
	log.lines = append(log.lines, update)
	return nil
}

func (log *fakeRunLog) Finish(_ ProjectID, task TaskID, _ int) error {
	log.mutex.Lock()
	defer log.mutex.Unlock()
	log.finished = append(log.finished, task)
	return nil
}

type warningsLogger struct{ warnings []string }

func (logger *warningsLogger) Warning(message string, _ error) {
	logger.warnings = append(logger.warnings, message)
}
