#!/usr/bin/env node
/**
 * camoufox-mcp — Playwright-MCP-style browser control for Camoufox.
 *
 * Why this exists: Playwright MCP attaches to a browser over CDP, and CDP exists
 * only in Chromium. Camoufox is a patched Firefox that speaks Playwright's
 * Juggler protocol instead, so it can never attach to playwright-mcp. This
 * server owns the Camoufox context itself and exposes the same kind of tools.
 *
 * Transport: stdio, JSON-RPC 2.0, one message per line.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'

const SHOTS = process.env.CAMOUFOX_MCP_SHOTS || path.join(os.tmpdir(), 'camoufox-mcp')

const TOOLS = [
  {
    name: 'camoufox_launch',
    description:
      'Launch (or reuse) a Camoufox profile. One browser at a time: launching another profile closes the previous one.',
    inputSchema: {
      type: 'object',
      properties: {
        profile: { type: 'string', description: 'Profile name or absolute profile directory' },
        url: { type: 'string', description: 'Start URL' },
        headful: { type: 'boolean', description: 'Show the browser window (default: headless)' },
        proxy: { type: 'string', description: 'Proxy URL: http(s):// or socks5:// (no auth)' },
        locale: { type: 'string', description: 'Locale, e.g. de-DE' },
        fingerprint: { type: 'string', description: 'Path to a Camoufox fingerprint JSON' },
      },
      required: ['profile'],
    },
  },
  {
    name: 'camoufox_navigate',
    description: 'Navigate the active tab to a URL.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, settleMs: { type: 'number' } },
      required: ['url'],
    },
  },
  {
    name: 'camoufox_screenshot',
    description: 'Screenshot the page. Returns a PNG path you can open or read.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } } },
  },
  {
    name: 'camoufox_snapshot',
    description:
      'Accessibility tree of the page: text, buttons, links, including open shadow DOM. Cheaper and more robust than a screenshot for locating elements.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
  },
  {
    name: 'camoufox_click',
    description: 'Click by CSS selector, ARIA role+name, visible text, or coordinates.',
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        role: { type: 'string' },
        name: { type: 'string' },
        text: { type: 'string' },
        exact: { type: 'boolean' },
        x: { type: 'number' },
        y: { type: 'number' },
        settleMs: { type: 'number' },
      },
    },
  },
  {
    name: 'camoufox_type',
    description: 'Focus a field by CSS selector and fill it with text.',
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string' }, text: { type: 'string' } },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'camoufox_press_key',
    description: 'Press a key (Enter, Escape, PageDown, Control+A, …).',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
  },
  {
    name: 'camoufox_evaluate',
    description: 'Evaluate JavaScript in the page and return the result.',
    inputSchema: { type: 'object', properties: { js: { type: 'string' } }, required: ['js'] },
  },
  {
    name: 'camoufox_count',
    description: 'Count elements matching a CSS selector.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string' } }, required: ['selector'] },
  },
  {
    name: 'camoufox_tabs',
    description: 'List tabs, switch to one, open a new tab, or close a tab.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'select', 'new', 'close'] },
        index: { type: 'number' },
        url: { type: 'string' },
      },
    },
  },
  {
    name: 'camoufox_close',
    description: 'Close the browser and release the profile.',
    inputSchema: { type: 'object', properties: {} },
  },
]

export function startServer({ launch, name = 'camoufox-mcp', version = '0.1.0', defaultProfile = '' } = {}) {
  if (typeof launch !== 'function') throw new Error('startServer({ launch }) requires a launch function')

  let session = null
  let seq = 0
  const log = (...a) => console.error(`[${name}]`, ...a)

  const need = () => {
    if (!session) throw new Error('No browser: call camoufox_launch first')
    return session
  }

  async function closeSession() {
    if (!session) return
    const s = session
    session = null
    try { await s.context.close() } catch { /* ignore */ }
    try { await s.cleanup?.() } catch { /* ignore */ }
    log('closed', s.profile)
  }

  async function launchTool(args = {}) {
    const profile = String(args.profile || defaultProfile || '').trim()
    if (!profile) throw new Error('profile is required')
    if (session && session.profile === profile) {
      if (args.url) {
        await session.page.goto(String(args.url), { waitUntil: 'domcontentloaded', timeout: 90_000 })
        await session.page.waitForTimeout(4000)
      }
      return { reused: true, profile, url: session.page.url(), title: await session.page.title().catch(() => '') }
    }
    if (session) await closeSession()

    const explicitDir = path.isAbsolute(profile) && fs.existsSync(profile) && fs.statSync(profile).isDirectory()
    const { context, cleanup } = await launch({
      profile,
      profileDir: explicitDir ? profile : undefined,
      options: {
        headful: Boolean(args.headful),
        proxy: args.proxy,
        locale: args.locale,
        fingerprint: args.fingerprint,
      },
    })
    const page = context.pages()[0] || (await context.newPage())
    page.setDefaultTimeout(20_000)
    session = { profile, context, page, cleanup }

    if (args.url) {
      await page.goto(String(args.url), { waitUntil: 'domcontentloaded', timeout: 90_000 })
      await page.waitForTimeout(4000)
    }
    log('launched', profile)
    return { launched: true, profile, url: page.url(), title: await page.title().catch(() => '') }
  }

  async function screenshot(name = 'shot') {
    const s = need()
    fs.mkdirSync(SHOTS, { recursive: true })
    const file = path.join(SHOTS, `${String(++seq).padStart(3, '0')}-${String(name).replace(/[^\w.-]/g, '_')}.png`)
    await s.page.screenshot({ path: file, fullPage: false })
    return { file, url: s.page.url(), title: await s.page.title().catch(() => '') }
  }

  async function callTool(tool, args = {}) {
    switch (tool) {
      case 'camoufox_launch':
        return launchTool(args)

      case 'camoufox_navigate': {
        const s = need()
        await s.page.goto(String(args.url), { waitUntil: 'domcontentloaded', timeout: 90_000 })
        await s.page.waitForTimeout(Number(args.settleMs) || 4000)
        return { url: s.page.url(), title: await s.page.title().catch(() => '') }
      }

      case 'camoufox_screenshot':
        return screenshot(args.name)

      case 'camoufox_snapshot': {
        const s = need()
        const aria = await s.page.locator('body').ariaSnapshot().catch((e) => `<aria failed: ${e.message}>`)
        return {
          url: s.page.url(),
          title: await s.page.title().catch(() => ''),
          aria: String(aria).slice(0, Number(args.limit) || 9000),
        }
      }

      case 'camoufox_click': {
        const s = need()
        const p = s.page
        if (args.x !== undefined && args.y !== undefined) await p.mouse.click(Number(args.x), Number(args.y))
        else if (args.role) await p.getByRole(args.role, { name: args.name, exact: args.exact ?? false }).first().click()
        else if (args.text) await p.getByText(String(args.text), { exact: args.exact ?? false }).first().click()
        else if (args.selector) await p.locator(String(args.selector)).first().click()
        else throw new Error('need selector, role+name, text, or x/y')
        await p.waitForTimeout(Number(args.settleMs) || 1200)
        return { clicked: true, url: p.url() }
      }

      case 'camoufox_type': {
        const s = need()
        const loc = s.page.locator(String(args.selector)).first()
        await loc.click()
        await loc.fill(String(args.text))
        return { typed: true }
      }

      case 'camoufox_press_key': {
        await need().page.keyboard.press(String(args.key))
        return { pressed: args.key }
      }

      case 'camoufox_evaluate':
        return { result: await need().page.evaluate(String(args.js)) }

      case 'camoufox_count':
        return { count: await need().page.locator(String(args.selector)).count() }

      case 'camoufox_tabs': {
        const s = need()
        const pages = s.context.pages()
        if (args.action === 'list') {
          return {
            tabs: await Promise.all(pages.map(async (p, i) => ({
              index: i,
              url: p.url(),
              title: await p.title().catch(() => ''),
            }))),
          }
        }
        if (args.action === 'select') {
          const p = pages[Number(args.index) || 0]
          if (!p) throw new Error(`no tab at index ${args.index}`)
          await p.bringToFront()
          s.page = p
          return { selected: Number(args.index), url: p.url() }
        }
        if (args.action === 'new') {
          const p = await s.context.newPage()
          if (args.url) await p.goto(String(args.url), { waitUntil: 'domcontentloaded', timeout: 90_000 })
          s.page = p
          return { opened: true, url: p.url() }
        }
        if (args.action === 'close') {
          const idx = Number(args.index)
          const p = pages[idx]
          if (!p) throw new Error(`no tab at index ${args.index}`)
          await p.close()
          s.page = s.context.pages()[0] || (await s.context.newPage())
          return { closed: idx }
        }
        throw new Error('unknown tabs action')
      }

      case 'camoufox_close':
        await closeSession()
        return { closed: true }

      default:
        throw new Error(`unknown tool: ${tool}`)
    }
  }

  function reply(id, result, error) {
    const msg = error
      ? { jsonrpc: '2.0', id, error: { code: error.code ?? -32000, message: String(error.message ?? error) } }
      : { jsonrpc: '2.0', id, result }
    process.stdout.write(JSON.stringify(msg) + '\n')
  }

  async function handle(msg) {
    const { id, method, params } = msg
    if (method === 'initialize') {
      return reply(id, {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name, version },
      })
    }
    if (method === 'notifications/initialized' || method === 'initialized') return
    if (method === 'ping') return reply(id, {})
    if (method === 'tools/list') return reply(id, { tools: TOOLS })
    if (method === 'tools/call') {
      try {
        const data = await callTool(params?.name, params?.arguments || {})
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
      } catch (e) {
        return reply(id, { content: [{ type: 'text', text: `Error: ${e?.message || e}` }], isError: true })
      }
    }
    if (id !== undefined) reply(id, undefined, { code: -32601, message: `method not found: ${method}` })
  }

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    const t = line.trim()
    if (!t) return
    let msg
    try { msg = JSON.parse(t) } catch {
      log('bad json:', t.slice(0, 200))
      return
    }
    void handle(msg).catch((e) => {
      log('handler error:', e)
      if (msg?.id !== undefined) reply(msg.id, undefined, { message: String(e?.message || e) })
    })
  })
  rl.on('close', () => { void closeSession().finally(() => process.exit(0)) })

  const shutdown = () => { void closeSession().finally(() => process.exit(0)) }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  log('ready')
  return { close: closeSession }
}
