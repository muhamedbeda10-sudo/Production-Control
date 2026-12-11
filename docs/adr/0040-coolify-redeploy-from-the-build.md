# The build redeploys the server through Coolify's deploy endpoint

#384 (Beda 11-12): every merge into `master` should go live with no manual Redeploy. Until now `deploy.yml` and `planner-image.yml` built and pushed the images, and the owner pressed **Redeploy** on `atc-app` and `atc-planner` in Coolify. Nothing else could: both are prebuilt-image apps in Coolify (`ghcr.io/…:latest`), not tied to a Git source, so a GitHub push or webhook has nothing to trigger, and the push to the `deploy` branch never did anything (checked 10-12).

The server is a public VPS (Hostinger), and Coolify's `/api` and `/webhooks` already sit outside Authelia (DEPLOY.md), so GitHub's runners reach Coolify directly.

So the last step of each workflow on `master` calls Coolify's deploy endpoint, `POST <COOLIFY_URL>/api/v1/deploy?uuid=<app>&force=false` (the Redeploy button), through `scripts/coolify-deploy.sh`:

- The token is a Coolify API token with the **deploy** permission only (no read, no write): it can redeploy, nothing else. It is the GitHub secret `COOLIFY_TOKEN`; the URL and the apps' uuids are repository variables (`COOLIFY_URL`, `COOLIFY_APP_UUID`, `COOLIFY_PLANNER_UUID`), not secrets.
- `deploy.yml` then waits up to 15 minutes until `https://atc.bedaaps.tech/api/version` answers the merged commit and fails the run otherwise, so a red Deploy run means the server does not run `master`. The planner's port is inside the server's network only, so its step stops at the queued deploy.
- With no token or uuid set, the step warns and the run stays green: the owner redeploys by hand as before.

_No rule test: a hosting decision; the deploy script was checked against a stand-in Coolify (queued, refused, version wait) and the first live merge proves it._

## Considered Options

- **A tunnel (Cloudflare Tunnel) for GitHub's webhook:** the server is not on a private network, and an image app takes no Git webhook anyway; it would add a service and an opening and redeploy nothing.
- **Tie the apps to the `deploy` branch (Git source + webhook):** Coolify would build the one-line Dockerfile on the server, a second way the image arrives, and the GitHub App or webhook secret to keep beside it.
- **Coolify polls the registry:** Coolify has no image watch; Watchtower-style pulls bypass Coolify's rolling update and its Deployments list.

## Consequences

- A merge into `master` (or Actions → Deploy → Run workflow on an older commit, a roll back) goes live in ~8 minutes with no click; migrations still apply when the container starts, so the manual database backup before a migration (DEPLOY.md) is taken **before** the merge.
- `/api/version` answers without a session (out of the proxy's matcher, like the clock's tick): it carries only the commit, which every page's script carries anyway.
- A leaked token can only redeploy the current images. Rotate it in Coolify → Keys & Tokens and in the GitHub secret.
