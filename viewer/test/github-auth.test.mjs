// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for the GitHub App sign-in service (auth/github-auth.mjs), with GitHub's side faked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAuthHandler } from "../auth/github-auth.mjs";

const ORIGIN = "https://tools.teml.org";
const APP = { clientId: "Iv1.abc", clientSecret: "shh", appSlug: "teml", origin: ORIGIN };

/** A fake github.com: hands out numbered tokens for a good code or refresh token, and records calls. */
function fakeGitHub() {
  const calls = [];
  let n = 0;
  const fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : {};
    calls.push({ url, method: opts.method, body, auth: opts.headers.Authorization });
    if (url.endsWith("/login/oauth/access_token")) {
      const good = body.code === "good" || body.refresh_token?.startsWith("r-");
      if (!good) return Response.json({ error: "bad_verification_code" });
      n += 1;
      return Response.json({ access_token: `a-${n}`, expires_in: 28800, refresh_token: `r-${n}`, refresh_token_expires_in: 15811200 });
    }
    return new Response(null, { status: 204 });
  };
  return { fetch, calls };
}

async function serve(options) {
  const handle = createAuthHandler(options);
  const server = createServer((req, res) => handle(req, res));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });
  return { call, close: () => server.close() };
}

const setCookies = res => res.headers.getSetCookie();
const cookieValue = (res, name) => setCookies(res).find(c => c.startsWith(`${name}=`))?.split(";")[0].split("=")[1];

test("answers 404 until the app is set up, so the viewer keeps to pasted tokens, but is healthy", async t => {
  const { call, close } = await serve({ ...APP, clientSecret: undefined });
  t.after(close);
  assert.equal((await call("/auth/github/config")).status, 404);
  assert.equal((await call("/auth/github/health")).status, 200);
});

test("gives the viewer the app's public client id and slug, never the secret", async t => {
  const { call, close } = await serve({ ...APP, fetch: fakeGitHub().fetch });
  t.after(close);
  const res = await call("/auth/github/config");
  assert.deepEqual(await res.json(), { clientId: "Iv1.abc", appSlug: "teml" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("swaps the code for tokens when the state matches, keeping the refresh token from page scripts", async t => {
  const gh = fakeGitHub();
  const { call, close } = await serve({ ...APP, fetch: gh.fetch });
  t.after(close);
  const res = await call("/auth/github/callback?code=good&state=s1", { headers: { cookie: "teml_gh_state=s1" } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/?github=signed-in");
  const refresh = setCookies(res).find(c => c.startsWith("teml_gh_refresh="));
  assert.match(refresh, /^teml_gh_refresh=r-1; Path=\/auth\/github; Max-Age=15811200; HttpOnly; Secure; SameSite=Strict$/);
  assert.ok(setCookies(res).some(c => c.startsWith("teml_gh_state=;")), "the state is cleared");
  assert.deepEqual(gh.calls[0].body, { client_id: "Iv1.abc", client_secret: "shh", code: "good" });
});

test("refuses a callback whose state isn't the one this browser set, and says when GitHub refused", async t => {
  const gh = fakeGitHub();
  const { call, close } = await serve({ ...APP, fetch: gh.fetch });
  t.after(close);
  const forged = await call("/auth/github/callback?code=good&state=s1", { headers: { cookie: "teml_gh_state=other" } });
  assert.equal(forged.headers.get("location"), "/?github=failed");
  assert.equal(gh.calls.length, 0, "the code is never swapped");
  const noState = await call("/auth/github/callback?code=good&installation_id=7&setup_action=install");
  assert.equal(noState.headers.get("location"), "/?github=failed");
  const refused = await call("/auth/github/callback?code=bad&state=s1", { headers: { cookie: "teml_gh_state=s1" } });
  assert.equal(refused.headers.get("location"), "/?github=failed");
  assert.equal(cookieValue(refused, "teml_gh_refresh"), undefined);
  const cancelled = await call("/auth/github/callback?error=access_denied&state=s1");
  assert.equal(cancelled.headers.get("location"), "/?github=cancelled");
});

test("refreshes from the cookie, turning the refresh token over, for the viewer's own page only", async t => {
  const { call, close } = await serve({ ...APP, fetch: fakeGitHub().fetch });
  t.after(close);
  const post = (headers) => call("/auth/github/refresh", { method: "POST", headers });
  assert.equal((await post({ origin: "https://evil.example", cookie: "teml_gh_refresh=r-0" })).status, 403);
  assert.equal((await post({ origin: ORIGIN })).status, 401);

  const res = await post({ origin: ORIGIN, cookie: "teml_gh_refresh=r-0" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accessToken: "a-1", expiresIn: 28800 });
  assert.equal(cookieValue(res, "teml_gh_refresh"), "r-1");

  const stale = await post({ origin: ORIGIN, cookie: "teml_gh_refresh=used" });
  assert.equal(stale.status, 401);
  assert.equal(cookieValue(stale, "teml_gh_refresh"), "", "a refused refresh token is forgotten");
});

test("signs out: forgets the refresh token and revokes the access token with the app's credentials", async t => {
  const gh = fakeGitHub();
  const { call, close } = await serve({ ...APP, fetch: gh.fetch });
  t.after(close);
  const res = await call("/auth/github/signout", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", cookie: "teml_gh_refresh=r-0" },
    body: JSON.stringify({ accessToken: "a-9" }),
  });
  assert.equal(res.status, 204);
  assert.equal(cookieValue(res, "teml_gh_refresh"), "");
  assert.deepEqual(gh.calls[0], {
    url: "https://api.github.com/applications/Iv1.abc/token",
    method: "DELETE",
    body: { access_token: "a-9" },
    auth: `Basic ${Buffer.from("Iv1.abc:shh").toString("base64")}`,
  });
});
