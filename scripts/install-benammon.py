"""Expose the built Benammon session and its desktop launcher."""

from pathlib import Path
import subprocess
import sys


def main(action, prefix, runtime=None):
    root = prefix / "lib/yhwh-benammon"
    links = {
        prefix / "bin/yhwh-benammon": root / "bin/yhwh-benammon",
        prefix / "bin/binnamon-session": root / "bin/binnamon-session",
        prefix / "share/man/man1/yhwh-benammon.1": root / "share/man/man1/yhwh-benammon.1",
        prefix / "share/xsessions/binnamon-session.desktop": root / "share/xsessions/binnamon-session.desktop",
    }
    if action == "uninstall":
        for link, target in links.items():
            if link.is_symlink() and link.readlink() == target:
                link.unlink()
        if root.is_symlink() and str(root.readlink()).startswith("/nix/store/"):
            root.unlink()
        return

    for link, target in links.items():
        if (link.is_symlink() or link.exists()) and not (link.is_symlink() and link.readlink() == target):
            raise FileExistsError(f"A different file already exists at {link}")
    if (root.is_symlink() or root.exists()) and not (root.is_symlink() and str(root.readlink()).startswith("/nix/store/")):
        raise FileExistsError(f"A different file already exists at {root}")
    root.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["nix-store", "--add-root", root, "--indirect", "--realise", runtime], check=True)
    for link, target in links.items():
        if not link.is_symlink():
            link.parent.mkdir(parents=True, exist_ok=True)
            link.symlink_to(target)


if __name__ == "__main__":
    try:
        main(sys.argv[1], Path(sys.argv[2]).expanduser().resolve(), *sys.argv[3:])
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Benammon: {error}")
