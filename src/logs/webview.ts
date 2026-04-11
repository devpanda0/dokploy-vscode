import * as vscode from 'vscode'
import type { DokployClient, WsStream } from '../api/client.js'

interface ActivePanel {
  panel: vscode.WebviewPanel
  stream: WsStream
}

const activePanels = new Map<string, ActivePanel>()

export interface ContainerLogsContext {
  containerId: string
  containerName: string
  serverId: string | null
  serviceType?: 'compose' | 'application'
  serviceId?: string
}

export interface DeploymentLogsContext {
  logPath: string
  serviceName: string
  serverId: string | null
  serviceType: 'compose' | 'application'
  serviceId: string
  deploymentId: string
}

/**
 * Safely posts a message to a webview, ignoring errors if the panel
 * has been disposed (e.g. user closed the tab while a stream was still active).
 */
function safePost(panel: vscode.WebviewPanel, message: unknown): void {
  try {
    void panel.webview.postMessage(message)
  } catch {
    // Panel disposed — ignore
  }
}

function bindStream(stream: WsStream, panel: vscode.WebviewPanel, isDisposed: () => boolean): void {
  stream
    .onMessage((data) => {
      if (!isDisposed()) safePost(panel, { type: 'log', data })
    })
    .onError((err) => {
      if (!isDisposed()) safePost(panel, { type: 'error', data: err.message })
    })
    .onClose(() => {
      if (!isDisposed()) safePost(panel, { type: 'closed' })
    })
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function runWithProgress(title: string, fn: () => Promise<void>): Promise<void> {
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title, cancellable: false },
    async () => {
      await fn()
    },
  )
}

interface DeploymentRecord {
  deploymentId: string
  status: string
  title: string
}

async function runDeployWithProgress(
  client: DokployClient,
  serviceType: 'compose' | 'application',
  serviceId: string,
  serviceName: string,
  action: 'deploy' | 'redeploy',
): Promise<void> {
  const endpoint = serviceType === 'compose' ? '/deployment.allByCompose' : '/deployment.all'
  const paramKey = serviceType === 'compose' ? 'composeId' : 'applicationId'

  let baselineId: string | null = null
  try {
    const existing = await client.get<DeploymentRecord[]>(endpoint, { [paramKey]: serviceId })
    baselineId = existing[0]?.deploymentId ?? null
  } catch {}

  await client.post(`/${serviceType}.${action}`, { [`${serviceType}Id`]: serviceId })

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `${action === 'redeploy' ? 'Redeploying' : 'Deploying'} ${serviceName}`,
      cancellable: false,
    },
    async (progress) => {
      progress.report({ message: 'Starting...' })
      const startTime = Date.now()
      const MAX_WAIT = 10 * 60_000

      while (Date.now() - startTime < MAX_WAIT) {
        try {
          const deployments = await client.get<DeploymentRecord[]>(endpoint, { [paramKey]: serviceId })
          const latest = deployments[0]
          if (latest && (!baselineId || latest.deploymentId !== baselineId)) {
            if (latest.status === 'running') {
              progress.report({ message: latest.title?.split('\n')[0] ?? 'Building...' })
              await sleep(3000)
              continue
            }
            if (latest.status === 'done') {
              vscode.window.showInformationMessage(`${serviceName}: deploy successful`)
            } else if (latest.status === 'error') {
              vscode.window.showErrorMessage(`${serviceName}: deploy FAILED`)
            } else {
              vscode.window.showWarningMessage(`${serviceName}: ${latest.status}`)
            }
            return
          }
          progress.report({ message: 'Waiting for deployment to start...' })
          await sleep(2000)
        } catch {
          await sleep(2000)
        }
      }
      vscode.window.showWarningMessage(`${serviceName}: deployment timed out`)
    },
  )
}

