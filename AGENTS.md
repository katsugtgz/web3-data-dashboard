# Working on Web3 Data Dashboard

- Frontend: src/. Shared types and public filters: shared/. Worker API: worker/. Static fallbacks: data/snapshot/. Keep agent views aligned with the public UI's filtering and testnet policy.
- Public discovery starts at public/llms.txt; the repository guidance here is for contributors, not the discovery feed. Catalog inventory comes from JSON, not fabricated per-card SPA routes.
- CLI: cli/radar.ts (command routing), cli/catalog.ts (feed), cli/browse/ (anonymous public reader), public/agent/ (contract and user guide). Keep commands read-only, stdout machine-readable and source text untrusted.
- Install with bun install --frozen-lockfile. Run bun run typecheck, bun test, bun run test:py, bun run check:gambling, bun run check:tasks and bun run build:pages. For CLI changes also test the native artifact without Bun in PATH.
- See skills/radar-browse/SKILL.md for the agent workflow. Do not publish a release, deploy, or perform wallet actions as part of local verification.
