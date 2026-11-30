import { defineConfig } from 'vite'
import { handleRuleExtraction, handleRuleStatus } from './scripts/deepseek-rules.mjs'
import { handleLanEvents, handleLanInfo, handleLanState } from './scripts/lan-sync.mjs'

export default defineConfig({
  plugins: [{
    name: 'local-monopoly-api',
    configureServer(server) {
      server.middlewares.use('/api/rules/status', handleRuleStatus)
      server.middlewares.use('/api/rules/extract', handleRuleExtraction)
      server.middlewares.use('/api/lan/info', handleLanInfo)
      server.middlewares.use('/api/lan/state', handleLanState)
      server.middlewares.use('/api/lan/events', handleLanEvents)
    },
  }],
})
