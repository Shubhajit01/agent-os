package trial

import (
	"context"
	"errors"
	"testing"
	"time"
)

var claimedTask = Task{ID: "task-1", RequirementID: "requirement-1", Status: TaskClaimed, Attempts: 1, Title: "add a button"}

type attemptSetup struct {
	runner     TaskAttemptRunner
	store      *inMemoryStore
	agent      *fakeAgentRuntime
	workspaces *fakeWorkspaces
	runLog     *fakeRunLog
}

func setUpAttempt(behaviour agentBehaviour, result string) attemptSetup {
	setup := attemptSetup{
		store:      newInMemoryStore(nil, []Task{claimedTask}),
		agent:      &fakeAgentRuntime{behaviour: behaviour, result: result},
		workspaces: &fakeWorkspaces{},
		runLog:     &fakeRunLog{},
	}
	setup.runner = TaskAttemptRunner{
		Workspaces: setup.workspaces, Runtime: setup.agent, RunLog: setup.runLog,
		State: setup.store, Clock: instantClock{}, Logger: &warningsLogger{},
	}
	return setup
}

// expectEverythingCleanedUp: the agent is stopped, the run log finished, the work tree removed.
func expectEverythingCleanedUp(t *testing.T, setup attemptSetup) {
	t.Helper()
	if setup.agent.opened != 1 || setup.agent.closed != 1 {
		t.Errorf("sessions opened %d, closed %d", setup.agent.opened, setup.agent.closed)
	}
	if len(setup.runLog.finished) != 1 || len(setup.workspaces.removed) != 1 {
		t.Errorf("run log finished %v, work trees removed %v", setup.runLog.finished, setup.workspaces.removed)
	}
}

func TestGivesTheAgentsAnswerAndCleansUp(t *testing.T) {
	setup := setUpAttempt(agentAnswers, `{"outcome":"changed","summary":"done"}`)
	outcome, err := setup.runner.Run(context.Background(), project, claimedTask)
	if err != nil || outcome != (RunOutcome{Outcome: "changed", Summary: "done"}) {
		t.Fatalf("got %+v, %v", outcome, err)
	}
	expectEverythingCleanedUp(t, setup)
}

func TestADiscardDuringTheTurnStopsTheAgentWithClaimLost(t *testing.T) {
	setup := setUpAttempt(agentWorksUntilStopped, "")
	go func() {
		time.Sleep(20 * time.Millisecond)
		setup.store.discardTask(claimedTask.ID)
	}()
	_, err := setup.runner.Run(context.Background(), project, claimedTask)
	var claimLost *ClaimLostError
	if !errors.As(err, &claimLost) {
		t.Fatalf("got %v", err)
	}
	expectEverythingCleanedUp(t, setup)
}

func TestAPauseStopsTheAgentAndCleansUp(t *testing.T) {
	setup := setUpAttempt(agentWorksUntilStopped, "")
	ctx, pause := context.WithCancel(context.Background())
	go func() {
		time.Sleep(20 * time.Millisecond)
		pause()
	}()
	_, err := setup.runner.Run(ctx, project, claimedTask)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v", err)
	}
	expectEverythingCleanedUp(t, setup)
}

func TestABrokenAgentStreamIsAnAgentProtocolError(t *testing.T) {
	setup := setUpAttempt(agentBreaks, "")
	_, err := setup.runner.Run(context.Background(), project, claimedTask)
	var protocolError *AgentProtocolError
	if !errors.As(err, &protocolError) {
		t.Fatalf("got %v", err)
	}
	expectEverythingCleanedUp(t, setup)
}
