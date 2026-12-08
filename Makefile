.DEFAULT_GOAL := build
PREFIX ?= $(HOME)/.global
NIX_BUILD ?= nix-build
PYTHON ?= python3
MUFFIN_URL ?= https://github.com/linuxmint/muffin.git
NEMO_URL ?= https://github.com/linuxmint/nemo.git
MUFFIN_REF ?= 6.6.3
NEMO_REF ?= 6.6.4
MUFFIN_SRC := src/deps/muffin
NEMO_SRC := src/deps/nemo

.PHONY: build check deps install uninstall
build:
	@command -v "$(NIX_BUILD)" >/dev/null || { echo 'Install Nix and configure nixpkgs with Cinnamon 6.6.9 to build the Benammon session.' >&2; exit 1; }
	mkdir -p build
	"$(NIX_BUILD)" --out-link build/runtime

check: build
	build/runtime/bin/yhwh-benammon --help
	@version="$$(build/runtime/bin/yhwh-benammon --session --version || :)"; test -n "$$version" && printf "%s\n" "$$version"
	@test -f build/runtime/share/binnamon/js/ui/binnamon.js
	@test -f build/runtime/share/xsessions/binnamon-session.desktop
	node --test tests/workspace-keys.test.cjs

deps:
	@mkdir -p src/deps
	@test -d "$(MUFFIN_SRC)/.git" || git clone --depth 1 --branch "$(MUFFIN_REF)" "$(MUFFIN_URL)" "$(MUFFIN_SRC)"
	@test -d "$(NEMO_SRC)/.git" || git clone --depth 1 --branch "$(NEMO_REF)" "$(NEMO_URL)" "$(NEMO_SRC)"
	@git -C "$(MUFFIN_SRC)" apply --reverse --check ../../../nix/patches/muffin.patch 2>/dev/null || git -C "$(MUFFIN_SRC)" apply ../../../nix/patches/muffin.patch
	@git -C "$(NEMO_SRC)" apply --reverse --check ../../../nix/patches/nemo.patch 2>/dev/null || git -C "$(NEMO_SRC)" apply ../../../nix/patches/nemo.patch

install: build
	"$(PYTHON)" scripts/install-benammon.py install "$(DESTDIR)$(PREFIX)" "$$(realpath build/runtime)"

uninstall:
	"$(PYTHON)" scripts/install-benammon.py uninstall "$(DESTDIR)$(PREFIX)"
