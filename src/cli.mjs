import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { startServer } from './server.mjs'
import { launch as defaultLaunch } from './launch.mjs'

function parse(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { out._.push(a); continue }
    const key = a.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) out[key] = true
    else { out[key] = next; i++ }
  }
  return out
}

const args = parse(process.argv.slice(2))

if (args.help || args.h) {
  console.log(`camoufox-mcp — MCP control for Camoufox profiles

Usage:
  camoufox-mcp [--launcher ./my-launcher.mjs] [--profile name] [--url URL] [--headful]

Options:
  --launcher <file>   Custom launcher module (default: built-in Camoufox launcher)
  --profiles-dir <d>  Where named profiles live (default: ~/.camoufox-mcp/profiles)
  --profile <name>    Profile opened by the first camoufox_launch call
  --url <url>         Start URL
  --headful           Show the browser window
  --proxy <url>       http(s):// or socks5:// (no auth)
  --locale <locale>   e.g. de-DE
  --version           Print version

Transport is stdio JSON-RPC; stdout carries only protocol messages.`)
  process.exit(0)
}

if (args.version) {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  console.log(pkg.version)
  process.exit(0)
}

async function loadLauncher() {
  if (!args.launcher) return defaultLaunch
  const file = path.resolve(process.cwd(), String(args.launcher))
  if (!fs.existsSync(file)) throw new Error(`launcher not found: ${file}`)
  const mod = await import(pathToFileURL(file).href)
  const fn = mod.default || mod.launch
  if (typeof fn !== 'function') throw new Error(`launcher ${file} must export a default function`)
  return fn
}

const launch = await loadLauncher()

// --profile only sets the default for camoufox_launch; nothing is opened until
// the client asks for it, so idle MCP connections cost nothing.
startServer({ launch, defaultProfile: args.profile ? String(args.profile) : '' })
