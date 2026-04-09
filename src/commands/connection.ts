import * as vscode from 'vscode'
import { DokployClient } from '../api/client.js'
import type { ConnectionManager } from '../api/connections.js'

export async function addConnection(connections: ConnectionManager): Promise<void> {
  const name = await vscode.window.showInputBox({
    prompt: 'Connection name (e.g. "production", "staging")',
    placeHolder: 'production',
    validateInput: (v) => (v ? null : 'Name is required'),
  })
  if (!name) return

  const url = await vscode.window.showInputBox({
    prompt: 'Dokploy panel URL',
    placeHolder: 'https://panel.example.com',
    validateInput: (v) => (v && /^https?:\/\//.test(v) ? null : 'Must be a valid URL'),
  })
  if (!url) return

  const apiKey = await vscode.window.showInputBox({
    prompt: 'API Key (from Dokploy Settings → API)',
    password: true,
    validateInput: (v) => (v ? null : 'API key is required'),
  })
  if (!apiKey) return

  // Validate
  const client = new DokployClient({ url, apiKey })
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Validating connection...' },
    async () => {
      const result = await client.validate()
      if (!result.ok) {
        const choice = await vscode.window.showWarningMessage(
          `Validation failed: ${result.error}. Save anyway?`,
          'Save',
          'Cancel',
        )
        if (choice !== 'Save') return
      } else {
        vscode.window.showInformationMessage(`Connected to Dokploy ${result.version ?? ''}`)
      }
      await connections.addConnection(name, url, apiKey)
    },
  )
}

export async function switchConnection(connections: ConnectionManager): Promise<void> {
  const all = connections.getConnections()
  if (!all.length) {
    const choice = await vscode.window.showInformationMessage(
      'No connections configured. Add one?',
      'Add Connection',
    )
    if (choice === 'Add Connection') {
      await vscode.commands.executeCommand('dokploy.addConnection')
    }
    return
  }

  const active = connections.getActiveName()
  const items = all.map((c) => ({
    label: c.name,
    description: c.url,
    detail: c.name === active ? '$(check) Currently active' : undefined,
    name: c.name,
  }))

  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select Dokploy connection' })
  if (!picked) return
  await connections.setActive(picked.name)
}

export async function removeConnection(connections: ConnectionManager): Promise<void> {
  const all = connections.getConnections()
  if (!all.length) {
    vscode.window.showInformationMessage('No connections to remove')
    return
  }
  const picked = await vscode.window.showQuickPick(
    all.map((c) => ({ label: c.name, description: c.url, name: c.name })),
    { placeHolder: 'Select connection to remove' },
  )
  if (!picked) return
  const confirm = await vscode.window.showWarningMessage(
    `Remove connection "${picked.name}"?`,
    { modal: true },
    'Remove',
  )
  if (confirm !== 'Remove') return
  await connections.removeConnection(picked.name)
}
