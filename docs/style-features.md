# 功能模块

GM 在「配置设定 → 法术风格ui → 模块化 → 选择启用的外观」中调整外观。
默认六项全部开启；已有设置保留，缺少的新字段默认开启。

| 设置键 | 范围 |
| --- | --- |
| `ui` | 桌面工具栏、导航、玩家列表、聊天、宏快捷栏、播放清单及其弹出侧栏 |
| `character` | D&D 5e 法术角色卡，含该卡的字体、按钮、玻璃和控件 |
| `npc` | D&D 5e 法术 NPC 卡 |
| `item` | D&D 5e 法术物品卡、法术卡、特性卡、容器卡 |
| `journal` | 日志条目、日志页和日志页编辑窗口 |
| `windows` | 设置、宏、确认弹窗及其他窗口（包含队伍卡及本模块的「模块化」配置窗口） |

预设提供完整风格、仅角色卡、仅桌面 UI。直接更改复选框即可组合为自定义。
保存到世界级 `styleFeatures`，通过 Foundry 自带的刷新提示同步所有在线客户端。
取消刷新时，保存的设置仍在下次加载时生效。左右侧栏可见项是独立的功能设置，不随外观开关停用。

模块启用期间，Foundry「用户界面配置」中的「界面」与「应用」统一使用深色，两个选项会锁定。
此规则在 GM 和每位玩家的客户端分别生效，不取决于六项外观开关。
保存的主题偏好不会被覆盖；停用模块并重新加载后，Foundry 恢复读取原有偏好。

## 代码边界

- `scripts/style-features.js` 负责设置、预设、窗口分类及外观范围判断。
- `scripts/sheets.js` 负责四种 dnd5e 卡片注册；关闭时不将它们设为默认卡，也不强制深色主题。
- `scripts/spell-button-glow.js` 保留按钮动效及侧栏功能；动效通过 `SpellGlowStyles.isStyled` 判断所属区域。
- `scripts/liquid-glass.js` 是共用渲染器；只为启用区域建立滑块、开关和面板效果。
- `styles/spell-button-glow.css` 的统一作用域排除关闭区域及原有第三方排除项，不用覆盖样式来模拟关闭。
- `styles/feature-settings.css` 只提供配置表单布局和功能性隐藏规则，全部关闭时仍加载。

窗口的 `.spell-glow-feature-disabled` 标记在渲染前及 DOM 加入后设置，避免通用字体和控件样式进入关闭的区域。
文档窗口优先按文档类型分类；第三方角色卡及 Simple Quest 的既有排除规则仍优先。
功能开关在页面加载时生效，不在半次渲染中切换卡片类。

验证命令：`node --test tests/style-features.test.cjs tests/dark-theme.test.cjs`。
