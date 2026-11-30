{
  esbuild,
  gitMinimal,
  runCommand,
  testers,
  vetta,
  writeShellScriptBin,
  writeText,
}:

let
  dependencies = builtins.genList (i: builtins.toFile "vetta-test-data-${toString i}" "data") 3000;
  manifest = builtins.toFile "vetta-test-manifest" (
    builtins.concatStringsSep "\n" dependencies + "\n"
  );
  manifestLink = runCommand "vetta-test-manifest-link" { } ''ln -s ${manifest} "$out"'';
  largeTool = writeShellScriptBin "check-tool-data" ''
    manifest=$(readlink ${manifestLink}) || exit 1
    while IFS= read -r file; do
      [[ -r $file ]] || exit 1
    done < "$manifest"
  '';

  # Electron's Node mode has no app object. Use the packaged binary resolver.
  electron = writeText "electron.mjs" "export const app = { isPackaged: true };";
  runner = runCommand "vetta-sandbox-test.mjs" { nativeBuildInputs = [ esbuild ]; } ''
    cd ${../src/main/sandbox}
    esbuild --bundle --platform=node --format=esm --alias:electron=${electron} \
      --alias:@vetta/runtime-node=${../../../packages/runtime-node/src} \
      --alias:@vetta/action-rpc=${../../../packages/action-rpc/src/endpoint-file.ts} \
      --outfile="$out" <<'JS'
    import { assertSandboxAvailableForMode, getAvailableLinuxBubblewrapPath } from "./capability.ts";
    import { createLinuxBubblewrapCommandOperations, runWithSandboxShellGrant } from "@vetta/runtime-node/sandbox";

    await assertSandboxAvailableForMode("sandbox", async () => "sandbox");
    const shell = createLinuxBubblewrapCommandOperations({
      bubblewrapPath: getAvailableLinuxBubblewrapPath(),
      resolveShell: () => ({ executable: "/bin/bash", args: ["-c"] }),
    });
    const [command, path, ...allowWriteRoots] = process.argv.slice(2);
    const cwd = process.cwd();
    const { exitCode } = await runWithSandboxShellGrant(cwd, { allowReadRoots: [], allowWriteRoots }, () =>
      shell.exec(command, cwd, {
        env: { ...process.env, PATH: path || process.env.PATH },
        onData: chunk => process.stdout.write(chunk),
        timeout: 15,
      })
    );
    process.exitCode = exitCode ?? 1;
    JS
  '';
in
testers.runNixOSTest {
  name = "vetta-agent-sandbox";
  nodes.machine = {
    nix.enable = true;
    users.users.alice.isNormalUser = true;
    networking.hosts."127.0.0.1" = [ "vetta-sandbox.test" ];
    time.timeZone = "Asia/Singapore";
    environment.etc."vetta-test-host-only".text = "host fixture";
    virtualisation.additionalPaths = [ largeTool ];
    environment.systemPackages = [
      vetta
      gitMinimal
    ];
  };

  testScript = ''
    import shlex

    def as_user(command):
        return "su - alice -c " + shlex.quote(command)

    def sandbox(command, *write_roots, path=""):
        args = shlex.join(["vetta", "${runner}", command, path, *write_roots])
        return as_user(f"cd workspace && ELECTRON_RUN_AS_NODE=1 {args}")

    machine.wait_for_unit("multi-user.target")
    machine.succeed(as_user("mkdir workspace sibling && echo original > sibling/marker"))
    machine.succeed(sandbox("git init -q && echo hello > greeting && git add greeting && git ls-files --error-unmatch greeting"))
    machine.succeed(as_user("grep -Fx hello workspace/greeting"))

    machine.succeed(sandbox(
        "check-tool-data && test -r ${vetta}/share/applications/com.openvetta.Vetta.desktop "
        "&& test ! -e ${vetta}/bin/vetta && test ! -e ${runner} && test ! -w /nix/store "
        "&& test ! -e ../sibling/marker && echo ready > large-result",
        "${vetta}/share/applications",
        path="${largeTool}/bin:/usr/bin",
    ))
    machine.succeed(as_user("grep -Fx ready workspace/large-result"))
    machine.succeed("test -r /etc/vetta-test-host-only")
    machine.succeed(sandbox(
        "id -un | grep -Fx alice && getent hosts vetta-sandbox.test && test -r /etc/resolv.conf "
        "&& test ! -e /.host-etc/vetta-test-host-only"
    ))
    system_files = "sha256sum /etc/os-release /etc/localtime /etc/ssl/certs/ca-certificates.crt"
    assert machine.succeed(sandbox(system_files)).strip() == machine.succeed(system_files).strip()

    # The runner is a store path outside the installed tools' closures.
    machine.succeed(sandbox("test ! -e ${runner} && test ! -w /nix/store"))
    machine.succeed(sandbox("git --version && test ! -e ${vetta}", path="${gitMinimal}/bin:/usr/bin"))
    write_sibling = "echo changed > ../sibling/marker"
    machine.fail(sandbox(write_sibling))
    machine.succeed(as_user("grep -Fx original sibling/marker"))
    machine.succeed(sandbox(write_sibling, "/home/alice/sibling"))
    machine.succeed(as_user("grep -Fx changed sibling/marker"))
  '';
}
