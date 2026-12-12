# Compose Explorer

Compose Explorer turns a Docker Compose file into an interactive dependency graph. Find out what a service depends on, which services share a network or named volume, and which ports are declared. Files are read in your browser. The app needs no account, backend, or Docker installation.

![The example graph with networks and volumes visible and the API service selected](docs/preview.png)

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

## Checks and production build

```sh
npm test
npm run lint
npm run build
npm run preview
```

GitHub Actions runs the tests, lint, and production build on pull requests. The build outputs static files to `dist/`, with asset URLs configured for the GitHub Pages project path `/compose-explorer/`.

## Scope

V1 reads the configuration declared in one YAML file. It does not merge multiple files, resolve `include` or `extends`, interpolate variables or load `.env`, edit YAML, or execute Docker. Environment values are omitted from service details. External resources declared in the file are shown without verifying that they exist at runtime. Unsupported directives that may change the graph are reported as warnings.

## License

[GNU Affero General Public License v3.0](LICENSE).
