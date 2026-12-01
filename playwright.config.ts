import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const installedChrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const executable=process.env.DAILYOPS_BROWSER || (existsSync(installedChrome)?installedChrome:undefined)
const stateDirectory='.wrangler-browser-'+process.pid
export default defineConfig({
  testDir:'tests/browser', fullyParallel:false, workers:1,
  use:{baseURL:'http://127.0.0.1:8791',launchOptions:{executablePath:executable}},
  webServer:{command:`node node_modules/wrangler/bin/wrangler.js d1 migrations apply DB --local --persist-to ${stateDirectory} && node node_modules/wrangler/bin/wrangler.js dev --ip 127.0.0.1 --port 8791 --persist-to ${stateDirectory}`,url:'http://127.0.0.1:8791',timeout:90000},
})
