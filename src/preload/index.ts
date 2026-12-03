import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AppState,
  ChatEvent,
  ChatRequest,
  ConnectorKind,
  ConnectorPublic,
  ConnectorUpdate,
  ModelListResult
} from '../shared/types'

const api = {
  getState: (): Promise<AppState> => ipcRenderer.invoke('state:get'),
  saveConnector: (update: ConnectorUpdate): Promise<ConnectorPublic> =>
    ipcRenderer.invoke('connector:save', update),
  addConnector: (kind: ConnectorKind): Promise<ConnectorPublic> => ipcRenderer.invoke('connector:add', kind),
  deleteConnector: (id: string): Promise<void> => ipcRenderer.invoke('connector:delete', id),
  listModels: (id: string): Promise<ModelListResult> => ipcRenderer.invoke('connector:models', id),
  testConnector: (id: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('connector:test', id),
  loginConnector: (id: string): Promise<void> => ipcRenderer.invoke('connector:login', id),
  setSystemPrompt: (prompt: string): Promise<void> => ipcRenderer.invoke('settings:systemPrompt', prompt),
  openPluginsFolder: (): Promise<string> => ipcRenderer.invoke('plugins:open'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('external:open', url),
  sendChat: (req: ChatRequest): Promise<void> => ipcRenderer.invoke('chat:send', req),
  abortChat: (requestId: string): Promise<void> => ipcRenderer.invoke('chat:abort', requestId),
  onChatEvent: (cb: (ev: ChatEvent) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, ev: ChatEvent) => cb(ev)
    ipcRenderer.on('chat:event', handler)
    return () => {
      ipcRenderer.removeListener('chat:event', handler)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
