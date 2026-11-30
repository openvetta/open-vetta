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
  appId = "com.openvetta.Vetta";
  storeView = "/.vetta-store";
  sandboxStore =
    fhsenv:
    writeShellApplication {
      name = "vetta-sandbox-store";
      runtimeInputs = [
        bubblewrap
        coreutils
        nix
        util-linux
      ];
      text = ''
        roots=(${fhsenv})
        policy=()
        while (($#)) && [[ $1 != -- ]]; do
          case $1 in
            --setenv|--ro-bind)
              if [[ $1 == --setenv && $2 == PATH ]]; then
                mapfile -d : -t dirs < <(printf '%s:' "$3")
                for dir in "''${dirs[@]}"; do
                  [[ -d $dir ]] || continue
                  path=$(realpath -e -- "$dir")
                  if [[ $path == ${builtins.storeDir}/* ]]; then
                    roots+=("$path")
                  fi
                done
              elif [[ $1 == --ro-bind && $2 == /etc && $3 == /etc ]]; then
                # buildFHSEnv links these system files into /.host-etc.
                for file in passwd group hosts nsswitch.conf resolv.conf os-release localtime \
                  ssl/certs/ca-certificates.crt ssl/certs/ca-bundle.crt pki/tls/certs/ca-bundle.crt; do
                  policy+=(--ro-bind-try "/etc/$file" "/.host-etc/$file")
                done
              fi
              policy+=("$1" "$2" "$3")
              shift 3
              ;;
            *)
              policy+=("$1")
              shift
              ;;
          esac
        done

        # A mount table can hold the entire closure without expanding bwrap's argv.
        mount --no-mtab -t tmpfs tmpfs ${storeView}
        nix-store --store auto --query --requisites "''${roots[@]}" | while IFS= read -r path; do
          target="${storeView}/''${path##*/}"
          if [[ -L $path ]]; then
            cp -P -- "$path" "$target"
          else
            if [[ -f $path ]]; then
              : > "$target"
            fi
            printf '%s %s none rbind,ro=recursive,X-mount.mkdir 0 0\n' "$path" "$target"
          fi
        done > ${storeView}/fstab
        mount --all --internal-only --no-mtab --fstab ${storeView}/fstab
        rm ${storeView}/fstab

        # Only the private mount setup needs user-namespace capabilities.
        exec setpriv --inh-caps=-all --ambient-caps=-all bwrap --bind ${storeView} ${builtins.storeDir} \
          "''${policy[@]}" --remount-ro ${builtins.storeDir} "$@"
      '';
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
    makeWrapper ${util-linux}/bin/unshare "$out/libexec/vetta-bwrap" \
      --add-flags "--map-current-user --mount --keep-caps" \
      --add-flag ${lib.getExe (sandboxStore finalAttrs.finalPackage.fhsenv)}
    # Updates are managed by Nix.
    wrapProgram "$out/bin/vetta" --unset APPIMAGE --set CHROME_DESKTOP ${appId}.desktop \
      --set-default VETTA_LINUX_BWRAP_PATH "$out/libexec/vetta-bwrap"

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
