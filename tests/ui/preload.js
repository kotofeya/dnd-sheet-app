// tests/ui/preload.js — the UI test's stand-in for src/preload.ts: the same window.api, answered
// from your saved data (read only) instead of the main process. The data folder is passed by
// run-ui.js as --sheet-test-data=<folder>.

const { contextBridge } = require('electron');
const { loadFixture, fixtureApi } = require('./fixture');

const arg = process.argv.find(a => a.startsWith('--sheet-test-data='));
const data = loadFixture(arg ? { dataFolder: arg.slice('--sheet-test-data='.length) } : {});
contextBridge.exposeInMainWorld('api', fixtureApi(data));
