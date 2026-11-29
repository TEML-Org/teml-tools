// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Sign-in with the TEML GitHub App for the viewer at tools.teml.org. GitHub gives a browser a user
// token only through a server that holds the app's client secret, so this small service does that
// and nothing else. nginx sends /auth/github/ here.
//
//   GET  /auth/github/health    200 once this service runs, set up or not (the pod's startup check)
//   GET  /auth/github/config    the app's public client id and slug, or 404 when it isn't set up
//   GET  /auth/github/callback  GitHub returns here after sign-in or installing the app: checks the
//                               state, swaps the code for tokens, keeps the refresh token in an
//                               HttpOnly cookie and sends the browser back to the viewer
//   POST /auth/github/refresh   a fresh access token (8 hours) from the refresh token cookie
//   POST /auth/github/signout   forgets the refresh token, and revokes the access token if sent
//
// The access token lives only in the viewer's memory and goes only to api.github.com. The refresh
// token never reaches page scripts. Nothing is stored here. No dependencies: run with node.

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const PREFIX = "/auth/github";
const STATE_COOKIE = "teml_gh_state";
const REFRESH_COOKIE = "teml_gh_refresh";

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const cookie = (name, value, maxAge, sameSite = "Strict") =>
  `${name}=${encodeURIComponent(value)}; Path=${PREFIX}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=${sameSite}`;
const clear = name => cookie(name, "", 0);

function send(res, status, body, headers = {}) {
  const json = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "Cache-Control": "no-store",
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...headers,
  });
  res.end(json);
}

function back(res, outcome, extra = []) {
  res.writeHead(303, { Location: `/?github=${outcome}`, "Cache-Control": "no-store", "Set-Cookie": [clear(STATE_COOKIE), ...extra] });
  res.end();
}

async function readJson(req) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) return null;
  }
  try { return text ? JSON.parse(text) : {}; } catch { return null; }
}

/**
 * The request handler. `fetch` is GitHub's side, injectable for tests. Without a client id and
 * secret it answers 404, so the viewer keeps to pasted tokens.
 */
export function createAuthHandler({ clientId, clientSecret, appSlug, origin, fetch = globalThis.fetch }) {
  const ready = Boolean(clientId && clientSecret && appSlug && origin);

  async function tokens(params) {
    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...params }),
    });
    const body = await res.json().catch(() => null);
    // GitHub answers 200 with an `error` field when it refuses a code or a refresh token.
    if (!res.ok || !body?.access_token || !body.refresh_token) return null;
    return body;
  }

  const refreshCookie = t => cookie(REFRESH_COOKIE, t.refresh_token, t.refresh_token_expires_in ?? 15_552_000);

  return async function handle(req, res) {
    const url = new URL(req.url, "http://x");
    const route = `${req.method} ${url.pathname}`;
    if (!url.pathname.startsWith(`${PREFIX}/`)) return send(res, 404, { error: "not-found" });
    if (route === `GET ${PREFIX}/health`) return send(res, 200, { ok: true });
    if (!ready) return send(res, 404, { error: "not-configured" });

    if (route === `GET ${PREFIX}/config`) return send(res, 200, { clientId, appSlug });

    if (route === `GET ${PREFIX}/callback`) {
      const code = url.searchParams.get("code"), state = url.searchParams.get("state");
      if (!code) return back(res, "cancelled");
      // The viewer sets the state cookie before it leaves, for sign-in and for installing the app
      // alike (GitHub passes `state` back from both), so a link made elsewhere can't sign you in.
      if (!state || state !== cookies(req)[STATE_COOKIE]) return back(res, "failed");
      const t = await tokens({ code }).catch(() => null);
      return t ? back(res, "signed-in", [refreshCookie(t)]) : back(res, "failed");
    }

    // The POSTs come only from the viewer's own page.
    if (req.method === "POST" && req.headers.origin !== origin) return send(res, 403, { error: "origin" });

    if (route === `POST ${PREFIX}/refresh`) {
      const refresh = cookies(req)[REFRESH_COOKIE];
      if (!refresh) return send(res, 401, { error: "signed-out" });
      const t = await tokens({ grant_type: "refresh_token", refresh_token: refresh }).catch(() => null);
      if (!t) return send(res, 401, { error: "signed-out" }, { "Set-Cookie": clear(REFRESH_COOKIE) });
      return send(res, 200, { accessToken: t.access_token, expiresIn: t.expires_in ?? 28_800 }, { "Set-Cookie": refreshCookie(t) });
    }

    if (route === `POST ${PREFIX}/signout`) {
      const body = await readJson(req);
      if (typeof body?.accessToken === "string") {
        await fetch(`https://api.github.com/applications/${clientId}/token`, {
          method: "DELETE",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ access_token: body.accessToken }),
        }).catch(() => null);
      }
      return send(res, 204, undefined, { "Set-Cookie": clear(REFRESH_COOKIE) });
    }

    return send(res, 404, { error: "not-found" });
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const env = process.env;
  const handle = createAuthHandler({
    clientId: env.GITHUB_APP_CLIENT_ID,
    clientSecret: env.GITHUB_APP_CLIENT_SECRET,
    appSlug: env.GITHUB_APP_SLUG,
    origin: env.PUBLIC_ORIGIN ?? "https://tools.teml.org",
  });
  const port = Number(env.PORT ?? 8081);
  createServer((req, res) => handle(req, res).catch(() => send(res, 500, { error: "internal" })))
    .listen(port, "127.0.0.1", () => console.log(`github-auth on 127.0.0.1:${port}`));
}
