import * as vscode from 'vscode'
import type {
  Application,
  ApplicationListItem,
  ComposeListItem,
  ComposeService,
  Container,
  DatabaseListItem,
  Domain,
  Environment,
  Project,
} from '../api/types.js'

export type DokployNode =
  | ProjectNode
  | EnvironmentNode
  | ComposeNode
  | ApplicationNode
  | ContainerNode
  | ContainersGroupNode
  | DomainsGroupNode
  | DatabaseNode
  | DomainNode
  | MessageNode

export class ProjectNode extends vscode.TreeItem {
  contextValue = 'project'
  constructor(public project: Project) {
    super(project.name, vscode.TreeItemCollapsibleState.Expanded)
    this.iconPath = new vscode.ThemeIcon('folder')
    this.tooltip = project.description ?? project.name
    this.id = `project:${project.projectId}`
  }
}

export class EnvironmentNode extends vscode.TreeItem {
  contextValue = 'environment'
  constructor(public projectId: string, public environment: Environment) {
    super(environment.name, vscode.TreeItemCollapsibleState.Expanded)
    this.iconPath = new vscode.ThemeIcon('symbol-namespace')
    this.id = `env:${environment.environmentId}`
  }
}

function statusIcon(status: string): vscode.ThemeIcon {
  switch (status) {
    case 'done':
    case 'running':
      return new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.green'))
    case 'error':
      return new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'))
    case 'idle':
      return new vscode.ThemeIcon('circle-outline')
    default:
      return new vscode.ThemeIcon('question')
  }
}

export class ComposeNode extends vscode.TreeItem {
  contextValue = 'compose'
  /** Full details, lazy-loaded when expanded */
  details?: ComposeService
  constructor(
    public compose: ComposeListItem,
    public projectId: string,
    public environmentId: string,
  ) {
    super(compose.name, vscode.TreeItemCollapsibleState.Collapsed)
    this.iconPath = statusIcon(compose.composeStatus)
    this.description = compose.composeStatus
    this.id = `compose:${compose.composeId}`
  }
}

export class ApplicationNode extends vscode.TreeItem {
  contextValue = 'application'
  details?: Application
  constructor(
    public application: ApplicationListItem,
    public projectId: string,
    public environmentId: string,
  ) {
    super(application.name, vscode.TreeItemCollapsibleState.Collapsed)
    this.iconPath = statusIcon(application.applicationStatus)
    this.description = application.applicationStatus
    this.id = `app:${application.applicationId}`
  }
}

export class ContainersGroupNode extends vscode.TreeItem {
  contextValue = 'containersGroup'
  constructor(
    public appName: string,
    public serverId: string | null,
    public parentService: { type: 'compose' | 'application'; id: string },
    public count?: number,
  ) {
    super('Containers', vscode.TreeItemCollapsibleState.Expanded)
    this.iconPath = new vscode.ThemeIcon('package')
    if (count !== undefined) this.description = `${count}`
    this.id = `containers-group:${parentService.type}:${parentService.id}`
  }
}

export class DomainsGroupNode extends vscode.TreeItem {
  contextValue = 'domainsGroup'
  constructor(
    public domains: Domain[],
    public parentService: { type: 'compose' | 'application'; id: string },
  ) {
    super('Domains', vscode.TreeItemCollapsibleState.Collapsed)
    this.iconPath = new vscode.ThemeIcon('globe')
    this.description = `${domains.length}`
    this.id = `domains-group:${parentService.type}:${parentService.id}`
  }
}

export class ContainerNode extends vscode.TreeItem {
  contextValue = 'container'
  constructor(
    public container: Container,
    public serverId: string | null,
    public parentService?: { type: 'compose' | 'application'; id: string },
  ) {
    super(container.name, vscode.TreeItemCollapsibleState.None)
    const isRunning = container.state === 'running'
    this.iconPath = new vscode.ThemeIcon(
      isRunning ? 'pass-filled' : 'circle-slash',
      new vscode.ThemeColor(isRunning ? 'charts.green' : 'charts.gray'),
    )
    this.description = container.status
    this.tooltip = `${container.containerId}\n${container.status}`
    this.id = `container:${container.containerId}`
  }
}

export class DatabaseNode extends vscode.TreeItem {
  contextValue = 'database'
  constructor(
    public dbType: 'postgres' | 'mysql' | 'mariadb' | 'mongo' | 'redis',
    public db: DatabaseListItem,
    public dbId: string,
    public projectId: string,
    public environmentId: string,
  ) {
    super(db.name ?? `${dbType} (${dbId.slice(0, 6)})`, vscode.TreeItemCollapsibleState.None)
    this.iconPath = statusIcon(db.applicationStatus ?? 'idle')
    this.description = `${dbType}${db.applicationStatus ? ' · ' + db.applicationStatus : ''}`
    this.id = `db:${dbType}:${dbId}`
  }
}

export class DomainNode extends vscode.TreeItem {
  contextValue = 'domain'
  constructor(
    public domain: Domain,
    public parentService?: { type: 'compose' | 'application'; id: string },
  ) {
    const protocol = domain.https ? 'https' : 'http'
    const portSuffix = domain.port ? ` :${domain.port}` : ''
    super(domain.host, vscode.TreeItemCollapsibleState.None)
    this.iconPath = new vscode.ThemeIcon(domain.https ? 'lock' : 'globe')
    this.description = `${domain.serviceName ?? ''}${portSuffix}`
    this.tooltip = `${protocol}://${domain.host}${domain.path ?? ''}`
    this.id = `domain:${domain.domainId}`
    this.command = {
      command: 'dokploy.openDomain',
      title: 'Open Domain',
      arguments: [this],
    }
  }
}

export class MessageNode extends vscode.TreeItem {
  contextValue = 'message'
  constructor(message: string, icon = 'info') {
    super(message, vscode.TreeItemCollapsibleState.None)
    this.iconPath = new vscode.ThemeIcon(icon)
  }
}
