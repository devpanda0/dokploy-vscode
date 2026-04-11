import * as vscode from 'vscode'
import type { DokployClient } from '../api/client.js'
import type { ConnectionManager } from '../api/connections.js'
import type { Container, Deployment } from '../api/types.js'
import { openContainerLogs, openDeploymentLogs } from '../logs/webview.js'
import { detectCurrentProject, type DetectedService } from '../projectDetect.js'

async function withDetected(
  connections: ConnectionManager,
  fn: (client: DokployClient, detected: DetectedService) => Promise<void>,
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  const detected = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Detecting Dokploy service...' },
    () => detectCurrentProject(client),
  )

  if (!detected) {
    vscode.window.showWarningMessage(
      'No matching Dokploy service found for the current workspace (checked git remote against compose services and applications).',
    )
    return
  }

  try {
    await fn(client, detected)
  } catch (err) {
    vscode.window.showErrorMessage(`Dokploy: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export async function deployCurrentProject(connections: ConnectionManager): Promise<void> {
  await withDetected(connections, async (client, detected) => {
    const action = await vscode.window.showQuickPick(
      [
        { label: '$(rocket) Deploy', value: 'deploy' as const },
        { label: '$(refresh) Redeploy (force rebuild)', value: 'redeploy' as const },
      ],
      { placeHolder: `${detected.name} (${detected.projectName}) — choose action` },
    )
    if (!action) return

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `${action.value === 'redeploy' ? 'Redeploying' : 'Deploying'} ${detected.name}`,
      },
      async (progress) => {
        progress.report({ message: 'Triggering...' })
        await client.post(`/${detected.type}.${action.value}`, { [`${detected.type}Id`]: detected.id })
        progress.report({ message: 'Started' })
        await new Promise((r) => setTimeout(r, 2000))
      },
    )

    vscode.commands.executeCommand('dokploy.refresh')
    vscode.window.showInformationMessage(`${detected.name}: ${action.value} triggered`)
  })
}

export async function revealCurrentProject(connections: ConnectionManager): Promise<void> {
  await withDetected(connections, async (client, detected) => {
    const items: vscode.QuickPickItem[] = [
      { label: '$(rocket) Deploy', detail: 'Trigger a deployment' },
      { label: '$(refresh) Redeploy', detail: 'Force rebuild and redeploy' },
      { label: '$(file-text) View Build Logs', detail: 'Latest deployment logs' },
      { label: '$(history) Browse Deployments', detail: 'Pick a past deployment' },
      { label: '$(output) View Container Logs', detail: 'Pick a container and stream its logs' },
      { label: '$(stop) Stop', detail: 'Stop the service' },
      { label: '$(play) Start', detail: 'Start the service' },
      { label: '$(link-external) Open in Dokploy Panel', detail: 'Open in browser' },
    ]
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: `${detected.name} (${detected.projectName})`,
    })
    if (!picked) return

    if (picked.label.includes('Deploy') && !picked.label.includes('Redeploy')) {
      await client.post(`/${detected.type}.deploy`, { [`${detected.type}Id`]: detected.id })
      vscode.window.showInformationMessage(`${detected.name}: deploy triggered`)
    } else if (picked.label.includes('Redeploy')) {
      await client.post(`/${detected.type}.redeploy`, { [`${detected.type}Id`]: detected.id })
      vscode.window.showInformationMessage(`${detected.name}: redeploy triggered`)
    } else if (picked.label.includes('View Build Logs')) {
      await openLatestBuildLogs(client, detected)
    } else if (picked.label.includes('Browse Deployments')) {
      await pickAndShowDeployment(client, detected)
    } else if (picked.label.includes('View Container Logs')) {
      await pickAndShowContainer(client, detected)
    } else if (picked.label.includes('Stop')) {
      await client.post(`/${detected.type}.stop`, { [`${detected.type}Id`]: detected.id })
      vscode.window.showInformationMessage(`${detected.name}: stopped`)
    } else if (picked.label.includes('Start')) {
      await client.post(`/${detected.type}.start`, { [`${detected.type}Id`]: detected.id })
      vscode.window.showInformationMessage(`${detected.name}: started`)
    } else if (picked.label.includes('Open in Dokploy Panel')) {
      // Need projectId/environmentId — fetch from project list
      // Open a simple link to the project for now
      vscode.env.openExternal(vscode.Uri.parse(`${client.panelUrl}/dashboard/projects`))
    }
    vscode.commands.executeCommand('dokploy.refresh')
  })
}

async function openLatestBuildLogs(client: DokployClient, detected: DetectedService): Promise<void> {
  const endpoint = detected.type === 'compose' ? '/deployment.allByCompose' : '/deployment.all'
  const paramKey = detected.type === 'compose' ? 'composeId' : 'applicationId'
  const deployments = await client.get<Deployment[]>(endpoint, { [paramKey]: detected.id })
  if (!deployments.length) {
    vscode.window.showInformationMessage('No deployments yet')
    return
  }
  const latest = deployments[0]!
  openDeploymentLogs(client, {
    logPath: latest.logPath,
    serviceName: detected.name,
    serverId: detected.serverId,
    serviceType: detected.type,
    serviceId: detected.id,
    deploymentId: latest.deploymentId,
  })
}

async function pickAndShowDeployment(client: DokployClient, detected: DetectedService): Promise<void> {
  const endpoint = detected.type === 'compose' ? '/deployment.allByCompose' : '/deployment.all'
  const paramKey = detected.type === 'compose' ? 'composeId' : 'applicationId'
  const deployments = await client.get<Deployment[]>(endpoint, { [paramKey]: detected.id })
  if (!deployments.length) {
    vscode.window.showInformationMessage('No deployments yet')
    return
  }

  const statusIcon = (s: string) => {
    if (s === 'done') return '$(check)'
    if (s === 'error') return '$(error)'
    if (s === 'running') return '$(sync~spin)'
    return '$(circle-slash)'
  }

  const items = deployments.map((d) => ({
    label: `${statusIcon(d.status)} ${(d.title ?? 'Untitled').split('\n')[0]}`,
    description: d.status,
    detail: new Date(d.createdAt).toLocaleString(),
    deployment: d,
  }))

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: `Select a deployment (${deployments.length} total)`,
  })
  if (!picked) return

  openDeploymentLogs(client, {
    logPath: picked.deployment.logPath,
    serviceName: detected.name,
    serverId: detected.serverId,
    serviceType: detected.type,
    serviceId: detected.id,
    deploymentId: picked.deployment.deploymentId,
  })
}

async function pickAndShowContainer(
  client: DokployClient,
  detected: DetectedService,
): Promise<void> {
  const params: Record<string, string> = { appName: detected.appName }
  if (detected.serverId) params.serverId = detected.serverId
  const containers = await client.get<Container[]>('/docker.getContainersByAppNameMatch', params)
  if (!containers.length) {
    vscode.window.showInformationMessage('No running containers')
    return
  }

  const items = containers.map((c) => ({
    label: `$(${c.state === 'running' ? 'pass-filled' : 'circle-slash'}) ${c.name}`,
    description: c.state,
    detail: c.status,
    container: c,
  }))

  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select a container' })
  if (!picked) return

  openContainerLogs(client, {
    containerId: picked.container.containerId,
    containerName: picked.container.name,
    serverId: detected.serverId,
    serviceType: detected.type,
    serviceId: detected.id,
  })
}
