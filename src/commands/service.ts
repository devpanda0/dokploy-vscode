import * as vscode from 'vscode'
import type { DokployClient } from '../api/client.js'
import type { ConnectionManager } from '../api/connections.js'
import type { Deployment } from '../api/types.js'
import { openForm } from '../forms/form.js'
import { openContainerLogs, openDeploymentLogs } from '../logs/webview.js'
import type {
  ApplicationNode,
  ComposeNode,
  ContainerNode,
  DatabaseNode,
  DomainNode,
} from '../tree/items.js'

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
  connections: ConnectionManager,
  node: ContainerNode,
): Promise<void> {
  await withClient(connections, async (client) => {
    openContainerLogs(client, {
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

    // Deployment records have serverId=null. We need the serverId from the
    // compose/application itself. Lazy-load details if not already cached.
    if (!node.details) {
      try {
        if (isCompose(node)) {
          node.details = await client.get('/compose.one', { composeId: node.compose.composeId })
        } else {
          node.details = await client.get('/application.one', { applicationId: node.application.applicationId })
        }
      } catch {}
    }
    const serverId = node.details?.serverId ?? latest.serverId

    openDeploymentLogs(client, {
      logPath: latest.logPath,
      serviceName: name,
      serverId,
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

export async function openInPanel(
  connections: ConnectionManager,
  node: ServiceNode | ContainerNode | DatabaseNode | DomainNode,
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) return
  let path = '/dashboard/projects'
  if ('compose' in node) {
    path = `/dashboard/project/${node.projectId}/environment/${node.environmentId}/services/compose/${node.compose.composeId}`
  } else if ('application' in node) {
    path = `/dashboard/project/${node.projectId}/environment/${node.environmentId}/services/application/${node.application.applicationId}`
  } else if ('dbType' in node) {
    path = `/dashboard/project/${node.projectId}/environment/${node.environmentId}/services/${node.dbType}/${node.dbId}`
  }
  vscode.env.openExternal(vscode.Uri.parse(`${client.panelUrl}${path}`))
}

export async function copyId(
  node: ServiceNode | ContainerNode | DatabaseNode | DomainNode,
): Promise<void> {
  let id = ''
  if ('compose' in node) id = node.compose.composeId
  else if ('application' in node) id = node.application.applicationId
  else if ('container' in node) id = node.container.containerId
  else if ('dbType' in node) id = node.dbId
  else if ('domain' in node) id = node.domain.domainId
  if (id) {
    await vscode.env.clipboard.writeText(id)
    vscode.window.showInformationMessage(`Copied: ${id}`)
  }
}

// ── Database actions ──────────────────────────────────────────────────────

async function dbAction(
  connections: ConnectionManager,
  node: DatabaseNode,
  action: 'deploy' | 'start' | 'stop' | 'rebuild',
  title: string,
): Promise<void> {
  const idField = `${node.dbType}Id`
  if (action === 'stop') {
    const confirm = await vscode.window.showWarningMessage(`Stop ${node.db.name ?? node.dbType}?`, { modal: true }, 'Stop')
    if (confirm !== 'Stop') return
  }
  await withClient(connections, async (client) => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title },
      async () => {
        await client.post(`/${node.dbType}.${action}`, { [idField]: node.dbId })
        await sleep(2000)
        vscode.commands.executeCommand('dokploy.refresh')
      },
    )
  })
}

export const databaseDeploy = (c: ConnectionManager, n: DatabaseNode) => dbAction(c, n, 'deploy', `Deploying ${n.db.name ?? n.dbType}`)
export const databaseStart = (c: ConnectionManager, n: DatabaseNode) => dbAction(c, n, 'start', `Starting ${n.db.name ?? n.dbType}`)
export const databaseStop = (c: ConnectionManager, n: DatabaseNode) => dbAction(c, n, 'stop', `Stopping ${n.db.name ?? n.dbType}`)
export const databaseRebuild = (c: ConnectionManager, n: DatabaseNode) => dbAction(c, n, 'rebuild', `Rebuilding ${n.db.name ?? n.dbType}`)

// ── Domain ────────────────────────────────────────────────────────────────

export async function openDomain(node: DomainNode): Promise<void> {
  const protocol = node.domain.https ? 'https' : 'http'
  const url = `${protocol}://${node.domain.host}${node.domain.path ?? ''}`
  vscode.env.openExternal(vscode.Uri.parse(url))
}

export async function copyDomainUrl(node: DomainNode): Promise<void> {
  const protocol = node.domain.https ? 'https' : 'http'
  const url = `${protocol}://${node.domain.host}${node.domain.path ?? ''}`
  await vscode.env.clipboard.writeText(url)
  vscode.window.showInformationMessage(`Copied: ${url}`)
}

async function loadComposeServices(client: DokployClient, composeId: string): Promise<string[]> {
  try {
    const services = await client.get<string[]>('/compose.loadServices', { composeId })
    return Array.isArray(services) ? services : []
  } catch {
    return []
  }
}

export async function editDomain(connections: ConnectionManager, node: DomainNode): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  const d = node.domain
  const isComposeDomain = node.parentService?.type === 'compose'

  // For compose domains, fetch the available services to populate the dropdown
  let serviceField: import('../forms/form.js').FormField | null = null
  if (isComposeDomain && node.parentService) {
    const services = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Loading services...' },
      () => loadComposeServices(client, node.parentService!.id),
    )

    if (services.length > 0) {
      serviceField = {
        id: 'serviceName',
        label: 'Docker Service',
        type: 'select',
        value: d.serviceName ?? services[0]!,
        options: services.map((s) => ({ label: s, value: s })),
        description: 'The service from docker-compose.yml that should receive traffic',
        group: 'Domain',
      }
    } else {
      // Fallback to text input if loading failed
      serviceField = {
        id: 'serviceName',
        label: 'Docker Service',
        type: 'text',
        value: d.serviceName ?? '',
        description: 'The service from docker-compose.yml that should receive traffic',
        group: 'Domain',
      }
    }
  }

  const fields: import('../forms/form.js').FormField[] = [
    {
      id: 'host',
      label: 'Hostname',
      type: 'text',
      value: d.host,
      required: true,
      placeholder: 'app.example.com',
      group: 'Domain',
    },
    {
      id: 'path',
      label: 'URL Path',
      type: 'text',
      value: d.path ?? '/',
      placeholder: '/',
      description: 'Path prefix for routing (use / for root)',
      group: 'Domain',
    },
  ]

  if (serviceField) fields.push(serviceField)

  fields.push(
    {
      id: 'port',
      label: 'Target Port',
      type: 'number',
      value: d.port ?? '',
      placeholder: '3000',
      required: true,
      group: 'Routing',
    },
    {
      id: 'https',
      label: 'Use HTTPS',
      type: 'checkbox',
      value: d.https,
      description: 'Enable HTTPS with the selected certificate',
      group: 'Routing',
    },
    {
      id: 'certificateType',
      label: 'Certificate Type',
      type: 'select',
      value: d.certificateType ?? 'letsencrypt',
      options: [
        { label: 'Let\'s Encrypt (automatic)', value: 'letsencrypt' },
        { label: 'Custom', value: 'custom' },
        { label: 'None', value: 'none' },
      ],
      group: 'Routing',
    },
  )

  openForm({
    title: `Edit Domain — ${d.host}`,
    icon: 'globe',
    submitLabel: 'Save Changes',
    fields,
    onSubmit: async (values) => {
      try {
        await client.post('/domain.update', {
          domainId: d.domainId,
          host: values.host,
          port: values.port,
          path: values.path || '/',
          https: values.https,
          certificateType: values.certificateType,
          serviceName: values.serviceName || null,
        })
        vscode.window.showInformationMessage(`Domain ${values.host} updated`)
        vscode.commands.executeCommand('dokploy.refresh')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}

export async function deleteDomain(connections: ConnectionManager, node: DomainNode): Promise<void> {
  const confirm = await vscode.window.showWarningMessage(
    `Delete domain "${node.domain.host}"?`,
    { modal: true },
    'Delete',
  )
  if (confirm !== 'Delete') return
  await withClient(connections, async (client) => {
    await client.post('/domain.delete', { domainId: node.domain.domainId })
    vscode.window.showInformationMessage(`Domain ${node.domain.host} deleted`)
    vscode.commands.executeCommand('dokploy.refresh')
  })
}

export async function addDomain(
  connections: ConnectionManager,
  node: ComposeNode | ApplicationNode | { parentService: { type: 'compose' | 'application'; id: string } },
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  let parentType: 'compose' | 'application'
  let parentId: string
  if ('compose' in node) {
    parentType = 'compose'
    parentId = node.compose.composeId
  } else if ('application' in node) {
    parentType = 'application'
    parentId = node.application.applicationId
  } else {
    parentType = node.parentService.type
    parentId = node.parentService.id
  }

  const fields: import('../forms/form.js').FormField[] = [
    {
      id: 'host',
      label: 'Hostname',
      type: 'text',
      required: true,
      placeholder: 'app.example.com',
      group: 'Domain',
    },
    {
      id: 'path',
      label: 'URL Path',
      type: 'text',
      value: '/',
      placeholder: '/',
      description: 'Path prefix for routing (use / for root)',
      group: 'Domain',
    },
  ]

  if (parentType === 'compose') {
    const services = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Loading services...' },
      () => loadComposeServices(client, parentId),
    )

    if (services.length > 0) {
      fields.push({
        id: 'serviceName',
        label: 'Docker Service',
        type: 'select',
        value: services[0]!,
        required: true,
        options: services.map((s) => ({ label: s, value: s })),
        description: 'The service from docker-compose.yml that should receive traffic',
        group: 'Domain',
      })
    } else {
      fields.push({
        id: 'serviceName',
        label: 'Docker Service',
        type: 'text',
        required: true,
        placeholder: 'web',
        description: 'The service name from docker-compose.yml that should receive traffic',
        group: 'Domain',
      })
    }
  }

  fields.push(
    {
      id: 'port',
      label: 'Target Port',
      type: 'number',
      value: 3000,
      required: true,
      group: 'Routing',
    },
    {
      id: 'https',
      label: 'Use HTTPS',
      type: 'checkbox',
      value: true,
      description: 'Enable HTTPS with the selected certificate',
      group: 'Routing',
    },
    {
      id: 'certificateType',
      label: 'Certificate Type',
      type: 'select',
      value: 'letsencrypt',
      options: [
        { label: 'Let\'s Encrypt (automatic)', value: 'letsencrypt' },
        { label: 'None', value: 'none' },
      ],
      group: 'Routing',
    },
  )

  openForm({
    title: 'Add Domain',
    icon: 'add',
    submitLabel: 'Create Domain',
    fields,
    onSubmit: async (values) => {
      try {
        const body: Record<string, unknown> = {
          host: values.host,
          port: values.port,
          path: values.path || '/',
          https: values.https,
          certificateType: values.certificateType,
        }
        if (parentType === 'compose') {
          body.composeId = parentId
          body.serviceName = values.serviceName
          body.domainType = 'compose'
        } else {
          body.applicationId = parentId
        }
        await client.post('/domain.create', body)
        vscode.window.showInformationMessage(`Domain ${values.host} created`)
        vscode.commands.executeCommand('dokploy.refresh')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}

// ── Browse Deployments (history Quick Pick) ───────────────────────────────

export async function browseDeployments(connections: ConnectionManager, node: ServiceNode): Promise<void> {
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
      matchOnDescription: true,
      matchOnDetail: true,
    })
    if (!picked) return

    // Get serverId from compose/application details
    if (!node.details) {
      try {
        if (isCompose(node)) {
          node.details = await client.get('/compose.one', { composeId: node.compose.composeId })
        } else {
          node.details = await client.get('/application.one', { applicationId: node.application.applicationId })
        }
      } catch {}
    }
    const serverId = node.details?.serverId ?? picked.deployment.serverId

    openDeploymentLogs(client, {
      logPath: picked.deployment.logPath,
      serviceName: isCompose(node) ? node.compose.name : node.application.name,
      serverId,
      serviceType: isCompose(node) ? 'compose' : 'application',
      serviceId: isCompose(node) ? node.compose.composeId : node.application.applicationId,
      deploymentId: picked.deployment.deploymentId,
    })
  })
}
