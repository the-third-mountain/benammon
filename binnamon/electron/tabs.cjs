module.exports = function syncTabs(state) {
  const appTabs = document.getElementById('tabs');
  const workspace = document.getElementById('focus-area');
  if (!appTabs || !workspace) return null;

  const cacheKey = Symbol.for('binnamon.windowTabs');
  if (!globalThis[cacheKey]) {
    const tabList = document.createElement('nav');
    tabList.setAttribute('aria-label', 'Native applications');
    tabList.setAttribute('role', 'tablist');
    tabList.style.cssText = 'display:flex; min-width:0; overflow:auto; scrollbar-width:none; gap:3px';
    appTabs.after(tabList);
    const style = document.createElement('style');
    style.textContent = `.binnamon-native-active #tabs .tab[aria-selected="true"] {
      background: transparent;
      border-color: transparent;
      color: var(--muted);
    }`;
    document.head.append(style);
    const model = { tabList, actions: [], active: null, signature: '' };
    globalThis[cacheKey] = model;
    document.addEventListener('click', event => {
      if (model.active !== null && !tabList.contains(event.target)) {
        model.actions.push({ action: 'home' });
      }
    }, true);
  }

  const model = globalThis[cacheKey];
  const signature = JSON.stringify(state);
  if (signature !== model.signature) {
    model.signature = signature;
    model.active = state.active;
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
  }

  const dialogOpen = Boolean(document.getElementById('dialog')?.open);
  if (dialogOpen && !model.dialogOpen && model.active !== null)
    model.actions.push({ action: 'home' });
  model.dialogOpen = dialogOpen;

  const { x, y, width, height } = workspace.getBoundingClientRect();
  return {
    layout: { x, y, width, height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight },
    actions: model.actions.splice(0),
  };
};
