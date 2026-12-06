# Deploying the live demo

The live demo runs on free tiers only, and nothing needs a card:

| Piece | Service | What runs there |
|---|---|---|
| Website | Vercel (Hobby) | `apps/web`; `/api/*` is proxied to the API so cookies stay first-party |
| API and worker | Azure Container Apps (Azure for Students) | the `provenance-api` image running `provenance cloud`, which scales to zero when unused |
| Database | Neon (Free) | Postgres: users, documents, chunks, telemetry |
| Vectors | Qdrant Cloud (Free) | the `chunks` collection |
| Images | GitHub Container Registry | `provenance-api` and `provenance-web`, public |

Costs and limits for each service are in [budget.md](budget.md).

Secrets live in two places only: the Azure app's secrets and the GitHub `production` environment. On your machine they go in `.env.cloud`, which git ignores. Never paste them into chat, issues or commits.

## First setup (about 45 minutes, once)

Do the steps in this order. Each one gives a value the next one needs.

### 0. Before merging P8: the approval gate

Go to GitHub → the repository → **Settings → Environments → New environment** and name it `production`. Under **Required reviewers**, add yourself and save.

Do this before the first merge: a deploy run that finds no `production` environment creates one without the approval rule, then runs and fails because Azure is not set up yet.

### 1. Azure for Students

1. Open https://azure.microsoft.com/free/students and choose **Start free**.
2. Sign in with your **school email** and finish the verification. No card is asked for; if a page asks for one, you are on the wrong offer.
3. Install the Azure CLI: https://learn.microsoft.com/cli/azure/install-azure-cli-windows (MSI installer), then open a new terminal.
4. Run `az login` and pick the **Azure for Students** subscription.

### 2. Neon (Postgres)

1. Sign up at https://neon.com with GitHub or Google. No card is needed.
2. Create a project named `provenance`, on Postgres 17, in the region closest to you. Keep Neon, Azure and Qdrant in nearby regions.
3. Open **Connect**, choose **Pooled connection**, and copy the connection string.
4. Change its start from `postgresql://` to `postgresql+psycopg://`, and make it end with just `?sslmode=require`. If Neon added `&channel_binding=require`, delete that part: on Windows, `az` splits values at `&`, and `provision.sh` stops if it finds one.

### 3. Qdrant Cloud (vectors)

1. Sign up at https://cloud.qdrant.io. No card is needed.
2. Create a **Free** cluster in a region near the others, on Qdrant **v1.20 or newer**. The demo snapshot comes from v1.20, and an older cluster can't restore it.
3. Copy the cluster URL (`https://…cloud.qdrant.io:6333`).
4. Create a **Database API key** for it with **read and write (manage)** access, and copy that too. The API uploads the demo snapshot with it.

### 4. `.env.cloud` on your machine

Create `.env.cloud` in the repository root (git ignores it):

```
GROQ_API_KEY=<your Groq key>
SESSION_SECRET=<48 random characters: python -c "import secrets; print(secrets.token_urlsafe(48))">
DATABASE_URL=<the Neon string from step 2>
QDRANT_URL=<the Qdrant URL from step 3>
QDRANT_API_KEY=<the Qdrant key from step 3>
AZURE_LOCATION=centralindia
LIVE_URL=
```

Set `AZURE_LOCATION` to **`koreacentral`**. Azure for Students only allows a few regions (to list yours: `az policy assignment list --query "[].parameters"`), and the API must **not** run in Hong Kong (`eastasia`): Groq does not serve Hong Kong or mainland China and answers every request with HTTP 403. `LIVE_URL` stays empty until step 7.

### 5. Publish the images

1. Merge the P8 pull request. The `cd` workflow's **publish** job pushes both images to GHCR.
2. When it is green, open github.com → your profile → **Packages**.
3. For both `provenance-api` and `provenance-web`, open **Package settings** → **Change visibility** → **Public**. Azure pulls the image without a password, and reviewers' quickstart downloads it.
4. The workflow's **deploy** job then waits for approval. Leave it until step 8. If it was approved already, it fails at the Azure login, because Azure isn't set up yet. That is harmless: nothing changed, and step 8 runs it again.

### 6. Create the Azure app

From the repository root, in Git Bash:

```
bash scripts/azure/provision.sh
```

It creates the resource group, the Container Apps environment and the `provenance-api` app (1 vCPU, 2 GiB, scale to zero), and stores the five secrets in Azure. It also creates a managed identity GitHub can deploy as (OIDC, no stored password; it needs no directory permissions, which student accounts often lack). At the end it prints the API address and three IDs.

Open the printed `https://…azurecontainerapps.io/readyz`. The first request wakes the app and restores the demo data, which takes about a minute. Then it shows `{"status":"ready"}`.

### 7. Vercel (website)

