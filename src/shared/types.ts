// Types shared by the main process, preload bridge and renderer.

export type Role = 'user' | 'assistant'

export interface ChatMessage {
  role: Role
  content: string
}

export interface ModelInfo {
  id: string
  label: string
}

/**
 * Connector kinds:
 *  - openai / anthropic / gemini : official APIs, authenticated with an API key
 *  - openai-compatible           : any OpenAI-style endpoint (Ollama, LM Studio, OpenRouter, Groq, ...)
 *  - cli                         : wraps an official CLI (Gemini CLI, Codex CLI, Claude Code) that the
 *                                  user signs into with their own subscription
 */
export type ConnectorKind = 'openai' | 'anthropic' | 'gemini' | 'openai-compatible' | 'cli'

export type ConnectorSource = 'builtin' | 'custom' | 'plugin'

export interface ConnectorConfig {
  id: string
  name: string
  kind: ConnectorKind
  enabled: boolean
  source: ConnectorSource
  description?: string
  /** Only present in the main process. Never sent to the renderer. */
  apiKey?: string
  baseUrl?: string
  /** CLI connectors: executable to run (prompt is written to stdin). */
  command?: string
  /** CLI connectors: fixed arguments. */
  args?: string[]
  /** CLI connectors: arguments appended when a model is chosen. `{model}` is replaced. */
  modelArgs?: string[]
  /** CLI connectors: working directory the agent runs in. */
  cwd?: string
  /** CLI connectors: command opened in a terminal so the user can sign in. */
  loginCommand?: string
  installHint?: string
  /** Extra / manual model ids. For CLI connectors this is the full model list. */
  models?: string[]
}

/** What the renderer sees: same as ConnectorConfig but secrets replaced by a flag. */
export interface ConnectorPublic extends Omit<ConnectorConfig, 'apiKey'> {
  hasApiKey: boolean
}

/** Payload for saving a connector. apiKey: undefined = keep, '' = clear, string = set. */
export interface ConnectorUpdate extends Partial<Omit<ConnectorConfig, 'source' | 'kind'>> {
  id: string
}

export interface AppState {
  connectors: ConnectorPublic[]
  systemPrompt: string
  pluginsDir: string
}

export interface ChatRequest {
  requestId: string
  connectorId: string
  model: string
  messages: ChatMessage[]
  systemPrompt?: string
}

export type ChatEvent =
  | { type: 'delta'; requestId: string; text: string }
  | { type: 'done'; requestId: string }
  | { type: 'error'; requestId: string; message: string }

export interface ModelListResult {
  models: ModelInfo[]
  error?: string
}
