# Changelog

All notable changes to the Dokploy extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.1] - 2026-05-04

### Fixed

- **"Unexpected end of JSON input"** when deploying a stopped service via the rocket icon. The API client now defensively parses empty response bodies instead of calling `res.json()` on them. Bug reported by `not limited` on Discord.

### Changed

- Bumped `@types/vscode` to 1.118.0, `@vscode/vsce` to 3.9.1, and `@types/node` to 20.19.41. Patched transitive `fast-uri` vulnerability (GHSA-q3j6-qgpj-74h6, GHSA-v39h-62p7-jpjc).

## [0.5.0] - 2026-04-09

### Added

- **Edit Environment Variables** — right-click any compose or application service to open a textarea editor for environment variables. For applications also includes Build Args and Build Secrets fields.
- **Compose Advanced Settings** — right-click a compose service → Advanced Settings. Edit name, description, custom command, compose file path, isolated deployment, isolated volumes, randomize, suffix, auto deploy, trigger type, submodules, and watch paths.
- **Application Advanced Settings** — right-click an application → Advanced Settings. Edit name, description, command, replicas, memory/CPU limits and reservations, auto deploy, trigger type, submodules, and watch paths.

## [0.4.2] - 2026-04-09

### Added

- Domain forms now show a **dropdown of Docker services** for compose domains, fetched from the compose file via `compose.loadServices`. No more typing service names manually.
- Falls back to a text input if the service list can't be loaded.

## [0.4.1] - 2026-04-09

### Added

- **Add Connection** now opens as a webview form with all fields visible at once (name, URL, API key) and inline validation
- **Dokploy: Edit Connection** command — pick a connection and edit its URL or API key in a form

## [0.4.0] - 2026-04-09

### Added

- **Webview forms** for editing — Edit Domain and Add Domain now open a proper form in a tab with all fields visible at once, instead of sequential Quick Picks
- Reusable form framework (`forms/form.ts`) — supports text, number, password, select, checkbox, textarea fields with grouping, validation, and inline errors. Will be used for future env editor, build settings, etc.

## [0.3.0] - 2026-04-09

### Added

- **Grouped tree view** — Containers and Domains are now displayed in collapsible groups under each compose/application service, instead of mixed together
- **Domain management** — right-click a domain to:
  - Open in browser
  - Edit (host, port, path, HTTPS, certificate type)
  - Copy URL
  - Delete (with confirmation)
- **Add Domain** — inline button on the Domains group to create a new domain (asks for hostname, port, service name for compose, certificate type)

## [0.2.1] - 2026-04-09

### Fixed

- "Webview is disposed" error when closing a log viewer tab while a stream was still active. Stream messages are now silently dropped after dispose.

## [0.2.0] - 2026-04-09

### Added

- **Inline Build Logs button** next to Deploy on each compose/application service
- **Domains in tree** — domains for each compose/application service are now shown directly under the service, click to open in browser
- **Database actions** — deploy, start, stop, rebuild for postgres/mysql/mariadb/mongo/redis services via right-click
- **Browse Deployments** — Quick Pick showing all deployments for a service with status icons, pick one to open its build logs
- **Deploy Current Project** command — auto-detects which Dokploy service belongs to the current workspace via git remote, shows deploy/redeploy options
- **Reveal Current Project** command — auto-detects the current project and shows a Quick Pick with all available actions (deploy, logs, stop, start, etc.)

### Fixed

- **Open in Dokploy Panel** generated wrong URLs — now uses the correct `/dashboard/project/{projectId}/environment/{envId}/services/{type}/{id}` format

## [0.1.2] - 2026-04-09

### Fixed

- Build logs failed with "No such file or directory" because deployment records have `serverId: null`. Now uses the serverId from the compose/application service itself, so logs from remote servers stream correctly.

## [0.1.1] - 2026-04-09

### Added

- Per-workspace active connection — VS Code remembers which Dokploy connection is active per project

### Fixed

- Removed broken marketplace badges from README that triggered the marketplace content scanner
- Updated copyright and publisher references

## [0.1.0] - 2026-04-09

### Added

- Initial release
- Sidebar tree view for projects, environments, compose services, applications, databases, and containers
- Multi-server support with secure API key storage in VS Code SecretStorage
- Status bar showing the active connection
- Live container log streaming in a dedicated webview tab with search, error filter, auto-scroll, and color coding
- Live build/deployment log streaming in a dedicated webview tab
- Action buttons inside log viewers (restart, stop, start, redeploy, cancel)
- Tree-view actions: deploy, redeploy, stop, start, restart container, view logs, view build logs, open in panel, copy ID
- Self-dismissing progress notifications for deployments with status polling
- Configurable auto-refresh interval and log tail length
- Welcome view when no connection is configured
