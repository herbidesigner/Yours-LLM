import { GoogleGenAI } from '@google/genai'
import type { Connector } from './types'
import { normalizeMessages, requireKey } from './types'
import type { ModelInfo } from '../../shared/types'

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta'
const NON_CHAT = /(embedding|tts|image|banana|live|transcribe|omni|aqa|veo|imagen|lyria)/i

/** Fallback list used when the model list endpoint can't be reached. */
export const GEMINI_DEFAULT_MODELS = ['gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']

/** Official Gemini API, using the Interactions API with client-side (stateless) history. */
export const geminiConnector: Connector = {
  async listModels(cfg) {
    const key = requireKey(cfg)
    const res = await fetch(`${cfg.baseUrl || API_BASE}/models?pageSize=1000`, {
      headers: { 'x-goog-api-key': key }
    })
    if (!res.ok) throw new Error(`Gemini model list failed: HTTP ${res.status} ${await res.text()}`)
    const body = (await res.json()) as { models?: any[] }
    const out: ModelInfo[] = []
    for (const m of body.models ?? []) {
      const id = String(m.name || '').replace(/^models\//, '')
      if (!/^(gemini|gemma)/.test(id) || NON_CHAT.test(id)) continue
      out.push({ id, label: m.displayName ? `${m.displayName} (${id})` : id })
    }
    return out
  },

  async chat(cfg, req, onDelta, signal) {
    const ai = new GoogleGenAI({ apiKey: requireKey(cfg) })
    const input = normalizeMessages(req.messages).map((m) => ({
      type: m.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: m.content }]
    }))
    const stream = await ai.interactions.create({
      model: req.model,
      input,
      system_instruction: req.systemPrompt || undefined,
      stream: true,
      store: false
    } as any)
    for await (const ev of stream as unknown as AsyncIterable<any>) {
      if (signal.aborted) {
        ;(stream as any).controller?.abort?.()
        break
      }
      if (ev.event_type === 'step.delta' && ev.delta?.type === 'text') onDelta(ev.delta.text)
      else if (ev.event_type === 'error') throw new Error(ev.error?.message || 'Gemini stream error')
    }
  },

  async test(cfg) {
    const models = await this.listModels(cfg)
    return `Connected. ${models.length} Gemini models available.`
  }
}
