# Deployment: tools.teml.org

The same pipeline as the Ezley UIs: **Docker image (static site → nginx) → GHCR → Helm → AKS**.
Every push to `main`, or a manual run of **Build and Deploy**, builds
`ghcr.io/mtalcott-perp-comp/teml-tools:sha-<sha>` and runs `helm upgrade --install` into the
**`teml-tools`** namespace. There is one environment; the site is public. Signing in is only for
reaching private GitHub repositories, through the TEML GitHub App (step 6 below).

The image runs the tests, then `npm run site`, which writes:

- `/`: the viewer
- `/teml-board.js`: `<teml-board>` for other pages to embed (CORS open, cached 5 minutes)
- `/auth/github/`: sign-in with the TEML GitHub App, served by `viewer/auth/github-auth.mjs` in the pod's
  second container (`github-auth`, the same image run with `node`), which nginx proxies to

## One-time setup

Done on 2026-10-05 for the `ezley-test-aks` cluster; repeat these for another cluster.

1. **Namespace:** `kubectl create namespace teml-tools`.
2. **`ghcr-pull` image-pull secret:** copied from `ezley-ops-test`, which holds the same GHCR
   credentials (or create one with a token that can read packages):
   ```sh
   kubectl -n teml-tools create secret docker-registry ghcr-pull \
     --docker-server=ghcr.io --docker-username=<gh-user> --docker-password=<gh-PAT-read:packages>
   ```
3. **Deploy credentials:** a `teml-tools-deployer` service account whose Role covers only this
   namespace (Helm release secrets, the chart's Deployment/Service/Ingress, and reading pods, logs
   and events). Its token kubeconfig is the **`KUBECONFIG_B64`** repo secret
   (`base64 -i <kubeconfig> | tr -d '\n' | gh secret set KUBECONFIG_B64`). It can't see other
   namespaces or create namespaces, so the workflow doesn't pass `--create-namespace`. Until the
   secret is set, the workflow pushes the image and skips the deploy.
4. **DNS:** an A record `tools.teml.org` → the cluster ingress IP, `57.151.33.92`. teml.org itself
   stays on GitHub Pages; only the `tools` name points at the cluster.
5. **TLS:** cert-manager's `letsencrypt-prod` ClusterIssuer issues `tools-teml-org-tls` once DNS
   resolves. It is already in the cluster.
6. **The TEML GitHub App**, for signing in to private repositories. Until its secret exists, the
   `github-auth` container answers 404 and the viewer offers pasted tokens only.
   1. Register it under TEML-Org: *Settings → Developer settings → GitHub Apps → New GitHub App*.
      - **Name:** TEML. Its slug (the name in `github.com/apps/<slug>`) must match
        `githubApp.slug` in `values.yaml`.
      - **Homepage URL:** `https://tools.teml.org`
      - **Callback URL:** `https://tools.teml.org/auth/github/callback`
      - **Expire user authorization tokens:** on. **Request user authorization (OAuth) during
        installation:** on, so choosing repositories signs you in too.
      - **Webhook:** off.
      - **Repository permissions:** Contents *Read and write* (Metadata *Read* comes with it). No
        account or organization permissions.
      - **Where can this GitHub App be installed?** Any account.
   2. Generate a client secret, then store it with the client id (not the App ID):
      ```sh
      kubectl -n teml-tools create secret generic teml-tools-github-app \
        --from-literal=client-id=<Client ID> --from-literal=client-secret=<client secret>
      kubectl -n teml-tools rollout restart deployment/teml-tools
      ```
      To rotate the secret, generate a new one, replace the Secret's `client-secret`, restart, then
      delete the old one on GitHub.

## Check it

```sh
kubectl -n teml-tools get pods,ingress,certificate
curl -sI https://tools.teml.org/ | head -1
curl -s https://tools.teml.org/auth/github/config   # {"clientId":…,"appSlug":"teml"} once step 6 is done
```
