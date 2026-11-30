{
  lib,
  appimageTools,
  bubblewrap,
  desktop-file-utils,
  fetchurl,
  makeWrapper,
  nix,
  python3,
  replaceVarsWith,
}:

let
  appId = "com.openvetta.Vetta";
  storeView = "/.vetta-store";
  sandboxBwrap =
    fhsenv:
    replaceVarsWith {
      name = "vetta-bwrap";
      src = ./bwrap.py;
      isExecutable = true;
      replacements = {
        inherit
          bubblewrap
          fhsenv
          nix
          python3
          storeView
          ;
        inherit (builtins) storeDir;
      };
    };
in
appimageTools.wrapType2 (finalAttrs: {
  pname = "vetta";
  version = "0.6.34";

  src = fetchurl {
    url = "https://github.com/openvetta/open-vetta/releases/download/v${finalAttrs.version}/Vetta-${finalAttrs.version}.AppImage";
    hash = "sha256-+psmJbvC+whuKnk8oFib35BjC9N8VyfAa7hRUQi73Ag=";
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
    # Updates are managed by Nix.
    wrapProgram "$out/bin/vetta" --unset APPIMAGE --set CHROME_DESKTOP ${appId}.desktop \
      --set-default VETTA_LINUX_BWRAP_PATH ${sandboxBwrap finalAttrs.finalPackage.fhsenv}

    cp ${finalAttrs.contents}/Vetta.desktop ${appId}.desktop
    desktop-file-install --dir="$out/share/applications" \
      --set-key=Exec --set-value="$out/bin/vetta %U" \
      --set-key=StartupWMClass --set-value=vetta \
      --set-icon=${appId} \
      --remove-key=X-AppImage-Version ${appId}.desktop
    install -Dm444 ${finalAttrs.contents}/usr/share/icons/hicolor/256x256/apps/Vetta.png \
      "$out/share/icons/hicolor/256x256/apps/${appId}.png"
    install -Dm444 ${finalAttrs.contents}/usr/share/mime/packages/Vetta.xml \
      "$out/share/mime/packages/${appId}.xml"
  '';

  meta = {
    description = "Vetta AI agent desktop application";
    homepage = "https://www.openvetta.com";
    mainProgram = "vetta";
    platforms = [ "x86_64-linux" ];
    license = lib.licenses.asl20;
  };
})
