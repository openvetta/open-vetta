{
  esbuild,
  gitMinimal,
  runCommand,
  testers,
  vetta,
  writeText,
}:

let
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

    # The runner is a store path outside the installed tools' closures.
    machine.succeed(sandbox("test ! -e ${runner}"))
    machine.succeed(sandbox("git --version && test ! -e ${vetta}", path="${gitMinimal}/bin:/usr/bin"))
    write_sibling = "echo changed > ../sibling/marker"
    machine.fail(sandbox(write_sibling))
    machine.succeed(as_user("grep -Fx original sibling/marker"))
    machine.succeed(sandbox(write_sibling, "/home/alice/sibling"))
    machine.succeed(as_user("grep -Fx changed sibling/marker"))
  '';
}
