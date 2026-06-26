# Global Agent Rules

## Repository Scope

These instructions apply only to this repository.

## Working Style

- Preserve current product structure and business behavior unless the user explicitly asks for workflow changes.
- Prefer existing project patterns, helpers, and configuration over introducing new conventions.
- Keep edits scoped to the requested behavior and avoid unrelated refactors.
- Before reporting completion, verify the changed path with the most relevant available check.

## Documentation

- Keep long-lived rules in `.agents/`.
- Keep user-facing or product documentation in `docs/`.
- When a rule moves between files, preserve the original intent instead of weakening it.
