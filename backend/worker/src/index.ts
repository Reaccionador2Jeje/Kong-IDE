export interface Env {
  OPEN_SANDBOX_URL: string;
  OPEN_SANDBOX_API_KEY: string;
  KONG_API_TOKEN: string;
}

type SandboxRecord = {
  id: string;
  status?: { state?: string; reason?: string; message?: string };
  expiresAt?: string;
};

type EndpointDescriptor = {
  endpoint: string;
  headers?: Record<string, string>;
};

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const ALLOWED_ORIGINS = new Set([
  "http://localhost:1420",
  "http://127.0.0.1:1420",
  "tauri://localhost",
  "https://tauri.localhost",
  "http://tauri.localhost",
]);

function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  const responseHeaders = new Headers(JSON_HEADERS);
  new Headers(headers).forEach((value, key) => responseHeaders.set(key, value));
  return new Response(JSON.stringify(data), { status, headers: responseHeaders });
}

function corsHeaders(request: Request): Headers {
  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    "vary": "Origin",
  });
  const origin = request.headers.get("origin");
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("access-control-allow-origin", origin);
  return headers;
}

async function verifySecret(provided: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  // Workers' SubtleCrypto does not expose Node's timingSafeEqual.
  // Both SHA-256 digests have a fixed length, so compare every byte without early exit.
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function providerBase(env: Env): string {
  const base = env.OPEN_SANDBOX_URL.replace(/\\/+$/, "");
  return base.endsWith("/v1") ? base : `${base}/v1`;
}

async function providerRequest(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("OPEN-SANDBOX-API-KEY", env.OPEN_SANDBOX_API_KEY);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return fetch(`${providerBase(env)}${path}`, { ...init, headers });
}

async function resolveExecd(env: Env, sandboxId: string) {
  const response = await providerRequest(env, `/sandboxes/${encodeURIComponent(sandboxId)}/endpoints/44772`);
  if (!response.ok) throw new Error(`OpenSandbox endpoint resolution failed (${response.status}): ${await response.text()}`);
  const descriptor = await response.json<EndpointDescriptor>();
  if (!descriptor.endpoint) throw new Error("OpenSandbox did not return an execd endpoint.");
  return descriptor;
}

function dataPlaneUrl(endpoint: string, path: string): string {
  const url = new URL(endpoint);
  url.pathname = `${url.pathname.replace(/\\/$/, "")}${path}`;
  return url.toString();
}

async function dataPlaneRequest(
  endpoint: EndpointDescriptor,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(endpoint.headers ?? {});
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return fetch(dataPlaneUrl(endpoint.endpoint, path), { ...init, headers });
}

function validId(value: string): boolean {
  return /^[A-Za-z0-9_-]{3,128}$/.test(value);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function createSandbox(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: "Expected a JSON object." }, 400);
  const requestedName = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "Kong IDE workspace";
  const timeout = typeof body.timeoutSeconds === "number" && Number.isFinite(body.timeoutSeconds)
    ? Math.max(300, Math.min(3600, Math.floor(body.timeoutSeconds)))
    : 1800;

  const createResponse = await providerRequest(env, "/sandboxes", {
    method: "POST",
    body: JSON.stringify({
      image: { uri: "ubuntu:24.04" },
      entrypoint: ["/bin/sh", "-lc", "mkdir -p /workspace && sleep infinity"],
      timeout,
      resourceLimits: { cpu: "1", memory: "1Gi", disk: "5Gi" },
      metadata: { app: "kong-ide", name: requestedName },
    }),
  });

  if (!createResponse.ok) {
    return json({ error: "OpenSandbox could not create the Linux workspace.", providerStatus: createResponse.status, details: await createResponse.text() }, createResponse.status);
  }

  const created = await createResponse.json<SandboxRecord>();
  if (!created.id || !validId(created.id)) return json({ error: "OpenSandbox returned an invalid sandbox ID." }, 502);

  let current = created;
  for (let attempt = 0; attempt < 20 && current.status?.state !== "Running"; attempt++) {
    if (current.status?.state === "Failed" || current.status?.state === "Terminated") {
      return json({ error: "Linux workspace did not start.", status: current.status }, 502);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    const statusResponse = await providerRequest(env, `/sandboxes/${encodeURIComponent(created.id)}`);
    if (!statusResponse.ok) break;
    current = await statusResponse.json<SandboxRecord>();
  }

  if (current.status?.state && current.status.state !== "Running") {
    return json({ error: "Linux workspace is still starting. Retry the status request shortly.", sandboxId: created.id, status: current.status }, 202);
  }

  const endpoint = await resolveExecd(env, created.id);
  const sessionResponse = await dataPlaneRequest(endpoint, "/session", {
    method: "POST",
    body: JSON.stringify({ cwd: "/workspace" }),
  });
  if (!sessionResponse.ok) {
    await providerRequest(env, `/sandboxes/${encodeURIComponent(created.id)}`, { method: "DELETE" });
    return json({ error: "Linux workspace started, but its terminal session could not be created.", details: await sessionResponse.text() }, 502);
  }
  const session = await sessionResponse.json<{ session_id?: string }>();
  if (!session.session_id) {
    await providerRequest(env, `/sandboxes/${encodeURIComponent(created.id)}`, { method: "DELETE" });
    return json({ error: "OpenSandbox did not return a terminal session ID." }, 502);
  }

  return json({
    id: created.id,
    sessionId: session.session_id,
    status: current.status?.state ?? "Running",
    expiresAt: current.expiresAt,
    image: "ubuntu:24.04",
    workingDirectory: "/workspace",
    provider: "OpenSandbox",
  }, 201);
}

async function executeCommand(request: Request, env: Env, sandboxId: string): Promise<Response> {
  if (!validId(sandboxId)) return json({ error: "Invalid sandbox ID." }, 400);
  const body = await readJson(request);
  if (!body || typeof body.command !== "string" || !body.command.trim()) {
    return json({ error: "A non-empty command string is required." }, 400);
  }
  if (body.command.length > 12000) return json({ error: "Command exceeds the 12,000 character limit." }, 413);
  if (typeof body.sessionId !== "string" || body.sessionId.length > 160) {
    return json({ error: "A valid sessionId is required." }, 400);
  }
  const cwd = typeof body.cwd === "string" && body.cwd.startsWith("/") ? body.cwd.slice(0, 512) : "/workspace";
  const timeout = typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs)
    ? Math.max(1000, Math.min(120000, Math.floor(body.timeoutMs)))
    : 30000;

  const endpoint = await resolveExecd(env, sandboxId);
  const response = await dataPlaneRequest(endpoint, `/session/${encodeURIComponent(body.sessionId)}/run`, {
    method: "POST",
    headers: { accept: "text/event-stream" },
    body: JSON.stringify({ command: body.command, cwd, timeout }),
  });
  return new Response(response.body, {
    status: response.status,
    headers: {
      "content-type": response.headers.get("content-type") ?? "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-content-type-options": "nosniff",
    },
  });
}

