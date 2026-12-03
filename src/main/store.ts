import { app, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import type {
  AppState,
  ConnectorConfig,
  ConnectorKind,
  ConnectorPublic,
  ConnectorUpdate
} from '../shared/types'

interface StoredConnector extends Omit<ConnectorConfig, 'apiKey'> {
  apiKeyEnc?: string
}

interface StoredSettings {
  version: 1
  connectors: StoredConnector[]
  systemPrompt: string
}

const ENV_KEYS: Partial<Record<ConnectorKind, string[]>> = {
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY']
}

function defaultConnectors(cliWorkspace: string): StoredConnector[] {
  return [
    {
      id: 'gemini-api',
      name: 'Gemini (API key)',
      kind: 'gemini',
      enabled: true,
      source: 'builtin',
      description: 'Google Gemini API. Get a free key at https://aistudio.google.com/apikey'
    },
    {
      id: 'openai-api',
      name: 'ChatGPT / OpenAI (API key)',
      kind: 'openai',
      enabled: true,
      source: 'builtin',
      description: 'OpenAI API. Create a key at https://platform.openai.com/api-keys'
    },
    {
      id: 'anthropic-api',
      name: 'Claude / Anthropic (API key)',
      kind: 'anthropic',
      enabled: true,
      source: 'builtin',
      description: 'Anthropic API. Create a key at https://console.anthropic.com/settings/keys'
    },
    {
      id: 'gemini-cli',
      name: 'Gemini CLI (Google subscription)',
      kind: 'cli',
      enabled: true,
      source: 'builtin',
      description:
        'Runs the official Gemini CLI. Sign in with your Google account to use your Gemini plan.',
      command: 'gemini',
      args: [],
      modelArgs: ['-m', '{model}'],
      models: ['default', 'gemini-4-argon', 'gemini-3.8-flash'],
      loginCommand: 'gemini',
      installHint: 'Install it with: npm install -g @google/gemini-cli',
      cwd: cliWorkspace
    },
    {
      id: 'codex-cli',
      name: 'Codex CLI (ChatGPT subscription)',
      kind: 'cli',
      enabled: true,
      source: 'builtin',
      description:
        'Runs the official OpenAI Codex CLI. Sign in with your ChatGPT account to use your ChatGPT plan.',
      command: 'codex',
      args: ['exec', '--skip-git-repo-check', '-'],
      modelArgs: ['-m', '{model}'],
      models: ['default'],
      loginCommand: 'codex login',
      installHint: 'Install it with: npm install -g @openai/codex',
      cwd: cliWorkspace
    },
    {
      id: 'claude-cli',
      name: 'Claude Code (Claude subscription)',
      kind: 'cli',
      enabled: true,
      source: 'builtin',
      description:
        'Runs the official Claude Code CLI. Sign in with your Claude account to use your Claude plan.',
      command: 'claude',
      args: ['-p', '--output-format', 'text'],
      modelArgs: ['--model', '{model}'],
      models: ['default', 'opus', 'sonnet', 'haiku'],
      loginCommand: 'claude',
      installHint: 'Install it with: npm install -g @anthropic-ai/claude-code',
      cwd: cliWorkspace
    },
    {
      id: 'ollama',
      name: 'Ollama (local models)',
      kind: 'openai-compatible',
      enabled: false,
      source: 'builtin',
      description: 'Free local models via Ollama (https://ollama.com). No API key needed.',
      baseUrl: 'http://localhost:11434/v1'
    }
  ]
}

const EXAMPLE_PLUGIN = {
  id: 'openrouter',
  name: 'OpenRouter',
  kind: 'openai-compatible',
  enabled: true,
  description: 'Hundreds of models through one API key (https://openrouter.ai).',
  baseUrl: 'https://openrouter.ai/api/v1',
  models: []
}

const PLUGIN_README = `OmniDeck connector plugins
=========================

Drop a *.json file in this folder and restart OmniDeck to add a connector.
Each file describes ONE connector. Supported "kind" values:

  "openai-compatible"  Any OpenAI-style HTTP API. Needs "baseUrl".
  "cli"                Any command-line tool that reads a prompt on stdin and
                       prints the answer on stdout. Needs "command".
  "openai" | "anthropic" | "gemini"   Extra instances of the built-in providers.

Fields: id, name, kind, enabled, description, baseUrl, models (string[]),
        command, args (string[]), modelArgs (string[], "{model}" is replaced),
        cwd, loginCommand, installHint

API keys are NOT stored in plugin files. Enter them in Settings, where they are
encrypted with Windows DPAPI.

WARNING: "cli" plugins run programs on your PC. Only install plugins you trust.

See openrouter.json.example for a template (rename to .json to enable).
`

export class Store {
  readonly file: string
  readonly pluginsDir: string
  readonly cliWorkspace: string
  private data: StoredSettings

  constructor() {
    const userData = app.getPath('userData')
    this.file = path.join(userData, 'settings.json')
    this.pluginsDir = path.join(userData, 'plugins')
    this.cliWorkspace = path.join(userData, 'cli-workspace')
    fs.mkdirSync(this.pluginsDir, { recursive: true })
    fs.mkdirSync(this.cliWorkspace, { recursive: true })
    this.ensurePluginTemplates()
    this.data = this.load()
    this.loadPlugins()
    this.persist()
  }

  // ---------- persistence ----------

  private load(): StoredSettings {
    const defaults = defaultConnectors(this.cliWorkspace)
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StoredSettings
      // Add any new built-in connectors introduced by app updates.
      for (const d of defaults) {
        if (!raw.connectors.some((c) => c.id === d.id)) raw.connectors.push(d)
      }
      return raw
    } catch {
      return { version: 1, connectors: defaults, systemPrompt: '' }
    }
  }

  private persist(): void {
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    fs.renameSync(tmp, this.file)
  }

  private ensurePluginTemplates(): void {
    const readme = path.join(this.pluginsDir, 'README.txt')
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, PLUGIN_README, 'utf8')
    const example = path.join(this.pluginsDir, 'openrouter.json.example')
    if (!fs.existsSync(example)) fs.writeFileSync(example, JSON.stringify(EXAMPLE_PLUGIN, null, 2), 'utf8')
  }

  /** Merges plugin manifests from the plugins folder into the connector list. */
  private loadPlugins(): void {
    const kinds: ConnectorKind[] = ['openai', 'anthropic', 'gemini', 'openai-compatible', 'cli']
    for (const file of fs.readdirSync(this.pluginsDir)) {
      if (!file.toLowerCase().endsWith('.json')) continue
      try {
        const m = JSON.parse(fs.readFileSync(path.join(this.pluginsDir, file), 'utf8'))
        if (!m || typeof m.name !== 'string' || !kinds.includes(m.kind)) {
          console.warn(`[plugins] Skipping ${file}: needs "name" and a valid "kind".`)
          continue
        }
        const id = `plugin:${String(m.id || path.basename(file, '.json'))}`
        const existing = this.data.connectors.find((c) => c.id === id)
        const manifest: StoredConnector = {
          id,
          name: m.name,
          kind: m.kind,
          enabled: existing?.enabled ?? m.enabled !== false,
          source: 'plugin',
          description: m.description,
          baseUrl: m.baseUrl,
          command: m.command,
          args: Array.isArray(m.args) ? m.args.map(String) : undefined,
          modelArgs: Array.isArray(m.modelArgs) ? m.modelArgs.map(String) : undefined,
          cwd: m.cwd || (m.kind === 'cli' ? this.cliWorkspace : undefined),
          loginCommand: m.loginCommand,
          installHint: m.installHint,
          models: Array.isArray(m.models) ? m.models.map(String) : undefined,
          apiKeyEnc: existing?.apiKeyEnc
        }
        if (existing) Object.assign(existing, manifest)
        else this.data.connectors.push(manifest)
      } catch (e) {
        console.warn(`[plugins] Failed to load ${file}:`, e)
      }
    }
  }

  // ---------- secrets ----------

  private encrypt(value: string): string {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(value).toString('base64')
    }
    return 'plain:' + value
  }

  private decrypt(value?: string): string | undefined {
    if (!value) return undefined
    try {
      if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
      if (value.startsWith('plain:')) return value.slice(6)
    } catch (e) {
      console.warn('Could not decrypt API key:', e)
    }
    return undefined
  }

  private envKey(kind: ConnectorKind): string | undefined {
    for (const name of ENV_KEYS[kind] ?? []) if (process.env[name]) return process.env[name]
    return undefined
  }

  // ---------- public API ----------

  getState(): AppState {
    return {
      connectors: this.data.connectors.map((c) => this.toPublic(c)),
      systemPrompt: this.data.systemPrompt,
      pluginsDir: this.pluginsDir
    }
  }

  private toPublic(c: StoredConnector): ConnectorPublic {
    const { apiKeyEnc, ...rest } = c
    return { ...rest, hasApiKey: !!apiKeyEnc || (c.source === 'builtin' && !!this.envKey(c.kind)) }
  }

  /** Full config including the decrypted key. Main process only. */
  getConnector(id: string): ConnectorConfig {
    const c = this.data.connectors.find((x) => x.id === id)
    if (!c) throw new Error(`Connector not found: ${id}`)
    const { apiKeyEnc, ...rest } = c
    const apiKey = this.decrypt(apiKeyEnc) ?? (c.source === 'builtin' ? this.envKey(c.kind) : undefined)
    return { ...rest, apiKey }
  }

  saveConnector(update: ConnectorUpdate): ConnectorPublic {
    const c = this.data.connectors.find((x) => x.id === update.id)
    if (!c) throw new Error(`Connector not found: ${update.id}`)
    const { apiKey, id: _id, ...fields } = update
    Object.assign(c, fields)
    if (apiKey !== undefined) c.apiKeyEnc = apiKey ? this.encrypt(apiKey.trim()) : undefined
    this.persist()
    return this.toPublic(c)
  }

  addConnector(kind: ConnectorKind): ConnectorPublic {
    const id = `custom-${Date.now().toString(36)}`
    const c: StoredConnector = {
      id,
      name: kind === 'cli' ? 'New CLI connector' : 'New connector',
      kind,
      enabled: true,
      source: 'custom',
      ...(kind === 'openai-compatible' ? { baseUrl: 'http://localhost:1234/v1' } : {}),
      ...(kind === 'cli'
        ? { command: '', args: [], modelArgs: ['--model', '{model}'], models: ['default'], cwd: this.cliWorkspace }
        : {})
    }
    this.data.connectors.push(c)
    this.persist()
    return this.toPublic(c)
  }

  deleteConnector(id: string): void {
    const c = this.data.connectors.find((x) => x.id === id)
    if (!c) return
    if (c.source !== 'custom') throw new Error('Built-in and plugin connectors can be disabled but not deleted.')
    this.data.connectors = this.data.connectors.filter((x) => x.id !== id)
    this.persist()
  }

  setSystemPrompt(prompt: string): void {
    this.data.systemPrompt = prompt
    this.persist()
  }
}
