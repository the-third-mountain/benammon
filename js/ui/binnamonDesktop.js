const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Meta = imports.gi.Meta;
const Main = imports.ui.main;

var DesktopPane = class DesktopPane {
    constructor() {
        this.windows = new Map();
        this._pane = null;
        this._monitor = null;
        this._visible = false;
        this._focusPending = false;
        this._process = null;
        this._background = null;
    }

    track(actor) {
        const window = actor.meta_window;
        if (window.get_wm_class_instance()?.toLowerCase() !== 'nemo-desktop' || this.windows.has(window))
            return;

        this.windows.set(window, actor);
        window.connect('unmanaged', () => this.windows.delete(window));
        window.connect('position-changed', () => this._syncWindows());
        this._syncWindows();
    }

    start() {
        if (this._process || this.windows.size)
            return;

        const executable = GLib.getenv('BINNAMON_NEMO_DESKTOP') || GLib.find_program_in_path('nemo-desktop');
        if (!executable)
            return;
        try {
            const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
            launcher.unsetenv('DESKTOP_AUTOSTART_ID');
            this._process = launcher.spawnv([executable]);
            this._process.wait_async(null, (process, result) => {
                process.wait_finish(result);
                this._process = null;
            });
        } catch (error) {
            global.logWarning(`Binnamon could not start Nemo Desktop: ${error.message}`);
        }
    }

    getWorkRect(monitor) {
        return monitor === this._monitor?.index ? this._pane : null;
    }

    focus() {
        this._focusPending = true;
        this._syncWindows();
    }

    update(pane, visible) {
        const monitor = Main.layoutManager.primaryMonitor;
        const geometryChanged = this._monitor?.index !== monitor?.index ||
            ['x', 'y', 'width', 'height'].some(key => this._pane?.[key] !== pane?.[key]);
        const visibilityChanged = this._visible !== visible;
        if (!geometryChanged && !visibilityChanged)
            return;
        if (visible && visibilityChanged)
            this._focusPending = true;
        else if (!visible)
            this._focusPending = false;
        this._pane = pane;
        this._monitor = monitor;
        this._visible = visible;
        if (visible && (geometryChanged || visibilityChanged))
            Main.cinnamonDBusService.EmitMonitorsChanged();

        if (visible && pane && monitor) {
            if (!this._background) {
                this._background = Meta.X11BackgroundActor.new_for_display(global.display);
                global.window_group.insert_child_above(this._background, global.background_actor);
            }
            // Fit the live Cinnamon wallpaper to the pane, including the far edge
            // that would otherwise be hidden by YHWH's sidebar.
            const scaleX = pane.width / monitor.width;
            const scaleY = pane.height / monitor.height;
            this._background.set_clip(monitor.x, monitor.y, monitor.width, monitor.height);
            this._background.set_position(pane.x - monitor.x * scaleX, pane.y - monitor.y * scaleY);
            this._background.set_scale(scaleX, scaleY);
            this._background.show();
        } else {
            this._background?.hide();
        }
        this._syncWindows();
    }

    _syncWindows() {
        for (const [window, actor] of this.windows) {
            const visible = this._visible && this._pane && window.get_monitor() === this._monitor?.index;
            actor.opacity = visible ? 255 : 0;
            if (visible && this._focusPending) {
                this._focusPending = false;
                window.focus(global.get_current_time());
            }
        }
    }

    destroy() {
        this._process?.force_exit();
        this._background?.destroy();
    }
};
