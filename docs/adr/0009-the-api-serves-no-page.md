# 9. The API serves no page

Date: 2026-12-14
Status: Accepted

Completes [ADR 0008](0008-the-ui-is-its-own-service.md), which left the API's own page in place until the UI service had taken over. Supersedes the parts of [ADR 0005](0005-typescript-stack.md) that put the React client in this workspace, shared zod with it and served it from the API's container.

## Context
The page is served by the UI service from [holdfast-web](https://github.com/djwirz/holdfast-web), and `APP_ORIGIN` is that service's origin. The copy still served here could read but not write. Anyone who followed an old link got a page that looked right and refused every bid.

## Options considered
1. **Keep the page here as a spare.** It can't write while `APP_ORIGIN` names the UI, so it is a spare only after a variable change, and until then a second copy to build, test and update.
2. **Remove it and answer 404.** Old links stop working.
3. **Remove it and redirect page routes to the UI.** Old links keep working.

## Decision
Option 3. A browser's `GET` or `HEAD` for anything outside `/api` gets a `302` to the same path and query on `APP_ORIGIN`. Everything under `/api` is unchanged. The page, its browser tests and the GIF recorder live in holdfast-web.

## Why
- **One page in one place.** A UI change is made and released once.
- **The invariants are proven here without a browser:** the concurrency test, the integration tests and the k6 storm with the checker all stay.
- **`302`, not `301`,** so browsers don't remember a UI origin that may change.

## Consequences
- **Browser tests no longer run on changes here.** holdfast-web runs them against this repo at a pinned commit, so an API change that breaks the page shows when that pin is bumped, not in the pull request that made it.
- **The contract types live twice.** `shared/` here is the source; holdfast-web holds copies.
- **No fallback page.** If the UI service is down the demo has no page, though the API is healthy. Getting this one back means reverting, and pointing `APP_ORIGIN` at the API again.
- **holdfast-ex builds the page from a pinned commit of this repo.** Its pin can't move past this change while it does.
- **The GitHub sign-in callback still ends on `/`,** which reaches the UI because the browser is on the UI's origin throughout.
