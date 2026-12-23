//! Expected errors are types, and each function returns an enum of the errors it can give. `?`
//! turns a smaller error into the caller's enum through the `From` that `#[from]` writes.

use crate::domain::{RequirementId, TaskId};
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
#[error("requirement {0} not found")]
pub struct RequirementNotFound(pub RequirementId);

#[derive(Debug, Error, PartialEq)]
#[error("requirement {0} cannot be replaced")]
pub struct RequirementCannotBeReplaced(pub RequirementId);

/// The database refused a change or failed.
#[derive(Debug, Error, PartialEq)]
#[error("change refused: {0}")]
pub struct ChangeError(pub String);

#[derive(Debug, Error, PartialEq)]
#[error("claim on {0} lost")]
pub struct ClaimLost(pub TaskId);

#[derive(Debug, Error, PartialEq)]
#[error("work tree: {0}")]
pub struct WorkspaceError(pub String);

#[derive(Debug, Error, PartialEq)]
#[error("agent did not start: {0}")]
pub struct AgentStartError(pub String);

#[derive(Debug, Error, PartialEq)]
#[error("agent protocol: {0}")]
pub struct AgentProtocolError(pub String);

#[derive(Debug, Error, PartialEq)]
pub enum DiscardError {
    #[error(transparent)]
    CannotBeReplaced(#[from] RequirementCannotBeReplaced),
    #[error(transparent)]
    Change(#[from] ChangeError),
}

#[derive(Debug, Error, PartialEq)]
pub enum LockError {
    #[error(transparent)]
    NotFound(#[from] RequirementNotFound),
    #[error("requirement {0} is locked")]
    Locked(RequirementId),
    #[error("requirement {0} has no structured form")]
    NotStructured(RequirementId),
    #[error(transparent)]
    CannotBeReplaced(#[from] RequirementCannotBeReplaced),
    #[error(transparent)]
    Change(#[from] ChangeError),
}

impl From<DiscardError> for LockError {
    fn from(error: DiscardError) -> Self {
        match error {
            DiscardError::CannotBeReplaced(error) => Self::CannotBeReplaced(error),
            DiscardError::Change(error) => Self::Change(error),
        }
    }
}

#[derive(Debug, Error, PartialEq)]
pub enum AttemptError {
    #[error(transparent)]
    Workspace(#[from] WorkspaceError),
    #[error(transparent)]
    AgentStart(#[from] AgentStartError),
    #[error(transparent)]
    AgentProtocol(#[from] AgentProtocolError),
    #[error(transparent)]
    ClaimLost(#[from] ClaimLost),
    #[error(transparent)]
    Change(#[from] ChangeError),
    /// A pause or a daemon stop stopped the attempt before its end.
    #[error("the attempt was stopped")]
    Stopped,
}
