/**
 * Default launcher: opens a Camoufox persistent profile.
 *
 * A launcher is any async function with this shape, so you can plug your own
 * network/fingerprint logic (VPN, proxy rotator, device pinning) without
 * touching the MCP server:
 *
 *   export default async function launch({ profile, profileDir, options }) {
 *     const context = await Camoufox({ ... })
 *     return { context, cleanup: async () => {} }
 *   }
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Camoufox } from 'camoufox'

export const DEFAULT_PROFILES_DIR = process.env.CAMOUFOX_MCP_PROFILES
  || path.join(os.homedir(), '.camoufox-mcp', 'profiles')

export function profileDirFor(profile, root = DEFAULT_PROFILES_DIR) {
  return path.join(String(root), String(profile || 'default').replace(/[^\w.-]/g, '_'))
}

export async function launch({ profile, profileDir, options = {} }) {
  const dir = profileDir || profileDirFor(profile)
  fs.mkdirSync(dir, { recursive: true })

  const fpPath = options.fingerprint || path.join(dir, 'fingerprint.json')
  let fingerprint
  if (fs.existsSync(fpPath)) {
    try { fingerprint = JSON.parse(fs.readFileSync(fpPath, 'utf8')) } catch { /* ignore malformed */ }
  }

  // Firefox can't authenticate to SOCKS5, and Camoufox's own `proxy` option builds
  // an invalid URL for socks5://. So a no-auth SOCKS proxy is wired through prefs.
  const firefox_user_prefs = {
    'network.trr.mode': 5, // no DoH: it conflicts with VPN DNS
    'network.dns.disableIPv6': true,
  }
  let proxy
  if (options.proxy) {
    const u = new URL(options.proxy)
    if (u.protocol === 'socks5:' && !u.username && !u.password) {
      Object.assign(firefox_user_prefs, {
        'network.proxy.type': 1,
        'network.proxy.socks': u.hostname,
        'network.proxy.socks_port': Number(u.port || 1080),
        'network.proxy.socks_remote_dns': true,
        'network.proxy.socks_version': 5,
        'network.proxy.failover_direct': false,
      })
    } else {
      proxy = options.proxy
    }
  }

  const context = await Camoufox({
    persistent_context: true,
    user_data_dir: dir,
    headless: !options.headful,
    locale: options.locale ? [options.locale, 'en-US'] : ['en-US'],
    humanize: true,
    block_webrtc: true,
    firefox_user_prefs,
    ...(proxy ? { proxy } : {}),
    ...(fingerprint ? { fingerprint, i_know_what_im_doing: true } : {}),
  })

  return {
    context,
    cleanup: async () => { try { await context.close() } catch { /* already closed */ } },
  }
}

export default launch
