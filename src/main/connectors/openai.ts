import OpenAI from 'openai'
import type { Connector } from './types'
import { normalizeMessages, requireKey } from './types'
import type { ModelInfo } from '../../shared/types'

const NON_CHAT = /(embedding|tts|whisper|transcribe|audio|realtime|image|dall-e|moderation|search|babbage|davinci|sora)/i

function isChatModel(id: string): boolean {
  return /^(gpt-|o\d|chatgpt-)/i.test(id) && !NON_CHAT.test(id)
}

function client(apiKey: string, baseUrl?: string): OpenAI {
  return new OpenAI({ apiKey, baseURL: baseUrl || undefined })
}

/** Official OpenAI (ChatGPT models) via the Responses API. */
export const openaiConnector: Connector = {
  async listModels(cfg) {
    const c = client(requireKey(cfg), cfg.baseUrl)
    const out: ModelInfo[] = []
    for await (const m of c.models.list()) {
      if (isChatModel(m.id)) out.push({ id: m.id, label: m.id })
    }
    return out.sort((a, b) => b.id.localeCompare(a.id))
  },

  async chat(cfg, req, onDelta, signal) {
    const c = client(requireKey(cfg), cfg.baseUrl)
    const stream = await c.responses.create(
      {
        model: req.model,
        instructions: req.systemPrompt || undefined,
        input: normalizeMessages(req.messages).map((m) => ({ role: m.role, content: m.content })),
        stream: true
      },
      { signal }
    )
    for await (const ev of stream as AsyncIterable<any>) {
      if (ev.type === 'response.output_text.delta') onDelta(ev.delta)
      else if (ev.type === 'error') throw new Error(ev.message || 'OpenAI stream error')
      else if (ev.type === 'response.failed')
        throw new Error(ev.response?.error?.message || 'OpenAI response failed')
    }
  },

  async test(cfg) {
    const models = await this.listModels(cfg)
    return `Connected. ${models.length} chat models available.`
  }
}

/** Any OpenAI-compatible endpoint (Ollama, LM Studio, OpenRouter, Groq, Mistral, DeepSeek...). */
export const openaiCompatibleConnector: Connector = {
  async listModels(cfg) {
    if (!cfg.baseUrl) throw new Error('Set a Base URL for this connector.')
    const c = client(cfg.apiKey || 'not-needed', cfg.baseUrl)
    const out: ModelInfo[] = []
    for await (const m of c.models.list()) out.push({ id: m.id, label: m.id })
    return out.sort((a, b) => a.id.localeCompare(b.id))
  },

  async chat(cfg, req, onDelta, signal) {
    if (!cfg.baseUrl) throw new Error('Set a Base URL for this connector.')
    const c = client(cfg.apiKey || 'not-needed', cfg.baseUrl)
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = []
    if (req.systemPrompt) messages.push({ role: 'system', content: req.systemPrompt })
    for (const m of normalizeMessages(req.messages)) messages.push({ role: m.role, content: m.content })
    const stream = await c.chat.completions.create(
      { model: req.model, messages, stream: true },
      { signal }
    )
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content
      if (text) onDelta(text)
    }
  },

  async test(cfg) {
    const models = await this.listModels(cfg)
    return `Connected. ${models.length} models available.`
  }
}
