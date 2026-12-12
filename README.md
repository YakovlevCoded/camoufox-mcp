# camoufox-mcp

MCP server that gives an AI agent live control over a **Camoufox** browser: launch a real profile, look at the page, click, type, screenshot — the same workflow as [`@playwright/mcp`](https://github.com/microsoft/playwright-mcp), but for Camoufox.

```text
Why not playwright-mcp?  Playwright MCP drives a browser over CDP.
                         CDP exists only in Chromium.
                         Camoufox is a patched Firefox → Playwright speaks Juggler, not CDP.
                         So a Camoufox bridge has to own the browser process itself.
```

## Install

Nothing to build, plain ESM on Node ≥ 20:

```bash
# straight from GitHub
npx -y github:YakovlevCoded/camoufox-mcp

# or from a clone
git clone https://github.com/YakovlevCoded/camoufox-mcp
cd camoufox-mcp
npm install
node bin/camoufox-mcp.js
```

The first launch downloads the Camoufox build (~200 MB) and its geo database.

## Configure your MCP client

### opencode

`~/.config/opencode/opencode.json`:

```json
{
  "mcp": {
    "servers": {
      "camoufox-mcp": {
        "type": "local",
        "command": ["npx", "-y", "github:YakovlevCoded/camoufox-mcp"]
      }
    }
  }
}
```

### Claude Desktop

```json
{
  "mcpServers": {
    "camoufox-mcp": {
      "command": "npx",
      "args": ["-y", "github:YakovlevCoded/camoufox-mcp"]
    }
  }
}
```

## Tools

| Tool | What it does |
|---|---|
| `camoufox_launch` | Open a profile (`profile`, `url`, `headful`, `proxy`, `locale`, `fingerprint`). One browser at a time. |
| `camoufox_navigate` | Go to a URL. |
| `camoufox_snapshot` | Accessibility tree — text, buttons, links, open shadow DOM. Better than a screenshot for finding elements. |
| `camoufox_screenshot` | PNG on disk, returns the path. |
| `camoufox_click` | By CSS selector, ARIA role + name, visible text, or `x`/`y`. |
| `camoufox_type` | Focus a selector and fill it. |
| `camoufox_press_key` | `Enter`, `Escape`, `PageDown`, `Control+A`, … |
| `camoufox_evaluate` | Run JavaScript in the page. |
| `camoufox_count` | Count elements by selector. |
| `camoufox_tabs` | `list` / `select` / `new` / `close`. |
| `camoufox_close` | Close the browser. |

Typical loop:

```text
camoufox_launch   { profile: "youtube-main", url: "https://studio.youtube.com" }
camoufox_snapshot {}
camoufox_click    { role: "button", name: "Continue" }
camoufox_screenshot { name: "content" }
```

## Profiles

Named profiles live in `~/.camoufox-mcp/profiles/<name>` and are persistent: cookies, logins and storage survive restarts. Pass an absolute directory to `profile` to use an existing Camoufox profile in place.

Set `CAMOUFOX_MCP_PROFILES=/some/dir` to move the root.

Screenshots go to `$TMPDIR/camoufox-mcp` (override with `CAMOUFOX_MCP_SHOTS`).

## Custom launcher

The browser does not have to be launched by the built-in code. A launcher is one async function, so you can bring your own VPN, proxy rotator or device pinning:

```js
// my-launcher.mjs
import { Camoufox } from 'camoufox'

export default async function launch({ profile, profileDir, options }) {
  const context = await Camoufox({
    data_dir: profileDir,
    headless: !options.headful,
    locale: ['de-DE', 'en-US'],
    proxy: 'socks5://127.0.0.1:1080',
  })
  return { context, cleanup: async () => { /* release VPN, lock, etc. */ } }
}
```

```json
{
  "command": ["npx", "-y", "github:YakovlevCoded/camoufox-mcp", "--launcher", "./my-launcher.mjs"]
}
```

`context` must be a Playwright `BrowserContext` (Camoufox returns exactly that). `cleanup` runs on `camoufox_close` and on process exit.

## CLI

```text
camoufox-mcp [--launcher file] [--profiles-dir dir] [--profile name]
             [--url URL] [--headful] [--proxy url] [--locale de-DE] [--version]
```

`--profile` only sets the default for `camoufox_launch`; nothing opens until the client asks.

## Security

- `camoufox_evaluate` executes arbitrary JavaScript inside the page, and profiles contain live cookies. Treat the server as a local trusted component; stdio only, no network listener.
- Screenshots and profile directories are written to disk in plain form.
- Don't point it at profiles you don't own.

## Limitations

- Firefox/Camoufox only. Chromium profiles should use playwright-mcp.
- One browser per server process (one profile at a time). Run another server for a second profile.
- SOCKS5 with username/password is not supported: Firefox cannot authenticate to SOCKS at all. Terminate auth locally (e.g. a small forwarder on `127.0.0.1`) or use an HTTP proxy.
- Tested on macOS and Linux with Node 20/22/24.

## Prior art

Camoufox MCP servers already exist, for example
[whit3rabbit/camoufox-mcp](https://github.com/whit3rabbit/camoufox-mcp),
[RobithYusuf/mcp-camoufox](https://github.com/RobithYusuf/mcp-camoufox) and
[ehmo/gomoufox](https://github.com/ehmo/gomoufox).

This one is deliberately small: the same tool surface as Playwright MCP
(launch / snapshot / screenshot / click / type / evaluate), persistent named
profiles, and a single `--launcher` hook for plugging in your own VPN, proxy or
device pinning. If you need 100+ tools or a REST server, the projects above are
a better fit.

## License

MIT
