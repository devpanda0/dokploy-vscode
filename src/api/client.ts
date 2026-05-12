import { WebSocket } from 'ws'

export interface DokployClientConfig {
  url: string
  apiKey: string
}

export class DokployClient {
  private baseUrl: string
  private apiKey: string

  constructor(config: DokployClientConfig) {
    this.baseUrl = config.url.replace(/\/+$/, '').replace(/\/api(\/trpc)?$/, '')
    this.apiKey = config.apiKey
  }

  get panelUrl(): string {
    return this.baseUrl
  }

  async get<T = unknown>(path: string, params?: Record<string, unknown>): Promise<T> {
    const url = new URL(`${this.baseUrl}/api${path}`)
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) {
          url.searchParams.set(k, String(v))
        }
      }
    }
    const res = await fetch(url.toString(), {
      headers: { 'x-api-key': this.apiKey, Accept: 'application/json' },
    })
    return this.parseResponse<T>(res)
  }

  async post<T = unknown>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return this.parseResponse<T>(res)
  }

  /**
   * Parse a Dokploy API response defensively. Some mutations (e.g. deploy,
   * redeploy) can return 200 OK with an empty body when queued — calling
   * res.json() on those throws "Unexpected end of JSON input". Read as text
   * first and only parse when there's content.
   */
  private async parseResponse<T>(res: Response): Promise<T> {
    const text = await res.text()
    if (!res.ok) {
      throw new Error(`Dokploy API ${res.status}: ${text || res.statusText}`)
    }
    if (!text) {
      // Empty body — treat as success-with-no-data
      return undefined as unknown as T
    }
    try {
      return JSON.parse(text) as T
    } catch (err) {
      throw new Error(
        `Dokploy API ${res.status}: invalid JSON response (${
          err instanceof Error ? err.message : String(err)
        }) — body: ${text.slice(0, 200)}`,
      )
    }
  }

  /**
   * Open a streaming WebSocket connection. Returns a handle to receive
   * messages and close the connection.
   */
  openWebSocket(path: string, params: Record<string, string>): WsStream {
    const wsBase = this.baseUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')
    const url = new URL(`${wsBase}${path}`)
    for (const [k, v] of Object.entries(params)) {
      if (v) url.searchParams.set(k, v)
    }
    const ws = new WebSocket(url.toString(), {
      headers: { 'x-api-key': this.apiKey },
    })
    return new WsStream(ws)
  }

  async validate(): Promise<{ ok: boolean; version?: string; error?: string }> {
    try {
      const version = await this.get<string>('/settings.getDokployVersion')
      return { ok: true, version: typeof version === 'string' ? version : undefined }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
}

export class WsStream {
  constructor(private ws: WebSocket) {}

  onMessage(cb: (data: string) => void): this {
    this.ws.on('message', (raw) => cb(raw.toString()))
    return this
  }

  onClose(cb: () => void): this {
    this.ws.on('close', cb)
    return this
  }

  onError(cb: (err: Error) => void): this {
    this.ws.on('error', cb)
    return this
  }

  close(): void {
    try { this.ws.close() } catch {}
  }
}
