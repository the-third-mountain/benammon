const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(__dirname, '../js/ui/binnamon.js'), 'utf8');

function load(output, successful = true) {
  const shortcuts = new Map();
  const Gio = {
    SubprocessFlags: { STDOUT_PIPE: 1, STDERR_SILENCE: 2 },
    Subprocess: {
      new(args) {
        assert.equal(args.join(' '), 'binnamon-yhwh --desktop-keys');
        return {
          get_successful: () => successful,
          communicate_utf8_finish: () => [true, output],
          communicate_utf8_async(_input, _cancel, callback) { callback(this, {}); },
        };
      },
    },
  };
  const winManager = vm.runInNewContext(source + '\nBinnamonShell;', {
    imports: {
      gi: { GLib: {}, Gio }, ui: { main: { keybindingManager: {
        addHotKey(_name, accelerator, callback) { shortcuts.set(accelerator, callback); },
      } } },
    },
  });
  const shell = Object.assign(Object.create(winManager.prototype), {
    _home: {}, _layout: {}, _tabKeys: [], _tabKeySerial: 0, _publish() {},
  });
  shell._registerTabKeys();
  return { shell, shortcuts };
}

test('Cinnamon registers the same scoped workspace chord without treating Ctrl+L as global', () => {
  const { shell, shortcuts } = load(JSON.stringify([
    { action: 'toggle-files', combo: 'ctrl/alt/f2', gtk: '<Control><Alt>F2' },
    { action: 'focus-files', combo: 'ctrl/l', gtk: '<Control>l' },
    { action: 'focus-files', combo: 'shift/l', gtk: '<Shift>l' },
  ]));
  assert.deepEqual([...shortcuts.keys()], ['<Control><Alt>F2']);
  shortcuts.get('<Control><Alt>F2')();
  assert.equal(shell._tabKeys[0].combo, 'ctrl/alt/f2');
});

test('Cinnamon distinguishes an empty keymap from an older El runtime', () => {
  assert.equal(load('[]').shortcuts.size, 0);
  const { shortcuts } = load('', false);
  assert.equal(shortcuts.has('<Control><Shift>e'), true);
  assert.equal(shortcuts.has('<Alt>9'), true);
  assert.equal(shortcuts.has('<Control>l'), false);
});
