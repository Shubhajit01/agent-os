//! A small copy of the domain types that the trial needs.

use serde::Deserialize;
use std::fmt;

macro_rules! id_type {
    ($name:ident) => {
        #[derive(Clone, Debug, PartialEq, Eq, Hash)]
        pub struct $name(pub String);

        impl fmt::Display for $name {
            fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str(&self.0)
            }
        }
    };
}

id_type!(ProjectId);
id_type!(RequirementId);
id_type!(TaskId);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RequirementStatus {
    Draft,
    Locked,
    Planned,
    Done,
    Replaced,
}

impl RequirementStatus {
    pub fn is_replaceable(self) -> bool {
        matches!(self, Self::Locked | Self::Planned)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct StructuredRequirement {
    pub goal: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Requirement {
    pub id: RequirementId,
    pub status: RequirementStatus,
    pub text: String,
    pub structured: Option<StructuredRequirement>,
    pub replaces: Option<RequirementId>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TaskStatus {
    Planned,
    Claimed,
    Running,
    Verified,
    InReview,
    Done,
    Failed,
    Discarded,
}

impl TaskStatus {
    pub fn is_unfinished(self) -> bool {
        matches!(
            self,
            Self::Planned | Self::Claimed | Self::Running | Self::Verified | Self::InReview
        )
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Task {
    pub id: TaskId,
    pub requirement_id: RequirementId,
    pub status: TaskStatus,
    pub attempts: u32,
    pub title: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    RequirementLocked {
        requirement: RequirementId,
    },
    RequirementReplaced {
        requirement: RequirementId,
        by: RequirementId,
    },
    TaskDiscarded {
        task: TaskId,
    },
    TaskStarted {
        task: TaskId,
        attempt: u32,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub enum AgentUpdate {
    Message {
        text: String,
    },
    TurnEnded {
        stop_reason: String,
        result: Option<String>,
    },
}

/// The agent's final answer of one attempt (a part of the real one).
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct RunOutcome {
    pub outcome: String,
    pub summary: String,
}