export function openContainerLogs(
  client: DokployClient,
  ctx: ContainerLogsContext,
): void {
  const key = `container:${ctx.containerId}`
  const existing = activePanels.get(key)
  if (existing) {
    existing.panel.reveal()
    return
  }

  const panel = vscode.window.createWebviewPanel(
    'dokploy.logs',
    `Logs: ${ctx.containerName}`,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    },
  )

  panel.iconPath = new vscode.ThemeIcon('output')
  panel.webview.html = renderHtml(ctx.containerName, 'container')

  let disposed = false
  const isDisposed = () => disposed

  const tail = vscode.workspace.getConfiguration('dokploy').get<number>('logTailLines') ?? 200
  const params: Record<string, string> = {
    containerId: ctx.containerId,
    tail: String(tail),
    since: 'all',
  }
  if (ctx.serverId) params.serverId = ctx.serverId

  let currentStream = client.openWebSocket('/docker-container-logs', params)
  bindStream(currentStream, panel, isDisposed)

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (disposed) return
    try {
      if (msg.type === 'reconnect') {
        currentStream.close()
        currentStream = client.openWebSocket('/docker-container-logs', params)
        bindStream(currentStream, panel, isDisposed)
        safePost(panel, { type: 'system', data: 'Reconnected' })
      } else if (msg.type === 'restart') {
        await runWithProgress(`Restarting ${ctx.containerName}`, async () => {
          await client.post('/docker.restartContainer', { containerId: ctx.containerId })
          await sleep(2000)
        })
        if (disposed) return
        safePost(panel, { type: 'system', data: 'Container restarted' })
        currentStream.close()
        currentStream = client.openWebSocket('/docker-container-logs', params)
        bindStream(currentStream, panel, isDisposed)
      } else if (msg.type === 'stop' && ctx.serviceType && ctx.serviceId) {
        await runWithProgress('Stopping service', async () => {
          await client.post(`/${ctx.serviceType}.stop`, { [`${ctx.serviceType}Id`]: ctx.serviceId })
        })
        safePost(panel, { type: 'system', data: 'Service stopped' })
      } else if (msg.type === 'start' && ctx.serviceType && ctx.serviceId) {
        await runWithProgress('Starting service', async () => {
          await client.post(`/${ctx.serviceType}.start`, { [`${ctx.serviceType}Id`]: ctx.serviceId })
        })
        safePost(panel, { type: 'system', data: 'Service started' })
      } else if (msg.type === 'redeploy' && ctx.serviceType && ctx.serviceId) {
        const sType = ctx.serviceType
        const sId = ctx.serviceId
        await runDeployWithProgress(client, sType, sId, ctx.containerName, 'redeploy')
        safePost(panel, { type: 'system', data: 'Redeploy finished' })
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      safePost(panel, { type: 'error', data: errMsg })
      vscode.window.showErrorMessage(`Dokploy: ${errMsg}`)
    }
  })

  panel.onDidDispose(() => {
    disposed = true
    currentStream.close()
    activePanels.delete(key)
  })

  activePanels.set(key, { panel, stream: currentStream })
}

export function openDeploymentLogs(
  client: DokployClient,
  ctx: DeploymentLogsContext,
): void {
  const key = `deploy:${ctx.logPath}`
  const existing = activePanels.get(key)
  if (existing) {
    existing.panel.reveal()
    return
  }

  const panel = vscode.window.createWebviewPanel(
    'dokploy.buildLogs',
    `Build: ${ctx.serviceName}`,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    },
  )

  panel.iconPath = new vscode.ThemeIcon('file-text')
  panel.webview.html = renderHtml(ctx.serviceName, 'build')

  let disposed = false
  const isDisposed = () => disposed

  const params: Record<string, string> = { logPath: ctx.logPath }
  if (ctx.serverId) params.serverId = ctx.serverId

  const stream = client.openWebSocket('/listen-deployment', params)
  bindStream(stream, panel, isDisposed)

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (disposed) return
    try {
      if (msg.type === 'cancel') {
        await runWithProgress('Cancelling deployment', async () => {
          await client.post(`/${ctx.serviceType}.cancelDeployment`, { [`${ctx.serviceType}Id`]: ctx.serviceId })
        })
        safePost(panel, { type: 'system', data: 'Deployment cancelled' })
      } else if (msg.type === 'redeploy') {
        await runDeployWithProgress(client, ctx.serviceType, ctx.serviceId, ctx.serviceName, 'redeploy')
        safePost(panel, { type: 'system', data: 'Redeploy finished' })
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      safePost(panel, { type: 'error', data: errMsg })
      vscode.window.showErrorMessage(`Dokploy: ${errMsg}`)
    }
  })

  panel.onDidDispose(() => {
    disposed = true
    stream.close()
    activePanels.delete(key)
  })

  activePanels.set(key, { panel, stream })
}

