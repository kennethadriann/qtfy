import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const LOCAL_DIR = fileURLToPath(new URL('../build/local/', import.meta.url))

/** Serves per-match views (sealed briefs, rounds to watch, the rounds behind a habit) from build/local/ in `npm run dev` only.
 *  They are finer than the data licence lets us ship, so they must never reach `vite build`. */
function localOnlyData(): Plugin {
  return {
    name: 'qtfy-local-only-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/data/local/', (req, res) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '')
        const file = `${LOCAL_DIR}${name}`
        if (!/^(briefs|watch|rounds\/\d+)\.json$/.test(name) || !existsSync(file)) { res.statusCode = 404; res.end(); return }
        res.setHeader('content-type', 'application/json')
        res.end(readFileSync(file))
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localOnlyData()],
})
