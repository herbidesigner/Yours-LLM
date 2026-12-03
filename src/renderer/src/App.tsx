import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { AppState, ChatMessage, ConnectorPublic, ModelListResult } from '../../shared/types'
import Settings from './Settings'

interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  source?: string
  error?: string
  streaming?: boolean
}

type ModelsState = Record<string, (ModelListResult & { loading?: boolean }) | undefined>

const SELECTION_KEY = 'omnideck.selection'
const SEP = '::'

function needsKey(c: ConnectorPublic): boolean {
  return (c.kind === 'openai' || c.kind === 'anthropic' || c.kind === 'gemini') && !c.hasApiKey
}

function uid(): string {
  return crypto.randomUUID()
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [models, setModels] = useState<ModelsState>({})
  const [selection, setSelection] = useState<string>(() => localStorage.getItem(SELECTION_KEY) ?? '')
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [activeRequest, setActiveRequest] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const loadModels = useCallback(async (connectors: ConnectorPublic[]) => {
    const targets = connectors.filter((c) => c.enabled && !needsKey(c))
    setModels((prev) => {
      const next: ModelsState = { ...prev }
      for (const c of targets) next[c.id] = { models: prev[c.id]?.models ?? [], loading: true }
      return next
    })
    await Promise.all(
      targets.map(async (c) => {
        const result = await window.api.listModels(c.id).catch((e) => ({ models: [], error: String(e) }))
        setModels((prev) => ({ ...prev, [c.id]: result }))
      })
    )
  }, [])

  const refreshState = useCallback(async () => {
    const s = await window.api.getState()
    setState(s)
    return s
  }, [])

  useEffect(() => {
    refreshState().then((s) => loadModels(s.connectors))
  }, [refreshState, loadModels])

  // Stream events from the main process.
  useEffect(() => {
    return window.api.onChatEvent((ev) => {
      setMessages((ms) =>
        ms.map((m) => {
          if (m.id !== ev.requestId) return m
          if (ev.type === 'delta') return { ...m, content: m.content + ev.text }
          if (ev.type === 'error') return { ...m, streaming: false, error: ev.message }
          return { ...m, streaming: false }
        })
      )
      if (ev.type !== 'delta') setActiveRequest((cur) => (cur === ev.requestId ? null : cur))
    })
  }, [])

  useEffect(() => {
    const el = listRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight
  }, [messages])

  const enabledConnectors = useMemo(() => state?.connectors.filter((c) => c.enabled) ?? [], [state])

  // Pick a sensible default model once lists arrive.
  useEffect(() => {
    const [cid, model] = selection.split(SEP)
    const valid = enabledConnectors.some((c) => c.id === cid && models[c.id]?.models.some((m) => m.id === model))
    if (valid) return
    for (const c of enabledConnectors) {
      const first = models[c.id]?.models[0]
      if (first) {
        setSelection(`${c.id}${SEP}${first.id}`)
        return
      }
    }
  }, [enabledConnectors, models, selection])

  useEffect(() => {
    if (selection) localStorage.setItem(SELECTION_KEY, selection)
  }, [selection])

  const [connectorId, model] = selection.split(SEP)
  const selectedConnector = state?.connectors.find((c) => c.id === connectorId)

  const send = async () => {
    const text = input.trim()
    if (!text || activeRequest || !selectedConnector || !model) return
    const history: ChatMessage[] = messages
      .filter((m) => !m.error && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }))
    history.push({ role: 'user', content: text })

    const requestId = uid()
    setMessages((ms) => [
      ...ms,
      { id: uid(), role: 'user', content: text },
      {
        id: requestId,
        role: 'assistant',
        content: '',
        source: `${selectedConnector.name} · ${model}`,
        streaming: true
      }
    ])
    setInput('')
    setActiveRequest(requestId)
    await window.api.sendChat({
      requestId,
      connectorId: selectedConnector.id,
      model,
      messages: history,
      systemPrompt: state?.systemPrompt || undefined
    })
  }

  const stop = () => {
    if (activeRequest) window.api.abortChat(activeRequest)
  }

  const newChat = () => {
    stop()
    setMessages([])
    inputRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  const hasAnyModel = enabledConnectors.some((c) => (models[c.id]?.models.length ?? 0) > 0)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◆</span> OmniDeck
        </div>
        <div className="picker">
          <select
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
            title="Choose a connector and model. You can switch models mid-conversation."
          >
            {!hasAnyModel && <option value="">No models available — open Settings</option>}
            {enabledConnectors.map((c) => {
              const m = models[c.id]
              return (
                <optgroup key={c.id} label={c.name}>
                  {needsKey(c) && (
                    <option disabled value={`${c.id}${SEP}__key`}>
                      Add an API key in Settings
                    </option>
                  )}
                  {m?.loading && !m.models.length && (
                    <option disabled value={`${c.id}${SEP}__loading`}>
                      Loading models…
                    </option>
                  )}
                  {!needsKey(c) && !m?.loading && !m?.models.length && (
                    <option disabled value={`${c.id}${SEP}__err`}>
                      {m?.error ? 'Unavailable — see Settings' : 'No models'}
                    </option>
                  )}
                  {m?.models.map((mod) => (
                    <option key={mod.id} value={`${c.id}${SEP}${mod.id}`}>
                      {mod.label}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
          <button
            className="icon"
            title="Refresh model lists"
            onClick={() => state && loadModels(state.connectors)}
          >
            ⟳
          </button>
        </div>
        <div className="actions">
          <button onClick={newChat}>New chat</button>
          <button onClick={() => setShowSettings(true)}>Settings</button>
        </div>
      </header>

      <main className="messages" ref={listRef}>
        {messages.length === 0 ? (
          <div className="empty">
            <h1>One app for every model</h1>
            <p>
              Pick a model at the top and start typing. Switch models at any point and the conversation
              carries over.
            </p>
            <ul>
              <li>
                <b>API keys:</b> add Gemini, OpenAI or Anthropic keys in Settings.
              </li>
              <li>
                <b>Subscriptions:</b> install Gemini CLI, Codex CLI or Claude Code, then click{' '}
                <i>Sign in</i> in Settings to use your Google, ChatGPT or Claude plan.
              </li>
              <li>
                <b>Plugins:</b> drop a JSON connector into the plugins folder to add any
                OpenAI-compatible API or CLI.
              </li>
            </ul>
            <button className="primary" onClick={() => setShowSettings(true)}>
              Open Settings
            </button>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.role === 'assistant' && <div className="source">{m.source}</div>}
              <div className="bubble">
                {m.role === 'user' ? (
                  <div className="plain">{m.content}</div>
                ) : (
                  <div className="md">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) => (
                          <a
                            href={href}
                            onClick={(e) => {
                              e.preventDefault()
                              if (href) window.api.openExternal(href)
                            }}
                          >
                            {children}
                          </a>
                        )
                      }}
                    >
                      {m.content || (m.streaming ? '…' : '')}
                    </ReactMarkdown>
                  </div>
                )}
                {m.error && <pre className="error">{m.error}</pre>}
              </div>
              {m.role === 'assistant' && !m.streaming && m.content && (
                <button className="copy" onClick={() => navigator.clipboard.writeText(m.content)}>
                  Copy
                </button>
              )}
            </div>
          ))
        )}
      </main>

      <footer className="composer">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={
            selectedConnector && model
              ? `Message ${model === 'default' ? selectedConnector.name : model}…  (Enter to send, Shift+Enter for new line)`
              : 'Select a model first'
          }
          rows={3}
          autoFocus
        />
        {activeRequest ? (
          <button className="danger" onClick={stop}>
            Stop
          </button>
        ) : (
          <button className="primary" onClick={send} disabled={!input.trim() || !model}>
            Send
          </button>
        )}
      </footer>

      {showSettings && state && (
        <Settings
          state={state}
          models={models}
          onClose={() => setShowSettings(false)}
          onChanged={async (reloadModelsFor) => {
            const s = await refreshState()
            if (reloadModelsFor) {
              const c = s.connectors.filter((x) => x.id === reloadModelsFor)
              await loadModels(c)
            }
          }}
        />
      )}
    </div>
  )
}
