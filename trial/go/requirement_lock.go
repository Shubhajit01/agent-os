package trial

import (
	"context"
	"fmt"
)

// RequirementLock is `agent-os req lock`. Same work as RequirementRefinementLive.lock.
type RequirementLock struct {
	State   ProjectStateStore
	Changes ChangeManager
}

// Lock locks a structured draft. When it replaces an older requirement, the old work is
// discarded in the same transaction.
// Errors: *RequirementNotFoundError, *RequirementLockedError, *NotStructuredError,
// *RequirementCannotBeReplacedError, *ChangeError.
func (lock RequirementLock) Lock(ctx context.Context, project ProjectID, id RequirementID) (Requirement, error) {
	draft, err := lock.findDraft(ctx, project, id)
	if err != nil {
		return Requirement{}, err
	}
	if draft.Structured == nil {
		return Requirement{}, &NotStructuredError{Requirement: id}
	}
	if err := lock.lockAndDiscardReplacedWork(ctx, project, draft); err != nil {
		return Requirement{}, err
	}
	return lock.readLockedRequirement(ctx, project, id), nil
}

func (lock RequirementLock) findDraft(ctx context.Context, project ProjectID, id RequirementID) (Requirement, error) {
	requirement, err := lock.State.Requirement(ctx, project, id)
	if err != nil {
		return Requirement{}, err
	}
	if requirement.Status != RequirementDraft {
		return Requirement{}, &RequirementLockedError{Requirement: id}
	}
	return requirement, nil
}

func (lock RequirementLock) lockAndDiscardReplacedWork(ctx context.Context, project ProjectID, draft Requirement) error {
	return lock.State.Transaction(ctx, func(transaction StateAccess) error {
		if err := transaction.Apply(ctx, project, Change{RequirementLocked: &draft.ID}); err != nil {
			return err
		}
		_, err := lock.Changes.DiscardWorkOfReplacedRequirement(ctx, transaction, project, draft)
		return err
	})
}

func (lock RequirementLock) readLockedRequirement(ctx context.Context, project ProjectID, id RequirementID) Requirement {
	requirement, err := lock.State.Requirement(ctx, project, id)
	if err != nil {
		panic(fmt.Sprintf("requirement %s was just locked but is not there: %v", id, err))
	}
	return requirement
}
