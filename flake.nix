{
  description = "Vetta desktop for NixOS";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs =
    { nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      vetta = pkgs.callPackage ./apps/desktop/nix/package.nix { };
    in
    {
      packages.${system} = {
        inherit vetta;
        default = vetta;
      };

      checks.${system} = {
        desktop = vetta;
        sandbox = pkgs.callPackage ./apps/desktop/nix/sandbox-test.nix { inherit vetta; };
      };
    };
}
