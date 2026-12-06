# Deploy Atlas on Render

The repository includes `render.yaml` for a separate Node.js web service. The service opens Atlas at `/` and `/atlas`, uses MongoDB for durable accounts and chats, and keeps the original EchoSphere service unchanged. The application currently requires a single running instance because active research is coordinated in process memory.

The current public preview is **[echosphere-atlas.onrender.com](https://echosphere-atlas.onrender.com/)**. It uses a separately created Render Free service in Frankfurt and a MongoDB Atlas Free cluster. Its public-Git connection uses manual deployments: after GitHub checks pass, open the service in Render and choose **Manual Deploy → Deploy latest commit**. The Blueprint's automatic deployment setting applies when deploying through that Blueprint instead.

## Private configuration

Use a hosted MongoDB database, such as a MongoDB Atlas Free cluster, with an application database user and network access for the Render service. Keep the connection string, provider keys, and owner credentials out of Git. Do not upload the local development database or test accounts as deployment assets.

Create the service from the repository's Render Blueprint. It selects the Free instance, Node.js 22, `npm ci --include=dev && npm run build && npm prune --omit=dev`, `npm start`, and `/healthz` for readiness. Enter the private values requested by Render:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Hosted database connection for Atlas |
| `ATLAS_GROQ_API_KEY` | Confirmed Groq Free key |
| `ATLAS_TAVILY_API_KEY` | Tavily free key with paid overages disabled |
| `ATLAS_FREE_PROVIDERS_CONFIRMED` | `true` after checking both accounts |
| `ATLAS_OWNER_EMAIL` | Owner email, reserved from public registration |
| `ATLAS_OWNER_ID` | Provisioned owner account ID |

The Blueprint generates a stable private `SESSION_SECRET`. Preserve it on later deploys. Render's `RENDER_EXTERNAL_URL` supplies the public HTTPS origin automatically; set `ATLAS_PUBLIC_URL` explicitly if using a custom domain. `ATLAS_TRUST_PROXY=1` trusts the single hosting proxy hop. Direct local development keeps this at `0`.

## Provision the owner

Prepare an ignored `.env.production` containing the hosted database settings, chosen owner email, and owner ID. Provision against that database from a machine allowed to connect:

```sh
node scripts/atlas-owner.js --env-file=.env.production --access-file=.atlas-data/owner-access.production.txt
```

The generated password is saved privately in the specified ignored file. Put the resulting `ATLAS_OWNER_ID` in Render's environment settings. Sign in on the deployed site, change the generated password, and open `/atlas/admin`. Do not run the optional local-data import unless intentionally migrating those records.

## Projects, documents and search cache

These features need no new secrets or environment variables. The build installs the `mammoth` Word parser with the other dependencies. On the first start after updating, Atlas creates the `atlasprojects`, `atlasdocuments` and `atlassearchcaches` collections and their indexes (including a TTL index that expires cached Tavily results), so the deploy may take a few seconds longer.

Library documents are stored in MongoDB with their extracted text: at most 25 documents per account and 2 MB of text each, so one very active account can use up to about 50 MB. The MongoDB Atlas Free tier holds 512 MB in total; watch its storage graph as accounts grow and ask users to delete old documents (or lower the limits in `atlas/store.js`) before it fills. Guest uploads are never stored. `ATLAS_MAX_ACTIVE=2` limits concurrent replies, which also bounds memory used for parsing 5 MB uploads on the Free instance.

## React interface build

The chat interface is a React + Vite app in `web/`. `npm run build` compiles it into `dist/web` (ignored by Git). Express serves it at `/atlas` (and at `/` when `ATLAS_STANDALONE=true`) with `Cache-Control: no-cache`, and serves the fingerprinted files under `/app/assets/` as immutable for a year. Vite and React are development dependencies, so the build command installs them, builds, then prunes them again: `npm ci --include=dev && npm run build && npm prune --omit=dev`.

If `dist/web` is missing (for example a service still using the old `npm ci --omit=dev` build command), `/atlas` falls back to the classic interface, so a deploy never shows a blank page. The classic interface also stays at `/atlas/classic` as a rollback until the redesign replaces it.

**Existing manually created services:** the Blueprint's build command does not update a service created outside the Blueprint. In Render, open the service → **Settings → Build & Deploy → Build Command**, set it to the command above, save, then deploy. After the deploy, `/atlas` should load `/app/assets/index-….js`.

## Verify and update

Startup waits for the database and indexes before accepting requests. `/healthz` pings MongoDB without using model or search quota, and returns `503` while storage is unavailable or the server is draining. Shutdown cancels active research, saves available results, and then closes database connections. A cancelled draft can be retried; a deployment does not resume an unfinished model request.

After deployment, verify HTTPS, account creation and login, a Quick reply, a Detailed reply, a small sourced research request, a Detailed research request (the answer method panel may show a looked-up missing detail), creating a project with instructions, attaching a Word or Markdown file and asking about it again from a new chat through the Library, restoration of a saved conversation, account isolation, and denial of unauthenticated admin access. The Blueprint deploys future commits after GitHub checks pass. Keep provider keys in host environment settings; they are never part of the GitHub push.

Render Free instances sleep after inactivity and can take about a minute to wake. They share the workspace's free-hour allowance. This is suitable for the current personal preview; the Free instance does not provide continuous uptime or persistent local disk. MongoDB remains the source of saved account data. No paid service or provider fallback is required by this configuration.