function renderHtml(title: string, kind: 'container' | 'build'): string {
  const actions = kind === 'container'
    ? `
      <button id="actRestart" title="Restart container">$(restart) Restart</button>
      <button id="actStop" title="Stop service">$(stop) Stop</button>
      <button id="actStart" title="Start service">$(play) Start</button>
      <button id="actRedeploy" title="Redeploy service">$(rocket) Redeploy</button>
    `
    : `
      <button id="actCancel" title="Cancel deployment">$(close) Cancel</button>
      <button id="actRedeploy" title="Redeploy">$(refresh) Redeploy</button>
    `

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --border: var(--vscode-panel-border);
    --toolbar-bg: var(--vscode-editorWidget-background);
    --input-bg: var(--vscode-input-background);
    --input-fg: var(--vscode-input-foreground);
    --input-border: var(--vscode-input-border);
    --button-bg: var(--vscode-button-background);
    --button-fg: var(--vscode-button-foreground);
    --error: var(--vscode-errorForeground);
    --warning: var(--vscode-editorWarning-foreground);
    --info: var(--vscode-textLink-foreground);
    --muted: var(--vscode-descriptionForeground);
    --highlight: var(--vscode-editor-findMatchHighlightBackground);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--vscode-editor-font-family, 'SF Mono', Menlo, Consolas, monospace);
    font-size: var(--vscode-editor-font-size, 13px);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--toolbar-bg);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    font-family: var(--vscode-font-family);
    font-size: 12px;
    flex-wrap: wrap;
  }
  .toolbar input[type="text"] {
    flex: 1;
    min-width: 150px;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--input-border);
    padding: 4px 8px;
    font-size: 12px;
    border-radius: 2px;
    outline: none;
  }
  .toolbar input[type="text"]:focus {
    border-color: var(--vscode-focusBorder);
  }
  .toolbar button {
    background: transparent;
    color: var(--fg);
    border: 1px solid var(--border);
    padding: 4px 10px;
    cursor: pointer;
    font-size: 12px;
    border-radius: 2px;
    white-space: nowrap;
  }
  .toolbar button:hover:not(:disabled) {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .toolbar button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .toolbar button.active {
    background: var(--button-bg);
    color: var(--button-fg);
    border-color: var(--button-bg);
  }
  .toolbar .stats {
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
  }
  .toolbar .status {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4ec9b0;
  }
  .toolbar .status.closed { background: var(--muted); }
  .toolbar .status.error { background: var(--error); }
  .toolbar .divider {
    width: 1px;
    height: 18px;
    background: var(--border);
    margin: 0 4px;
  }
  #logs {
    flex: 1;
    overflow-y: auto;
    padding: 8px 10px;
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.5;
  }
  .line {
    display: block;
    padding: 1px 4px;
    border-radius: 2px;
  }
  .line.hidden { display: none; }
  .line.error { color: var(--error); }
  .line.warn { color: var(--warning); }
  .line.info { color: var(--info); }
  .line.system {
    color: var(--info);
    font-weight: 600;
    background: var(--vscode-editor-inactiveSelectionBackground);
    padding: 2px 6px;
    margin: 2px 0;
    border-left: 3px solid var(--info);
  }
  .line.match { background: var(--highlight); }
  .line .ts {
    color: var(--muted);
    margin-right: 8px;
  }
  .empty {
    color: var(--muted);
    text-align: center;
    padding: 40px;
    font-style: italic;
  }
</style>
</head>
<body>
<div class="toolbar">
  <span class="status" id="status" title="Streaming"></span>
  ${actions}
  <span class="divider"></span>
  <input type="text" id="search" placeholder="Search...">
  <button id="filterErrors" title="Show only errors and warnings">Errors</button>
  <button id="autoscroll" class="active" title="Auto-scroll to latest">$(arrow-down) Scroll</button>
  <button id="wrap" class="active" title="Wrap long lines">Wrap</button>
  <button id="clear" title="Clear visible logs">Clear</button>
  <span class="stats" id="stats">0 lines</span>
</div>
<div id="logs">
  <div class="empty">Waiting for logs...</div>
