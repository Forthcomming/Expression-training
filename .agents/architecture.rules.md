# Architecture Rules

## UI Work

All UI design, redesign, and component styling work must follow:

- `docs/UI_DESIGN_SYSTEM.md`

Do not introduce a different visual language unless the user explicitly asks to change the brand direction.

When changing UI, preserve the current product structure and business behavior unless the user explicitly asks for workflow changes.

## Project Structure

- Keep app-facing behavior in the existing app structure.
- Keep server behavior in `server/`.
- Keep scripts in `scripts/`.
- Keep design-system documentation in `docs/UI_DESIGN_SYSTEM.md`.
- Do not add a new framework, state model, or styling system unless it is required by the request.
