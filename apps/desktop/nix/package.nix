{
  lib,
  appimageTools,
  bubblewrap,
  coreutils,
  desktop-file-utils,
  fetchurl,
  makeWrapper,
  nix,
  util-linux,
  writeShellApplication,
}:

let
  storeView = "/.vetta-store";
  sandbox = writeShellApplication {
    name = "vetta-sandbox-store";
    runtimeInputs = [
      bubblewrap
      coreutils
      nix
      util-linux
    ];
    text = builtins.readFile ./sandbox.sh;
  };
in
appimageTools.wrapType2 (finalAttrs: {
  pname = "vetta";
  version = "0.6.38";

  src = fetchurl {
    url = "https://github.com/openvetta/open-vetta/releases/download/v${finalAttrs.version}/Vetta-${finalAttrs.version}.AppImage";
    hash = "sha256-J55CbQhueI6Lc77/BhZ9hn0nf30zWGDW2qGD3uBlqcw=";
  };

  # AppRun uses unshare to detect whether the Chromium sandbox can run.
  extraPkgs = pkgs: [ pkgs.util-linux ];
  extraBwrapArgs = [
    "--dir"
    storeView
  ];

  nativeBuildInputs = [
    desktop-file-utils
    makeWrapper
  ];

  extraInstallCommands = ''
    makeWrapper ${util-linux}/bin/unshare "$out/libexec/vetta-bwrap" \
      --add-flags "--map-current-user --mount --keep-caps" \
      --add-flag ${lib.getExe sandbox} \
      --add-flag ${finalAttrs.finalPackage.fhsenv} --add-flag ${storeView}
    # Updates are managed by Nix.
    wrapProgram "$out/bin/vetta" --unset APPIMAGE \
      --set-default VETTA_LINUX_BWRAP_PATH "$out/libexec/vetta-bwrap"

    cp ${finalAttrs.contents}/*.desktop vetta.desktop
    desktop-file-install --dir="$out/share/applications" \
      --set-key=Exec --set-value="$out/bin/vetta %U" \
      --set-key=StartupWMClass --set-value=vetta \
      --remove-key=X-AppImage-Version vetta.desktop
    cp -r ${finalAttrs.contents}/usr/share/icons "$out/share/"
    install -Dm444 -t "$out/share/mime/packages" ${finalAttrs.contents}/usr/share/mime/packages/Vetta.xml
  '';

  meta = {
    description = "Vetta AI agent desktop application";
    homepage = "https://www.openvetta.com";
    mainProgram = "vetta";
    platforms = [ "x86_64-linux" ];
    license = lib.licenses.asl20;
  };
})
