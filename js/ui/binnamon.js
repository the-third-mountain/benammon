const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Meta = imports.gi.Meta;
const St = imports.gi.St;
const Main = imports.ui.main;

const HOME_CLASSES = ['yhwh', 'yhwh-development'];
const ROOT_HOME_CLASS = 'com.thedynamiclinker.sinammon';
const RESTART_BRIDGE = 'BINNAMON_RESTART_BRIDGE_DIR';
const TAB_HEIGHT = 39;
const TAB_STYLE = 'color: #e4e0ec; background-color: #25242b; padding: 3px 10px; border-radius: 5px;';
const ACTIVE_TAB_STYLE = 'color: #fff; background-color: #464052; padding: 3px 10px; border-radius: 5px;';

function workspaceKeyBindings(source) {
    let entries;
    try {
        entries = JSON.parse(source);
    } catch {
        return null;
    }
    if (!Array.isArray(entries))
        return null;

    const bindings = new Map();
    const allowedAction = /^[a-z][a-z0-9-]{0,60}$/;
    const allowedCombo = /^(?:ctrl\/)?(?:alt\/)?(?:shift\/)?(?:meta\/)?[a-z0-9-]+$/;
    const raw = new Set(['ctrl/l', 'ctrl/y', 'ctrl/z']);
    for (const entry of entries) {
        if (!entry || typeof entry.action !== 'string' || typeof entry.combo !== 'string' || typeof entry.gtk !== 'string')
            continue;
        const { action, combo, gtk } = entry;
        if (allowedAction.test(action) && allowedCombo.test(combo) && !raw.has(combo) &&
            /(?:^|\/)(?:ctrl|alt|meta)\//.test(combo) && gtk.length && gtk.length < 100 && !bindings.has(combo))
            bindings.set(combo, gtk);
    }
    return [...bindings].map(([combo, accelerator]) => [accelerator, combo]);
}

function legacyWorkspaceKeyBindings() {
    const bindings = [
        ['<Control><Shift>b', 'ctrl/shift/b'],
        ['<Control><Shift>e', 'ctrl/shift/e'],
        ['<Control><Shift>f', 'ctrl/shift/f'],
    ];
    for (const [modifier, prefix] of [['Control', 'ctrl'], ['Alt', 'alt']]) {
        for (let number = 1; number <= 9; number++)
            bindings.push([`<${modifier}>${number}`, `${prefix}/${number}`]);
    }
    return bindings;
}

function windowId(window) {
    // X11 clients retain their window IDs when Muffin restarts.
    const xid = Meta.is_wayland_compositor() ? 0 : window.get_xwindow();
    return String(xid || window.get_stable_sequence());
}

function paneBounds(layout, frame, area) {
    const { x, y, width, height, viewportWidth, viewportHeight } = layout;
    const scaleX = viewportWidth > 0 ? frame.width / viewportWidth : 1;
    const scaleY = viewportHeight > 0 ? frame.height / viewportHeight : 1;
    const left = Math.max(area.x, frame.x + Math.round(x * scaleX));
    const top = Math.max(area.y, frame.y + Math.round(y * scaleY));
    const right = Math.min(area.x + area.width, frame.x + Math.round((x + width) * scaleX));
    const bottom = Math.min(area.y + area.height, frame.y + Math.round((y + height) * scaleY));
    return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

var BinnamonShell = class BinnamonShell {
    constructor() {
        this._windows = new Map();
        this._fitAttempts = new WeakMap();
        this._terminalWindows = new Map();
        this._terminal = { windows: [], active: null };
        this._rootSession = Gio.Credentials.new().get_unix_user() === 0;
        this._home = null;
        this._active = null;
        this._hiddenWindow = null;
        this._closingActive = null;
        this._desktop = Meta.is_wayland_compositor() ? null : new imports.ui.binnamonDesktop.DesktopPane();
        this._showingDesktop = false;
        this._desktopReturn = null;
        this._redirectingDesktop = false;
        this._legacyBridge = false;
        this._request = null;
        this._requestSerial = Date.now();
        this._tabKeys = [];
        this._tabKeySerial = Date.now();
        this._tabKeysRegistered = false;
        this._layout = null;
        this._lastPublished = null;
        this._tabsDirty = true;
        this._titleUpdateId = 0;
        this._syncId = 0;
        this._retryId = 0;
        this._child = null;
        this._shuttingDown = false;
        this._restarting = false;
        this._reconnecting = false;

        this._tabs = new St.BoxLayout({ style: 'spacing: 4px;' });
        this._tabBar = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.AUTOMATIC,
            vscrollbar_policy: St.PolicyType.NEVER,
            overlay_scrollbars: true,
            style: 'background-color: #1b1b20; padding: 3px 8px;',
            reactive: true,
            visible: false,
        });
        this._tabBar.add_actor(this._tabs);
        Main.layoutManager.addChrome(this._tabBar);

        this._status = new St.Button({
            label: 'Starting YHWH…',
            style: TAB_STYLE,
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        this._status.connect('clicked', () => {
            if (this._retryId) {
                GLib.Source.remove(this._retryId);
                this._retryId = 0;
            }
            this._launchHome();
        });
        Main.layoutManager.addChrome(this._status);

        try {
            const previousBridge = GLib.getenv(RESTART_BRIDGE);
            GLib.unsetenv(RESTART_BRIDGE);
            this._bridgeDir = previousBridge && GLib.file_test(previousBridge, GLib.FileTest.IS_DIR)
                ? previousBridge : GLib.dir_make_tmp('binnamon-XXXXXX');
            this._reconnecting = this._bridgeDir === previousBridge;
            this._bridgeMonitor = Gio.File.new_for_path(this._bridgeDir)
                .monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._bridgeMonitor.connect('changed', (_monitor, file, otherFile, event) => {
                // Writers replace finished files atomically. The rename's destination
                // is ready to read, while write notifications for temporary files are not.
                if (event === Gio.FileMonitorEvent.CHANGED || event === Gio.FileMonitorEvent.ATTRIBUTE_CHANGED)
                    return;
                const name = (otherFile || file).get_basename();
                if (name === 'layout.json')
                    this._readLayout();
                else if (name === 'actions.json')
                    this._readAction();
                else if (name === 'terminal.json')
                    this._readTerminal();
            });
            this._readTerminal();
        } catch (error) {
            global.logWarning(`Binnamon bridge unavailable: ${error.message}`);
        }

        global.display.connect('notify::focus-window', () => this._focusChanged());
        global.display.connect('workareas-changed', () => this._queueLayout());
        Main.layoutManager.connect('monitors-changed', () => this._queueLayout());
        global.workspace_manager.connect('active-workspace-changed', () => this._queueLayout());
        global.workspace_manager.connect('showing-desktop-changed', () => {
            if (this._redirectingDesktop)
                return;
            this._redirectingDesktop = true;
            global.workspace_manager.unshow_desktop();
            this._redirectingDesktop = false;
            this.toggleDesktop();
        });
        global.connect('shutdown', () => this._shutdown());
        Main.keybindingManager.addHotKey('binnamon-home', '<Super><Shift>Escape', () => this.showHome());
        Meta.keybindings_set_custom_handler('show-desktop', () => this.toggleDesktop());

        for (const actor of global.get_window_actors())
            this.mapWindow(actor);
        this._queueLayout();
    }

    start() {
        if (this._reconnecting) {
            this._retryHome();
            return;
        }
        this._launchHome();
    }

    prepareRestart() {
        if (this._bridgeDir) {
            GLib.setenv(RESTART_BRIDGE, this._bridgeDir, true);
            this._restarting = true;
        }
    }

    _launchHome() {
        if (this._reconnecting && !this._shuttingDown) {
            // Muffin may expose the existing actors after the shell starts.
            for (const actor of global.get_window_actors())
                this.mapWindow(actor);
            this._reconnecting = false;
            this._publish();
            this._readAction();
        }
        if (this._home || this._child || this._shuttingDown)
            return;
        try {
            const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
            launcher.unsetenv('DESKTOP_AUTOSTART_ID');
            if (this._bridgeDir)
                launcher.setenv('BINNAMON_BRIDGE_DIR', this._bridgeDir, true);
            this._status.label = 'Starting YHWH…';
            this._child = launcher.spawnv(['binnamon-yhwh']);
            this._child.wait_async(null, (child, result) => {
                child.wait_finish(result);
                this._child = null;
                if (!this._home && !this._shuttingDown)
                    this._retryHome();
            });
        } catch (error) {
            global.logError(`Binnamon could not launch YHWH: ${error.message}`);
            this._status.label = 'YHWH could not start. Retry';
        }
    }

    _retryHome() {
        if (this._retryId || this._shuttingDown)
            return;
        this._status.label = 'YHWH is restarting. Retry now';
        this._retryId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
            this._retryId = 0;
            this._launchHome();
            return GLib.SOURCE_REMOVE;
        });
    }

    mapWindow(actor) {
        const window = actor.meta_window;
        if (window.get_window_type() === Meta.WindowType.DESKTOP) {
            actor.opacity = 0;
            this._desktop?.track(actor);
            return true;
        }
        if (window.is_override_redirect() || window.get_transient_for() ||
            ![Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG,
              Meta.WindowType.UTILITY].includes(window.get_window_type()))
            return false;

        if (this._windows.has(window) || this._terminalWindows.has(window) || this._home === window)
            return true;

        const wmClass = window.get_wm_class()?.toLowerCase();
        const home = !this._home && window.get_window_type() === Meta.WindowType.NORMAL &&
            (HOME_CLASSES.includes(wmClass) || (this._rootSession && wmClass === ROOT_HOME_CLASS));
        const info = { id: windowId(window), actor };
        if (home) {
            this._home = window;
            window.stick();
        } else if (!this._adoptTerminal(window, actor)) {
            this._windows.set(window, info);
            window.make_above();
        }
        this._removeServerDecoration(window);

        window.connect('unmanaging', () => {
            if (this._active === window)
                this._closingActive = window;
        });
        window.connect('unmanaged', () => this._unmanage(window));
        window.connect('notify::title', () => {
            if (!this._windows.has(window))
                return;
            this._adoptTerminal(window, actor);
            // Some apps update their title several times a second.
            if (!this._titleUpdateId) {
                this._titleUpdateId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                    this._titleUpdateId = 0;
                    this._publish();
                    return GLib.SOURCE_REMOVE;
                });
            }
        });
        window.connect('notify::minimized', () => this._minimized(window));
        for (const signal of ['size-changed', 'position-changed', 'notify::decorated',
            'notify::fullscreen', 'notify::maximized-horizontally', 'notify::maximized-vertically'])
            window.connect(signal, () => this._queueLayout());

        if (home) {
            this._setActive(null, this._showingDesktop);
            this._readLayout();
        } else if (this._windows.has(window) && !window.minimized) {
            // Muffin can deny startup focus to clients with no launch timestamp.
            // Open the tab once the window's map operation has completed.
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                if (this._windows.has(window) && !this._shuttingDown)
                    this._activate(window);
                return GLib.SOURCE_REMOVE;
            });
        }
        this._publish();
        this._queueLayout();
        return true;
    }

    _removeServerDecoration(window) {
        const xprop = GLib.find_program_in_path('xprop');
        if (Meta.is_wayland_compositor() || !xprop || !window.get_xwindow())
            return;
        try {
            Gio.Subprocess.new([
                xprop, '-id', String(window.get_xwindow()),
                '-f', '_MOTIF_WM_HINTS', '32c', '-set', '_MOTIF_WM_HINTS', '2, 0, 0, 0, 0',
            ], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (error) {
            global.logWarning(`Binnamon could not adjust window decoration: ${error.message}`);
        }
    }

    _unmanage(window) {
        if (this._restarting)
            return;
        if (this._home === window) {
            this._home = null;
            this._layout = null;
            this._legacyBridge = false;
            this._request = null;
            this._tabKeys = [];
            this._hiddenWindow = null;
            this._retryHome();
        } else if (this._terminalWindows.has(window)) {
            this._terminalWindows.delete(window);
        } else {
            if (this._hiddenWindow === window)
                this._hiddenWindow = null;
            const index = [...this._windows.keys()].indexOf(window);
            const id = this._windows.get(window)?.id;
            this._windows.delete(window);
            if (this._active === window || this._closingActive === window) {
                this._closingActive = null;
                if (!this._activateTabNeighbor(id)) {
                    const remaining = [...this._windows.keys()];
                    const next = remaining[Math.min(index, remaining.length - 1)];
                    if (next)
                        this._activate(next);
                    else
                        this._requestTab('last-tab');
                }
            }
        }
        this._publish();
        this._queueLayout();
    }

    _minimized(window) {
        if (!window.minimized)
            return;
        if (window === this._home)
            window.unminimize();
        else if (window === this._active && window !== this._hiddenWindow)
            this.showHome();
    }

    _focusChanged() {
        // Muffin can move focus before the closing window is removed.
        if (this._closingActive)
            return;
        const focused = global.display.focus_window;
        let root = focused;
        while (root?.get_transient_for())
            root = root.get_transient_for();
        if (this._windows.has(root))
            this._setActive(root);
        else if (root && root === this._home && (focused !== root || !this._layout && !this._showingDesktop))
            this._setActive(null);
    }

    _setActive(window, desktop = false) {
        const desktopChanged = this._showingDesktop !== desktop;
        const changed = this._active !== window || desktopChanged;
        this._active = window;
        this._showingDesktop = desktop;
        if (desktopChanged)
            this._syncDesktopKeys();
        if (!desktop)
            this._desktopReturn = null;
        for (const nativeWindow of this._windows.keys()) {
            if (nativeWindow !== window && nativeWindow.can_minimize() && !nativeWindow.minimized)
                nativeWindow.minimize();
        }
        if (changed) {
            this._publish();
            this._queueLayout();
        }
    }

    toggleDesktop() {
        if (this._showingDesktop && this._windows.has(this._desktopReturn)) {
            this._activate(this._desktopReturn);
        } else if (this._showingDesktop || !this._desktop || this._legacyBridge) {
            this.showHome();
        } else {
            this._desktopReturn = this._active;
            this._setActive(null, true);
            this._desktop.start();
            this._launchHome();
        }
    }

    getDesktopWorkRect(monitor) {
        return this._desktop?.getWorkRect(monitor);
    }

    _syncDesktopKeys() {
        if (this._showingDesktop) {
            Main.keybindingManager.addHotKey('binnamon-desktop-close', '<Control>w', () => this._closeDesktop());
            Main.keybindingManager.addHotKey('binnamon-desktop-new-tab', '<Control>t', () => this._requestTab('new-tab'));
        } else {
            Main.keybindingManager.removeHotKey('binnamon-desktop-close');
            Main.keybindingManager.removeHotKey('binnamon-desktop-new-tab');
        }
    }

    _registerTabKeys() {
        if (this._tabKeysRegistered)
            return;
        this._tabKeysRegistered = true;
        let child;
        try {
            child = Gio.Subprocess.new(['binnamon-yhwh', '--desktop-keys'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch {
            this._bindTabKeys(legacyWorkspaceKeyBindings());
            return;
        }
        child.communicate_utf8_async(null, null, (_subprocess, result) => {
            if (this._shuttingDown || this._restarting)
                return;
            let bindings;
            try {
                const [, output] = child.communicate_utf8_finish(result);
                if (child.get_successful())
                    bindings = workspaceKeyBindings(output);
            } catch {}
            this._bindTabKeys(bindings || legacyWorkspaceKeyBindings());
        });
    }

    _bindTabKeys(bindings) {
        for (const [accelerator, combo] of bindings) {
            const name = `binnamon-tab-${combo.replaceAll('/', '-')}`;
            Main.keybindingManager.addHotKey(name, accelerator, () => {
                if (this._home && this._layout) {
                    this._tabKeys.push({ serial: ++this._tabKeySerial, combo });
                    this._publish();
                }
            });
        }
    }

    showHome() {
        this._setActive(null);
        if (this._home)
            Main.activateWindow(this._home);
        else
            this._launchHome();
    }

    _closeDesktop() {
        if (!this._showingDesktop || this._activateTabNeighbor('desktop'))
            return;
        const first = this._windows.keys().next().value;
        if (first)
            this._activate(first);
        else
            this._requestTab('last-tab');
    }

    _activateTabNeighbor(id) {
        const order = this._layout?.tabOrder;
        if (!Array.isArray(order))
            return false;
        const index = order.findIndex(tab => tab.id === id);
        if (index === -1)
            return false;
        for (const tab of [...order.slice(index + 1), ...order.slice(0, index).reverse()]) {
            if (!tab.native) {
                this._requestTab('select-tab', tab.id);
                return true;
            }
            const window = [...this._windows.keys()].find(candidate => this._windows.get(candidate).id === tab.id);
            if (window) {
                this._activate(window);
                return true;
            }
        }
        return false;
    }

    _requestTab(command, id) {
        this._request = { serial: ++this._requestSerial, command, id };
        this.showHome();
        this._publish();
    }

    selectFromPanel(window) {
        if (window === this._home)
            this._setActive(null);
    }

    handleKeybinding(binding) {
        if (binding.get_name() !== 'close')
            return false;

        const focused = global.display.focus_window;
        if (this._showingDesktop && (focused === this._home || this._desktop.windows.has(focused))) {
            this._closeDesktop();
            return true;
        }
        if (!this._home || focused !== this._home)
            return false;

        // Clicking YHWH's chrome can move focus while a native tab is still
        // selected. Close that window instead of sending WM_DELETE to the shell.
        if (this._active)
            this._closeWindow(this._active);
        else if (this._layout && !this._legacyBridge)
            this._requestTab('close-tab');
        return true;
    }

    _activate(window) {
        this._setActive(window);
        if (this._surfaceHidden(this._windows.get(window).id))
            return;
        if (window.minimized)
            window.unminimize();
        Main.activateWindow(window);
    }

    _closeWindow(window) {
        if (window.can_close())
            window.delete(global.get_current_time());
    }

    _readBridgeFile(name) {
        if (!this._bridgeDir)
            return null;
        try {
            const [, contents] = GLib.file_get_contents(GLib.build_filenamev([this._bridgeDir, name]));
            return JSON.parse(new TextDecoder().decode(contents));
        } catch {
            return null;
        }
    }

    _readLayout() {
        const layout = this._readBridgeFile('layout.json');
        const valid = layout && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(layout[key])) &&
            layout.x >= 0 && layout.y >= 0 && layout.width > 0 && layout.height > 0;
        this._layout = valid ? layout : null;
        if (valid) {
            this._legacyBridge = layout.desktopShape !== true;
            if (this._request && layout.requestSerial === this._request.serial) {
                this._request = null;
                this._publish();
            }
            if (Number.isSafeInteger(layout.tabKeySerial)) {
                this._registerTabKeys();
                if (this._tabKeys[0]?.serial <= layout.tabKeySerial) {
                    this._tabKeys = this._tabKeys.filter(key => key.serial > layout.tabKeySerial);
                    this._publish();
                }
            }
            if (this._legacyBridge && this._showingDesktop)
                this.showHome();
        }
        this._queueLayout();
    }

    _adoptTerminal(window, actor) {
        const caption = window.get_title();
        const title = caption && this._terminal.windows.find(candidate => caption.includes(candidate));
        if (!title || [...this._terminalWindows.values()].some(info => info.title === title))
            return false;
        this._windows.delete(window);
        this._terminalWindows.set(window, { title, actor, focus: 0 });
        window.stick();
        window.make_above();
        if (this._active === window)
            this._setActive(null);
        this._queueLayout();
        return true;
    }

    _readTerminal() {
        this._terminal = this._readBridgeFile('terminal.json') ?? { windows: [], active: null };
        let changed = false;
        for (const [window, { actor }] of this._windows)
            changed = this._adoptTerminal(window, actor) || changed;
        if (changed)
            this._publish();
        this._queueLayout();
    }

    _readAction() {
        const action = this._readBridgeFile('actions.json');
        if (!action)
            return;
        GLib.unlink(GLib.build_filenamev([this._bridgeDir, 'actions.json']));
        if (action.action === 'home') {
            if (!action.ifNative || this._active || this._showingDesktop)
                this.showHome();
            return;
        }
        if (action.action === 'focus-home') {
            if (this._home)
                this._home.activate(global.get_current_time());
            return;
        }
        if (action.action === 'focus-native') {
            if (this._active && !this._active.minimized)
                Main.activateWindow(this._active);
            else if (this._showingDesktop)
                this._desktop.focus();
            return;
        }
        if (action.action === 'welcome') {
            this._closeDesktop();
            return;
        }
        const window = [...this._windows.keys()].find(candidate => this._windows.get(candidate).id === action.id);
        if (window && action.action === 'activate')
            this._activate(window);
        else if (window && action.action === 'close')
            this._closeWindow(window);
    }

    _publish() {
        if (this._restarting || this._reconnecting)
            return;
        if (this._bridgeDir) {
            const state = {
                active: this._windows.get(this._active)?.id ?? null,
                desktop: this._showingDesktop,
                request: this._request,
                tabKeys: this._tabKeys,
                terminals: [...this._terminalWindows.values()].map(info => info.title),
                windows: [...this._windows].map(([window, { id }]) => ({
                    id,
                    title: window.get_title() || window.get_wm_class() || 'Application',
                })),
            };
            try {
                const serialized = JSON.stringify(state);
                if (serialized !== this._lastPublished) {
                    const path = GLib.build_filenamev([this._bridgeDir, 'windows.json']);
                    const temporary = path + '.tmp';
                    // The bridge can be rebuilt on login. Give readers a complete
                    // snapshot without forcing a disk flush from the window manager.
                    GLib.file_set_contents_full(temporary, serialized, GLib.FileSetContentsFlags.NONE, 0o600);
                    Gio.File.new_for_path(temporary).move(Gio.File.new_for_path(path), Gio.FileCopyFlags.OVERWRITE, null, null);
                    this._lastPublished = serialized;
                }
            } catch (error) {
                global.logWarning(`Binnamon could not publish its windows: ${error.message}`);
            }
        }
        this._tabsDirty = true;
        if (this._tabBar.visible)
            this._updateTabBar();
    }

    _updateTabBar() {
        if (!this._tabsDirty)
            return;
        this._tabsDirty = false;
        this._tabs.destroy_all_children();
        this._addTab('YHWH', !this._active && !this._showingDesktop, () => this.showHome());
        for (const window of this._windows.keys()) {
            this._addTab(window.get_title() || window.get_wm_class() || 'Application',
                window === this._active, () => this._activate(window));
            if (window.can_close())
                this._addTab('×', false, () => this._closeWindow(window), 'Close application');
        }
    }

    _addTab(label, active, callback, accessibleName = label) {
        const button = new St.Button({
            label: label.length > 32 ? `${label.slice(0, 29)}…` : label,
            accessible_name: accessibleName,
            style: active ? ACTIVE_TAB_STYLE : TAB_STYLE,
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        button.connect('clicked', callback);
        this._tabs.add_child(button);
    }

    _queueLayout() {
        if (this._syncId || this._shuttingDown)
            return;
        this._syncId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._syncId = 0;
            this._syncGeometry();
            return GLib.SOURCE_REMOVE;
        });
    }

    _surfaceHidden(id) {
        return this._layout?.nativeVisible === false && this._layout.externalTab === id;
    }

    _syncGeometry() {
        const monitor = Main.layoutManager.primaryIndex;
        if (monitor < 0)
            return;
        const workspace = global.workspace_manager.get_active_workspace();
        const area = workspace.get_work_area_for_monitor(monitor);
        const integrated = this._home && this._layout;
        const showTabs = this._windows.size > 0 && !integrated;
        const tabHeight = showTabs ? TAB_HEIGHT * St.ThemeContext.get_for_stage(global.stage).scale_factor : 0;
        this._tabBar.set_position(area.x, area.y);
        this._tabBar.set_size(area.width, tabHeight);
        if (showTabs)
            this._updateTabBar();
        this._tabBar.visible = showTabs;
        const [, , statusWidth, statusHeight] = this._status.get_preferred_size();
        this._status.set_position(area.x + (area.width - statusWidth) / 2,
            area.y + (area.height - statusHeight) / 2);
        this._status.visible = !this._home && !this._active;

        const base = { x: area.x, y: area.y + tabHeight, width: area.width, height: area.height - tabHeight };
        if (this._home)
            this._fitWindow(this._home, base);

        const frame = this._home?.get_frame_rect();
        const pane = (integrated && paneBounds(this._layout, frame, base)) || base;
        this._desktop?.update(integrated ? pane : null, this._showingDesktop && !this._surfaceHidden('desktop'));
        if (this._active) {
            const window = this._active, { id, actor } = this._windows.get(window);
            const hidden = this._surfaceHidden(id), restoring = this._hiddenWindow === window && !hidden;
            this._hiddenWindow = hidden ? window : null;
            if (hidden) {
                if (!window.minimized)
                    window.minimize();
            } else {
                this._fitWindow(window, pane);
                this._clipToPane(window, actor, pane);
                if (restoring) {
                    window.unminimize();
                    Main.activateWindow(window);
                }
            }
        } else {
            this._hiddenWindow = null;
        }
        this._placeTerminals(frame, base);
    }

    _placeTerminals(frame, base) {
        const active = this._terminal.active;
        const pane = frame && active && paneBounds(active, frame, base);
        for (const [window, info] of this._terminalWindows) {
            if (!this._terminal.windows.includes(info.title)) {
                window.delete(global.get_current_time());
            } else if (!pane || active.title !== info.title) {
                if (!window.minimized)
                    window.minimize();
            } else {
                this._fitWindow(window, pane);
                this._clipToPane(window, info.actor, pane);
                if (window.minimized)
                    window.unminimize();
                if (active.focus > info.focus) {
                    info.focus = active.focus;
                    Main.activateWindow(window);
                }
            }
        }
    }

    _fitWindow(window, { x, y, width, height }) {
        if (width < 1 || height < 1)
            return;
        if (window.is_fullscreen())
            window.unmake_fullscreen();
        if (window.get_maximized())
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        const frame = window.get_frame_rect();
        // Size hints can keep a client at a different size than the pane. Submit a
        // fresh request when either the pane or the client's observed frame changes.
        const resizable = window.allows_resize();
        const attempt = [x, y, width, height, frame.x, frame.y, frame.width, frame.height, resizable];
        const last = this._fitAttempts.get(window);
        if (last && last.every((value, index) => value === attempt[index]))
            return;
        this._fitAttempts.set(window, attempt);
        if (resizable) {
            if (frame.x !== x || frame.y !== y || frame.width !== width || frame.height !== height)
                window.move_resize_frame(false, x, y, width, height);
        } else {
            const left = x + Math.max(0, Math.floor((width - frame.width) / 2));
            const top = y + Math.max(0, Math.floor((height - frame.height) / 2));
            if (frame.x !== left || frame.y !== top)
                window.move_frame(false, left, top);
        }
    }

    _clipToPane(window, actor, pane) {
        const bounds = window.get_buffer_rect();
        const left = Math.max(0, pane.x - bounds.x);
        const top = Math.max(0, pane.y - bounds.y);
        const right = Math.min(bounds.width, pane.x + pane.width - bounds.x);
        const bottom = Math.min(bounds.height, pane.y + pane.height - bounds.y);
        if (left === 0 && top === 0 && right === bounds.width && bottom === bounds.height)
            actor.remove_clip();
        else
            actor.set_clip(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    }

    _shutdown() {
        this._shuttingDown = true;
        this._bridgeMonitor?.cancel();
        if (this._titleUpdateId)
            GLib.source_remove(this._titleUpdateId);
        if (this._restarting)
            return;
        this._desktop?.destroy();
        if (this._bridgeDir) {
            for (const name of ['actions.json', 'layout.json', 'terminal.json', 'windows.json', 'windows.json.tmp'])
                GLib.unlink(GLib.build_filenamev([this._bridgeDir, name]));
            GLib.rmdir(this._bridgeDir);
        }
    }
};
