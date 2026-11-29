# tools.teml.org: build the static site with Node, then serve it from nginx.
# The spec/ submodule must be checked out in the build context (CI checks out submodules).
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN test -f spec/schema/teml-alpha-003.schema.json || (echo "spec/ submodule is missing: git submodule update --init" && exit 1)
# The commit, printed by `teml version`. deploy.yml passes it in.
ARG GITHUB_SHA
RUN npm test && npm run site

FROM nginx:alpine
# Node runs the GitHub sign-in service (auth/github-auth.mjs) in the pod's second container,
# which uses this same image with its own command.
RUN apk add --no-cache nodejs
COPY --from=build /app/out/site /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY viewer/auth/github-auth.mjs /srv/auth/github-auth.mjs
EXPOSE 8080
