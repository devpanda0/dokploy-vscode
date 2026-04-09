import * as vscode from 'vscode'
import { ConnectionManager } from './api/connections.js'
import { addConnection, removeConnection, switchConnection } from './commands/connection.js'
import {
  copyId,
  deployService,
  openInPanel,
  redeployService,
  restartContainer,
  startService,
  stopService,
  viewBuildLogs,
  viewLogs,
} from './commands/service.js'
import { DokployStatusBar } from './statusBar.js'
import { ProjectsTreeProvider } from './tree/projects.js'

export function activate(context: vscode.ExtensionContext): void {
  const connections = new ConnectionManager(context)
  const tree = new ProjectsTreeProvider(connections)
  const statusBar = new DokployStatusBar(connections)

  vscode.window.registerTreeDataProvider('dokploy.projects', tree)

  context.subscriptions.push(
    statusBar,
    vscode.commands.registerCommand('dokploy.addConnection', () => addConnection(connections)),
    vscode.commands.registerCommand('dokploy.switchConnection', () => switchConnection(connections)),
    vscode.commands.registerCommand('dokploy.removeConnection', () => removeConnection(connections)),
    vscode.commands.registerCommand('dokploy.refresh', () => tree.refresh()),
    vscode.commands.registerCommand('dokploy.deployService', (node) => deployService(connections, node)),
    vscode.commands.registerCommand('dokploy.redeployService', (node) => redeployService(connections, node)),
    vscode.commands.registerCommand('dokploy.stopService', (node) => stopService(connections, node)),
    vscode.commands.registerCommand('dokploy.startService', (node) => startService(connections, node)),
    vscode.commands.registerCommand('dokploy.viewLogs', (node) => viewLogs(context, connections, node)),
    vscode.commands.registerCommand('dokploy.viewBuildLogs', (node) => viewBuildLogs(connections, node)),
    vscode.commands.registerCommand('dokploy.restartContainer', (node) => restartContainer(connections, node)),
    vscode.commands.registerCommand('dokploy.openInPanel', (node) => openInPanel(connections, node)),
    vscode.commands.registerCommand('dokploy.copyId', (node) => copyId(node)),
  )

  // Auto-refresh
  const interval = vscode.workspace.getConfiguration('dokploy').get<number>('refreshInterval') ?? 60
  if (interval > 0) {
    const timer = setInterval(() => tree.refresh(), interval * 1000)
    context.subscriptions.push({ dispose: () => clearInterval(timer) })
  }
}

export function deactivate(): void {}
