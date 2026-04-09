# Contributing to Dokploy for VS Code

Thanks for your interest in contributing! This document explains how to set up the project locally and how to submit changes.

## Development Setup

```bash
git clone https://github.com/devpanda0/dokploy-vscode.git
cd dokploy-vscode
npm install
npm run build
```

To test the extension in a development VS Code instance:

1. Open the project in VS Code
2. Press `F5` (or run "Debug: Start Debugging")
3. A new VS Code window opens with the extension loaded
4. Add a connection and try the features

## Watch Mode

```bash
npm run watch
```

Reload the development window (`Ctrl+R`) after each change to pick up the new build.

## Project Structure

```text
src/
├── extension.ts          # Activation entry point
├── api/
│   ├── client.ts         # REST + WebSocket client
│   ├── connections.ts    # Multi-server connection manager
│   └── types.ts          # API response types
├── tree/
│   ├── projects.ts       # Tree data provider
│   └── items.ts          # Tree item classes
├── logs/
│   └── webview.ts        # Webview log viewer (HTML + message handling)
├── commands/
│   ├── connection.ts     # Connection commands (add, switch, remove)
│   └── service.ts        # Service commands (deploy, logs, etc.)
└── statusBar.ts          # Status bar item
```

## Submitting Changes

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Make your changes
4. Test in a development VS Code instance
5. Update `CHANGELOG.md` under an `[Unreleased]` section
6. Open a pull request

## Code Style

- TypeScript strict mode
- 2-space indent, no semicolons (matches existing code)
- No external HTTP libraries — use native `fetch` and the `ws` package for WebSockets

## Releasing

Maintainers only:

```bash
# Bump version in package.json and CHANGELOG.md
npm run build
npx vsce package
npx vsce publish
```
