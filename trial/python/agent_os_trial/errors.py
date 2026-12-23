"""Expected errors are exception classes. A function's docstring says which ones it raises: the
type checker does not check that list."""

from .domain import RequirementId, TaskId


class RequirementNotFound(Exception):
    def __init__(self, requirement: RequirementId) -> None:
        super().__init__(f"requirement {requirement} not found")
        self.requirement = requirement


class RequirementLocked(Exception):
    def __init__(self, requirement: RequirementId) -> None:
        super().__init__(f"requirement {requirement} is locked")
        self.requirement = requirement


class NotStructured(Exception):
    def __init__(self, requirement: RequirementId) -> None:
        super().__init__(f"requirement {requirement} has no structured form")
        self.requirement = requirement


class RequirementCannotBeReplaced(Exception):
    def __init__(self, requirement: RequirementId) -> None:
        super().__init__(f"requirement {requirement} cannot be replaced")
        self.requirement = requirement


class ChangeError(Exception):
    """The database refused a change or failed."""


class ClaimLost(Exception):
    def __init__(self, task: TaskId) -> None:
        super().__init__(f"claim on {task} lost")
        self.task = task


class WorkspaceError(Exception):
    pass


class AgentStartError(Exception):
    pass


class AgentProtocolError(Exception):
    pass
