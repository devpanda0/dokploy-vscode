# Changelog

All notable changes to the Dokploy extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
