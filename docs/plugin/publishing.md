# 发布插件

不用给 Vetta 提 PR，也不用等审核。插件放在你自己的 GitHub 仓库里，满足下面三条就会出现在能力页的「社区」分组：

1. 仓库是公开的，不是 fork，也没有归档。
2. 仓库带有 `vetta-plugin` topic（仓库主页 About 旁的齿轮里添加）。
3. 某个正式 Release 附有 `.vettapkg` 插件包。

索引定时更新，可能要等几小时。想马上收录，到 [openvetta/vetta-community](https://github.com/openvetta/vetta-community/issues/new?template=plugin.yml) 提一个 issue 填上仓库地址，机器人会立刻检查，并回复收录了什么、没收录的原因是什么。

## 发版

`npx @vetta-org/plugin-cli init` 创建的独立工程自带发布 workflow。改好 `plugin.json` 的 `version`，推一个对应的 tag：

```bash
git tag v1.2.0
git push origin v1.2.0
```

workflow 会构建、打包，并把 `.vettapkg` 附到 Release。之后每次更新都一样：升版本号，推 tag。已安装的用户会看到更新，由他们确认后才安装。

## 一个仓库放多个插件

可以，topic 只需打一次，不用写额外的配置。索引读的是插件包里的 `plugin.json`，源码目录怎么组织都行；每个插件单独一张卡片，各自安装和更新。

| tag | 发布什么 |
| --- | --- |
| `my-plugin-v1.2.0` | 只发布 id 为 `my-plugin` 的插件，版本须与它的 `plugin.json` 一致 |
| `v3` | 发布仓库里所有插件，各用自己的版本号 |

在已有仓库里 `init` 不会生成 workflow，把下面这份放到**仓库根目录**的 `.github/workflows/vetta-plugin-release.yml`，所有插件共用：

```yaml
# Push a version tag to publish. Vetta lists the .vettapkg files attached to releases of public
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
          GH_TOKEN: ${{ github.token }}
          TAG: ${{ github.ref_name }}
        run: |
          set -euo pipefail
          field() { node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]]' "$1" "$2"; }
          root="$PWD"
          only=""
          case "$TAG" in *-v[0-9]*) only="${TAG%-v[0-9]*}" ;; esac
          version="${TAG#"${only:+$only-}"v}"

          manifests=()
          while IFS= read -r manifest; do
            if [ -z "$only" ] || [ "$(field "$manifest" id)" = "$only" ]; then manifests+=("$manifest"); fi
          done < <(git ls-files -- plugin.json '*/plugin.json')
          if [ "${#manifests[@]}" -eq 0 ]; then
            echo "::error::No plugin.json matches $TAG"
            exit 1
          fi

          if [ -f package-lock.json ]; then npm ci; fi
          packages=()
          for manifest in "${manifests[@]}"; do
            cd "$root"
            id="$(field "$manifest" id)"
            actual="$(field "$manifest" version)"
            if { [ -n "$only" ] || [ "${#manifests[@]}" -eq 1 ]; } && [ "$actual" != "$version" ]; then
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
          gh release create "$TAG" "${packages[@]}" --verify-tag --generate-notes
```

也可以不用 workflow，自己构建后把 `.vettapkg` 传到 Release。

## 收录规则

- **ID**：小写字母、数字和连字符。归第一个收录它的仓库所有，仓库改名不受影响。`vetta-` 开头的和官方插件的 ID 保留。每个仓库最多 20 个。
- **版本**：`x.y.z` 正式版，取最高的一个。预发布的 Release 和 `1.0.0-beta` 这样的版本不收录。
- **内容不可替换**：同一版本以首次收录的包为准。改了内容就升版本号。
- **`pluginApiVersion`**：写成 `^2.0.0` 这种形式，版本取你实际用到的最低版本。
- **包大小**：不超过 50 MB。

分类写在 `plugin.json` 的 `categories` 里，最多 2 个，如 `["Design"]`；只能用[社区索引的名单](https://github.com/openvetta/vetta-community/blob/main/plugins/categories.json)里的名称，其他的会被忽略，插件照常收录。

卡片上的名称和描述取自 `plugin.json`，写成 `%key%` 并提供 `locales/en.json`、`locales/zh.json` 就能跟随界面语言。介绍优先用包内的 `README.md`（与 `plugin.json` 同目录，打包时自动带上），没有就用仓库的；作者显示为仓库所属的 GitHub 账号。

## 标记与封禁

社区插件默认显示「未审核」。Vetta 团队可能给认识的作者加上「认可」，它不带来额外权限，也不代表每个版本都审过。

包含恶意行为、冒充他人或侵权的插件会被移除并封禁，已安装的会被停用。发现问题请在索引仓库提 issue。

## 下架

去掉 topic，或删除 Release，下次更新索引时就会消失。已经安装的用户不受影响。
