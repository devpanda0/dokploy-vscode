export interface Project {
  projectId: string
  name: string
  description: string | null
  createdAt: string
  environments: Environment[]
}

export interface Environment {
  environmentId: string
  name: string
  isDefault?: boolean
  // API uses singular field names
  compose?: ComposeListItem[]
  applications?: ApplicationListItem[]
  postgres?: DatabaseListItem[]
  mysql?: DatabaseListItem[]
  mariadb?: DatabaseListItem[]
  mongo?: DatabaseListItem[]
  redis?: DatabaseListItem[]
}

/** Minimal compose info returned by /project.all */
export interface ComposeListItem {
  composeId: string
  name: string
  composeStatus: string
}

/** Minimal application info returned by /project.all */
export interface ApplicationListItem {
  applicationId: string
  name: string
  applicationStatus: string
}

/** Minimal database info from /project.all (may only have ID) */
export interface DatabaseListItem {
  postgresId?: string
  mysqlId?: string
  mariadbId?: string
  mongoId?: string
  redisId?: string
  name?: string
  appName?: string
  applicationStatus?: string
}

/** Full compose details from /compose.one */
export interface ComposeService {
  composeId: string
  name: string
  appName: string
  description: string | null
  composeStatus: string
  serverId: string | null
  repository: string | null
  owner: string | null
  branch: string | null
  sourceType: string | null
  composeType: string | null
  composeFile: string | null
  composePath: string | null
  command: string | null
  env: string | null
  suffix: string | null
  randomize: boolean | null
  isolatedDeployment: boolean | null
  isolatedDeploymentsVolume: boolean | null
  triggerType: string | null
  autoDeploy: boolean | null
  enableSubmodules: boolean | null
  watchPaths: string[] | null
  domains?: Domain[]
}

/** Full application details from /application.one */
export interface Application {
  applicationId: string
  name: string
  appName: string
  description: string | null
  applicationStatus: string
  serverId: string | null
  repository: string | null
  owner: string | null
  branch: string | null
  sourceType: string | null
  buildType: string | null
  dockerfile: string | null
  dockerContextPath: string | null
  dockerBuildStage: string | null
  command: string | null
  env: string | null
  buildArgs: string | null
  buildSecrets: string | null
  memoryLimit: number | null
  memoryReservation: number | null
  cpuLimit: number | null
  cpuReservation: number | null
  replicas: number | null
  autoDeploy: boolean | null
  triggerType: string | null
  enableSubmodules: boolean | null
  watchPaths: string[] | null
  domains?: Domain[]
}

export interface Domain {
  domainId: string
  host: string
  https: boolean
  port: number | null
  path: string | null
  serviceName: string | null
  certificateType: string | null
}


export interface Container {
  containerId: string
  name: string
  state: string
  status: string
}

export interface Deployment {
  deploymentId: string
  title: string
  description: string | null
  status: 'running' | 'done' | 'error' | 'cancelled'
  logPath: string
  createdAt: string
  startedAt: string
  finishedAt: string | null
  errorMessage: string | null
  composeId: string | null
  applicationId: string | null
  serverId: string | null
}

export interface Server {
  serverId: string
  name: string
  ipAddress: string
  serverStatus: string
}
