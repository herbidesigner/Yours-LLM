import type { ConnectorConfig, ConnectorKind, ModelListResult, ModelInfo } from '../../shared/types'
import type { Connector } from './types'
import { toModelInfo } from './types'
import { openaiConnector, openaiCompatibleConnector } from './openai'
import { anthropicConnector } from './anthropic'
import { geminiConnector, GEMINI_DEFAULT_MODELS } from './gemini'
import { cliConnector } from './cli'

const REGISTRY: Record<ConnectorKind, Connector> = {
  openai: openaiConnector,
  anthropic: anthropicConnector,
  gemini: geminiConnector,
  'openai-compatible': openaiCompatibleConnector,
  cli: cliConnector
}

const FALLBACK_MODELS: Partial<Record<ConnectorKind, string[]>> = {
  gemini: GEMINI_DEFAULT_MODELS
}

export function getConnector(kind: ConnectorKind): Connector {
  const c = REGISTRY[kind]
  if (!c) throw new Error(`Unknown connector kind: ${kind}`)
  return c
}

/** Lists models from the provider and merges in any manually configured model ids. */
export async function listModelsSafe(cfg: ConnectorConfig): Promise<ModelListResult> {
  const manual = toModelInfo(cfg.models ?? [])
  let remote: ModelInfo[] = []
  let error: string | undefined
  try {
    remote = await getConnector(cfg.kind).listModels(cfg)
  } catch (e) {
    error = (e as Error).message
    remote = toModelInfo(FALLBACK_MODELS[cfg.kind] ?? [])
  }
  const seen = new Set<string>()
  const models = [...manual, ...remote].filter((m) => {
    if (seen.has(m.id)) return false
    seen.add(m.id)
    return true
  })
  return { models, error }
}
