# Kong IDE Backend

Cloudflare Worker API for Kong IDE's remote Linux workspaces. The execution engine is **OpenSandbox**, an Apache-2.0 open-source sandbox platform. OpenSandbox is the runtime software, not a hosted compute vendor: it must be deployed on a reachable Linux host or Kubernetes cluster. The Worker is the authenticated API gateway and never runs Linux commands inside the Worker runtime itself.

## Architecture

`Kong IDE desktop → Cloudflare Worker → OpenSandbox Lifecycle API → isolated Ubuntu Linux sandbox`

The Worker creates Ubuntu 24.04 workspaces, opens a persistent Bash session, streams command output as Server-Sent Events, reports workspace status, and requests sandbox deletion.

## API

All routes except `GET /health` require `Authorization: Bearer <KONG_API_TOKEN>`.

- `GET /health` — Worker health and provider configuration status.
- `POST /api/sandboxes` — create an Ubuntu 24.04 workspace. Optional JSON: `{"name":"My project","timeoutSeconds":1800}`.
- `GET /api/sandboxes/:id` — inspect sandbox state.
- `POST /api/sandboxes/:id/exec` — execute a command in the persistent Bash session. JSON: `{"sessionId":"...","command":"pwd && ls -la","cwd":"/workspace","timeoutMs":30000}`. The response is the provider's SSE stream.
- `DELETE /api/sandboxes/:id` — request sandbox termination.

Creation returns `id`, `sessionId`, `status`, `expiresAt`, and `workingDirectory`. Keep the session ID with the sandbox ID.

## Deploy

1. Deploy OpenSandbox separately using its official installation and deployment guides: https://open-sandbox.ai/getting-started/installation
2. Expose its Lifecycle API through HTTPS. Do not expose it without authentication.
3. From this directory install dependencies and authenticate with Cloudflare:
   `npm install`
   `npx wrangler login`
4. Set the Worker secrets (never commit them):
   `npx wrangler secret put OPEN_SANDBOX_URL`
   `npx wrangler secret put OPEN_SANDBOX_API_KEY`
   `npx wrangler secret put KONG_API_TOKEN`
   When prompted, enter the HTTPS origin of your OpenSandbox server for `OPEN_SANDBOX_URL`, for example `https://sandbox-api.example.com` (without `/v1`). Although the URL is not a credential, storing it as a secret keeps the deployment setup in one place.
6. Deploy:
   `npm run deploy`

After deployment, test `GET https://kong-ide-backend.<your-subdomain>.workers.dev/health`.

## Security notes

- Keep both API keys in Worker secrets. Never put them in the desktop app, repository, or frontend build.
- This first backend API uses a server-side bearer token intended for private integration/testing. Do not ship that shared token inside Kong IDE. Before enabling desktop clients, replace this gate with per-user authentication (for example AtDev Accounts) and enforce sandbox ownership on every route.
- Workspaces have a one-hour maximum TTL, bounded CPU/memory/disk limits, and a default `/workspace` directory.
- Configure OpenSandbox egress/network policy for the services your development workflow needs. The Worker does not forward the lifecycle API key to the sandbox data plane; it resolves the execd endpoint and forwards only the endpoint-specific headers.
- This API is not a public anonymous command-execution service.

## Open-source runtime

- Project: https://github.com/opensandbox-group/OpenSandbox
- License: Apache-2.0
- Docs: https://open-sandbox.ai/
