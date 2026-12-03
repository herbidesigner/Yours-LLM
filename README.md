# ◆ OmniDeck

**A free, open-source Windows desktop app that puts Gemini, ChatGPT, Claude and any other LLM in one window, using pluggable connectors.**

- 🔌 **Connectors and plugins.** Every model provider is a connector. Add more by dropping a JSON file into the plugins folder, or write a new connector type in TypeScript.
- 💳 **Your subscriptions *or* API keys.** Use your Google, ChatGPT or Claude plan through each vendor's **official CLI**, or pay per use with API keys.
- 🔀 **Switch models mid-conversation.** The chat history carries over when you change model.
- ⚡ **Streaming responses**, Markdown rendering, code blocks, tables.
- 🔒 **Keys stay on your PC.** They're encrypted with Windows DPAPI (Electron `safeStorage`) and only used by the main process. The UI never sees them.
- 🦙 **Local models** through Ollama, LM Studio, or any OpenAI-compatible server.

---

## How the three big providers connect

| Provider | API-key connector | Subscription connector (official CLI) |
|---|---|---|
| **Google Gemini** | `Gemini (API key)` → Interactions API. [Get a key](https://aistudio.google.com/apikey) | `Gemini CLI` → sign in with your Google account |
| **OpenAI ChatGPT** | `ChatGPT / OpenAI (API key)` → Responses API | `Codex CLI` → `codex login` with your ChatGPT account |
| **Anthropic Claude** | `Claude / Anthropic (API key)` → Messages API | `Claude Code` → sign in with your Claude account |

> **Why go through the CLIs for subscriptions?** ChatGPT Plus/Pro, Claude Pro/Max and Google AI plans don't come with a public API. Pulling cookies or OAuth tokens out of those products and reusing them in a third-party app breaks the providers' terms of service and can get your account banned. OmniDeck never does that. It runs the vendor's **own** CLI as a subprocess. You sign in to that CLI yourself, and OmniDeck only reads what the CLI prints.

The CLIs are full agents (they can read and write files, run tools, use MCP servers, etc.). Each one runs inside its own **working folder**, which you can change per connector in Settings. The default is `%APPDATA%\omnideck\cli-workspace`.

## Download

Grab the latest Windows build from **[Releases](https://github.com/herbidesigner/Yours-LLM/releases/latest)**:

- `OmniDeck-Setup-x.y.z.exe`: installer (Start menu shortcut, uninstaller)
- `OmniDeck-Portable-x.y.z.exe`: single file, no install needed

> The builds are not code-signed yet, so Windows SmartScreen may warn you. Click **More info → Run anyway**.

## Quick start (development)

Requirements: **Windows 10/11** and **Node.js 20+**.

```powershell
git clone https://github.com/herbidesigner/Yours-LLM.git
cd Yours-LLM
npm install
npm run dev
```

> If PowerShell blocks `npm` ("running scripts is disabled"), use `npm.cmd` instead, or run
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### Build a Windows installer

```powershell
npm run dist
```

The NSIS installer and a portable `.exe` are written to `release/`.

### Publishing a release

Releases are built automatically by GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)):

```powershell
npm version patch          # bumps package.json and creates a tag like v0.1.1
git push --follow-tags     # CI builds the installers and publishes the GitHub Release
```

Every push to `main` and every pull request is also type-checked and built. The installers are attached to the workflow run as artifacts.

## Setting up providers

1. Open **Settings** (top right).
2. **API keys:** select a provider, paste the key, click **Save key**, then **Test connection**. The model list is fetched live from the provider.
3. **Subscriptions:** install the CLIs you want:
   ```powershell
   npm install -g @google/gemini-cli        # Gemini CLI
   npm install -g @openai/codex             # Codex CLI (ChatGPT)
   npm install -g @anthropic-ai/claude-code # Claude Code
   ```
   Then click **Sign in (opens terminal)** on that connector and finish the login in the terminal window that opens.
4. Pick a model from the dropdown at the top and start chatting.

Environment variables `GEMINI_API_KEY` / `GOOGLE_API_KEY`, `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` also work as fallbacks for the built-in connectors.

## Plugins

Plugins are JSON files in `%APPDATA%\omnideck\plugins\` (**Settings → Open plugins folder**). Restart OmniDeck after adding one.

**OpenAI-compatible API** (OpenRouter, Groq, Together, Mistral, DeepSeek, LM Studio, vLLM…):

```json
{
  "id": "openrouter",
  "name": "OpenRouter",
  "kind": "openai-compatible",
  "baseUrl": "https://openrouter.ai/api/v1",
  "description": "Hundreds of models via one key."
}
```

**Any CLI** that reads a prompt on stdin and prints the answer on stdout:

```json
{
  "id": "my-agent",
  "name": "My local agent",
  "kind": "cli",
  "command": "my-agent",
  "args": ["--non-interactive"],
  "modelArgs": ["--model", "{model}"],
  "models": ["default", "fast", "smart"],
  "loginCommand": "my-agent login",
  "installHint": "pip install my-agent"
}
```

API keys are never stored in plugin files. You enter them in Settings, where they're encrypted.

> ⚠️ `cli` plugins run programs on your computer. Only install plugins you trust.

## Architecture

```
src/
├─ shared/types.ts           # Types shared by all processes
├─ main/                     # Electron main process (Node.js)
│  ├─ index.ts               # Window, IPC, chat streaming
│  ├─ store.ts               # Settings, DPAPI-encrypted keys, plugin loading
│  └─ connectors/
│     ├─ types.ts            # Connector interface
│     ├─ registry.ts         # kind → connector
│     ├─ openai.ts           # OpenAI (Responses API) + OpenAI-compatible
│     ├─ anthropic.ts        # Anthropic Messages API
│     ├─ gemini.ts           # Gemini Interactions API
│     └─ cli.ts              # Official vendor CLIs as subprocesses
├─ preload/index.ts          # Safe, typed bridge (contextIsolation + sandbox)
└─ renderer/                 # React UI
   └─ src/ App.tsx, Settings.tsx, styles.css
```

### Adding a new connector type in code

1. Implement the `Connector` interface (`listModels`, `chat`, `test`) in `src/main/connectors/yourthing.ts`.
2. Add your kind to `ConnectorKind` in `src/shared/types.ts`.
3. Register it in `src/main/connectors/registry.ts`.

## Roadmap ideas

- Saved conversation history and search
- File / image attachments
- Side-by-side comparison (one prompt → many models)
- JSON-event parsing for the CLIs (show tool calls and thinking)
- MCP tool support for the API connectors

## License

[MIT](LICENSE). Free to use, modify and distribute.

*OmniDeck is not affiliated with Google, OpenAI or Anthropic. Gemini, ChatGPT and Claude are trademarks of their respective owners.*
