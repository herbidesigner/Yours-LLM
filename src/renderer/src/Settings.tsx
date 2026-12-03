import { useEffect, useState } from 'react'
import type { AppState, ConnectorKind, ConnectorPublic, ModelListResult } from '../../shared/types'

interface Props {
  state: AppState
  models: Record<string, ModelListResult | undefined>
  onClose: () => void
  onChanged: (reloadModelsFor?: string) => Promise<void>
}

const KIND_LABEL: Record<ConnectorKind, string> = {
  gemini: 'Gemini API',
  openai: 'OpenAI API',
  anthropic: 'Anthropic API',
  'openai-compatible': 'OpenAI-compatible API',
  cli: 'Official CLI (subscription)'
}

const lines = (v?: string[]) => (v ?? []).join('\n')
const parseLines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
const parseList = (s: string) =>
  s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)

export default function Settings({ state, models, onClose, onChanged }: Props) {
  const [selectedId, setSelectedId] = useState<string>(state.connectors[0]?.id ?? 'general')
  const selected = state.connectors.find((c) => c.id === selectedId)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const add = async (kind: ConnectorKind) => {
    const c = await window.api.addConnector(kind)
    await onChanged()
    setSelectedId(c.id)
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings">
        <aside>
          <div
            className={`nav-item ${selectedId === 'general' ? 'active' : ''}`}
            onClick={() => setSelectedId('general')}
          >
            General
          </div>
          <div className="nav-title">Connectors</div>
          {state.connectors.map((c) => (
            <div
              key={c.id}
              className={`nav-item ${selectedId === c.id ? 'active' : ''} ${c.enabled ? '' : 'muted'}`}
              onClick={() => setSelectedId(c.id)}
            >
              <span className={`dot ${status(c, models[c.id])}`} />
              {c.name}
            </div>
          ))}
          <div className="nav-title">Add connector</div>
          <button className="small" onClick={() => add('openai-compatible')}>
            + OpenAI-compatible API
          </button>
          <button className="small" onClick={() => add('cli')}>
            + CLI tool
          </button>
          <button className="small" onClick={() => window.api.openPluginsFolder()}>
            Open plugins folder
          </button>
        </aside>
        <section>
          <button className="close icon" onClick={onClose} title="Close (Esc)">
            ✕
          </button>
          {selectedId === 'general' || !selected ? (
            <General state={state} onChanged={onChanged} />
          ) : (
            <ConnectorEditor
              key={selected.id}
              connector={selected}
              models={models[selected.id]}
              onChanged={onChanged}
              onDeleted={() => setSelectedId('general')}
            />
          )}
        </section>
      </div>
    </div>
  )
}

function status(c: ConnectorPublic, m?: ModelListResult): string {
  if (!c.enabled) return 'off'
  if (c.kind !== 'cli' && c.kind !== 'openai-compatible' && !c.hasApiKey) return 'warn'
  if (m?.error) return 'warn'
  return 'ok'
}

function General({ state, onChanged }: { state: AppState; onChanged: () => Promise<void> }) {
  const [prompt, setPrompt] = useState(state.systemPrompt)
  const [saved, setSaved] = useState(false)
  return (
    <div className="editor">
      <h2>General</h2>
      <label>
        System prompt (sent to every model)
        <textarea
          rows={6}
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value)
            setSaved(false)
          }}
          placeholder="e.g. You are a concise, helpful assistant."
        />
      </label>
      <div className="row">
        <button
          className="primary"
          onClick={async () => {
            await window.api.setSystemPrompt(prompt)
            await onChanged()
            setSaved(true)
          }}
        >
          Save
        </button>
        {saved && <span className="ok-text">Saved</span>}
      </div>
      <h3>Plugins</h3>
      <p className="hint">
        Connector plugins are JSON files in <code>{state.pluginsDir}</code>. Drop a file there and restart
        OmniDeck. See <code>README.txt</code> in that folder for the format.
      </p>
      <button onClick={() => window.api.openPluginsFolder()}>Open plugins folder</button>
    </div>
  )
}

