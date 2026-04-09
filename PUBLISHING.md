# Publishing to the VS Code Marketplace

Step-by-step guide to get this extension live on the marketplace.

## Prerequisites

- A Microsoft account
- An Azure DevOps organization (free)
- The publisher name registered (this manifest uses `florianrichter`)

## One-Time Setup

### 1. Create an Azure DevOps Personal Access Token (PAT)

1. Go to <https://dev.azure.com/> and sign in
2. Click your profile icon (top right) → **Personal access tokens**
3. Click **New Token**
4. Name: `vsce`
5. Organization: **All accessible organizations**
6. Expiration: 1 year (or custom)
7. Scopes: click **Custom defined** → expand **Marketplace** → check **Manage**
8. Click **Create**
9. **Copy the token immediately** — you won't see it again

### 2. Create the Publisher

1. Go to <https://marketplace.visualstudio.com/manage>
2. Sign in with the same Microsoft account
3. Click **Create publisher**
4. Publisher ID: `florianrichter` (must match `package.json` `publisher` field)
5. Display name: `Florian Richter` (or anything)
6. Fill in remaining details

### 3. Login to vsce Locally

```bash
npx vsce login florianrichter
```

Paste your PAT when prompted. Credentials are cached in `~/.vsce`.

## Publishing

### Build & Test First

```bash
cd d:/Projekte/DokployVSCodeExtension
npm install
npm run build
npx vsce package
```

This produces `dokploy-X.Y.Z.vsix`. Install it locally to verify everything works:

```bash
code --install-extension dokploy-0.1.0.vsix --force
```

Test all features in a fresh VS Code window:

- Add Connection
- Tree shows projects/services/containers
- Deploy / Redeploy / Stop / Start work
- View Logs opens a webview tab with action buttons
- View Build Logs works
- Status bar shows the active connection
- Switch Connection works
- Remove Connection works

### Publish

```bash
npx vsce publish
```

Or with a version bump:

```bash
npx vsce publish patch    # 0.1.0 → 0.1.1
npx vsce publish minor    # 0.1.0 → 0.2.0
npx vsce publish major    # 0.1.0 → 1.0.0
```

`vsce publish` will:

1. Update `package.json` version
2. Build (`npm run vscode:prepublish`)
3. Package the VSIX
4. Upload to the marketplace

The extension appears on the marketplace within a few minutes at:
<https://marketplace.visualstudio.com/items?itemName=florianrichter.dokploy>

## Updating

For each new release:

1. Update `CHANGELOG.md` with the new version and changes
2. Run `npx vsce publish patch` (or `minor` / `major`)
3. Done — the marketplace updates automatically

## Open VSX (Optional)

To also publish on the [Open VSX](https://open-vsx.org) registry (used by VSCodium and other forks):

```bash
npm install -g ovsx
ovsx create-namespace florianrichter -p <token>
ovsx publish dokploy-0.1.0.vsix -p <token>
```

Get an Open VSX token at <https://open-vsx.org/user-settings/tokens>.

## Checklist Before First Publish

- [ ] `package.json` `publisher` matches your registered publisher ID
- [ ] `package.json` `repository.url` points to a real GitHub repo
- [ ] `README.md` is finalized (this is what users see on the marketplace page)
- [ ] `CHANGELOG.md` is up to date
- [ ] `LICENSE` file exists
- [ ] `resources/icon.png` is a real 128x128 image (not a placeholder)
- [ ] Built VSIX installs and runs without errors
- [ ] All commands work as documented
- [ ] No secrets/credentials accidentally committed

## Common Issues

**"Make sure to edit the README.md file before you package or publish your extension."**
The vsce tool warns if your README still contains template placeholder text. Verify your README is real content.

**"ERROR The publisher 'X' does not exist."**
Create the publisher at <https://marketplace.visualstudio.com/manage> first.

**"Invalid Resource: badRequest"**
Often means your icon is not a valid PNG or the file path in `package.json` is wrong.

**"Personal Access Token verification failed."**
The PAT must have **Marketplace: Manage** scope and **All accessible organizations** access.
