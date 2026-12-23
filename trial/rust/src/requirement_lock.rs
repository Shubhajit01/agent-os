use crate::domain::{Change, ProjectId, Requirement, RequirementId, RequirementStatus};
use crate::errors::LockError;
use crate::services::{ChangeManager, ProjectStateStore, StateAccess, Transaction};

/// `agent-os req lock`. Same work as `RequirementRefinementLive.lock`.
pub struct RequirementLock<State, Changes> {
    pub state: State,
    pub changes: Changes,
}

impl<State: ProjectStateStore, Changes: ChangeManager> RequirementLock<State, Changes> {
    /// Locks a structured draft. When it replaces an older requirement, the old work is
    /// discarded in the same transaction.
    pub async fn lock(
        &self,
        project: &ProjectId,
        id: &RequirementId,
    ) -> Result<Requirement, LockError> {
        let draft = self.find_draft(project, id).await?;
        if draft.structured.is_none() {
            return Err(LockError::NotStructured(id.clone()));
        }
        self.lock_and_discard_replaced_work(project, &draft).await?;
        Ok(self
            .state
            .requirement(project, id)
            .await
            .expect("the requirement was just locked"))
    }

    async fn find_draft(
        &self,
        project: &ProjectId,
        id: &RequirementId,
    ) -> Result<Requirement, LockError> {
        let requirement = self.state.requirement(project, id).await?;
        if requirement.status != RequirementStatus::Draft {
            return Err(LockError::Locked(id.clone()));
        }
        Ok(requirement)
    }

    async fn lock_and_discard_replaced_work(
        &self,
        project: &ProjectId,
        draft: &Requirement,
    ) -> Result<(), LockError> {
        let transaction = self.state.begin().await;
        transaction
            .apply(
                project,
                Change::RequirementLocked {
                    requirement: draft.id.clone(),
                },
            )
            .await?;
        self.changes
            .discard_work_of_replaced_requirement(&transaction, project, draft)
            .await?;
        transaction.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::RequirementLock;
    use crate::change_manager::ChangeManagerOnState;
    use crate::domain::{
        ProjectId, Requirement, RequirementId, RequirementStatus, StructuredRequirement, Task,
        TaskId, TaskStatus,
    };
    use crate::errors::LockError;
    use crate::fakes::InMemoryStateStore;

    fn project() -> ProjectId {
        ProjectId("project-1".into())
    }
    fn old_id() -> RequirementId {
        RequirementId("requirement-old".into())
    }
    fn new_id() -> RequirementId {
        RequirementId("requirement-new".into())
    }
    fn old_requirement(status: RequirementStatus) -> Requirement {
        Requirement {
            id: old_id(),
            status,
            text: "old".into(),
            structured: None,
            replaces: None,
        }
    }
    fn structured() -> Option<StructuredRequirement> {
        Some(StructuredRequirement { goal: "g".into() })
    }
    fn change_of_old(status: RequirementStatus) -> Requirement {
        Requirement {
            id: new_id(),
            status,
            text: "new".into(),
            structured: structured(),
            replaces: Some(old_id()),
        }
    }
    fn task_of_old(id: &str, status: TaskStatus) -> Task {
        Task {
            id: TaskId(id.into()),
            requirement_id: old_id(),
            status,
            attempts: 1,
            title: id.into(),
        }
    }
    fn set_up(
        requirements: Vec<Requirement>,
        tasks: Vec<Task>,
    ) -> (
        RequirementLock<InMemoryStateStore, ChangeManagerOnState>,
        InMemoryStateStore,
    ) {
        let store = InMemoryStateStore::new(requirements, tasks);
        (
            RequirementLock {
                state: store.clone(),
                changes: ChangeManagerOnState,
            },
            store,
        )
    }

    #[tokio::test]
    async fn locks_a_structured_draft() {
        let draft = Requirement {
            replaces: None,
            ..change_of_old(RequirementStatus::Draft)
        };
        let (lock, _) = set_up(vec![draft], vec![]);
        let locked = lock.lock(&project(), &new_id()).await.unwrap();
        assert_eq!(locked.status, RequirementStatus::Locked);
    }

    #[tokio::test]
    async fn a_draft_with_no_structured_form_is_not_structured() {
        let draft = Requirement {
            structured: None,
            replaces: None,
            ..change_of_old(RequirementStatus::Draft)
        };
        let (lock, _) = set_up(vec![draft], vec![]);
        assert_eq!(
            lock.lock(&project(), &new_id()).await,
            Err(LockError::NotStructured(new_id()))
        );
    }

    #[tokio::test]
    async fn a_locked_requirement_is_requirement_locked() {
        let (lock, _) = set_up(
            vec![
                change_of_old(RequirementStatus::Locked),
                old_requirement(RequirementStatus::Planned),
            ],
            vec![],
        );
        assert_eq!(
            lock.lock(&project(), &new_id()).await,
            Err(LockError::Locked(new_id()))
        );
    }

    #[tokio::test]
    async fn locking_a_change_discards_the_unfinished_work_of_the_old_requirement() {
        let (lock, store) = set_up(
            vec![
                change_of_old(RequirementStatus::Draft),
                old_requirement(RequirementStatus::Planned),
            ],
            vec![
                task_of_old("task-running", TaskStatus::Running),
                task_of_old("task-done", TaskStatus::Done),
            ],
        );
        lock.lock(&project(), &new_id()).await.unwrap();
        let rows = store.rows();
        assert_eq!(
            rows.requirements[&old_id()].status,
            RequirementStatus::Replaced
        );
        assert_eq!(
            rows.tasks[&TaskId("task-running".into())].status,
            TaskStatus::Discarded
        );
        assert_eq!(
            rows.tasks[&TaskId("task-done".into())].status,
            TaskStatus::Done
        );
    }

    #[tokio::test]
    async fn when_the_old_requirement_cannot_be_replaced_nothing_is_locked() {
        let (lock, store) = set_up(
            vec![
                change_of_old(RequirementStatus::Draft),
                old_requirement(RequirementStatus::Done),
            ],
            vec![],
        );
        let answer = lock.lock(&project(), &new_id()).await;
        assert!(matches!(answer, Err(LockError::CannotBeReplaced(_))));
        assert_eq!(
            store.rows().requirements[&new_id()].status,
            RequirementStatus::Draft
        );
        assert!(store.applied().is_empty());
    }
}
