const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const syncTabs = require('./tabs.cjs');

const directory = process.env.BINNAMON_BRIDGE_DIR;
const originalApp = path.resolve(process.env.BINNAMON_YHWH_APP);
const entry = pathToFileURL(path.resolve(originalApp, '../../etc/default/index.html')).href;
const windowsFile = path.join(directory, 'windows.json');
const layoutFile = path.join(directory, 'layout.json');
const actionsFile = path.join(directory, 'actions.json');
const emptyTabs = { windows: [], active: null };
const tabWorld = 1001;
const tabScript = syncTabs.toString();

function publish(filename, contents) {
  const temporary = `${filename}.${process.pid}`;
  fs.writeFileSync(temporary, contents, { mode: 0o600 });
  fs.renameSync(temporary, filename);
}

function windowTabs() {
  try { return JSON.parse(fs.readFileSync(windowsFile, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return emptyTabs;
    throw error;
  }
}

app.on('browser-window-created', (_event, window) => {
  const contents = window.webContents;
  let timer;
  let lastLayout;
  let serial = 0;
  const pending = [];

  function clearLayout() {
    if (!lastLayout) return;
    fs.rmSync(layoutFile, { force: true });
    lastLayout = undefined;
  }

  async function updateTabs() {
    if (contents.isDestroyed() || contents.getURL() !== entry) return;
    try {
      const state = windowTabs();
      const tabs = await contents.executeJavaScriptInIsolatedWorld(tabWorld, [{
        code: `(${tabScript})(${JSON.stringify(state)})`,
      }]);
      if (contents.isDestroyed()) return;
      if (tabs) {
        const layout = JSON.stringify(tabs.layout);
        if (layout !== lastLayout) {
          publish(layoutFile, layout);
          lastLayout = layout;
        }
        pending.push(...tabs.actions);
        if (pending.length && !fs.existsSync(actionsFile)) {
          publish(actionsFile, JSON.stringify({ ...pending[0], serial: serial + 1 }));
          pending.shift();
          serial += 1;
        }
      } else {
        clearLayout();
      }
    } catch (error) {
      if (!contents.isDestroyed()) console.error('Binnamon tabs:', error.message);
    }
    if (!contents.isDestroyed()) timer = setTimeout(updateTabs, 100);
  }

  contents.on('did-finish-load', () => {
    if (contents.getURL() === entry) {
      clearTimeout(timer);
      void updateTabs();
    }
  });
  function stopSync() {
    clearTimeout(timer);
    clearLayout();
  }
  contents.on('render-process-gone', stopSync);
  window.on('closed', stopSync);
});

// Use the live Electron application's entrypoint and profile. The listener above
// only adds the shell's tabs to its local renderer in an isolated world.
app.setAppPath(originalApp);
process.argv[1] = originalApp;
process.env.YHWH_ELECTRON = process.env.BINNAMON_ELECTRON_RUNTIME;
delete process.env.BINNAMON_YHWH_APP;
delete process.env.BINNAMON_ELECTRON_RUNTIME;
require(originalApp);
