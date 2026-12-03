import { spawn, execFile } from 'child_process'
import fs from 'fs'
import type { Connector } from './types'
import { normalizeMessages, toModelInfo } from './types'
import type { ChatMessage, ConnectorConfig } from '../../shared/types'

// Only allow simple executable names/paths and model ids, since commands run through the shell.
const SAFE_COMMAND = /^[\w.\-:\\/ ]+$/
const SAFE_MODEL = /^[\w.\-:/@]+$/
const ANSI = /\x1B\[[0-?]*[ -/]*[@-~]/g

function quoteArg(arg: string): string {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg
}

function buildArgs(cfg: ConnectorConfig, model: string): string[] {
  const args = [...(cfg.args ?? [])]
  if (model && model !== 'default') {
    if (!SAFE_MODEL.test(model)) throw new Error(`Invalid model name: ${model}`)
    for (const a of cfg.modelArgs ?? []) args.push(a.split('{model}').join(model))
  }
  return args
}

/** CLIs take a single prompt, so multi-turn history is flattened into a transcript. */
function buildPrompt(messages: ChatMessage[], systemPrompt?: string): string {
  const msgs = normalizeMessages(messages)
  if (msgs.length === 1 && !systemPrompt) return msgs[0].content
  const parts: string[] = []
  if (systemPrompt) parts.push(`[System instructions]\n${systemPrompt}`)
  if (msgs.length > 1) {
    parts.push('[Conversation so far]')
    for (const m of msgs.slice(0, -1)) {
      parts.push(`${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    }
    parts.push('[Reply to the latest user message]')
  }
  parts.push(msgs[msgs.length - 1]?.content ?? '')
  return parts.join('\n\n')
}

function killTree(pid: number | undefined): void {
  if (!pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => {})
  } else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* already exited */
    }
  }
}

export function resolveCommand(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const finder = process.platform === 'win32' ? 'where' : 'which'
    execFile(finder, [command], { windowsHide: true }, (err, stdout) => {
      if (err) reject(new Error(`"${command}" was not found on PATH.`))
      else resolve(stdout.split(/\r?\n/)[0].trim())
    })
  })
}

/**
 * Runs an official vendor CLI (Gemini CLI, Codex CLI, Claude Code...) as a subprocess.
 * The user signs into the CLI with their own subscription; OmniDeck never touches the tokens.
 */
export const cliConnector: Connector = {
  async listModels(cfg) {
    return toModelInfo(cfg.models?.length ? cfg.models : ['default'])
  },

  chat(cfg, req, onDelta, signal) {
    return new Promise<void>((resolve, reject) => {
      const command = (cfg.command || '').trim()
      if (!command || !SAFE_COMMAND.test(command)) {
        reject(new Error(`Invalid or missing command for "${cfg.name}".`))
        return
      }
      let args: string[]
      try {
        args = buildArgs(cfg, req.model)
      } catch (e) {
        reject(e)
        return
      }
      const cwd = cfg.cwd && fs.existsSync(cfg.cwd) ? cfg.cwd : undefined
      const commandLine = [quoteArg(command), ...args.map(quoteArg)].join(' ')

      const child = spawn(commandLine, {
        cwd,
        shell: true,
        windowsHide: true,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', TERM: 'dumb' }
      })

      let stderr = ''
      let finished = false
      const finish = (err?: Error) => {
        if (finished) return
        finished = true
        signal.removeEventListener('abort', onAbort)
        if (err) reject(err)
        else resolve()
      }
      const onAbort = () => {
        killTree(child.pid)
        finish()
      }
      signal.addEventListener('abort', onAbort)

      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => onDelta(chunk.replace(ANSI, '')))
      child.stderr.on('data', (chunk: string) => {
        stderr = (stderr + chunk.replace(ANSI, '')).slice(-4000)
      })
      child.on('error', (err) => finish(err))
      child.on('close', (code) => {
        if (signal.aborted) return finish()
        if (code === 0) return finish()
        const hint = /not recognized|not found|ENOENT/i.test(stderr)
          ? `\n\n"${command}" is not installed or not on PATH. ${cfg.installHint ?? ''}`
          : /login|auth|sign in|unauthori[sz]ed|credential/i.test(stderr)
            ? `\n\nYou may need to sign in: use the "Sign in" button for this connector in Settings.`
            : ''
        finish(new Error(`${command} exited with code ${code}.\n${stderr.trim()}${hint}`))
      })

      child.stdin.on('error', () => {
        /* process may exit before reading stdin */
      })
      child.stdin.end(buildPrompt(req.messages, req.systemPrompt))
    })
  },

  async test(cfg) {
    const command = (cfg.command || '').trim()
    if (!command) throw new Error('No command configured.')
    try {
      const path = await resolveCommand(command)
      return `Found ${command} at ${path}. If chats fail, click "Sign in" to log in with your subscription.`
    } catch (e) {
      throw new Error(`${(e as Error).message} ${cfg.installHint ?? ''}`)
    }
  }
}

/** Opens a visible terminal running the CLI's login command. */
export function openLoginTerminal(cfg: ConnectorConfig): void {
  const login = (cfg.loginCommand || cfg.command || '').trim()
  if (!login || !SAFE_COMMAND.test(login)) throw new Error('No valid sign-in command for this connector.')
  if (process.platform !== 'win32') throw new Error('Sign-in terminal is only implemented on Windows.')
  const cwd = cfg.cwd && fs.existsSync(cfg.cwd) ? cfg.cwd : undefined
  const child = spawn('cmd.exe', ['/c', `start "OmniDeck sign-in: ${cfg.name.replace(/"/g, '')}" cmd /k ${login}`], {
    cwd,
    detached: true,
    windowsVerbatimArguments: true,
    stdio: 'ignore'
  })
  child.unref()
}
