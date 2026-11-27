import { defineConfig } from 'vite'
import { handleRuleExtraction } from './scripts/deepseek-rules.mjs'

export default defineConfig({
  plugins: [{
    name: 'local-rule-extraction',
    configureServer(server) {
      server.middlewares.use('/api/rules/extract', handleRuleExtraction)
    },
  }],
})
