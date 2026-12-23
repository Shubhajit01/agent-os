package trial

import (
	"context"
	"fmt"
)

// ChangeManagerOnState is the part of ChangeManagerLive that req lock calls.
type ChangeManagerOnState struct{}

func (ChangeManagerOnState) DiscardWorkOfReplacedRequirement(ctx context.Context, transaction StateAccess, project ProjectID, replacement Requirement) ([]TaskID, error) {
	if replacement.Replaces == nil {
		return nil, nil
	}
	old, err := transaction.Requirement(ctx, project, *replacement.Replaces)
	if err != nil {
		panic(fmt.Sprintf("replaced requirement %s is not there: %v", *replacement.Replaces, err))
	}
	if !isReplaceable(old.Status) {
		return nil, &RequirementCannotBeReplacedError{Requirement: old.ID}
	}
	discarded, err := discardUnfinishedTasks(ctx, transaction, project, old)
	if err != nil {
		return nil, err
	}
	replaced := struct{ Requirement, By RequirementID }{old.ID, replacement.ID}
	if err := transaction.Apply(ctx, project, Change{RequirementReplaced: &replaced}); err != nil {
		return nil, err
	}
	return discarded, nil
}

func discardUnfinishedTasks(ctx context.Context, transaction StateAccess, project ProjectID, old Requirement) ([]TaskID, error) {
	tasks, err := transaction.TasksOf(ctx, project, old.ID)
	if err != nil {
		return nil, err
	}
	var discarded []TaskID
	for _, task := range tasks {
		if !isUnfinished(task.Status) {
			continue
		}
		if err := transaction.Apply(ctx, project, Change{TaskDiscarded: &task.ID}); err != nil {
			return nil, err
		}
		discarded = append(discarded, task.ID)
	}
	return discarded, nil
}