1. Sign up at https://vercel.com with GitHub (Hobby, no card).
2. Choose **Add New → Project**, import `provenance`, and set **Root Directory** to `apps/web`.
3. Under **Environment Variables**, add:
   - `API_ORIGIN` = the API address from step 6 (`https://…azurecontainerapps.io`, no trailing slash)
   - `NEXT_PUBLIC_DEMO_MODE` = `true`
4. Choose **Deploy**.
5. `apps/web/vercel.json` turns off Vercel's automatic deploys from Git, so the website only changes when you approve a deploy, together with the API. Create the deploy hook those approvals use:
   1. Open **Settings → Git → Deploy Hooks**, name it `production` with branch `main`, and copy its URL.
   2. If the first build was skipped, open that URL once with `curl -X POST <url>`.
6. When a build finishes, copy the site address (`https://….vercel.app`).
7. Put that address in `.env.cloud` as `LIVE_URL`, and run `bash scripts/azure/provision.sh` again, so the API accepts requests from the site.

### 8. GitHub settings

1. Open **Settings → Environments → production** (created in step 0).
2. In that environment, add four secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` (printed by step 6), and `VERCEL_DEPLOY_HOOK` (the hook URL from step 7).
3. Go to **Settings → Secrets and variables → Actions → Variables**, and add a repository variable `LIVE_URL` = the Vercel address.
4. Run the deploy from step 5:
   - **Still waiting for approval:** approve it.
   - **Already failed** (approved before Azure existed): open that `cd` run in the **Actions** tab and choose **Re-run failed jobs**. It reuses the images already published.

   Either way it rolls out the API image, triggers the website build, and runs `scripts/smoke.sh` against the live site.
5. Run **Actions → live demo → Run workflow** once to start the 6-hourly checks.

## Every later change

Merge to main. The `cd` workflow publishes the images, and then **deploy** waits for you: approve it in the Actions tab. The approved run deploys the API first and then the website, so the two never get out of step.

## When something goes wrong

- **The site shows "Starting the demo server…" for over 3 minutes:**
  - Open the API's `/readyz`. If it names `database` or `vector_store`, that service is down.
  - Neon wakes by itself. Qdrant may be suspended: open its console and choose **Resume**.
- **Qdrant suspended or deleted:** it suspends after 1 week with no traffic, and deletes after 4. The 6-hourly smoke run prevents this while it runs. To start again:
  1. Create a new free cluster and put its URL and key in `.env.cloud`.
  2. Rerun `provision.sh`.
  3. Empty the Neon database (Neon console → SQL Editor: drop and recreate the `public` schema).
  4. Visit the site: the API restores the demo snapshot into both stores.
- **The 6-hourly checks stopped:** GitHub pauses scheduled workflows after 60 days without any repository activity, and emails you first. Open **Actions → live demo** and choose **Enable workflow**. If the checks stopped for over a week, check Qdrant as above.
- **Azure credit used up, or the year ended:** Azure emails first. If the subscription is disabled, the demo goes offline, but the Docker quickstart still works. Renew Azure for Students while you are a student.
- **Answers fail with "Groq refused the request (HTTP 403)":** either the Groq key is wrong, or the server runs in a region Groq blocks (Hong Kong, mainland China). Check `AZURE_LOCATION`; to move regions, delete the app and environment (`az containerapp delete --name provenance-api --resource-group provenance-rg --yes`, then `az containerapp env delete --name provenance-env --resource-group provenance-rg --yes`), change `AZURE_LOCATION`, and run `provision.sh` again. Then update `API_ORIGIN` in Vercel and rebuild.
- **The deploy fails at the Azure login with "No matching federated identity record":** GitHub names the repository by number for newer repositories. `provision.sh` trusts both forms when the GitHub CLI (`gh`) is installed and signed in; otherwise add the second credential from the error message by hand with `az identity federated-credential create --name github-production-ids --identity-name provenance-github --resource-group provenance-rg --issuer https://token.actions.githubusercontent.com --audiences api://AzureADTokenExchange --subject <the subject quoted in the error>`.
- **Rotate a secret:** change it in `.env.cloud` and rerun `provision.sh`. It stores the new value and starts a new revision, so the running app picks it up.

## Before a demo: warm the server

The free API sleeps 5 minutes after the last request and wakes in 12–30 s. To make sure the first visitor never waits, open **Actions → warm up → Run workflow** a few minutes before a demo or a review window and choose how many minutes (1–180). It calls the site's `/api/readyz` every 4 minutes until the time is up. One hour of warm-up uses one of the roughly 50 free active hours a month ([budget.md](budget.md)), so run it for the window you need, not all day.

Each start logs one `boot_phase` line per step (migrate, check_data, restore_snapshot, vector_store, warm_models) with its duration in milliseconds: read them in the Azure log stream (`az containerapp logs show --name provenance-api --resource-group provenance-rg --follow`) to see where a slow start went.
