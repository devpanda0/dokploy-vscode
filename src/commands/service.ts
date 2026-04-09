import * as vscode from 'vscode'
import type { DokployClient } from '../api/client.js'
import type { ConnectionManager } from '../api/connections.js'
import type { Deployment } from '../api/types.js'
import { openContainerLogs, openDeploymentLogs } from '../logs/webview.js'
import type { ApplicationNode, ComposeNode, ContainerNode } from '../tree/items.js'

type ServiceNode = ComposeNode | ApplicationNode

function isCompose(node: ServiceNode): node is ComposeNode {
  return 'compose' in node
}

async function withClient<T>(connections: ConnectionManager, fn: (c: DokployClient) => Promise<T>): Promise<T | undefined> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }
  try {
    return await fn(client)
  } catch (err) {
    vscode.window.showErrorMessage(`Dokploy: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * Polls a service's latest deployment until it reaches done/error/cancelled.
 * Used by the progress notification to know when to dismiss itself.
 */
async function pollUntilFinished(
  client: DokployClient,
  serviceType: 'compose' | 'application',
  serviceId: string,
  baselineDeploymentId: string | null,
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  token: vscode.CancellationToken,
): Promise<{ status: string; title: string } | null> {
  const endpoint = serviceType === 'compose' ? '/deployment.allByCompose' : '/deployment.all'
  const paramKey = serviceType === 'compose' ? 'composeId' : 'applicationId'
  const startTime = Date.now()
  const MAX_WAIT = 10 * 60_000

  // Wait for the new deployment to appear (different from baseline)
  while (Date.now() - startTime < MAX_WAIT) {
    if (token.isCancellationRequested) return null
    try {
      const deployments = await client.get<Deployment[]>(endpoint, { [paramKey]: serviceId })
      const latest = deployments[0]
      if (!latest) {
        await sleep(2000)
        continue
      }
      // If the latest deployment is different from baseline OR baseline was null, we found a new deploy
      if (!baselineDeploymentId || latest.deploymentId !== baselineDeploymentId) {
        // Wait until it finishes
        if (latest.status === 'running') {
          progress.report({ message: latest.title?.split('\n')[0] ?? 'Building...' })
          await sleep(3000)
          continue
        }
        return { status: latest.status, title: latest.title }
      }
      // Still showing baseline — wait for new deployment
      progress.report({ message: 'Waiting for deployment to start...' })
      await sleep(2000)
    } catch {
      await sleep(2000)
    }
  }
  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function runDeploy(
  client: DokployClient,
  serviceType: 'compose' | 'application',
  serviceId: string,
  serviceName: string,
  action: 'deploy' | 'redeploy',
): Promise<void> {
  // Get baseline so we know when a new deployment appears
  const endpoint = serviceType === 'compose' ? '/deployment.allByCompose' : '/deployment.all'
  const paramKey = serviceType === 'compose' ? 'composeId' : 'applicationId'
  let baselineId: string | null = null
  try {
    const existing = await client.get<Deployment[]>(endpoint, { [paramKey]: serviceId })
    baselineId = existing[0]?.deploymentId ?? null
  } catch {}

  // Trigger the deploy
  await client.post(`/${serviceType}.${action}`, { [`${serviceType}Id`]: serviceId })

  // Show progress and poll until done
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `${action === 'redeploy' ? 'Redeploying' : 'Deploying'} ${serviceName}`,
      cancellable: false,
    },
    async (progress, token) => {
      progress.report({ message: 'Starting...' })
      const result = await pollUntilFinished(client, serviceType, serviceId, baselineId, progress, token)
      if (!result) {
        vscode.window.showWarningMessage(`${serviceName}: deployment timed out`)
      } else if (result.status === 'done') {
        vscode.window.showInformationMessage(`${serviceName}: deploy successful`)
      } else if (result.status === 'error') {
        vscode.window.showErrorMessage(`${serviceName}: deploy FAILED`)
      } else {
        vscode.window.showWarningMessage(`${serviceName}: ${result.status}`)
      }
      vscode.commands.executeCommand('dokploy.refresh')
    },
  )
}

export async function deployService(connections: ConnectionManager, node: ServiceNode): Promise<void> {
  await withClient(connections, async (client) => {
    const serviceType = isCompose(node) ? 'compose' : 'application'
    const serviceId = isCompose(node) ? node.compose.composeId : node.application.applicationId
    const name = isCompose(node) ? node.compose.name : node.application.name
    await runDeploy(client, serviceType, serviceId, name, 'deploy')
  })
}

export async function redeployService(connections: ConnectionManager, node: ServiceNode): Promise<void> {
  await withClient(connections, async (client) => {
    const serviceType = isCompose(node) ? 'compose' : 'application'
    const serviceId = isCompose(node) ? node.compose.composeId : node.application.applicationId
    const name = isCompose(node) ? node.compose.name : node.application.name
    await runDeploy(client, serviceType, serviceId, name, 'redeploy')
  })
}

export async function stopService(connections: ConnectionManager, node: ServiceNode): Promise<void> {
  const name = isCompose(node) ? node.compose.name : node.application.name
  const confirm = await vscode.window.showWarningMessage(`Stop ${name}?`, { modal: true }, 'Stop')
  if (confirm !== 'Stop') return
  await withClient(connections, async (client) => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Stopping ${name}` },
      async () => {
        if (isCompose(node)) {
          await client.post('/compose.stop', { composeId: node.compose.composeId })
        } else {
          await client.post('/application.stop', { applicationId: node.application.applicationId })
        }
        vscode.commands.executeCommand('dokploy.refresh')
      },
    )
  })
}

