// Writes docs/commands.md from the catalogue of commands. Vite reads the sources as the editor's build does.
// Run:  node scripts/commands.mts
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const vite = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { allow: ['..'] } }, optimizeDeps: { noDiscovery: true } })
try {
  const { catalogue } = await vite.ssrLoadModule('/src/commands/index.ts')
  const { commandsText } = await vite.ssrLoadModule('/scripts/commandsText.ts')
  writeFileSync(fileURLToPath(new URL('../../docs/commands.md', import.meta.url)), commandsText(catalogue()))
} finally { await vite.close() }
