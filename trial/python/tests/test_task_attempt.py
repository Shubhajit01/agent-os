import asyncio
import logging
from dataclasses import dataclass

import pytest

from agent_os_trial.domain import ProjectId, RequirementId, RunOutcome, Task, TaskId
from agent_os_trial.errors import AgentProtocolError, ClaimLost
from agent_os_trial.task_attempt import TaskAttemptRunner

from .fakes import (
    AgentBehaviour,
    FakeAgentRuntime,
    FakeRunLog,
    FakeWorkspaces,
    InMemoryStateStore,
    InstantClock,
)

PROJECT = ProjectId("project-1")
TASK = Task(TaskId("task-1"), RequirementId("requirement-1"), "claimed", 1, "add a button")


@dataclass
class Setup:
    runner: TaskAttemptRunner
    store: InMemoryStateStore
    agent: FakeAgentRuntime
    workspaces: FakeWorkspaces
    run_log: FakeRunLog


def set_up(behaviour: AgentBehaviour, result: str = "") -> Setup:
    store = InMemoryStateStore([], [TASK])
    agent = FakeAgentRuntime(behaviour, result)
    workspaces = FakeWorkspaces()
    run_log = FakeRunLog()
    runner = TaskAttemptRunner(
        workspaces, agent, run_log, store, InstantClock(), logging.getLogger("trial")
    )
    return Setup(runner, store, agent, workspaces, run_log)


def expect_everything_cleaned_up(setup: Setup) -> None:
    """The agent is stopped, the run log finished, the work tree removed."""
    assert (setup.agent.opened, setup.agent.closed) == (1, 1)
    assert setup.run_log.finished == [TASK.id]
    assert setup.workspaces.removed == [f"/tmp/work/{TASK.id}"]


def test_gives_the_agents_answer_and_cleans_up() -> None:
    setup = set_up("answers", '{"outcome":"changed","summary":"done"}')
    assert asyncio.run(setup.runner.run(PROJECT, TASK)) == RunOutcome("changed", "done")
    expect_everything_cleaned_up(setup)


def test_a_discard_during_the_turn_stops_the_agent_with_claim_lost() -> None:
    setup = set_up("works-until-stopped")

    async def discard_during_the_turn() -> None:
        running = asyncio.create_task(setup.runner.run(PROJECT, TASK))
        await asyncio.sleep(0.02)
        setup.store.discard_task(TASK.id)
        await running

    with pytest.raises(ClaimLost):
        asyncio.run(discard_during_the_turn())
    expect_everything_cleaned_up(setup)


def test_a_pause_stops_the_agent_and_cleans_up() -> None:
    setup = set_up("works-until-stopped")

    async def pause_during_the_turn() -> None:
        running = asyncio.create_task(setup.runner.run(PROJECT, TASK))
        await asyncio.sleep(0.02)
        running.cancel()
        await running

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(pause_during_the_turn())
    expect_everything_cleaned_up(setup)


def test_a_broken_agent_stream_is_an_agent_protocol_error() -> None:
    setup = set_up("breaks")
    with pytest.raises(AgentProtocolError):
        asyncio.run(setup.runner.run(PROJECT, TASK))
    expect_everything_cleaned_up(setup)