</div>
<script>
  const vscode = acquireVsCodeApi();
  const logsEl = document.getElementById('logs');
  const searchEl = document.getElementById('search');
  const statusEl = document.getElementById('status');
  const statsEl = document.getElementById('stats');
  const autoscrollBtn = document.getElementById('autoscroll');
  const wrapBtn = document.getElementById('wrap');
  const clearBtn = document.getElementById('clear');
  const filterErrorsBtn = document.getElementById('filterErrors');

  const ICONS = {
    'restart': '↻',
    'stop': '■',
    'play': '▶',
    'rocket': '🚀',
    'close': '✕',
    'refresh': '↻',
    'arrow-down': '↓',
  };
  for (const btn of document.querySelectorAll('button')) {
    btn.innerHTML = btn.innerHTML.replace(/\\$\\(([^)]+)\\)/g, (_, name) => ICONS[name] || '');
  }

  function bind(id, type) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => vscode.postMessage({ type }));
  }
  bind('actRestart', 'restart');
  bind('actStop', 'stop');
  bind('actStart', 'start');
  bind('actRedeploy', 'redeploy');
  bind('actCancel', 'cancel');

  let buffer = [];
  let autoScroll = true;
  let wrap = true;
  let filterErrors = false;
  let searchTerm = '';
  let firstLog = true;

  const TS_REGEX = /^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z?)\\s+(.*)$/;
  const ERR_REGEX = /\\b(error|err|fail|failed|exception|fatal|panic)\\b/i;
  const WARN_REGEX = /\\b(warn|warning)\\b/i;

  function classify(text) {
    if (ERR_REGEX.test(text)) return 'error';
    if (WARN_REGEX.test(text)) return 'warn';
    return '';
  }

  function appendLine(raw, systemMessage) {
    if (firstLog) {
      logsEl.innerHTML = '';
      firstLog = false;
    }
    if (!systemMessage && (!raw || !raw.trim())) return;

    if (systemMessage) {
      const line = document.createElement('div');
      line.className = 'line system';
      line.textContent = '[system] ' + raw;
      line.dataset.text = raw.toLowerCase();
      line.dataset.cls = '';
      logsEl.appendChild(line);
      buffer.push(line);
      statsEl.textContent = buffer.length + ' lines';
      if (autoScroll) logsEl.scrollTop = logsEl.scrollHeight;
      return;
    }

    const m = raw.match(TS_REGEX);
    let ts = '';
    let body = raw;
    if (m) {
      ts = m[1].slice(11, 19);
      body = m[2];
    }

    const cls = classify(body);
    const line = document.createElement('div');
    line.className = 'line' + (cls ? ' ' + cls : '');
    line.dataset.text = body.toLowerCase();
    line.dataset.cls = cls;

    if (ts) {
      const tsSpan = document.createElement('span');
      tsSpan.className = 'ts';
      tsSpan.textContent = ts;
      line.appendChild(tsSpan);
    }
    line.appendChild(document.createTextNode(body));

    applyFilter(line);
    logsEl.appendChild(line);
    buffer.push(line);

    while (buffer.length > 10000) {
      const old = buffer.shift();
      old?.remove();
    }

    statsEl.textContent = buffer.length + ' lines';
    if (autoScroll) {
      logsEl.scrollTop = logsEl.scrollHeight;
    }
  }

  function applyFilter(line) {
    const text = line.dataset.text || '';
    const cls = line.dataset.cls || '';
    let visible = true;
    if (filterErrors && cls !== 'error' && cls !== 'warn') visible = false;
    if (searchTerm && !text.includes(searchTerm)) visible = false;
    line.classList.toggle('hidden', !visible);
    if (visible && searchTerm && text.includes(searchTerm)) {
      line.classList.add('match');
    } else {
      line.classList.remove('match');
    }
  }

  function refilter() {
    for (const line of buffer) applyFilter(line);
  }

  searchEl.addEventListener('input', () => {
    searchTerm = searchEl.value.toLowerCase();
    refilter();
  });

  filterErrorsBtn.addEventListener('click', () => {
    filterErrors = !filterErrors;
    filterErrorsBtn.classList.toggle('active', filterErrors);
    refilter();
  });

  autoscrollBtn.addEventListener('click', () => {
    autoScroll = !autoScroll;
    autoscrollBtn.classList.toggle('active', autoScroll);
    if (autoScroll) logsEl.scrollTop = logsEl.scrollHeight;
  });

  wrapBtn.addEventListener('click', () => {
    wrap = !wrap;
    wrapBtn.classList.toggle('active', wrap);
    logsEl.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
  });

  clearBtn.addEventListener('click', () => {
    buffer = [];
    logsEl.innerHTML = '<div class="empty">Cleared. New logs will appear here.</div>';
    firstLog = true;
    statsEl.textContent = '0 lines';
  });

  logsEl.addEventListener('scroll', () => {
    const atBottom = logsEl.scrollHeight - logsEl.scrollTop - logsEl.clientHeight < 20;
    if (!atBottom && autoScroll) {
      autoScroll = false;
      autoscrollBtn.classList.remove('active');
    }
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'log') {
      const lines = msg.data.split('\\n');
      for (const line of lines) appendLine(line, false);
    } else if (msg.type === 'system') {
      appendLine(msg.data, true);
    } else if (msg.type === 'error') {
      statusEl.className = 'status error';
      statusEl.title = 'Error: ' + msg.data;
      appendLine('[error] ' + msg.data, true);
    } else if (msg.type === 'closed') {
      statusEl.className = 'status closed';
      statusEl.title = 'Stream closed';
    }
  });
</script>
</body>
</html>`
}
