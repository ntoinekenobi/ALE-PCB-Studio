import { defineConfig } from '@playwright/test'
const development = process.env.ALP_DEV_SERVER === '1'
export default defineConfig({
  testDir:'./tests/browser',
  fullyParallel:false,
  workers:1,
  timeout:30000,
  reporter:[['list'],['json',{outputFile:development?'reports/browser-dev-results.json':'reports/browser-results.json'}]],
  use:{baseURL:'http://127.0.0.1:4173',headless:true,viewport:{width:1440,height:1100},
    ...(process.env.ALP_BROWSER_CHANNEL?{channel:process.env.ALP_BROWSER_CHANNEL}:{}),
    screenshot:'only-on-failure'},
  webServer:{command:`npm run ${development?'dev':'preview'} -- --port 4173 --strictPort`,url:'http://127.0.0.1:4173',reuseExistingServer:!process.env.CI},
})
