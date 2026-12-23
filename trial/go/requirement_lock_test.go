package trial

import (
	"context"
	"errors"
	"testing"
)

const project ProjectID = "project-1"
const oldID RequirementID = "requirement-old"
const newID RequirementID = "requirement-new"

func oldRequirement(status RequirementStatus) Requirement {
	return Requirement{ID: oldID, Status: status, Text: "old"}
}

func changeOfOld(status RequirementStatus) Requirement {
	replaces := oldID
	return Requirement{ID: newID, Status: status, Text: "new", Structured: &StructuredRequirement{Goal: "g"}, Replaces: &replaces}
}

func taskOfOld(id TaskID, status TaskStatus) Task {
	return Task{ID: id, RequirementID: oldID, Status: status, Attempts: 1, Title: string(id)}
}

func setUpLock(requirements []Requirement, tasks []Task) (RequirementLock, *inMemoryStore) {
	store := newInMemoryStore(requirements, tasks)
	return RequirementLock{State: store, Changes: ChangeManagerOnState{}}, store
}

func TestLocksAStructuredDraft(t *testing.T) {
	draft := Requirement{ID: newID, Status: RequirementDraft, Text: "t", Structured: &StructuredRequirement{Goal: "g"}}
	lock, _ := setUpLock([]Requirement{draft}, nil)
	locked, err := lock.Lock(context.Background(), project, newID)
	if err != nil || locked.Status != RequirementLocked {
		t.Fatalf("got %+v, %v", locked, err)
	}
}

func TestADraftWithNoStructuredFormIsNotStructured(t *testing.T) {
	lock, _ := setUpLock([]Requirement{{ID: newID, Status: RequirementDraft, Text: "t"}}, nil)
	_, err := lock.Lock(context.Background(), project, newID)
	var notStructured *NotStructuredError
	if !errors.As(err, &notStructured) {
		t.Fatalf("got %v", err)
	}
}

func TestALockedRequirementIsRequirementLocked(t *testing.T) {
	lock, _ := setUpLock([]Requirement{changeOfOld(RequirementLocked), oldRequirement(RequirementPlanned)}, nil)
	_, err := lock.Lock(context.Background(), project, newID)
	var locked *RequirementLockedError
	if !errors.As(err, &locked) {
		t.Fatalf("got %v", err)
	}
}

func TestLockingAChangeDiscardsTheUnfinishedWorkOfTheOldRequirement(t *testing.T) {
	lock, store := setUpLock(
		[]Requirement{changeOfOld(RequirementDraft), oldRequirement(RequirementPlanned)},
		[]Task{taskOfOld("task-running", TaskRunning), taskOfOld("task-done", TaskDone)},
	)
	if _, err := lock.Lock(context.Background(), project, newID); err != nil {
		t.Fatal(err)
	}
	rows := store.snapshot()
	if rows.requirements[oldID].Status != RequirementReplaced ||
		rows.tasks["task-running"].Status != TaskDiscarded ||
		rows.tasks["task-done"].Status != TaskDone {
		t.Fatalf("got %+v", rows)
	}
}

func TestWhenTheOldRequirementCannotBeReplacedNothingIsLocked(t *testing.T) {
	lock, store := setUpLock([]Requirement{changeOfOld(RequirementDraft), oldRequirement(RequirementDone)}, nil)
	_, err := lock.Lock(context.Background(), project, newID)
	var cannotBeReplaced *RequirementCannotBeReplacedError
	if !errors.As(err, &cannotBeReplaced) {
		t.Fatalf("got %v", err)
	}
	if store.snapshot().requirements[newID].Status != RequirementDraft || len(store.applied) != 0 {
		t.Fatal("the lock was not rolled back")
	}
}
