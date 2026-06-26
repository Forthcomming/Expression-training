# Project Instructions

This repository uses layered agent instructions. Treat this file as the entry point,
then read the relevant files under `.agents/` before making changes.

## Instruction Layers

- `.agents/global.md`: Stable repository-wide working rules and team conventions.
- `.agents/architecture.rules.md`: Architecture, UI system, structure, and code boundary rules.
- `.agents/project.md`: Current project-specific behavior, integrations, and verification rules.

## Required Reading

- For any code change, read `.agents/global.md` and `.agents/project.md`.
- For UI design, redesign, layout, or component styling, also read `.agents/architecture.rules.md`.
- For voice transcription changes, read `.agents/project.md` before editing provider or audio code.

Do not introduce a different visual language, architecture style, or workflow behavior unless the
user explicitly asks for that direction.
