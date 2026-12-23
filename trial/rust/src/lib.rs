//! `req lock` and one agent run of Agent OS, written in Rust to compare styles.
//! A trial only, not for merge.
#![allow(
    async_fn_in_trait,
    reason = "the trial uses static dispatch only, so the futures need no Send bound"
)]

pub mod change_manager;
pub mod domain;
pub mod errors;
pub mod requirement_lock;
pub mod services;
pub mod task_attempt;

#[cfg(test)]
mod fakes;
