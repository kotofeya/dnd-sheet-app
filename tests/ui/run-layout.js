// tests/ui/run-layout.js — the layout check (tests/ui/layout.js) in a hidden Electron window, with your
// real characters (read only: nothing is saved). Every character, every tab and the sheet's windows,
// at 1366 × 800, 1000 × 700 and 700 × 500 (the smallest window), each with normal, large and larger
// text. Fails on text cut off or running out of its box, things sticking out of their card or past
// the window's edge, sideways scrolling, tiny text, and windows that do not fit the screen.
//
//   npm run test:layout                          everything (a few minutes)
//   npm run test:layout -- --quick               one window size, normal text
//   npm run test:layout -- --only Lily           one character
//   npm run test:layout -- --no-windows          tabs only
//   npm run test:layout -- --data "D:\Folder"    another data folder (holding characters\)
//   npm run test:layout -- --show                watch it run
//
// Run `npm run build` first if src/*.ts or src/data changed (the databases come from dist/data).

const { app, BrowserWindow } = require('electron');
const path = require('path');
const { runLayout, formatReport } = require('./layout');
const { defaultDataFolder, ROOT } = require('./fixture');

const argValue = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : ''; };
const dataFolder = argValue('--data') || defaultDataFolder();
const only = argValue('--only');
const show = process.argv.includes('--show');
const quick = process.argv.includes('--quick');
const windows = !process.argv.includes('--no-windows');

// Its own profile, so the test never touches the app's settings, cache or window position.
app.setPath('userData', path.join(app.getPath('temp'), 'mystara-sheet-layout-test'));

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        show, useContentSize: true, width: 1366, height: 800, resizable: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true, nodeIntegration: false, sandbox: false,
            backgroundThrottling: false,              // a hidden window keeps full speed
            additionalArguments: [`--sheet-test-data=${dataFolder}`],
        },
    });
    const crashes = [];
    win.webContents.on('render-process-gone', (_e, details) => crashes.push(`The page crashed: ${details.reason}`));
    win.webContents.on('preload-error', (_e, file, err) => crashes.push(`Preload failed: ${err && err.message}`));

    const driver = {
        async setSize(w, h) {
            win.setContentSize(w, h);
            win.webContents.setZoomFactor(1);
            await new Promise(r => setTimeout(r, 400));
        },
        run: (fn, opts) => win.webContents.executeJavaScript(`(${fn.toString()})(${JSON.stringify(opts)})`, true),
    };

    console.log(`\nLayout check — characters from ${dataFolder}${quick ? ' (quick)' : ''}\n`);
    let result;
    try {
        await win.loadFile(path.join(ROOT, 'src', 'index.html'));
        result = await runLayout(driver, { only, quick, windows, forgeOnly: process.argv.includes('--forge-only'), rosterOnly: process.argv.includes('--roster-only') });
    } catch (err) {
        result = { ok: false, characters: [], problems: [], errors: [String(err && err.stack || err)], notOpened: [] };
    }
    if (crashes.length) { result.ok = false; result.errors.push(...crashes); }
    console.log(formatReport(result));
    console.log(`\n${result.ok ? `Everything fits: ${result.characters.join(', ')}.` : result.characters.length ? 'Problems found (see above).' : 'No characters were checked.'}\n`);
    app.exit(result.ok ? 0 : 1);
});
