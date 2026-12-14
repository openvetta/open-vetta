# 配色主题（themes）

插件可以携带一个或多个配色主题。用户在 **设置 → 外观 → 主题颜色** 里挑选，它们与内置主题排在一起，下面注明来自哪个插件。需要 Plugin API `^2.20.0`。

主题是数据，不是代码：宿主直接从清单读取，不经过 `activate`，也不需要任何权限。一个插件可以只带主题、不写一行代码。

完整示例：`packages/plugins/externals/classic-color-themes`。

## 声明

```json
{
  "id": "my-themes",
  "name": "My Themes",
  "version": "0.1.0",
  "pluginApiVersion": "^2.20.0",
  "themes": [
    { "id": "nord", "label": "Nord", "path": "themes/nord.json" },
    { "id": "rose-pine", "label": "%rosePine%", "path": "themes/rose-pine.json" }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 插件内唯一。发布后不要改：用户选中的主题按 `<插件 id>/<主题 id>` 记录，改了就回落默认主题。 |
| `label` | 展示名，可用 `%key%`（见 [i18n](./manifest.md#i18n)）。 |
| `path` | 主题文件，相对插件根目录。`vetta-plugin pack` 会自动带上。 |

一个插件最多 64 个主题。只带主题的插件省略 `entry` 与 `moduleFederation`；这两个字段要么都写，要么都不写。

## 主题文件

```json
{
  "light": { "background": "#fdf6e3", "foreground": "#073642", "primary": "#1d6fa5" },
  "dark": { "background": "#002b36", "foreground": "#eee8d5", "primary": "#4aa8e0" }
}
```

`light` 与 `dark` 至少写一个。每一侧只写想改的字段，没写的沿用宿主默认主题，所以以后宿主新增颜色时旧主题照常可用。

| 分组 | 字段 |
| --- | --- |
| 底色与文字 | `background` `foreground` `card` `cardForeground` `popover` `popoverForeground` `panel` `muted` `mutedForeground` |
| 强调与状态 | `primary` `primaryForeground` `secondary` `secondaryForeground` `accent` `accentForeground` `destructive` `destructiveForeground` |
| 边线与输入 | `border` `input` `inputBarBg` `ring` |
| 图表 | `chart1` … `chart5` |
| 形状 | `radius`（`px` 或 `rem`） |
| 阴影 | `shadow2xs` `shadowXs` `shadowSm` `shadow` `shadowMd` `shadowLg` `shadowXl` `shadow2xl` |

`panel` 是活动面板的底色，`inputBarBg` 是输入框的底色。改了 `background` 却漏掉这两个，界面会出现一块没换色的区域。

**颜色只接受十六进制和 `rgb()` / `rgba()`（逗号写法）。** 终端和图表自己解析颜色值，认不出 `oklch()`、`hsl()` 或颜色名。字段名拼错、颜色写法不支持都会直接报错，不会悄悄失效：`vetta-plugin validate`、`vetta-plugin pack` 和安装时都会检查。

## 只有一种明暗的主题

只写 `dark` 的主题在外观里标「仅深色」。用户选中它时宿主切到深色；之后用户切回浅色，看到的是默认浅色，主题选择仍然保留。只写 `light` 时相反。

## 生命周期

- 启用插件后主题立即出现在列表里，不需要重启。
- 停用或卸载插件时，正在用它的用户回落到默认主题；重新启用后恢复原来的选择，除非期间改选了别的主题。
- 插件更新后，正在使用的主题随新版本的颜色刷新。
- 某个主题文件在磁盘上损坏时只跳过这一个，插件的其他能力不受影响。

## 现在不能做什么

- 字体：归用户自己设置。
- 终端的 16 色和代码高亮配色：仍跟随宿主。
- 背景图、自定义 CSS、替换界面组件。

## 兼容旧宿主

Plugin API 低于 2.20.0 的宿主装不上没有 `entry` 的插件。插件市场里以源码目录方式登记的条目，旧版 Vetta 会在刷新目录时逐个校验，遇到没有 `entry` 的插件会让整个市场刷新失败；发布只带主题的插件时，请使用 schema v3 的 `releases`（独立 `.vettapkg` 制品）。

## 调试

`vetta-plugin dev` 只服务带代码的插件。只带主题的插件用 `vetta-plugin pack` 打包后安装；改颜色后提升 `version` 再装一次。
