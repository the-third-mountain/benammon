Binnamon
========

Binnamon is a Cinnamon fork with a YHWH workspace, the Cinnamon panel, Nemo
desktop icons, and Muffin window management. It shares the signed-in user's
Cinnamon preferences.

The name joins Cinnamon with Ben-Ammi, the son born to Lot's younger
daughter after she and her sister got their father drunk with wine and slept
with him. Genesis 19:30–38 names Ben-Ammi as the ancestor of the Ammonites,
the sons of Ammon.

Starting a session
------------------

Select Binnamon in LightDM to start the YHWH workspace on NixOS. Set
``BINNAMON_SESSION=0`` in the login environment to use the conventional Cinnamon
desktop. Binnamon looks for the built YHWH checkout at
``~/Desktop/stuff/root/src/the-third-mountain/YHWH``. Set
``BINNAMON_YHWH_CHECKOUT`` to use a different checkout. With the YHWH workspace
enabled, native application windows open as tabs. Use ``Super+Shift+Esc`` to
return to the workspace.

The workspace embeds your default terminal emulator in the **Terminal** and
**Eternal** panes. Choose the terminal in Preferred Applications. The emulator
uses its own appearance and keybindings.

``Ctrl+Shift+E`` shows or hides Files. ``Ctrl+Shift+B`` shows or hides the
maximized terminal. ``Ctrl+Shift+F`` hides both panes and restores their
previous layout on the next press. These shortcuts also work in native app
tabs and on the X11 Desktop tab.

In the X11 workspace, use your Cinnamon **Show Desktop** shortcut (``Super+D``
by default) to toggle Nemo’s desktop icons and Cinnamon wallpaper inside the
YHWH focus pane. Open files and apps from the desktop as usual. Closing the
selected workspace, native app, or Desktop tab selects its right neighbor,
or its left neighbor at the end of the bar. ``Ctrl+T`` opens a Welcome tab.

Drag workspace, native app, and Desktop tabs into any order in the same bar.
The insertion line shows the exact destination before you release.

Open **Profile pictures** in Cinnamon System Settings or **Profiles** in the
YHWH settings to change the user and root pictures independently. Both open
the same settings and use the same picture files for the signed-in account.

Screen recording
----------------

Press ``Ctrl+Shift+Alt+R`` to start or stop a full-desktop recording with
system audio. A red dot appears at the bottom left of the primary display
while recording. Binnamon saves the WebM file to your Videos folder, or
your home directory if the Videos folder is unavailable.

Upstream Cinnamon
=================

Cinnamon is a Linux desktop that provides advanced innovative features and a traditional user experience.

The desktop layout is similar to GNOME 2 with underlying technology forked from the GNOME Shell.
Cinnamon makes users feel at home with an easy-to-use and comfortable desktop experience.


Contributing
============
Cinnamon is on GitHub at https://github.com/linuxmint/cinnamon.

Note that some issues may not be with Cinnamon itself. For a list of related components,
please see https://projects.linuxmint.com/cinnamon/.


License
=======
Cinnamon is distributed under the terms of the GNU General Public License,
version 2 or later. See the COPYING file for details.