export async function startService(connections: ConnectionManager, node: ServiceNode): Promise<void> {
  const name = isCompose(node) ? node.compose.name : node.application.name
  await withClient(connections, async (client) => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Starting ${name}` },
      async () => {
        if (isCompose(node)) {
          await client.post('/compose.start', { composeId: node.compose.composeId })
        } else {
          await client.post('/application.start', { applicationId: node.application.applicationId })
        }
        await sleep(2000)
        vscode.commands.executeCommand('dokploy.refresh')
      },
    )
  })
}

export async function viewLogs(
  context: vscode.ExtensionContext,
  connections: ConnectionManager,
  node: ContainerNode,
): Promise<void> {
  await withClient(connections, async (client) => {
    openContainerLogs(context, client, {
      containerId: node.container.containerId,
      containerName: node.container.name,
      serverId: node.serverId,
      serviceType: node.parentService?.type,
      serviceId: node.parentService?.id,
    })
  })
}

export async function viewBuildLogs(connections: ConnectionManager, node: ServiceNode): Promise<void> {
  await withClient(connections, async (client) => {
    const endpoint = isCompose(node) ? '/deployment.allByCompose' : '/deployment.all'
    const param = isCompose(node)
      ? { composeId: node.compose.composeId }
      : { applicationId: node.application.applicationId }
    const deployments = await client.get<Deployment[]>(endpoint, param)
    if (!deployments.length) {
      vscode.window.showInformationMessage('No deployments yet')
      return
    }
    const latest = deployments[0]!
    const name = isCompose(node) ? node.compose.name : node.application.name
    const serviceType = isCompose(node) ? 'compose' : 'application'
    const serviceId = isCompose(node) ? node.compose.composeId : node.application.applicationId
    openDeploymentLogs(client, {
      logPath: latest.logPath,
      serviceName: name,
      serverId: latest.serverId,
      serviceType,
      serviceId,
      deploymentId: latest.deploymentId,
    })
  })
}

export async function restartContainer(connections: ConnectionManager, node: ContainerNode): Promise<void> {
  await withClient(connections, async (client) => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Restarting ${node.container.name}` },
      async () => {
        await client.post('/docker.restartContainer', { containerId: node.container.containerId })
        await sleep(2000)
        vscode.commands.executeCommand('dokploy.refresh')
      },
    )
  })
}

export async function openInPanel(connections: ConnectionManager, node: ServiceNode | ContainerNode): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) return
  let path = '/dashboard/projects'
  if ('compose' in node) {
    path = `/dashboard/project/${node.compose.composeId}/services/compose/${node.compose.composeId}`
  } else if ('application' in node) {
    path = `/dashboard/project/${node.application.applicationId}/services/application/${node.application.applicationId}`
  }
  vscode.env.openExternal(vscode.Uri.parse(`${client.panelUrl}${path}`))
}

export async function copyId(node: ServiceNode | ContainerNode): Promise<void> {
  let id = ''
  if ('compose' in node) id = node.compose.composeId
  else if ('application' in node) id = node.application.applicationId
  else if ('container' in node) id = node.container.containerId
  if (id) {
    await vscode.env.clipboard.writeText(id)
    vscode.window.showInformationMessage(`Copied: ${id}`)
  }
}
