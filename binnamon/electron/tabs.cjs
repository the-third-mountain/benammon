module.exports = function syncTabs(state) {
  const appTabs = document.getElementById('tabs');
  const focusArea = document.getElementById('focus-area');
  if (!appTabs || !focusArea) return null;

  const cacheKey = Symbol.for('binnamon.windowTabs');
  if (!globalThis[cacheKey]) {
    const tabList = document.createElement('nav');
    tabList.className = 'binnamon-native-tabs';
    tabList.setAttribute('aria-label', 'Native applications');
    tabList.setAttribute('role', 'tablist');
    tabList.style.cssText = 'display:flex; min-width:0; overflow:auto; scrollbar-width:none; gap:3px';
    appTabs.after(tabList);
    const style = document.createElement('style');
    style.textContent = `.binnamon-native-tabs :is(.tab, .tab > span, .tab > button) {
      cursor: default;
    }
    .binnamon-native-active #tabs .tab[aria-selected="true"] {
      background: transparent;
      border-color: transparent;
      color: var(--muted);
    }`;
    document.head.append(style);
    const model = { tabList, actions: [], active: null, windows: [], signature: '', tabKeySerial: 0 };
    globalThis[cacheKey] = model;
    appTabs.addEventListener('yhwh:activate-first-native-tab', () => {
      const first = model.windows[0];
      if (first && model.active === null) model.actions.push({ action: 'activate', id: first.id });
    });
    appTabs.addEventListener('yhwh:desktop-action', event => model.actions.push({ action: event.detail }));
    document.addEventListener('click', event => {
      if (tabList.contains(event.target) ||
          event.target.closest('#tabs [data-close-tab], #navigation-area, #terminal-panel, [data-command="toggle-files"], [data-command="toggle-terminal"]')) return;
      if (model.active !== null || event.target.closest('#tabs [data-tab]'))
        model.actions.push({ action: 'home', ifNative: document.hasFocus() });
    }, true);
  }

  const model = globalThis[cacheKey];
  const signature = JSON.stringify([state.active, state.windows, state.request]);
  if (signature !== model.signature) {
    model.signature = signature;
    model.active = state.active;
    model.windows = state.windows;
    appTabs.parentElement.classList.toggle('binnamon-native-active', state.active !== null);
    const tabs = state.windows.map(({ id, title }) => {
      const tab = document.createElement('div');
      const label = document.createElement('span');
      const close = document.createElement('button');
      tab.className = 'tab';
      tab.tabIndex = 0;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(id === state.active));
      label.textContent = title;
      label.title = title;
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', `Close ${title}`);
      close.addEventListener('click', event => {
        event.stopPropagation();
        model.actions.push({ action: 'close', id });
      });
      tab.addEventListener('auxclick', event => {
        if (event.button === 1) { event.preventDefault(); model.actions.push({ action: 'close', id }); }
      });
      tab.addEventListener('click', () => model.actions.push({ action: 'activate', id }));
      tab.addEventListener('keydown', event => {
        if (event.target === tab && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          model.actions.push({ action: 'activate', id });
        }
      });
      tab.append(label, close);
      return tab;
    });
    model.tabList.replaceChildren(...tabs);
    model.tabList.style.display = tabs.length ? 'flex' : 'none';
    appTabs.dispatchEvent(new CustomEvent('yhwh:desktop-tab-state', {
      detail: JSON.stringify({ selected: state.active, tabs: state.windows.map(({ id }) => id) }),
    }));
    if (state.request?.command === 'last-tab' && state.request.serial !== model.requestSerial) {
      model.requestSerial = state.request.serial;
      if (model.active === null) appTabs.dispatchEvent(new Event('yhwh:activate-last-workspace-tab'));
    }
  }

  const dialogOpen = Boolean(document.getElementById('dialog')?.open);
  if (dialogOpen && !model.dialogOpen && model.active !== null)
    model.actions.push({ action: 'home' });
  model.dialogOpen = dialogOpen;
  for (const { serial, combo } of state.tabKeys || []) {
    if (serial <= model.tabKeySerial) continue;
    model.tabKeySerial = serial;
    appTabs.dispatchEvent(new CustomEvent('yhwh:desktop-tab-key', { detail: combo }));
  }

  const surface = (document.getElementById('reading-stack') || focusArea).getBoundingClientRect();
  const nativeVisible = state.active === null || (surface.width > 0 && surface.height > 0);
  const pane = focusArea.getClientRects().length ? focusArea : document.getElementById('workspace');
  const { x, y, width, height } = state.active !== null && nativeVisible ? surface : pane.getBoundingClientRect();
  return {
    layout: {
      x, y, width, height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
      tabKeySerial: model.tabKeySerial, externalTab: state.active, nativeVisible,
    },
    actions: model.actions.splice(0),
  };
};
