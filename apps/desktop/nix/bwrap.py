#!@python3@/bin/python3 -I
import os
import subprocess
import sys

BWRAP = "@bubblewrap@/bin/bwrap"
NIX_STORE = "@nix@/bin/nix-store"
STORE = "@storeDir@"
VIEW = "@storeView@"
HOST_CONFIG = (
    "passwd",
    "group",
    "hosts",
    "nsswitch.conf",
    "resolv.conf",
    "os-release",
    "localtime",
    "ssl/certs/ca-certificates.crt",
    "ssl/certs/ca-bundle.crt",
    "pki/tls/certs/ca-bundle.crt",
)


def options_fd(options):
    fd = os.memfd_create("vetta-bwrap-args", flags=0)
    with os.fdopen(fd, "wb", closefd=False) as file:
        file.write(b"\0".join(map(os.fsencode, options)) + b"\0")
        file.seek(0)
    return str(fd)


def store_mounts(paths, destination):
    mounts = []
    for path in paths:
        target = os.path.join(destination, os.path.basename(path))
        if os.path.islink(path):
            mounts.extend(("--symlink", os.readlink(path), target))
        else:
            mounts.extend(("--ro-bind", path, target))
    return mounts


def exec_with_store(roots, policy, command):
    result = subprocess.run(
        [NIX_STORE, "--store", "auto", "--query", "--requisites", *sorted(roots)],
        check=False,
        stdout=subprocess.PIPE,
        text=True,
    )
    if result.returncode:
        sys.exit(result.returncode)
    paths = result.stdout.splitlines()
    # Bind granted subdirectories before sealing their parent store mount.
    policy = [*policy, "--remount-ro", STORE]
    store = ["--tmpfs", STORE]
    stages = []
    setup = ["--tmpfs", VIEW]

    # bwrap counts expanded --args entries towards its 9000-argument limit.
    # For large closures, build the view in batches before applying Vetta's policy.
    fixed = 2 + len(policy) + len(command)
    while paths and fixed + len(store) + 3 * len(paths) > 9000:
        batch, paths = paths[:2000], paths[2000:]
        fd = options_fd(store_mounts(batch, VIEW))
        stage = [BWRAP, "--die-with-parent", "--dev-bind", "/", "/"]
        stages.extend([*stage, *setup, "--args", fd, "--"])
        setup = []
        store = ["--bind", VIEW, STORE]

    fd = options_fd([*store, *store_mounts(paths, STORE), *policy])
    os.execv(BWRAP, [*stages, BWRAP, "--args", fd, *command])


def main(args):
    roots = {"@fhsenv@"}
    config = []
    index = 0
    while index < len(args) and args[index] != "--":
        option = args[index]
        index += 1
        if option not in ("--ro-bind", "--setenv"):
            continue
        first, second = args[index : index + 2]
        index += 2
        if option == "--setenv" and first == "PATH":
            for entry in second.split(os.pathsep):
                path = os.path.realpath(entry)
                if os.path.isdir(entry) and path.startswith(STORE + "/"):
                    roots.add(path)
        elif option == "--ro-bind" and first == second == "/etc":
            # buildFHSEnv links these system files into /.host-etc.
            for name in HOST_CONFIG:
                config.extend(("--ro-bind-try", f"/etc/{name}", f"/.host-etc/{name}"))

    exec_with_store(roots, [*config, *args[:index]], args[index:])


if __name__ == "__main__":
    main(sys.argv[1:])