async function getSandboxStatus(env: Env, sandboxId: string): Promise<Response> {
  if (!validId(sandboxId)) return json({ error: "Invalid sandbox ID." }, 400);
  const response = await providerRequest(env, `/sandboxes/${encodeURIComponent(sandboxId)}`);
  return new Response(response.body, {
    status: response.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function deleteSandbox(env: Env, sandboxId: string): Promise<Response> {
  if (!validId(sandboxId)) return json({ error: "Invalid sandbox ID." }, 400);
  const response = await providerRequest(env, `/sandboxes/${encodeURIComponent(sandboxId)}`, { method: "DELETE" });
  if (response.status === 204) return new Response(null, { status: 204 });
  return new Response(response.body, {
    status: response.status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "kong-ide-backend",
        provider: "OpenSandbox",
        configured: Boolean(env.OPEN_SANDBOX_URL && env.OPEN_SANDBOX_API_KEY && env.KONG_API_TOKEN),
      }, 200, cors);
    }

    const authorization = request.headers.get("authorization") ?? "";
    const provided = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!(await verifySecret(provided, env.KONG_API_TOKEN))) {
      return json({ error: "Unauthorized." }, 401, cors);
    }

    try {
      let response: Response;
      if (url.pathname === "/api/sandboxes" && request.method === "POST") {
        response = await createSandbox(request, env);
      } else {
        const match = url.pathname.match(/^\\/api\\/sandboxes\\/([^/]+)(?:\\/(exec))?$/);
        if (!match) response = json({ error: "Route not found." }, 404);
        else {
          const sandboxId = decodeURIComponent(match[1]);
          if (request.method === "GET" && !match[2]) response = await getSandboxStatus(env, sandboxId);
          else if (request.method === "POST" && match[2] === "exec") response = await executeCommand(request, env, sandboxId);
          else if (request.method === "DELETE" && !match[2]) response = await deleteSandbox(env, sandboxId);
          else response = json({ error: "Method not allowed." }, 405);
        }
      }
      const headers = new Headers(response.headers);
      cors.forEach((value, key) => headers.set(key, value));
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      console.error(JSON.stringify({
        message: "Kong backend request failed",
        path: url.pathname,
        error: error instanceof Error ? error.message : String(error),
      }));
      return json({ error: "Backend request failed.", details: error instanceof Error ? error.message : "Unknown error." }, 502, cors);
    }
  },
} satisfies ExportedHandler<Env>;
