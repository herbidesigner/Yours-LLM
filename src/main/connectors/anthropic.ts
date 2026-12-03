import Anthropic from '@anthropic-ai/sdk'
import type { Connector } from './types'
import { normalizeMessages, requireKey } from './types'
import type { ModelInfo } from '../../shared/types'

function client(apiKey: string, baseUrl?: string): Anthropic {
  return new Anthropic({ apiKey, baseURL: baseUrl || undefined })
}

/** Official Anthropic API (Claude models). */
export const anthropicConnector: Connector = {
  async listModels(cfg) {
    const c = client(requireKey(cfg), cfg.baseUrl)
    const out: ModelInfo[] = []
    for await (const m of c.models.list({ limit: 100 })) {
      out.push({ id: m.id, label: (m as any).display_name || m.id })
    }
    return out
  },

  async chat(cfg, req, onDelta, signal) {
    const c = client(requireKey(cfg), cfg.baseUrl)
    const stream = c.messages.stream(
      {
        model: req.model,
        max_tokens: 8192,
        system: req.systemPrompt || undefined,
        messages: normalizeMessages(req.messages).map((m) => ({ role: m.role, content: m.content }))
      },
      { signal }
    )
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
        onDelta(ev.delta.text)
      }
    }
  },

  async test(cfg) {
    const models = await this.listModels(cfg)
    return `Connected. ${models.length} Claude models available.`
  }
}
