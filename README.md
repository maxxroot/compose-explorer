# Compose Explorer

Compose Explorer turns a Docker Compose file into an interactive dependency graph. Find out what a service depends on, which services share a network or named volume, and which ports are declared. Files are read in your browser. The app needs no account or backend. End users only need a browser.

![The example graph with security findings, networks, volumes, and the API service selected](docs/preview.png)

## Try it locally

Use Node.js 24 LTS (Node.js 22.12 or later in the 22.x release line also works).

```sh
npm ci
npm run dev
```

Open [the local app](http://localhost:5173/compose-explorer/) and select **Try an example**. The [example Compose file](examples/compose.yaml) describes a reverse proxy, API, worker, PostgreSQL, and Redis. To inspect your own stack, drop a `.yaml` or `.yml` file into the workspace or use **Choose file**.

- Dependency arrows point from a service to the service it depends on.
- Toggle **Networks** and **Volumes** to add resource nodes and their links. The default network appears when services use it, and `network_mode` is shown separately in service details.
- Select a service to inspect its image, build context, ports, dependencies, dependents, networks, and mounts. The **Warnings** panel lists unresolved references and unsupported directives that affect the view.

## Deploy with Docker Compose

From the repository root, build and start the container.

```sh
docker compose up -d --build --wait
```

Open [Compose Explorer](http://localhost:8080/). The container serves the static build at `/` as an unprivileged user. Imported files are still processed in the browser.

The host binds to `127.0.0.1:8080` by default. Change the bind address or port by setting `COMPOSE_EXPLORER_BIND` or `COMPOSE_EXPLORER_PORT` in your shell or a Compose `.env` file. For a reverse proxy on the same host, use `127.0.0.1:8080` as its upstream and serve the app at the root of your chosen hostname.

Stop the deployment with `docker compose down`.

## Security checks and language

The workspace lists the services with security findings. Graph badges show the number of findings per service, and service details show the matched setting and a suggested action. Checks cover privileged mode, host namespace sharing, Docker sockets, sensitive bind mounts, added capabilities, disabled confinement, host devices, explicit root users, and ports published without an explicit binding address or on a wildcard address.

These checks use the declarations in the imported file. They do not determine runtime reachability, resolve values from the host, or scan images for vulnerabilities. See Docker’s [Compose trust model](https://docs.docker.com/compose/trust-model/) and [networking guide](https://docs.docker.com/compose/how-tos/networking/) for the underlying settings.

The app selects English or French from the browser’s language preferences. Use the globe in the header to change languages. The selection is saved in this browser when local storage is available.

## Checks and production build

```sh
npm test
npm run lint
npm run build
npm run preview
```

GitHub Actions runs the tests, lint, production build, and a Docker deployment smoke test on pull requests. The build outputs static files to `dist/`, with asset URLs configured for the GitHub Pages project path `/compose-explorer/`.

## Scope

V1 reads the configuration declared in one YAML file. It does not merge multiple files, resolve `include` or `extends`, interpolate variables or load `.env`, edit YAML, or execute Docker. Environment values are omitted from service details. External resources declared in the file are shown without verifying that they exist at runtime. Unsupported directives that may change the graph are reported as warnings.

## License

[GNU Affero General Public License v3.0](LICENSE).
