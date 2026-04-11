import { execSync } from 'node:child_process'
import * as vscode from 'vscode'
import type { DokployClient } from './api/client.js'
import type { Project } from './api/types.js'

export interface DetectedService {
  source: 'git-remote' | 'manual'
  type: 'compose' | 'application'
  id: string
  name: string
  appName: string
  serverId: string | null
  projectName: string
}

interface ProjectComposeItem {
  composeId: string
  name: string
  appName: string
  serverId: string | null
  repository: string | null
  owner: string | null
}

interface ProjectAppItem {
  applicationId: string
  name: string
  appName: string
  serverId: string | null
  repository: string | null
  owner: string | null
}

/**
 * Reads the git remote of the current workspace and tries to find a matching
 * Dokploy compose service or application by repository owner+name.
 */
export async function detectCurrentProject(client: DokployClient): Promise<DetectedService | null> {
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!folder) return null

  const remote = readGitRemote(folder.uri.fsPath)
  if (!remote) return null

  // The /project.all list doesn't carry repository info — fetch each compose/app's
  // full details and match by owner+repo.
  const projects = await client.get<Project[]>('/project.all')
  for (const project of projects) {
    for (const env of project.environments ?? []) {
      for (const compose of (env.compose ?? []) as unknown as { composeId: string }[]) {
        try {
          const details = await client.get<ProjectComposeItem>('/compose.one', { composeId: compose.composeId })
          if (matches(details.repository, details.owner, remote)) {
            return {
              source: 'git-remote',
              type: 'compose',
              id: details.composeId,
              name: details.name,
              appName: details.appName,
              serverId: details.serverId,
              projectName: project.name,
            }
          }
        } catch {}
      }
      for (const app of (env.applications ?? []) as unknown as { applicationId: string }[]) {
        try {
          const details = await client.get<ProjectAppItem>('/application.one', { applicationId: app.applicationId })
          if (matches(details.repository, details.owner, remote)) {
            return {
              source: 'git-remote',
              type: 'application',
              id: details.applicationId,
              name: details.name,
              appName: details.appName,
              serverId: details.serverId,
              projectName: project.name,
            }
          }
        } catch {}
      }
    }
  }

  return null
}

function matches(repo: string | null, owner: string | null, remote: { owner: string; repo: string }): boolean {
  if (!repo || !owner) return false
  return repo.toLowerCase() === remote.repo.toLowerCase() && owner.toLowerCase() === remote.owner.toLowerCase()
}

function readGitRemote(cwd: string): { owner: string; repo: string } | null {
  try {
    const remote = execSync('git remote get-url origin', {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()
    // git@github.com:owner/repo.git
    const sshMatch = remote.match(/[:/]([^/:]+)\/([^/.]+?)(?:\.git)?$/)
    if (sshMatch) return { owner: sshMatch[1]!, repo: sshMatch[2]! }
  } catch {}
  return null
}
