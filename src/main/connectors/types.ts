import type { ChatMessage, ChatRequest, ConnectorConfig, ModelInfo } from '../../shared/types'

/**
 * A connector knows how to talk to one family of LLM backends.
 * Implement this interface to add a new provider type.
 */
export interface Connector {
  /** Fetch the models this connector can use. Throw on failure. */
  listModels(cfg: ConnectorConfig): Promise<ModelInfo[]>
  /** Stream a chat completion. Call onDelta for every text chunk. */
  chat(
    cfg: ConnectorConfig,
    req: ChatRequest,
    onDelta: (text: string) => void,
    signal: AbortSignal
  ): Promise<void>
  /** Quick health check. Returns a human readable status, throws on failure. */
  test(cfg: ConnectorConfig): Promise<string>
}

export function requireKey(cfg: ConnectorConfig): string {
  if (!cfg.apiKey) {
    throw new Error(`No API key set for "${cfg.name}". Add one in Settings → Connectors.`)
  }
  return cfg.apiKey
}

/**
 * Drops empty messages and merges consecutive messages with the same role, so that
 * providers with strict alternation rules (e.g. Anthropic) accept the history.
 */
export function normalizeMessages(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const m of messages) {
    const content = m.content.trim()
    if (!content) continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) {
      last.content += '\n\n' + content
    } else {
      out.push({ role: m.role, content })
    }
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}

export function toModelInfo(ids: string[]): ModelInfo[] {
  return ids.filter(Boolean).map((id) => ({ id, label: id }))
}
