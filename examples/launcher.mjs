/**
 * Example launcher: same contract as src/launch.mjs, but you control how the
 * browser is started — VPN, proxy, pinned device, extra Firefox prefs.
 *
 *   npx -y github:YakovlevCoded/camoufox-mcp --launcher ./examples/launcher.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { Camoufox } from 'camoufox'

export default async function launch({ profile, profileDir, options }) {
  const dir = profileDir || path.join(process.env.HOME, '.camoufox-mcp', 'profiles', profile)
  fs.mkdirSync(dir, { recursive: true })

  const fingerprintFile = path.join(dir, 'fingerprint.json')
  const fingerprint = fs.existsSync(fingerprintFile)
    ? JSON.parse(fs.readFileSync(fingerprintFile, 'utf8'))
    : undefined

  const context = await Camoufox({
    data_dir: dir,
    headless: !options.headful,
    locale: options.locale ? [options.locale, 'en-US'] : ['en-US'],
    humanize: true,
    block_webrtc: true,
    ...(fingerprint ? { fingerprint, i_know_what_im_doing: true } : {}),
    // A cheap way to reach a different exit IP. For a real VPN use the system
    // tunnel and make sure the process exits before cleanup below.
    ...(options.proxy ? { proxy: options.proxy } : {}),
  })

  return {
    context,
    cleanup: async () => {
      // Put your own teardown here: disconnect VPN, release a lock, etc.
    },
  }
}
