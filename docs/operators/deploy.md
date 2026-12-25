# Deploying tradeclaw.win

The live site runs on Railway (project tradeclaw, environment production,
service `web`). Railway's own GitHub auto-deploy is off on purpose. Main is
deployed by `.github/workflows/deploy-railway.yml` instead, after CI has passed
on it, so a red main never reaches the site.

## Turn it on (once)

1. In Railway, open the tradeclaw project, then Settings > Tokens, and create a
   **project token** for the `production` environment.
2. In GitHub, open the repo's Settings > Secrets and variables > Actions, and add
   a repository secret named `RAILWAY_TOKEN` with that token.

From then on every green push to main deploys by itself. To deploy without a
new push, run the workflow from the Actions tab (Deploy to Railway > Run
workflow).

Until the secret is set, the workflow ends with a notice and deploys nothing.

## By hand

From the repo root, linked to tradeclaw/production/web:

```
git pull origin main && railway up --detach
```
