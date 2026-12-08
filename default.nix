{ pkgs ? import <nixpkgs> {} }:
pkgs.callPackage ./nix/package.nix {
  src = pkgs.lib.cleanSourceWith {
    src = ./.;
    filter = name: type:
      !(builtins.elem (baseNameOf name) [ ".git" "build" "deps" "result" ]);
  };
}
