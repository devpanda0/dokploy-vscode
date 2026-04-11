import * as vscode from 'vscode'
import { DokployClient } from './client.js'

export interface Connection {
  name: string
  url: string
}

const SECRET_PREFIX = 'dokploy.apiKey.'

export class ConnectionManager {
  private _onDidChange = new vscode.EventEmitter<void>()
  readonly onDidChange = this._onDidChange.event

  constructor(private context: vscode.ExtensionContext) {
    // React to settings changes from any source (including manual edits)
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('dokploy.connections') || e.affectsConfiguration('dokploy.activeConnection')) {
        this._onDidChange.fire()
      }
    })
  }

  getConnections(): Connection[] {
    return vscode.workspace.getConfiguration('dokploy').get<Connection[]>('connections') ?? []
  }

  /**
   * Returns the active connection name, preferring workspace setting over global.
   * VS Code's getConfiguration() automatically resolves the most-specific scope.
   */
  getActiveName(): string {
    return vscode.workspace.getConfiguration('dokploy').get<string>('activeConnection') ?? ''
  }

  getActive(): Connection | null {
    const name = this.getActiveName()
    if (!name) {
      const all = this.getConnections()
      return all[0] ?? null
    }
    return this.getConnections().find((c) => c.name === name) ?? null
  }

  /**
   * Sets the active connection. Saves to workspace settings if a workspace
   * is open (so each project remembers its own connection), otherwise global.
   */
  async setActive(name: string): Promise<void> {
    const target = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global
    try {
      await vscode.workspace.getConfiguration('dokploy').update('activeConnection', name, target)
    } catch {
      // Workspace may not allow settings (e.g. untrusted workspace) — fall back to global
      await vscode.workspace.getConfiguration('dokploy').update('activeConnection', name, vscode.ConfigurationTarget.Global)
    }
    this._onDidChange.fire()
  }

  async addConnection(name: string, url: string, apiKey: string): Promise<void> {
    const all = this.getConnections()
    if (all.some((c) => c.name === name)) {
      throw new Error(`Connection "${name}" already exists`)
    }
    all.push({ name, url })
    // Connections list is always global so it's available in every workspace
    await vscode.workspace.getConfiguration('dokploy').update('connections', all, vscode.ConfigurationTarget.Global)
    await this.context.secrets.store(`${SECRET_PREFIX}${name}`, apiKey)
    // Active connection is workspace-scoped (set even on first connection so workspace remembers)
    if (!this.getActiveName()) {
      await this.setActive(name)
    }
    this._onDidChange.fire()
  }

  async removeConnection(name: string): Promise<void> {
    const all = this.getConnections().filter((c) => c.name !== name)
    await vscode.workspace.getConfiguration('dokploy').update('connections', all, vscode.ConfigurationTarget.Global)
    await this.context.secrets.delete(`${SECRET_PREFIX}${name}`)
    if (this.getActiveName() === name) {
      await this.setActive(all[0]?.name ?? '')
    }
    this._onDidChange.fire()
  }

  async getApiKey(name: string): Promise<string | undefined> {
    return this.context.secrets.get(`${SECRET_PREFIX}${name}`)
  }

  async getActiveClient(): Promise<DokployClient | null> {
    const conn = this.getActive()
    if (!conn) return null
    const apiKey = await this.getApiKey(conn.name)
    if (!apiKey) return null
    return new DokployClient({ url: conn.url, apiKey })
  }
}
