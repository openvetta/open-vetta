/** Where a repository of its own keeps the release workflow. */
export const RELEASE_WORKFLOW_PATH = ".github/workflows/vetta-plugin-release.yml";

/**
 * Builds and attaches the package when a version tag is pushed. The same file serves a repository
 * with one plugin (`v1.2.0`) and one with several (`<plugin-id>-v1.2.0`, or `v3` for all of them).
 */
export function renderReleaseWorkflow(): string {
	return `# Push a version tag to publish. Vetta lists the .vettapkg files attached to releases of public
# repositories that carry the vetta-plugin topic.
#   v1.2.0            the plugin in this repository; with several plugins, all of them
#   my-plugin-v1.2.0  only that plugin
name: vetta-plugin-release

on:
  push:
    tags: ["v[0-9]*", "*-v[0-9]*"]

permissions:
  contents: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - name: Build and publish
        env:
          GH_TOKEN: \${{ github.token }}
          TAG: \${{ github.ref_name }}
        run: |
          set -euo pipefail
          field() { node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]]' "$1" "$2"; }
          root="$PWD"
          only=""
          case "$TAG" in *-v[0-9]*) only="\${TAG%-v[0-9]*}" ;; esac
          version="\${TAG#"\${only:+$only-}"v}"

          manifests=()
          while IFS= read -r manifest; do
            if [ -z "$only" ] || [ "$(field "$manifest" id)" = "$only" ]; then manifests+=("$manifest"); fi
          done < <(git ls-files -- plugin.json '*/plugin.json')
          if [ "\${#manifests[@]}" -eq 0 ]; then
            echo "::error::No plugin.json matches $TAG"
            exit 1
          fi

          if [ -f package-lock.json ]; then npm ci; fi
          packages=()
          for manifest in "\${manifests[@]}"; do
            cd "$root"
            id="$(field "$manifest" id)"
            actual="$(field "$manifest" version)"
            if { [ -n "$only" ] || [ "\${#manifests[@]}" -eq 1 ]; } && [ "$actual" != "$version" ]; then
              echo "::error::$manifest is version $actual, but the tag says $version"
              exit 1
            fi
            cd "$root/$(dirname "$manifest")"
            if [ ! -f "$root/package-lock.json" ]; then
              if [ -f package-lock.json ]; then npm ci; else npm install; fi
            fi
            npm run build
            npm run pack
            packages+=("$PWD/release/$id-$actual.vettapkg")
          done
          cd "$root"
          gh release create "$TAG" "\${packages[@]}" --verify-tag --generate-notes
`;
}
