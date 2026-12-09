# 宏快捷栏的 Liquid Glass 组件

宏格子使用模组其他卡片的玻璃样式和折射。尺寸相同的格子共用一张折射图，浏览器实时合成地图背景。
两侧六个控制按钮使用原版 `GlassButton asChild` 的 `tinted` 材质，保留悬停、按压和拖拽形变。
宏格子保留 Foundry 的原生事件，按钮保留原生 `data-action`、提示与图标。
此功能归属「桌面 UI」。关闭后使用 Foundry 快捷栏。

来源：[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)，
固定提交 `54339a38f2c8df4fd52243ece1e813cc4eeeaa86`。
`scripts/vendor/liquid-glass/` 中五个组件和引擎源文件逐字复制，不直接修改。
`SHA256.json` 记录原始文件校验值，`LICENSE` 保留上游 MIT 许可。
打包文件的依赖许可证包含在 `scripts/vendor/LICENSE-liquid-glass-hotbar.txt`。

适配代码位于 `tools/liquid-glass/hotbar.tsx`，布局适配位于 `hotbar-layout.css`。
宏格跟随 Foundry 的原生尺寸，两侧按钮为 26 px。宏格和按钮沿用 Foundry 的闲置透明度与过渡，宏格在淡出时仍实时折射地图。折射图在格子尺寸或窗口尺寸变化时重新检查，地图平移由浏览器合成当前画面。
Tailwind 不启用 preflight，编译的工具样式只对 `#hotbar.spell-hotbar-glass` 生效。

在 `tools/liquid-glass/` 中运行：

```powershell
pnpm install --frozen-lockfile
pnpm build
```

生成 `scripts/vendor/liquid-glass-hotbar.mjs` 与 `styles/liquid-glass-hotbar.css`。
Foundry 在启用桌面 UI 后延迟加载这些文件，不需要浏览器从 CDN 获取依赖。
