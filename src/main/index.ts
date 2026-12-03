import { app, BrowserWindow, ipcMain, shell } from 'electron'
import path from 'path'
import { Store } from './store'
import { getConnector, listModelsSafe } from './connectors/registry'
import { openLoginTerminal } from './connectors/cli'
import type { ChatEvent, ChatRequest, ConnectorKind, ConnectorUpdate } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let store: Store
const activeRequests = new Map<string, AbortController>()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    title: 'OmniDeck',
    backgroundColor: '#0f1117',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Open external links in the user's browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url !== mainWindow?.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:\/\//.test(url)) shell.openExternal(url)
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function send(ev: ChatEvent): void {
  mainWindow?.webContents.send('chat:event', ev)
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => store.getState())
  ipcMain.handle('connector:save', (_e, update: ConnectorUpdate) => store.saveConnector(update))
  ipcMain.handle('connector:add', (_e, kind: ConnectorKind) => store.addConnector(kind))
  ipcMain.handle('connector:delete', (_e, id: string) => store.deleteConnector(id))
  ipcMain.handle('connector:models', (_e, id: string) => listModelsSafe(store.getConnector(id)))
  ipcMain.handle('connector:test', async (_e, id: string) => {
    const cfg = store.getConnector(id)
    try {
      return { ok: true, message: await getConnector(cfg.kind).test(cfg) }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  })
  ipcMain.handle('connector:login', (_e, id: string) => openLoginTerminal(store.getConnector(id)))
  ipcMain.handle('settings:systemPrompt', (_e, prompt: string) => store.setSystemPrompt(prompt))
  ipcMain.handle('plugins:open', () => shell.openPath(store.pluginsDir))
  ipcMain.handle('external:open', (_e, url: string) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
  })

  ipcMain.handle('chat:send', (_e, req: ChatRequest) => {
    const controller = new AbortController()
    activeRequests.set(req.requestId, controller)
    ;(async () => {
      try {
        const cfg = store.getConnector(req.connectorId)
        if (!cfg.enabled) throw new Error(`"${cfg.name}" is disabled. Enable it in Settings.`)
        await getConnector(cfg.kind).chat(
          cfg,
          req,
          (text) => send({ type: 'delta', requestId: req.requestId, text }),
          controller.signal
        )
        send({ type: 'done', requestId: req.requestId })
      } catch (e) {
        if (controller.signal.aborted) send({ type: 'done', requestId: req.requestId })
        else send({ type: 'error', requestId: req.requestId, message: (e as Error).message || String(e) })
      } finally {
        activeRequests.delete(req.requestId)
      }
    })()
  })

  ipcMain.handle('chat:abort', (_e, requestId: string) => {
    activeRequests.get(requestId)?.abort()
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('org.omnideck.app')
    store = new Store()
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    for (const c of activeRequests.values()) c.abort()
    if (process.platform !== 'darwin') app.quit()
  })
}
