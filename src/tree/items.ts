import * as vscode from 'vscode'
import type {
  Application,
  ApplicationListItem,
  ComposeListItem,
  ComposeService,
  Container,
  DatabaseListItem,
  Environment,
  Project,
} from '../api/types.js'

export type DokployNode =
  | ProjectNode
  | EnvironmentNode
  | ComposeNode
  | ApplicationNode
  | ContainerNode
  | DatabaseNode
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
  constructor(public compose: ComposeListItem) {
    super(compose.name, vscode.TreeItemCollapsibleState.Collapsed)
    this.iconPath = statusIcon(compose.composeStatus)
    this.description = compose.composeStatus
    this.id = `compose:${compose.composeId}`
  }
}

export class ApplicationNode extends vscode.TreeItem {
  contextValue = 'application'
  details?: Application
  constructor(public application: ApplicationListItem) {
    super(application.name, vscode.TreeItemCollapsibleState.Collapsed)
    this.iconPath = statusIcon(application.applicationStatus)
    this.description = application.applicationStatus
    this.id = `app:${application.applicationId}`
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
  constructor(public dbType: string, public db: DatabaseListItem, public id_: string) {
    super(db.name ?? `${dbType} (${id_.slice(0, 6)})`, vscode.TreeItemCollapsibleState.None)
    this.iconPath = statusIcon(db.applicationStatus ?? 'idle')
    this.description = `${dbType}${db.applicationStatus ? ' · ' + db.applicationStatus : ''}`
    this.id = `db:${dbType}:${id_}`
  }
}

export class MessageNode extends vscode.TreeItem {
  contextValue = 'message'
  constructor(message: string, icon = 'info') {
    super(message, vscode.TreeItemCollapsibleState.None)
    this.iconPath = new vscode.ThemeIcon(icon)
  }
}
