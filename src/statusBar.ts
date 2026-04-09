import * as vscode from 'vscode'
import type { ConnectionManager } from './api/connections.js'

export class DokployStatusBar {
  private item: vscode.StatusBarItem

  constructor(private connections: ConnectionManager) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100)
    this.item.command = 'dokploy.switchConnection'
    connections.onDidChange(() => this.update())
    this.update()
    this.item.show()
  }

  update(): void {
    const conn = this.connections.getActive()
    if (!conn) {
      this.item.text = '$(plug) Dokploy: not connected'
      this.item.tooltip = 'Click to add a Dokploy connection'
      return
    }
    this.item.text = `$(rocket) ${conn.name}`
    this.item.tooltip = `Connected to ${conn.url}\nClick to switch connection`
  }

  dispose(): void {
    this.item.dispose()
  }
}
