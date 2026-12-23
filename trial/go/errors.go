package trial

import "fmt"

// Expected errors are types. A caller finds one with errors.As. The compiler does not say which
// errors a function can return: the doc comment must.

type RequirementNotFoundError struct{ Requirement RequirementID }
type RequirementLockedError struct{ Requirement RequirementID }
type NotStructuredError struct{ Requirement RequirementID }
type RequirementCannotBeReplacedError struct{ Requirement RequirementID }
type ChangeError struct{ Reason string }
type ClaimLostError struct{ Task TaskID }
type WorkspaceError struct{ Reason string }
type AgentStartError struct{ Reason string }
type AgentProtocolError struct{ Reason string }

func (e *RequirementNotFoundError) Error() string {
	return fmt.Sprintf("requirement %s not found", e.Requirement)
}
func (e *RequirementLockedError) Error() string {
	return fmt.Sprintf("requirement %s is locked", e.Requirement)
}
func (e *NotStructuredError) Error() string {
	return fmt.Sprintf("requirement %s has no structured form", e.Requirement)
}
func (e *RequirementCannotBeReplacedError) Error() string {
	return fmt.Sprintf("requirement %s cannot be replaced", e.Requirement)
}
func (e *ChangeError) Error() string        { return "change refused: " + e.Reason }
func (e *ClaimLostError) Error() string     { return fmt.Sprintf("claim on %s lost", e.Task) }
func (e *WorkspaceError) Error() string     { return "work tree: " + e.Reason }
func (e *AgentStartError) Error() string    { return "agent did not start: " + e.Reason }
func (e *AgentProtocolError) Error() string { return "agent protocol: " + e.Reason }
