# Deployment: tools.teml.org

The same pipeline as the Ezley UIs: **Docker image (static site → nginx) → GHCR → Helm → AKS**.
Every push to `main`, or a manual run of **Build and Deploy**, builds
`ghcr.io/mtalcott-perp-comp/teml-tools:sha-<sha>` and runs `helm upgrade --install` into the
**`teml-tools`** namespace. There is one environment; the site is public and has no sign-in.

The image runs the tests, then `npm run site`, which writes:

- `/`: the viewer
- `/teml-board.js`: `<teml-board>` for other pages to embed (CORS open, cached 5 minutes)

## One-time setup

1. **`KUBECONFIG_B64` repo secret:** `base64 -i <kubeconfig>` for a context that can create and
   write the `teml-tools` namespace. Until it is set, the workflow pushes the image and skips the deploy.
2. **`ghcr-pull` image-pull secret** in the namespace:
   ```sh
   kubectl create namespace teml-tools
   kubectl -n teml-tools create secret docker-registry ghcr-pull \
     --docker-server=ghcr.io --docker-username=<gh-user> --docker-password=<gh-PAT-read:packages>
   ```
3. **DNS:** an A record `tools.teml.org` → the cluster ingress IP, `57.151.33.92`. teml.org itself
   stays on GitHub Pages; only the `tools` name points at the cluster.
4. **TLS:** cert-manager's `letsencrypt-prod` ClusterIssuer issues `tools-teml-org-tls` once DNS
   resolves. It is already in the cluster.

## Check it

```sh
kubectl -n teml-tools get pods,ingress,certificate
curl -sI https://tools.teml.org/ | head -1
```
