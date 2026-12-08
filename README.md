![Hand-drawn interlinear table for Genesis 19:38](docs/benammon.png)

No comment.

# Benammon

`yhwh benammon [PATH]` opens the GTK workspace through
[Sinammon](https://github.com/the-third-mountain/yhwh-sinammon).
`yhwh benammon --session` starts the X11 desktop environment with its
YHWH workspace, Cinnamon panels, Muffin, and Nemo. The session also appears
as **Benammon** in display managers configured to read your install prefix.

Install [El](https://github.com/the-third-mountain/yhwh-el) for the desktop
session. Make El available on the session's PATH or set
`BINNAMON_YHWH_CHECKOUT` explicitly.

```sh
make check
make install PREFIX=~/.global
```

The Nix build uses the Cinnamon 6.6.9 runtime and applies this repository's
two small patches to upstream Muffin and Nemo. Developers can use `make deps`
to check out and patch the corresponding upstream source under `src/deps`.
The Cinnamon fork history and its license are retained here. See
[README.lots](README.lots) for the desktop integration and controls.
