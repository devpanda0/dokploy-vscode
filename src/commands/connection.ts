import * as vscode from 'vscode'
import { DokployClient } from '../api/client.js'
import type { ConnectionManager } from '../api/connections.js'
import { openForm } from '../forms/form.js'

export async function addConnection(connections: ConnectionManager): Promise<void> {
  openForm({
    title: 'Add Dokploy Connection',
    icon: 'plug',
    submitLabel: 'Add Connection',
    fields: [
      {
        id: 'name',
        label: 'Connection Name',
        type: 'text',
        required: true,
        placeholder: 'production',
        description: 'A friendly label to identify this connection (e.g. production, staging)',
      },
      {
        id: 'url',
        label: 'Dokploy Panel URL',
        type: 'text',
        required: true,
        placeholder: 'https://panel.example.com',
        description: 'Your Dokploy panel URL — the /api/trpc suffix is added automatically',
      },
      {
        id: 'apiKey',
        label: 'API Key',
        type: 'password',
        required: true,
        description: 'Generate one in Dokploy → Settings → API. Stored securely in VS Code SecretStorage.',
      },
    ],
    onSubmit: async (values) => {
      const name = String(values.name).trim()
      const url = String(values.url).trim()
      const apiKey = String(values.apiKey).trim()

      if (!/^https?:\/\//.test(url)) {
        return 'URL must start with http:// or https://'
      }

      // Validate connection
      const client = new DokployClient({ url, apiKey })
      const result = await client.validate()
      if (!result.ok) {
        return `Validation failed: ${result.error}`
      }

      try {
        await connections.addConnection(name, url, apiKey)
        vscode.window.showInformationMessage(
          `Connected to Dokploy${result.version ? ' v' + result.version : ''} as "${name}"`,
        )
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}

export async function editConnection(connections: ConnectionManager): Promise<void> {
  const all = connections.getConnections()
  if (!all.length) {
    vscode.window.showInformationMessage('No connections to edit')
    return
  }

  const picked = await vscode.window.showQuickPick(
    all.map((c) => ({ label: c.name, description: c.url, name: c.name, url: c.url })),
    { placeHolder: 'Select connection to edit' },
  )
  if (!picked) return

  const existingKey = (await connections.getApiKey(picked.name)) ?? ''

  openForm({
    title: `Edit Connection — ${picked.name}`,
    icon: 'plug',
    submitLabel: 'Save Changes',
    fields: [
      {
        id: 'url',
        label: 'Dokploy Panel URL',
        type: 'text',
        value: picked.url,
        required: true,
        placeholder: 'https://panel.example.com',
      },
      {
        id: 'apiKey',
        label: 'API Key',
        type: 'password',
        value: existingKey,
        required: true,
        description: 'Leave unchanged or paste a new key. Stored securely in VS Code SecretStorage.',
      },
    ],
    onSubmit: async (values) => {
      const url = String(values.url).trim()
      const apiKey = String(values.apiKey).trim()

      if (!/^https?:\/\//.test(url)) {
        return 'URL must start with http:// or https://'
      }

      // Validate
      const client = new DokployClient({ url, apiKey })
      const result = await client.validate()
      if (!result.ok) {
        return `Validation failed: ${result.error}`
      }

      try {
        // Remove and re-add to update
        await connections.removeConnection(picked.name)
        await connections.addConnection(picked.name, url, apiKey)
        vscode.window.showInformationMessage(`Connection "${picked.name}" updated`)
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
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
