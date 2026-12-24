import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e', fullyParallel: true, workers: 3, timeout: 45_000,
  use: {
    baseURL: 'http://localhost:4174', viewport: { width: 1440, height: 900 },
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: { command: 'npm run build && npx vite preview --port 4174 --strictPort', url: 'http://localhost:4174', reuseExistingServer: false },
})
