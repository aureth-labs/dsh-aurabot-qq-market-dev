# GitHub Pages 组件来源

市场页面沿用 AuraBot 控制台的组件快照，来源版本记录在 [REVISION](vendor/canvas/REVISION)。更新快照时运行 `pnpm sync:canvas`。构建脚本会把下列许可附在页面的脚本中。

| 项目 | 页面用途 | 许可 |
| --- | --- | --- |
| [AffectUI](https://github.com/flohoeller/affectui) | 按钮、空状态、滑动分段控件 | [MIT](vendor/canvas/affectui/LICENSE) |
| [OpenAffectUI](https://github.com/DragonCuds/openaffectui) | 按钮、链接、输入框和卡片封装 | [MIT](vendor/canvas/openaffectui/LICENSE) |
| [React Bits](https://github.com/DavidHDev/react-bits) | 使用 SpotlightCard 渐变与分段控件的弹性逻辑。开关参考 SquishSwitch 的横向拉伸与纵向收缩 | [MIT + Commons Clause](vendor/canvas/react-bits/LICENSE.md) |
| [Number Flow](https://github.com/barvian/number-flow) | `@number-flow/react` 负责数字变化和进度百分比 | [MIT](https://github.com/barvian/number-flow/blob/main/LICENSE.md) |

公共动效位于 `src/landing/motion.ts` 和 `motion.css`。在相邻的文档仓库中运行 `pnpm sync:motion` 可更新副本。两个站点均可单独构建。
