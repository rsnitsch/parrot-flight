# Agent Guidelines: Parrot Flight

## Architecture & Code Standards

- **Tech Stack:** Vite, TypeScript (`strict: true`), Three.js, Vitest.
- **100% Procedural:** No external 3D models, textures, or audio files. Everything is generated in code.
- **Strict Module Boundaries:** Keep `src/input/` and `src/flightPhysics/` completely free of `THREE` imports so they
  remain unit-testable in Node.
- **Performance (60 FPS @ 1080p Chrome):** Use `THREE.InstancedMesh` for all repeated world objects and wildlife. Keep
  60 Hz hot loops strictly allocation-free (pre-allocated scratch vectors/matrices).
- **Language:** All code identifiers and comments strictly in English.
- **Markdown:** Follow `.markdownlint.json` for all Markdown files (notably max line length of 120 characters). When
  editing or creating `.md` files, format them if `mdformat` or a markdown linter is available in the environment.

## Workflow

- Always analyze the existing codebase first before proposing an implementation plan for a Delta Spec in `specs/`.
- Save the approved implementation plan for each Delta Spec in `plans/` (e.g. `plans/001-spix-macaw-PLAN.md`).
- Implement only **one Delta Spec** at a time. Use a dedicated feature branch for each successive Delta Spec.
- Run `npm run typecheck`, `npm run test`, and `npm run build` before finishing.
- When finished, commit and push all changes to the GitHub repository and stop for manual controller testing.
