// -*- mode: js; js-indent-level: 4; indent-tabs-mode: nil -*-

const Cinnamon = imports.gi.Cinnamon;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Meta = imports.gi.Meta;
const St = imports.gi.St;
const Main = imports.ui.main;
const Signals = imports.signals;

const DEFAULT_PIPELINE =
    'vp8enc min-quantizer=13 max-quantizer=13 cpu-used=6 deadline=1 threads=%T ! queue ! mux.video_0 ' +
    'pulsesrc device=@DEFAULT_MONITOR@ provide-clock=false ! audioconvert ! audioresample ! opusenc ! queue ! mux.audio_0 ' +
    'webmmux name=mux';
const INDICATOR_SIZE = 12;
const INDICATOR_MARGIN = 12;

var ScreenRecorder = class ScreenRecorder {
    constructor() {
        this.recorder = null;
        this._watchId = 0;
        this.recorderSettings = new Gio.Settings({ schema_id: 'org.cinnamon.recorder' });

        this._indicator = new St.Widget({
            name: 'screen-recording-indicator',
            visible: false,
            reactive: false,
            width: INDICATOR_SIZE,
            height: INDICATOR_SIZE,
            style: 'background-color: #f13535; border: 1px solid white; border-radius: 6px;',
        });
        Main.layoutManager.addChrome(this._indicator, { visibleInFullscreen: true, affectsInputRegion: false });
        Main.layoutManager.connect('monitors-changed', () => this._position_indicator());

        Meta.keybindings_set_custom_handler('toggle-recording', () => this.toggle_recording());
    }

    get recording() {
        return this.recorder !== null && this.recorder.is_recording();
    }

    set recording(record) {
        if (record)
            this._start_recording();
        else
            this._stop_recording();
    }

    _position_indicator() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (monitor)
            this._indicator.set_position(monitor.x + INDICATOR_MARGIN,
                monitor.y + monitor.height - INDICATOR_MARGIN - INDICATOR_SIZE);
    }

    _start_recording() {
        if (this.recording)
            return;

        if (this.recorder !== null)
            this._finish_recording();

        // A stopped recorder can still be finalizing its file in GStreamer.
        const recorder = new Cinnamon.Recorder({ stage: global.stage, display: global.display });
        recorder.set_framerate(this.recorderSettings.get_int('framerate'));
        recorder.set_file_template('cinnamon-%Y-%m-%dT%H%M%S.%f%z.' + this.recorderSettings.get_string('file-extension'));
        recorder.set_pipeline(this.recorderSettings.get_string('pipeline').trim() || DEFAULT_PIPELINE);
        recorder.record();
        if (!recorder.is_recording()) {
            Main.notifyError(_('Screen recording could not start'), _('See the Cinnamon log for details.'));
            return;
        }

        this.recorder = recorder;
        this._position_indicator();
        this._indicator.get_parent().set_child_above_sibling(this._indicator, null);
        this._indicator.show();
        this.emit("recording", true);

        // The native recorder closes itself on asynchronous pipeline errors.
        this._watchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            if (this.recording)
                return GLib.SOURCE_CONTINUE;

            this._watchId = 0;
            this._finish_recording();
            Main.notifyError(_('Screen recording stopped unexpectedly'), _('See the Cinnamon log for details.'));
            return GLib.SOURCE_REMOVE;
        });
    }

    _stop_recording() {
        if (this.recording)
            this.recorder.close();
        if (this.recorder !== null)
            this._finish_recording();
    }

    _finish_recording() {
        if (this._watchId !== 0) {
            GLib.source_remove(this._watchId);
            this._watchId = 0;
        }
        this.recorder = null;
        this._indicator.hide();
        this.emit("recording", false);
    }

    toggle_recording() {
        this.recording = !this.recording;
        return this.recording;
    }
}
Signals.addSignalMethods(ScreenRecorder.prototype);
