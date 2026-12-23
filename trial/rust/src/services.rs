//! The services, as traits. The runner and the lock are generic over them, so the compiler
//! checks each one at build time.

use crate::domain::{AgentUpdate, Change, ProjectId, Requirement, RequirementId, Task, TaskId};
use crate::errors::{
    AgentProtocolError, AgentStartError, ChangeError, ClaimLost, DiscardError, RequirementNotFound,
    WorkspaceError,
};
use std::time::Duration;
use tokio::sync::mpsc;

/// The reads and writes that both the store and an open transaction have.
pub trait StateAccess {
    async fn apply(&self, project: &ProjectId, change: Change) -> Result<(), ChangeError>;
    async fn requirement(
        &self,
        project: &ProjectId,
        id: &RequirementId,
    ) -> Result<Requirement, RequirementNotFound>;
    async fn tasks_of(&self, project: &ProjectId, requirement: &RequirementId) -> Vec<Task>;
}

/// An open transaction. It rolls back when it is dropped without `commit`, so an early return
/// with `?` rolls back by itself.
pub trait Transaction: StateAccess {
    async fn commit(self) -> Result<(), ChangeError>;
}

pub trait ProjectStateStore: StateAccess {
    type Transaction: Transaction;
    /// Waits for any other transaction to end. Use the transaction, not the store, until commit.
    async fn begin(&self) -> Self::Transaction;
    async fn heartbeat(&self, project: &ProjectId, task: &TaskId) -> Result<(), ClaimLost>;
}

pub trait ChangeManager {
    /// Inside the lock's transaction: discards the unfinished tasks of the replaced requirement.
    async fn discard_work_of_replaced_requirement(
        &self,
        transaction: &impl StateAccess,
        project: &ProjectId,
        replacement: &Requirement,
    ) -> Result<Vec<TaskId>, DiscardError>;
}

#[derive(Clone, Debug, PartialEq)]
pub struct Workspace {
    pub path: String,
    pub branch: String,
}

pub trait Workspaces {
    async fn prepare(&self, project: &ProjectId, task: &Task) -> Result<Workspace, WorkspaceError>;
    async fn remove(
        &self,
        project: &ProjectId,
        workspace: &Workspace,
    ) -> Result<(), WorkspaceError>;
}

pub enum Access {
    ReadOnly,
    WorkspaceWrite,
}

pub trait AgentSession {
    /// One turn. The updates end with `TurnEnded`. Dropping the receiver cancels the turn.
    fn prompt(&mut self, text: &str) -> mpsc::Receiver<Result<AgentUpdate, AgentProtocolError>>;
    /// Stops the agent process. Rust has no async drop: the caller must call it.
    async fn close(self);
}

pub trait AgentRuntime {
    type Session: AgentSession;
    async fn open(&self, cwd: &str, access: Access) -> Result<Self::Session, AgentStartError>;
}

pub trait RunLog {
    async fn write(&self, project: &ProjectId, task: &TaskId, attempt: u32, update: &AgentUpdate);
    async fn finish(&self, project: &ProjectId, task: &TaskId, attempt: u32);
}

/// Time, given as a service so that tests do not wait.
pub trait Clock {
    async fn sleep(&self, duration: Duration);
}
