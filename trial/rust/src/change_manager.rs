use crate::domain::{Change, ProjectId, Requirement, TaskId};
use crate::errors::{ChangeError, DiscardError, RequirementCannotBeReplaced};
use crate::services::{ChangeManager, StateAccess};

/// The part of `ChangeManagerLive` that `req lock` calls.
pub struct ChangeManagerOnState;

impl ChangeManager for ChangeManagerOnState {
    async fn discard_work_of_replaced_requirement(
        &self,
        transaction: &impl StateAccess,
        project: &ProjectId,
        replacement: &Requirement,
    ) -> Result<Vec<TaskId>, DiscardError> {
        let Some(old_id) = &replacement.replaces else {
            return Ok(Vec::new());
        };
        let old = transaction
            .requirement(project, old_id)
            .await
            .expect("the replaced requirement is there");
        if !old.status.is_replaceable() {
            return Err(RequirementCannotBeReplaced(old.id).into());
        }
        let discarded = discard_unfinished_tasks(transaction, project, &old).await?;
        transaction
            .apply(
                project,
                Change::RequirementReplaced {
                    requirement: old.id,
                    by: replacement.id.clone(),
                },
            )
            .await?;
        Ok(discarded)
    }
}

async fn discard_unfinished_tasks(
    transaction: &impl StateAccess,
    project: &ProjectId,
    old: &Requirement,
) -> Result<Vec<TaskId>, ChangeError> {
    let mut discarded = Vec::new();
    for task in transaction.tasks_of(project, &old.id).await {
        if !task.status.is_unfinished() {
            continue;
        }
        transaction
            .apply(
                project,
                Change::TaskDiscarded {
                    task: task.id.clone(),
                },
            )
            .await?;
        discarded.push(task.id);
    }
    Ok(discarded)
}
