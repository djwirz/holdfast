# holdfast: instructions for Claude

Real-time auctions where a bid counts only once a Stripe test-mode authorization hold covers it. Bids are ordered in a Postgres transaction, every bidder sees updates live, and a load test proves the ordering holds under near-simultaneous bids. Use they/them for Dan.

## Status
All slices of v1 are built: the spec and ADRs 0001–0007 (0008 and 0009 later moved the page out), slices 1 through 6b (PRs #1–#11) and slice 7 (demo polish: rolling demo rounds, the README GIF, the case study). The Go bid-storm CLI was built as its own repo, https://github.com/djwirz/bid-storm. What's left of §11's stretch: soft close, proxy bidding. Open questions in spec §13 are all settled. The judgment behind the project is in `docs/artifact-spec.md`.

## Commands
- Node 26 (`.nvmrc`), pnpm via corepack. `docker compose up -d --wait` for Postgres and Redis.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:integration` (Testcontainers; needs Docker).
- `pnpm dev`: the API only, two server instances (:3001, :3002) behind a round-robin proxy on :3000. Needs `APP_ORIGIN`, `SESSION_SECRET` and `DEV_SIGN_IN=1` in `.env.local`; see `.env.example`. The page is holdfast-web's `pnpm dev` (:5173, forwarding `/api` here).
- Telemetry: `node --import ./src/telemetry.ts` loads OpenTelemetry first (a no-op without `OTEL_EXPORTER_OTLP_ENDPOINT`). `pnpm grafana:alerts` applies `ops/grafana/alerts.json` (`--status` reads states). `pnpm drill <orphan|outbox|capture>` fires one alert on purpose locally. `pnpm ops:requeue <id>…` puts failed outbox rows back (see `docs/runbook.md`).
- `pnpm load:stack` then `pnpm load`: a k6 storm (in Docker) through two instances and the shared Stripe fake, then the invariant checker; `VUS`, `BIDS_PER_VU`, `ENDS_IN` size it. `node scripts/load-chart.ts <run>` redraws `docs/load/storm.svg`. `node scripts/trace-chart.ts <trace id>` redraws `docs/trace.svg` from a trace in Grafana.
- `pnpm test:smoke` with `SMOKE_URL=https://…` (the API's origin): checks a running deploy (health, live stream, page redirect); CI runs it after each deploy. `docker build -t holdfast .` builds the deployed image.
- The browser tests and `pnpm demo:gif` (the README GIF) are in https://github.com/djwirz/holdfast-web, which runs this repo at a pinned commit: its tests use `server/src/{dev/two-instances,seed-e2e,check-invariants,db/migrate-cli}.ts` and `server/scripts/release-test-holds.ts`, so keep those paths.
- `pnpm test:live`: the real Stripe test-mode suite, by hand only; needs a `sk_test_` `STRIPE_SECRET_KEY` in `.env.local` and skips without one.
- The storm test (`server/test/concurrency.test.ts`) prints its seed; replay a failure with `STORM_SEED=<n> pnpm exec vitest run --project integration server/test/concurrency.test.ts`.
- `pnpm db:generate` after schema changes (commit `server/drizzle/`), `pnpm db:migrate`, `pnpm seed`.
- Workspace: `shared` (pure rules, zod schemas, public API types), `server` (Drizzle schema, db, HTTP app in `src/http`, live updates in `src/live`, entry `src/main.ts`), `scripts` (ops and the deploy smoke test). No page here: the API redirects page requests to `APP_ORIGIN` (ADR 0009). TS runs on Node's type stripping, so use `.ts` import paths and only erasable syntax (no enums or parameter properties).
- Prettier skips Markdown on purpose: never reformat docs or merged ADRs.

## How we work
- Pull requests only; never push to `main`. Merged PRs are the project's record.
- Spec first, then one thin end-to-end slice per PR (spec §12). Start each slice in plan mode.
- **Problem first.** Every tool, feature and dependency must earn its place through the problem: an invariant, a failure mode in spec §7, or an acceptance criterion in §11. Each slice's plan says which one for anything new. Skills shown are a by-product: never add something to show a skill, and never cut something the invariants need to save time on polish.
- Every decision that would be expensive to reverse gets an ADR in `docs/adr/` (format: ADR 0001). Don't decide silently in code.
- ADRs are written as `Accepted` in the PR that adds them; merging is the acceptance. Never rewrite a merged ADR's decision: add a new ADR that supersedes it.
- When the spec and the code disagree, stop and ask; update the spec in the same PR if the decision changes.
- Built with Claude Code. The case study says so once, briefly, under "How it was built"; mistakes go under "What went wrong" without attributing them to the AI. Note real mistakes in PR descriptions.

## Constraints
- Never employer code, data or names beyond what's public. Stripe **test mode** only (`sk_test_` keys); synthetic data only.
- TypeScript on Node.js here. That's the point of this project, which is why it isn't Python.
- Free tiers first; a budget alarm on any paid hosting account before anything is deployed.
- Secrets never in the repo, logs or PR text.
- Target depth: deployed, tests and CI, ADRs, observability.
- Numbers in docs: honest estimates in words, never false precision.

## Invariants (spec §7): never break these
1. **Covered:** no bid is `accepted` unless its PaymentIntent was in `requires_capture` for at least the bid amount before the accepting transaction committed.
2. **Ordered:** accepted bids start at or above `starting_price`, strictly increase by at least `min_increment` in commit order, and exactly one is the current high.
3. **Closed is closed:** no bid is accepted at or after `ends_at` by database time.
4. **No orphaned holds:** once the outbox and reconciler are idle, the only live holds are the current high's (open) and the winner's (closed or settled).
5. **Idempotent:** a retry with the same user and key never creates a second hold or bid.
