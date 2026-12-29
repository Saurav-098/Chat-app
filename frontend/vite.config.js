import fs from 'fs'
import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function collectDistFiles(dir, baseDir = dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectDistFiles(fullPath, baseDir))
    } else if (entry.name !== 'ota-manifest.json') {
      results.push(path.relative(baseDir, fullPath).replace(/\\/g, '/'))
    }
  }
  return results
}

function otaManifestPlugin() {
  return {
    name: 'private-space-ota-manifest',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist')
      if (!fs.existsSync(distDir)) return

      const version = Math.floor(Date.now() / 1000)
      const manifest = {
        version,
        nativeVersion: 1,
        commit: process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : 'local',
        builtAt: new Date().toISOString(),
        files: collectDistFiles(distDir),
      }

      fs.writeFileSync(
        path.join(distDir, 'ota-manifest.json'),
        JSON.stringify(manifest, null, 2)
      )
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), otaManifestPlugin()],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/socket.io-client') || id.includes('node_modules/axios') || id.includes('node_modules/@reduxjs')) {
            return 'vendor-net';
          }
          if (id.includes('node_modules/react-icons')) {
            return 'vendor-icons';
          }
        },
      },
    },
  },
})
