# Deploying the demo

The demo runs on Railway (ADR 0007): the API, two replicas built from the `Dockerfile`, plus Railway Postgres and Redis. A second service beside it serves the page (ADR 0008; see [The UI service](#the-ui-service)). Deploy settings are in `.railway/railway.ts`, Railway's infrastructure-as-code file. This page covers what only a person with the accounts can do, and how to operate it.

Secrets go in Railway's variables, never in the repo, chat, logs or PR text.

## First-time setup, in this order

### 1. Budget alarm, before anything else
1. Create a Railway account and choose the Hobby plan.
2. In the workspace's **Usage** settings, set:
   - a **hard limit** of $10 (the minimum). Reaching it stops every service until it's raised.
   - an **email alert** below it, at $7 or Railway's lowest threshold.
3. Nothing is deployed until this exists (CLAUDE.md, spec §3).

### 2. Project and services
1. New project → **Deploy from GitHub repo** → this repository.
   - Railway doesn't read `.railway/railway.ts` on its own. Apply it once the project is linked (step 5): `pnpm exec railway config plan`, check that nothing is destroyed, then `pnpm exec railway config apply`.
   - That sets the Dockerfile build, two replicas, the health check at `/api/healthz`, migrate and seed before each deploy, and deploying `main` only after CI passes.
2. Add **Postgres** and **Redis** to the project (Railway's templates).
3. On the app service, under **Networking**, generate a public domain. It's `<api-domain>` below.
4. The page is served by a second service, [the UI service](#the-ui-service). `<ui-domain>` below is its domain, and `APP_ORIGIN` is `https://<ui-domain>`, so create it and give it a domain before setting variables.

### 3. GitHub sign-in
Create a GitHub OAuth app (GitHub → Settings → Developer settings → OAuth Apps):
- **Homepage URL:** `https://<ui-domain>`.
- **Authorization callback URL:** `https://<ui-domain>/api/auth/github/callback`.

### 4. Stripe webhook (test mode)
**The easy way:** run this, using the test key in `.env.local`:

```bash
pnpm stripe:webhook --domain <api-domain>
```

It creates the endpoint with the four events below and writes its signing secret into `.env.railway` as `STRIPE_WEBHOOK_SECRET` without showing it. Stripe reveals that secret only once, when the endpoint is created. If an endpoint for the URL already exists, the script leaves it alone and says where its secret is.

**By hand:** in the Stripe dashboard (test mode) → Developers → Webhooks, add an endpoint:
- **URL:** `https://<api-domain>/api/stripe/webhook`.
- **Events:** `payment_intent.amount_capturable_updated`, `payment_intent.canceled`, `payment_intent.succeeded`, `payment_intent.payment_failed`.

Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

### 5. Variables on the app service
**The easy way: from your local env files, with nothing pasted.** Put the production-only values in `.env.railway` at the repo root. It's gitignored and kept out of the image, like `.env.local`.

```text
GITHUB_CLIENT_ID=…
GITHUB_CLIENT_SECRET=…
STRIPE_WEBHOOK_SECRET=whsec_…   # the dashboard endpoint's secret, not `stripe listen`'s
```

The Stripe test keys come from `.env.local` unless `.env.railway` overrides them. Then:

The Railway CLI is a pinned dev dependency, so `pnpm install` brings it; Homebrew has no prebuilt package for every Mac. Run it through `pnpm exec`:

```bash
pnpm exec railway login
pnpm exec railway link    # pick the project and environment
pnpm railway:env --service <app service name> --domain <ui-domain> --dry-run
pnpm railway:env --service <app service name> --domain <ui-domain>
```

What the script does:
- **Checks first:** test-mode Stripe keys only, and every required value present.
- **One change:** sets everything in one call, so one redeploy.
- **Prints variable names only.**
- **Session secret:** it creates `SESSION_SECRET` once and never replaces it, since a new one would rename every bidder mid-auction.
- **Doesn't print values:** it never runs a bare `railway variables`, which would.

The table below is what it sets, for setting them by hand instead.

| Variable | What it is | Where it comes from |
|---|---|---|
| `NODE_ENV` | `production` | type it |
| `APP_ORIGIN` | the UI's public origin, `https://…` (no trailing slash) | the UI service |
| `DATABASE_URL` | Postgres on the private network | a reference to the Postgres service's `DATABASE_URL` |
| `REDIS_URL` | Redis on the private network | a reference to the Redis service's `REDIS_URL` |
| `SESSION_SECRET` | keys bidder aliases; 32+ random characters | e.g. `openssl rand -base64 48`, pasted straight into Railway |
| `STRIPE_SECRET_KEY` | `sk_test_…`; the server refuses anything else | Stripe dashboard, test mode |
| `STRIPE_PUBLISHABLE_KEY` | `pk_test_…`, sent to the page for the card form | Stripe dashboard, test mode |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | step 4 |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | the OAuth app | step 3 |
| `OUTBOX_INTERVAL_MS`, `LIFECYCLE_INTERVAL_MS` | `250` and `1000`: polling with two replicas | type them |
| `DEMO_ROUNDS` | `1`: each demo auction reopens in a new round once the last has ended, so the demo is never empty | `pnpm railway:env` |

`PORT` is set by Railway. `DEV_SIGN_IN` must not be set: the server refuses to start with it in production.

### 6. Deploy on merge
- In the app service's settings, set the deploy branch to `main` and turn on **Wait for CI**. Railway then deploys only commits whose GitHub checks passed.
- In the GitHub repository, add the variable `SMOKE_URL` (Settings → Secrets and variables → Actions → Variables) with `https://<api-domain>`. The smoke workflow runs after each successful deploy.

## The UI service

`holdfast-web` serves the page from [its own repo](https://github.com/djwirz/holdfast-web) and forwards `/api/*` to the API (ADR 0008). Its public origin, https://holdfast-web-production-9f4b6a45.up.railway.app, is the demo's, and the API's `APP_ORIGIN`.

`pnpm railway:env` sets `APP_ORIGIN` from `--domain`, so give it the UI's domain. With the API's, every write from the page would be refused (403).

The steps below created and cut over the service on 2026-12-14, and are how to do it again. Merging a declaration creates nothing: these steps do. Run them from a linked checkout of `main`.

### Create it
1. In GitHub → Settings → Applications → Railway → Configure, make sure the app can access `djwirz/holdfast-web`.
2. Preview, after `git pull` and `pnpm install`:

   ```bash
   pnpm exec railway config plan
   ```

   Expect `1 to add, 0 to change, 0 to destroy`. Stop if it says anything else.
3. Apply it:

   ```bash
   pnpm exec railway config apply
   ```

   The first deploy is expected to fail its health check: the service has no `API_HOST` yet.
4. Set its variables (none is a secret; Railway resolves the reference), which redeploys it:

   ```bash
   pnpm exec railway variable set 'API_HOST=${{holdfast.RAILWAY_PRIVATE_DOMAIN}}' API_PORT=8080 PORT=8080 --service holdfast-web
   ```
5. Give it a public domain, and note what it prints:

   ```bash
   pnpm exec railway domain --service holdfast-web --port 8080
   ```
6. In holdfast-web, run the **Smoke test a deployed UI** workflow (Actions tab) with that `https://` origin. It reads and streams through the proxy. Bidding and sign-in don't work there yet: the API refuses writes from an origin that isn't `APP_ORIGIN` (403).

### Cut over
1. Point `APP_ORIGIN` at the UI, which redeploys the API:

   ```bash
   pnpm exec railway variable set 'APP_ORIGIN=https://${{holdfast-web.RAILWAY_PUBLIC_DOMAIN}}' --service holdfast
   ```
2. In the GitHub OAuth app, set the callback URL to the UI's origin followed by `/api/auth/github/callback`, and the homepage URL to the origin.
3. Sign in on the UI's origin and place a bid.

From then on everyone signs in again (cookies belong to one origin). The API serves no page and redirects a browser's page requests to `APP_ORIGIN` (ADR 0009). The Stripe webhook and the `SMOKE_URL` variable stay on the API's domain.

**Rolling back:** the API has no page of its own to fall back to. For a bad UI release, redeploy an earlier deployment of the `holdfast-web` service. To go back to one service, first revert the change that removed the page, then point `APP_ORIGIN` and the GitHub callback URL at the API's domain again.

**Checked on Railway:** the UI reaches the API over the private network, and a caller's own `X-Real-IP` and `X-Forwarded-For` don't reach the API. **Not yet seen:** a deploy from `holdfast-web` starting by itself. Watch the next merge there.

## Operating it
- **Logs:** Railway → the app service → Deployments → a deploy → Logs. Each replica logs its own lines.
- **Smoke test by hand:** run this with the API's public origin. The page's smoke test is a workflow in holdfast-web.

  ```bash
  SMOKE_URL=https://<api-domain> pnpm test:smoke
  ```
- **Migrations** run before every deploy (`server/src/predeploy.ts`: migrations, then the seed). If one fails, the deploy stops and the previous one keeps serving.
- **Changing deploy settings:** edit `.railway/railway.ts` in a PR, then run `pnpm exec railway config plan` and `pnpm exec railway config apply`. The file describes the whole project, so leaving something out deletes it; the plan shows any destruction, and apply refuses it unless confirmed. Variables aren't in the file: change them in Railway or with `pnpm railway:env`.
- **A fresh demo auction:** the seed runs before every deploy and creates the demo auctions if none is live. To run it without a deploy, from a checkout linked to the project (`pnpm exec railway link`):

  ```bash
  pnpm exec railway run node server/src/seed.ts
  ```
- **Roll back:** Railway → Deployments → an earlier successful deploy → **Redeploy**. A migration isn't undone by a rollback. Migrations are written to be additive, so the previous code still runs against the newer schema.
- **Over budget:** the email alert arrives first. At the hard limit Railway stops the services. Raise or remove the limit to bring them back, and they redeploy on their own.
