{
  lib,
  appimageTools,
  asar,
  bubblewrap,
  coreutils,
  desktop-file-utils,
  fetchurl,
  jq,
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
  version = "0.6.35";

  src = fetchurl {
    url = "https://github.com/openvetta/open-vetta/releases/download/v${finalAttrs.version}/Vetta-${finalAttrs.version}.AppImage";
    hash = "sha256-o/qLKWnc+kkkEGw43LFxM9Dz/1xBufDQ6YzExOMsOXk=";
  };

  # AppRun uses unshare to detect whether the Chromium sandbox can run.
  extraPkgs = pkgs: [ pkgs.util-linux ];
  extraBwrapArgs = [
    "--dir"
    storeView
  ];

  nativeBuildInputs = [
    asar
    desktop-file-utils
    jq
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

    # Electron falls back to the package name when a release omits desktopName.
    asar extract-file ${finalAttrs.contents}/resources/app.asar package.json
    desktop_name=$(jq -r '.desktopName // (.name + ".desktop")' package.json)
    cp ${finalAttrs.contents}/*.desktop "$desktop_name"
    desktop-file-install --dir="$out/share/applications" \
      --set-key=Exec --set-value="$out/bin/vetta %U" \
      --remove-key=X-AppImage-Version "$desktop_name"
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
