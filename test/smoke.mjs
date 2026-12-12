#!/usr/bin/env node
/**
 * Protocol smoke test: starts the server, checks initialize + tools/list.
 * Add --live to also launch a throwaway profile, screenshot about:blank and close.
 *
 *   node test/smoke.mjs
 *   node test/smoke.mjs --live
 */
import { spawn } from 'node:child_process'
import readline from 'node:readline'

const live = process.argv.includes('--live')
const proc = spawn(process.execPath, ['bin/camoufox-mcp.js'], { stdio: ['pipe', 'pipe', 'inherit'] })
const lines = readline.createInterface({ input: proc.stdout })

let id = 0
const pending = new Map()
lines.on('line', (line) => {
  const msg = JSON.parse(line)
  const resolve = pending.get(msg.id)
  if (resolve) { pending.delete(msg.id); resolve(msg) }
})

function rpc(method, params) {
  const msgId = ++id
  const promise = new Promise((resolve, reject) => {
    pending.set(msgId, resolve)
    setTimeout(() => reject(new Error(`timeout: ${method}`)), 180_000).unref()
  })
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: msgId, method, params }) + '\n')
  return promise
}

const init = await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'smoke', version: '1' },
})
if (init.result?.serverInfo?.name !== 'camoufox-mcp') throw new Error(`bad serverInfo: ${JSON.stringify(init)}`)

const list = await rpc('tools/list', {})
const names = list.result.tools.map((t) => t.name)
console.log(`ok: initialize, ${names.length} tools`)
console.log(names.join(', '))

if (live) {
  const launched = await rpc('tools/call', {
    name: 'camoufox_launch',
    arguments: { profile: 'smoke-' + Date.now(), url: 'about:blank' },
  })
  if (launched.result?.isError) throw new Error(launched.result.content[0].text)
  console.log('ok: launch', launched.result.content[0].text.slice(0, 120))

  const shot = await rpc('tools/call', { name: 'camoufox_screenshot', arguments: { name: 'smoke' } })
  if (shot.result?.isError) throw new Error(shot.result.content[0].text)
  console.log('ok: screenshot', JSON.parse(shot.result.content[0].text).file)

  const closed = await rpc('tools/call', { name: 'camoufox_close', arguments: {} })
  if (closed.result?.isError) throw new Error(closed.result.content[0].text)
  console.log('ok: close')
}

proc.stdin.end()
proc.kill()