function ConnectorEditor({
  connector: c,
  models,
  onChanged,
  onDeleted
}: {
  connector: ConnectorPublic
  models?: ModelListResult
  onChanged: (reloadModelsFor?: string) => Promise<void>
  onDeleted: () => void
}) {
  const [name, setName] = useState(c.name)
  const [enabled, setEnabled] = useState(c.enabled)
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(c.baseUrl ?? '')
  const [command, setCommand] = useState(c.command ?? '')
  const [args, setArgs] = useState(lines(c.args))
  const [modelArgs, setModelArgs] = useState(lines(c.modelArgs))
  const [cwd, setCwd] = useState(c.cwd ?? '')
  const [loginCommand, setLoginCommand] = useState(c.loginCommand ?? '')
  const [modelList, setModelList] = useState((c.models ?? []).join(', '))
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const isCli = c.kind === 'cli'
  const usesKey = !isCli
  const readOnly = c.source === 'plugin'

  const save = async (extra: { apiKey?: string } = {}) => {
    setBusy(true)
    try {
      await window.api.saveConnector({
        id: c.id,
        enabled,
        ...(readOnly
          ? {}
          : {
              name,
              baseUrl: baseUrl.trim() || undefined,
              command: command.trim() || undefined,
              args: parseLines(args),
              modelArgs: parseLines(modelArgs),
              cwd: cwd.trim() || undefined,
              loginCommand: loginCommand.trim() || undefined,
              models: parseList(modelList)
            }),
        ...extra
      })
      await onChanged(c.id)
      setResult({ ok: true, message: 'Saved.' })
    } catch (e) {
      setResult({ ok: false, message: String(e) })
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    setResult(null)
    try {
      setResult(await window.api.testConnector(c.id))
      await onChanged(c.id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="editor">
      <h2>{c.name}</h2>
      <div className="meta">
        {KIND_LABEL[c.kind]} · {c.source}
      </div>
      {c.description && <p className="hint">{linkify(c.description)}</p>}

      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Enabled
      </label>

      {!readOnly && (
        <label>
          Display name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}

      {usesKey && (
        <label>
          API key {c.hasApiKey && <span className="ok-text">(saved, encrypted)</span>}
          <div className="row">
            <input
              type="password"
              value={apiKey}
              placeholder={c.hasApiKey ? '•••••••• (leave empty to keep)' : 'Paste your API key'}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <button
              disabled={!apiKey.trim() || busy}
              onClick={async () => {
                await save({ apiKey: apiKey.trim() })
                setApiKey('')
              }}
            >
              Save key
            </button>
            {c.hasApiKey && (
              <button className="danger" disabled={busy} onClick={() => save({ apiKey: '' })}>
                Remove
              </button>
            )}
          </div>
        </label>
      )}

      {usesKey && !readOnly && (
        <label>
          Base URL {c.kind !== 'openai-compatible' && <span className="hint">(optional, for proxies)</span>}
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…" />
        </label>
      )}

      {isCli && (
        <>
          {c.installHint && <p className="hint">{c.installHint}</p>}
          <label>
            Command
            <input
              value={command}
              disabled={readOnly}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="e.g. gemini"
            />
          </label>
          <div className="grid2">
            <label>
              Arguments (one per line; prompt is sent on stdin)
              <textarea rows={4} value={args} disabled={readOnly} onChange={(e) => setArgs(e.target.value)} />
            </label>
            <label>
              Model arguments (<code>{'{model}'}</code> is replaced)
              <textarea
                rows={4}
                value={modelArgs}
                disabled={readOnly}
                onChange={(e) => setModelArgs(e.target.value)}
              />
            </label>
          </div>
          <label>
            Working folder (where the agent runs)
            <input value={cwd} disabled={readOnly} onChange={(e) => setCwd(e.target.value)} />
          </label>
          <label>
            Sign-in command
            <input
              value={loginCommand}
              disabled={readOnly}
              onChange={(e) => setLoginCommand(e.target.value)}
              placeholder="e.g. codex login"
            />
          </label>
        </>
      )}

      {!readOnly && (
        <label>
          {isCli ? 'Models (comma separated; "default" uses the CLI default)' : 'Extra model ids (optional, comma separated)'}
          <input value={modelList} onChange={(e) => setModelList(e.target.value)} />
        </label>
      )}

      <div className="row">
        <button className="primary" disabled={busy} onClick={() => save()}>
          Save
        </button>
        <button disabled={busy} onClick={test}>
          Test connection
        </button>
        {isCli && (
          <button
            disabled={busy}
            onClick={() =>
              window.api
                .loginConnector(c.id)
                .catch((e) => setResult({ ok: false, message: String(e) }))
            }
          >
            Sign in (opens terminal)
          </button>
        )}
        {c.source === 'custom' && (
          <button
            className="danger"
            onClick={async () => {
              await window.api.deleteConnector(c.id)
              await onChanged()
              onDeleted()
            }}
          >
            Delete
          </button>
        )}
      </div>

      {result && <pre className={result.ok ? 'result ok' : 'result error'}>{result.message}</pre>}
      {models?.error && !result && <pre className="result error">{models.error}</pre>}
      {models && models.models.length > 0 && (
        <p className="hint">
          {models.models.length} model(s): {models.models.slice(0, 12).map((m) => m.id).join(', ')}
          {models.models.length > 12 ? ', …' : ''}
        </p>
      )}
      {readOnly && <p className="hint">This connector comes from a plugin file. Edit the JSON file to change it.</p>}
    </div>
  )
}

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={i}
        href={part}
        onClick={(e) => {
          e.preventDefault()
          window.api.openExternal(part)
        }}
      >
        {part}
      </a>
    ) : (
      part
    )
  )
}
