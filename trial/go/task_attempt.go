package trial

import (
	"context"
	"encoding/json"
	"time"
)

const heartbeatInterval = 10 * time.Second

// TaskAttemptRunner is one attempt of a claimed task. Same work as runAgentTurn and run in
// TaskRunnerLive, without the checks after the turn.
type TaskAttemptRunner struct {
	Workspaces Workspaces
	Runtime    AgentRuntime
	RunLog     RunLog
	State      ProjectStateStore
	Clock      Clock
	Logger     Logger
}

// Run runs one turn of the agent in a new work tree, raced with the heartbeat. A lost claim (for
// example a discard) stops the turn with *ClaimLostError. A cancel of ctx (pause, daemon stop)
// stops it with context.Canceled. The agent is stopped, the run log finished and the work tree
// removed, whatever the end.
// Errors: *WorkspaceError, *AgentStartError, *AgentProtocolError, *ClaimLostError, *ChangeError,
// context.Canceled.
func (runner TaskAttemptRunner) Run(ctx context.Context, project ProjectID, task Task) (RunOutcome, error) {
	workspace, err := runner.Workspaces.Prepare(ctx, project, task)
	if err != nil {
		return RunOutcome{}, err
	}
	defer runner.finishRunLogAndRemoveWorkspace(project, task, workspace)
	return runner.runAgentTurn(ctx, project, task, workspace)
}

func (runner TaskAttemptRunner) runAgentTurn(ctx context.Context, project ProjectID, task Task, workspace Workspace) (RunOutcome, error) {
	session, err := runner.Runtime.Open(ctx, workspace.Path, "workspace-write")
	if err != nil {
		return RunOutcome{}, err
	}
	defer session.Close()
	started := struct {
		Task    TaskID
		Attempt int
	}{task.ID, task.Attempts}
	if err := runner.State.Apply(ctx, project, Change{TaskStarted: &started}); err != nil {
		return RunOutcome{}, err
	}
	updates, err := runner.raceTurnWithHeartbeat(ctx, project, task, session)
	if err != nil {
		return RunOutcome{}, err
	}
	return readRunOutcome(updates)
}

type turnEnd struct {
	updates []AgentUpdate
	err     error
}

// raceTurnWithHeartbeat cancels the loser and waits for it, so that no goroutine runs on.
func (runner TaskAttemptRunner) raceTurnWithHeartbeat(ctx context.Context, project ProjectID, task Task, session AgentSession) ([]AgentUpdate, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	turnEnded := make(chan turnEnd, 1)
	heartbeatEnded := make(chan error, 1)
	go func() {
		updates, err := runner.collectUpdates(ctx, project, task, session)
		turnEnded <- turnEnd{updates, err}
	}()
	go func() { heartbeatEnded <- runner.keepClaimAlive(ctx, project, task) }()
	select {
	case turn := <-turnEnded:
		cancel()
		<-heartbeatEnded
		return turn.updates, turn.err
	case err := <-heartbeatEnded:
		cancel()
		<-turnEnded
		return nil, err
	}
}

// keepClaimAlive renews the claim until ctx ends. It always returns an error: *ClaimLostError or
// the error of ctx.
func (runner TaskAttemptRunner) keepClaimAlive(ctx context.Context, project ProjectID, task Task) error {
	for {
		if err := runner.State.Heartbeat(ctx, project, task.ID); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-runner.Clock.After(heartbeatInterval):
		}
	}
}

func (runner TaskAttemptRunner) collectUpdates(ctx context.Context, project ProjectID, task Task, session AgentSession) ([]AgentUpdate, error) {
	stream, streamError := session.Prompt(ctx, "Do the task: "+task.Title)
	var updates []AgentUpdate
	for update := range stream {
		if err := runner.RunLog.Write(project, task.ID, task.Attempts, update); err != nil {
			return nil, err
		}
		updates = append(updates, update)
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err := streamError(); err != nil {
		return nil, &AgentProtocolError{Reason: err.Error()}
	}
	return updates, nil
}

func readRunOutcome(updates []AgentUpdate) (RunOutcome, error) {
	var last *AgentUpdate
	for index := range updates {
		if updates[index].TurnEnded {
			last = &updates[index]
		}
	}
	if last == nil || last.StopReason != "end_turn" {
		return RunOutcome{}, &AgentProtocolError{Reason: "the turn did not end"}
	}
	var outcome RunOutcome
	if err := json.Unmarshal([]byte(last.Result), &outcome); err != nil {
		return RunOutcome{}, &AgentProtocolError{Reason: "the answer is not a run outcome"}
	}
	return outcome, nil
}

func (runner TaskAttemptRunner) finishRunLogAndRemoveWorkspace(project ProjectID, task Task, workspace Workspace) {
	if err := runner.RunLog.Finish(project, task.ID, task.Attempts); err != nil {
		runner.Logger.Warning("run log not finished", err)
	}
	if err := runner.Workspaces.Remove(context.Background(), project, workspace); err != nil {
		runner.Logger.Warning("work tree not removed", err)
	}
}
