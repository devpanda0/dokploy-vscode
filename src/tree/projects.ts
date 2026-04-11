import * as vscode from 'vscode'
import type { ConnectionManager } from '../api/connections.js'
import type { Application, ComposeService, Container, Project } from '../api/types.js'
import {
  ApplicationNode,
  ComposeNode,
  ContainerNode,
  ContainersGroupNode,
  DatabaseNode,
  type DokployNode,
  DomainNode,
  DomainsGroupNode,
  EnvironmentNode,
  MessageNode,
  ProjectNode,
} from './items.js'

export class ProjectsTreeProvider implements vscode.TreeDataProvider<DokployNode> {
  private _onDidChangeTreeData = new vscode.EventEmitter<DokployNode | undefined | void>()
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event

  private projectsCache: Project[] | null = null
  private containersCache = new Map<string, Container[]>()

  constructor(private connections: ConnectionManager) {
    connections.onDidChange(() => this.refresh())
  }

  refresh(): void {
    this.projectsCache = null
    this.containersCache.clear()
    this._onDidChangeTreeData.fire()
  }

  getTreeItem(element: DokployNode): vscode.TreeItem {
    return element
  }

  async getChildren(element?: DokployNode): Promise<DokployNode[]> {
    const client = await this.connections.getActiveClient()
    if (!client) {
      return [new MessageNode('No connection configured', 'plug')]
    }

    if (!element) {
      try {
        if (!this.projectsCache) {
          this.projectsCache = await client.get<Project[]>('/project.all')
        }
        if (!this.projectsCache.length) {
          return [new MessageNode('No projects found', 'inbox')]
        }
        return this.projectsCache.map((p) => new ProjectNode(p))
      } catch (err) {
        return [new MessageNode(`Error: ${err instanceof Error ? err.message : String(err)}`, 'error')]
      }
    }

    if (element instanceof ProjectNode) {
      const envs = element.project.environments ?? []
      // If only one environment, skip the env node and show services directly
      if (envs.length === 1) {
        return this.environmentChildren(element.project.projectId, envs[0]!)
      }
      return envs.map((env) => new EnvironmentNode(element.project.projectId, env))
    }

    if (element instanceof EnvironmentNode) {
      return this.environmentChildren(element.projectId, element.environment)
    }

    if (element instanceof ComposeNode) {
      if (!element.details) {
        try {
          element.details = await client.get<ComposeService>('/compose.one', { composeId: element.compose.composeId })
        } catch (err) {
          return [new MessageNode(`Failed: ${err instanceof Error ? err.message : String(err)}`, 'error')]
        }
      }
      return this.serviceChildren(element.details.appName, element.details.serverId, element.details.domains, {
        type: 'compose',
        id: element.compose.composeId,
      })
    }

    if (element instanceof ApplicationNode) {
      if (!element.details) {
        try {
          element.details = await client.get<Application>('/application.one', { applicationId: element.application.applicationId })
        } catch (err) {
          return [new MessageNode(`Failed: ${err instanceof Error ? err.message : String(err)}`, 'error')]
        }
      }
      return this.serviceChildren(element.details.appName, element.details.serverId, element.details.domains, {
        type: 'application',
        id: element.application.applicationId,
      })
    }

    if (element instanceof ContainersGroupNode) {
      return this.fetchContainers(element.appName, element.serverId, element.parentService)
    }

    if (element instanceof DomainsGroupNode) {
      if (!element.domains.length) {
        return [new MessageNode('No domains configured', 'globe')]
      }
      return element.domains.map((d) => new DomainNode(d, element.parentService))
    }

    return []
  }

  private serviceChildren(
    appName: string,
    serverId: string | null,
    domains: import('../api/types.js').Domain[] | undefined,
    parentService: { type: 'compose' | 'application'; id: string },
  ): DokployNode[] {
    const nodes: DokployNode[] = [
      new ContainersGroupNode(appName, serverId, parentService),
    ]
    if (domains && domains.length > 0) {
      nodes.push(new DomainsGroupNode(domains, parentService))
    }
    return nodes
  }

  private environmentChildren(projectId: string, env: import('../api/types.js').Environment): DokployNode[] {
    const nodes: DokployNode[] = []
    for (const compose of env.compose ?? []) {
      nodes.push(new ComposeNode(compose, projectId, env.environmentId))
    }
    for (const app of env.applications ?? []) {
      nodes.push(new ApplicationNode(app, projectId, env.environmentId))
    }
    for (const [type, idField] of [
      ['postgres', 'postgresId'],
      ['mysql', 'mysqlId'],
      ['mariadb', 'mariadbId'],
      ['mongo', 'mongoId'],
      ['redis', 'redisId'],
    ] as const) {
      const list = env[type] ?? []
      for (const db of list) {
        const id = db[idField] as string | undefined
        if (id) nodes.push(new DatabaseNode(type, db, id, projectId, env.environmentId))
      }
    }
    return nodes
  }

  private async fetchContainers(
    appName: string,
    serverId: string | null,
    parentService?: { type: 'compose' | 'application'; id: string },
  ): Promise<DokployNode[]> {
    const client = await this.connections.getActiveClient()
    if (!client) return []

    const cacheKey = `${appName}@${serverId ?? 'local'}`
    let containers = this.containersCache.get(cacheKey)
    if (!containers) {
      try {
        const params: Record<string, string> = { appName }
        if (serverId) params.serverId = serverId
        containers = await client.get<Container[]>('/docker.getContainersByAppNameMatch', params)
        this.containersCache.set(cacheKey, containers)
      } catch (err) {
        return [new MessageNode(`Failed: ${err instanceof Error ? err.message : String(err)}`, 'error')]
      }
    }
    if (!containers.length) {
      return [new MessageNode('No containers running', 'circle-slash')]
    }
    return containers.map((c) => new ContainerNode(c, serverId, parentService))
  }
}
