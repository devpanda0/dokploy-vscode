import * as vscode from 'vscode'
import type { ConnectionManager } from '../api/connections.js'
import type { Application, ComposeService } from '../api/types.js'
import type { FormField } from '../forms/form.js'
import { openForm } from '../forms/form.js'
import type { ApplicationNode, ComposeNode } from '../tree/items.js'

type ServiceNode = ComposeNode | ApplicationNode

function isCompose(node: ServiceNode): node is ComposeNode {
  return 'compose' in node
}

async function fetchDetails(
  connections: ConnectionManager,
  node: ServiceNode,
): Promise<ComposeService | Application | null> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return null
  }
  try {
    if (isCompose(node)) {
      const details = await client.get<ComposeService>('/compose.one', { composeId: node.compose.composeId })
      node.details = details
      return details
    } else {
      const details = await client.get<Application>('/application.one', { applicationId: node.application.applicationId })
      node.details = details
      return details
    }
  } catch (err) {
    vscode.window.showErrorMessage(`Failed to load details: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

// ── Environment Variables Editor ──────────────────────────────────────────

export async function editEnvironment(
  connections: ConnectionManager,
  node: ServiceNode,
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  const details = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Loading environment...' },
    () => fetchDetails(connections, node),
  )
  if (!details) return

  const name = isCompose(node) ? node.compose.name : node.application.name
  const currentEnv = details.env ?? ''

  const isComposeNode = isCompose(node)
  const fields: FormField[] = [
    {
      id: 'env',
      label: 'Environment Variables',
      type: 'textarea',
      value: currentEnv,
      placeholder: 'KEY=value\nANOTHER_KEY=another value',
      description: 'One KEY=VALUE pair per line. Lines starting with # are comments.',
    },
  ]

  if (!isComposeNode) {
    const appDetails = details as Application
    fields.push(
      {
        id: 'buildArgs',
        label: 'Build Args',
        type: 'textarea',
        value: appDetails.buildArgs ?? '',
        placeholder: 'BUILD_ARG=value',
        description: 'Docker build arguments — passed during image build',
      },
      {
        id: 'buildSecrets',
        label: 'Build Secrets',
        type: 'textarea',
        value: appDetails.buildSecrets ?? '',
        placeholder: 'SECRET_KEY=secret_value',
        description: 'Docker build secrets (BuildKit) — never persisted in the image',
      },
    )
  }

  openForm({
    title: `Environment — ${name}`,
    icon: 'symbol-key',
    submitLabel: 'Save Environment',
    fields,
    onSubmit: async (values) => {
      try {
        if (isComposeNode) {
          await client.post('/compose.update', {
            composeId: node.compose.composeId,
            env: values.env,
          })
        } else {
          await client.post('/application.saveEnvironment', {
            applicationId: node.application.applicationId,
            env: values.env,
            buildArgs: values.buildArgs ?? '',
            buildSecrets: values.buildSecrets ?? '',
            createEnvFile: false,
          })
        }
        vscode.window.showInformationMessage(`${name}: environment saved`)
        vscode.commands.executeCommand('dokploy.refresh')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}

// ── Compose Advanced Settings ─────────────────────────────────────────────

export async function editComposeSettings(
  connections: ConnectionManager,
  node: ComposeNode,
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  const details = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Loading settings...' },
    () => fetchDetails(connections, node),
  ) as ComposeService | null
  if (!details) return

  openForm({
    title: `Compose Settings — ${details.name}`,
    icon: 'settings-gear',
    submitLabel: 'Save Settings',
    fields: [
      {
        id: 'name',
        label: 'Name',
        type: 'text',
        value: details.name,
        required: true,
        group: 'General',
      },
      {
        id: 'description',
        label: 'Description',
        type: 'text',
        value: details.description ?? '',
        group: 'General',
      },
      {
        id: 'command',
        label: 'Custom Command',
        type: 'text',
        value: details.command ?? '',
        placeholder: 'docker compose -f docker-compose.yml up -d',
        description: 'Override the default docker compose command (leave empty for default)',
        group: 'General',
      },
      {
        id: 'composePath',
        label: 'Compose File Path',
        type: 'text',
        value: details.composePath ?? './docker-compose.yml',
        required: true,
        description: 'Path to the docker-compose.yml inside the repository',
        group: 'Compose',
      },
      {
        id: 'composeType',
        label: 'Compose Type',
        type: 'select',
        value: details.composeType ?? 'docker-compose',
        options: [
          { label: 'Docker Compose', value: 'docker-compose' },
          { label: 'Docker Stack (Swarm)', value: 'stack' },
        ],
        group: 'Compose',
      },
      {
        id: 'isolatedDeployment',
        label: 'Isolated Deployment',
        type: 'checkbox',
        value: details.isolatedDeployment ?? false,
        description: 'Each deployment runs in its own isolated network and namespace',
        group: 'Deployment',
      },
      {
        id: 'isolatedDeploymentsVolume',
        label: 'Isolated Volumes',
        type: 'checkbox',
        value: details.isolatedDeploymentsVolume ?? false,
        description: 'Use isolated volumes per deployment (requires Isolated Deployment)',
        group: 'Deployment',
      },
      {
        id: 'randomize',
        label: 'Randomize Service Names',
        type: 'checkbox',
        value: details.randomize ?? false,
        description: 'Append a random suffix to all service names to avoid conflicts',
        group: 'Deployment',
      },
      {
        id: 'suffix',
        label: 'Custom Suffix',
        type: 'text',
        value: details.suffix ?? '',
        placeholder: 'e.g. -prod',
        description: 'Static suffix appended to service names (alternative to randomize)',
        group: 'Deployment',
      },
      {
        id: 'autoDeploy',
        label: 'Auto Deploy',
        type: 'checkbox',
        value: details.autoDeploy ?? false,
        description: 'Automatically deploy when the configured branch is pushed',
        group: 'Source',
      },
      {
        id: 'triggerType',
        label: 'Trigger Type',
        type: 'select',
        value: details.triggerType ?? 'push',
        options: [
          { label: 'Push (deploy on git push)', value: 'push' },
          { label: 'Tag (deploy on git tag)', value: 'tag' },
        ],
        group: 'Source',
      },
      {
        id: 'enableSubmodules',
        label: 'Enable Submodules',
        type: 'checkbox',
        value: details.enableSubmodules ?? false,
        description: 'Recursively initialize git submodules during clone',
        group: 'Source',
      },
      {
        id: 'watchPaths',
        label: 'Watch Paths',
        type: 'textarea',
        value: (details.watchPaths ?? []).join('\n'),
        placeholder: 'src/**\npackage.json',
        description: 'One path pattern per line. Auto-deploy only triggers if these paths change.',
        group: 'Source',
      },
    ],
    onSubmit: async (values) => {
      try {
        const watchPaths = String(values.watchPaths ?? '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)

        await client.post('/compose.update', {
          composeId: node.compose.composeId,
          name: values.name,
          description: values.description || null,
          command: values.command || '',
          composePath: values.composePath,
          composeType: values.composeType,
          isolatedDeployment: values.isolatedDeployment,
          isolatedDeploymentsVolume: values.isolatedDeploymentsVolume,
          randomize: values.randomize,
          suffix: values.suffix || '',
          autoDeploy: values.autoDeploy,
          triggerType: values.triggerType,
          enableSubmodules: values.enableSubmodules,
          watchPaths,
        })
        vscode.window.showInformationMessage(`${details.name}: settings saved`)
        vscode.commands.executeCommand('dokploy.refresh')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}

// ── Application Settings ─────────────────────────────────────────────────

export async function editApplicationSettings(
  connections: ConnectionManager,
  node: ApplicationNode,
): Promise<void> {
  const client = await connections.getActiveClient()
  if (!client) {
    vscode.window.showWarningMessage('No active Dokploy connection')
    return
  }

  const details = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Loading settings...' },
    () => fetchDetails(connections, node),
  ) as Application | null
  if (!details) return

  openForm({
    title: `Application Settings — ${details.name}`,
    icon: 'settings-gear',
    submitLabel: 'Save Settings',
    fields: [
      {
        id: 'name',
        label: 'Name',
        type: 'text',
        value: details.name,
        required: true,
        group: 'General',
      },
      {
        id: 'description',
        label: 'Description',
        type: 'text',
        value: details.description ?? '',
        group: 'General',
      },
      {
        id: 'command',
        label: 'Custom Start Command',
        type: 'text',
        value: details.command ?? '',
        placeholder: 'node server.js',
        description: 'Override the default container start command',
        group: 'General',
      },
      {
        id: 'replicas',
        label: 'Replicas',
        type: 'number',
        value: details.replicas ?? 1,
        description: 'Number of container replicas (Swarm mode only)',
        group: 'General',
      },
      {
        id: 'memoryLimit',
        label: 'Memory Limit (bytes)',
        type: 'number',
        value: details.memoryLimit ?? '',
        placeholder: 'e.g. 536870912 for 512 MB',
        description: 'Hard memory limit. Leave empty for no limit.',
        group: 'Resources',
      },
      {
        id: 'memoryReservation',
        label: 'Memory Reservation (bytes)',
        type: 'number',
        value: details.memoryReservation ?? '',
        description: 'Soft memory reservation (best-effort)',
        group: 'Resources',
      },
      {
        id: 'cpuLimit',
        label: 'CPU Limit (nano CPUs)',
        type: 'number',
        value: details.cpuLimit ?? '',
        placeholder: 'e.g. 1000000000 for 1 CPU',
        description: '1 CPU = 1,000,000,000 nano CPUs',
        group: 'Resources',
      },
      {
        id: 'cpuReservation',
        label: 'CPU Reservation (nano CPUs)',
        type: 'number',
        value: details.cpuReservation ?? '',
        group: 'Resources',
      },
      {
        id: 'autoDeploy',
        label: 'Auto Deploy',
        type: 'checkbox',
        value: details.autoDeploy ?? false,
        description: 'Automatically deploy on git push',
        group: 'Source',
      },
      {
        id: 'triggerType',
        label: 'Trigger Type',
        type: 'select',
        value: details.triggerType ?? 'push',
        options: [
          { label: 'Push (on git push)', value: 'push' },
          { label: 'Tag (on git tag)', value: 'tag' },
        ],
        group: 'Source',
      },
      {
        id: 'enableSubmodules',
        label: 'Enable Submodules',
        type: 'checkbox',
        value: details.enableSubmodules ?? false,
        group: 'Source',
      },
      {
        id: 'watchPaths',
        label: 'Watch Paths',
        type: 'textarea',
        value: (details.watchPaths ?? []).join('\n'),
        placeholder: 'src/**\npackage.json',
        description: 'One path pattern per line',
        group: 'Source',
      },
    ],
    onSubmit: async (values) => {
      try {
        const watchPaths = String(values.watchPaths ?? '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)

        const body: Record<string, unknown> = {
          applicationId: node.application.applicationId,
          name: values.name,
          description: values.description || null,
          command: values.command || null,
          replicas: values.replicas ?? 1,
          memoryLimit: values.memoryLimit || null,
          memoryReservation: values.memoryReservation || null,
          cpuLimit: values.cpuLimit || null,
          cpuReservation: values.cpuReservation || null,
          autoDeploy: values.autoDeploy,
          triggerType: values.triggerType,
          enableSubmodules: values.enableSubmodules,
          watchPaths,
        }
        await client.post('/application.update', body)
        vscode.window.showInformationMessage(`${details.name}: settings saved`)
        vscode.commands.executeCommand('dokploy.refresh')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    },
  })
}
