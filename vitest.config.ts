import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: 60000, reporters: ['default','json'], outputFile: { json: 'reports/unit-results.json' } } })
