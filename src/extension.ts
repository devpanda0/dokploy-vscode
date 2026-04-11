import * as vscode from 'vscode'
import { ConnectionManager } from './api/connections.js'
import { addConnection, editConnection, removeConnection, switchConnection } from './commands/connection.js'
import { deployCurrentProject, revealCurrentProject } from './commands/currentProject.js'
import { editApplicationSettings, editComposeSettings, editEnvironment } from './commands/edit.js'
import {
  addDomain,
  browseDeployments,
  copyDomainUrl,
  copyId,
  databaseDeploy,
  databaseRebuild,
  databaseStart,
  databaseStop,
  deleteDomain,
  deployService,
  editDomain,
  openDomain,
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
    vscode.commands.registerCommand('dokploy.editConnection', () => editConnection(connections)),
    vscode.commands.registerCommand('dokploy.switchConnection', () => switchConnection(connections)),
    vscode.commands.registerCommand('dokploy.removeConnection', () => removeConnection(connections)),
    vscode.commands.registerCommand('dokploy.refresh', () => tree.refresh()),
    vscode.commands.registerCommand('dokploy.deployService', (node) => deployService(connections, node)),
    vscode.commands.registerCommand('dokploy.redeployService', (node) => redeployService(connections, node)),
    vscode.commands.registerCommand('dokploy.stopService', (node) => stopService(connections, node)),
    vscode.commands.registerCommand('dokploy.startService', (node) => startService(connections, node)),
    vscode.commands.registerCommand('dokploy.viewLogs', (node) => viewLogs(connections, node)),
    vscode.commands.registerCommand('dokploy.viewBuildLogs', (node) => viewBuildLogs(connections, node)),
    vscode.commands.registerCommand('dokploy.browseDeployments', (node) => browseDeployments(connections, node)),
    vscode.commands.registerCommand('dokploy.restartContainer', (node) => restartContainer(connections, node)),
    vscode.commands.registerCommand('dokploy.openInPanel', (node) => openInPanel(connections, node)),
    vscode.commands.registerCommand('dokploy.openDomain', (node) => openDomain(node)),
    vscode.commands.registerCommand('dokploy.editDomain', (node) => editDomain(connections, node)),
    vscode.commands.registerCommand('dokploy.deleteDomain', (node) => deleteDomain(connections, node)),
    vscode.commands.registerCommand('dokploy.copyDomainUrl', (node) => copyDomainUrl(node)),
    vscode.commands.registerCommand('dokploy.addDomain', (node) => addDomain(connections, node)),
    vscode.commands.registerCommand('dokploy.copyId', (node) => copyId(node)),
    vscode.commands.registerCommand('dokploy.databaseDeploy', (node) => databaseDeploy(connections, node)),
    vscode.commands.registerCommand('dokploy.databaseStart', (node) => databaseStart(connections, node)),
    vscode.commands.registerCommand('dokploy.databaseStop', (node) => databaseStop(connections, node)),
    vscode.commands.registerCommand('dokploy.databaseRebuild', (node) => databaseRebuild(connections, node)),
    vscode.commands.registerCommand('dokploy.deployCurrentProject', () => deployCurrentProject(connections)),
    vscode.commands.registerCommand('dokploy.revealCurrentProject', () => revealCurrentProject(connections)),
    vscode.commands.registerCommand('dokploy.editEnvironment', (node) => editEnvironment(connections, node)),
    vscode.commands.registerCommand('dokploy.editComposeSettings', (node) => editComposeSettings(connections, node)),
    vscode.commands.registerCommand('dokploy.editApplicationSettings', (node) => editApplicationSettings(connections, node)),
  )

  // Auto-refresh
  const interval = vscode.workspace.getConfiguration('dokploy').get<number>('refreshInterval') ?? 60
  if (interval > 0) {
    const timer = setInterval(() => tree.refresh(), interval * 1000)
    context.subscriptions.push({ dispose: () => clearInterval(timer) })
  }
}

export function deactivate(): void {}
