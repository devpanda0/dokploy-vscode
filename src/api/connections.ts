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

  constructor(private context: vscode.ExtensionContext) {}

  getConnections(): Connection[] {
    return vscode.workspace.getConfiguration('dokploy').get<Connection[]>('connections') ?? []
  }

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

  async setActive(name: string): Promise<void> {
    await vscode.workspace.getConfiguration('dokploy').update('activeConnection', name, vscode.ConfigurationTarget.Global)
    this._onDidChange.fire()
  }

  async addConnection(name: string, url: string, apiKey: string): Promise<void> {
    const all = this.getConnections()
    if (all.some((c) => c.name === name)) {
      throw new Error(`Connection "${name}" already exists`)
    }
    all.push({ name, url })
    await vscode.workspace.getConfiguration('dokploy').update('connections', all, vscode.ConfigurationTarget.Global)
    await this.context.secrets.store(`${SECRET_PREFIX}${name}`, apiKey)
    if (all.length === 1) {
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
