# 8. The UI is its own service, beside the API

Date: 2026-12-14
Status: Accepted

Supersedes the "one service" part of [ADR 0007](0007-host-the-demo-on-railway.md). Its choice of host, the database and Redis, and the budget limit stand.

## Context
The page moved to its own repo and image, [holdfast-web](https://github.com/djwirz/holdfast-web), shared with the Elixir implementation of this API ([its ADR 0002](https://github.com/djwirz/holdfast-web/blob/main/docs/adr/0002-the-ui-is-its-own-repo-and-image.md)). This project has to run that image in front of the API, without changing the contract, the session cookie or the origin check, and within the same $10 hard limit.

## Options considered
1. **A second service in this project,** reaching the API over Railway's private network. Declared here, because an apply deletes what `.railway/railway.ts` doesn't list.
2. **A project of its own for the UI.** It would reach the API through its public domain, where every visitor shares the proxy's address and so one sign-in rate limit.
3. **Keep serving the page from the API** and build it from holdfast-web. A UI change would still redeploy the API.

## Decision
Option 1. `.railway/railway.ts` declares `holdfast-web` next to `holdfast`: built from `djwirz/holdfast-web`'s `Dockerfile.web`, deployed from its `main` once its CI passes, one replica, health at `/_ui/healthz`. It forwards `/api/*` to the API's private domain.

The API keeps serving its own page until the UI service has taken over. Removing that page is a later change.

## Why
- **One origin in the browser,** so nothing in the contract or the security checks changes, and there's no CORS.
- **Releases are separate.** A UI change doesn't redeploy the API.
- **One replica** is enough for static files and a proxy that keep no state. The two-instance claim is about the API, which keeps its two.

## Consequences
- **Two repos deploy into one project.** The UI service's settings are reviewed here, its code in holdfast-web.
- **The UI depends on the edge for the caller's address.** It passes `X-Real-IP` on as `X-Forwarded-For`, which the API uses for its rate limits. That is safe only behind an edge that overwrites a caller's copy.
- **`APP_ORIGIN` names one origin.** Once it's the UI's, the API's own page can read but not write.
- **Variables are set by hand or CLI.** The project's variables are unmanaged, and Railway's infrastructure-as-code refuses `env` on any service then, secret or not.
- **UI downtime takes the page down** even while the API is healthy, and one replica has no spare.
- **Cost:** one small service more. A guess is well under a dollar a month, on an estimate of about $6 against the $10 limit.
