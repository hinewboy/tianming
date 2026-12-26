# 天命移动端（Android / 平板）

移动端与 Electron、Pages 共享仓根 `web/` 源码，但 Capacitor **不会直接读取 `../web`**。`capacitor.config.json` 固定使用派生目录 `mobile/www/`：每次同步先按 `scripts/release-excludes.json` 重建 staging，再写入逐文件 SHA256 清单，最后由 Capacitor 复制到原生工程。

## 正确命令

```powershell
cd mobile
npm install
npm run add:android     # 首次生成原生工程
npm run sync            # stage -> cap sync -> native hash verify
npm run open            # 先执行完整 sync gate，再打开 Android Studio
npm run run             # 先执行完整 sync gate，再运行设备
```

不要直接运行 `npx cap sync`、`npx cap copy`，也不要在未执行 `npm run sync` 的情况下从 Android Studio 打包。它们会绕过 staging，可能把旧的 `android/app/src/main/assets/public/` 打进 APK。

只读检查：

```powershell
npm run dryrun           # PS5.1 可运行；不改 www
npm run verify:staging   # 当前 www 是否与 web/、排除清单、SHA manifest 完全一致
npm run verify:native    # Android 原生 public 是否与当前 web/ 完全一致
```

`mobile/www/`、`mobile/android/`、`mobile/capgo-dist/` 都是派生物，已被 git ignore；源码改动只提交到 `web/` 和移动端脚本/配置。

## 发布边界

- APK staging、Capgo bundle、桌面 hot update 和 Pages 共用 `scripts/release-excludes.json` 与 `scripts/lib/release-tree.js`。
- staging 闸会检查 forbidden paths、必需入口、总文件数/体积、每文件 SHA256 和整树 SHA256。
- Capgo 仍由仓主通过统一发版流程触发；合并到 `main` 不等于发布。

平台差异由 `web/tm-platform.js` 的 Capacitor 后端处理。存档优先沿用 IndexedDB；原生 HTTP、文件系统和资产 URL 只用于 WebView 无法覆盖的能力。

## Android 本地推理

构建机使用 Node.js 22、JDK 17 和 Android SDK Platform 35。Capacitor 同步后会从 `release-version.json` 设置原生版本，并升级新生成壳的编译工具链。生成的 APK 支持 Android 6.0 及以上。执行 `npm run add:android` 或 `npm run sync` 时，staging 会先执行 `npm run prepare:offline-model`。准备命令校验模型与单线程 ONNX Runtime 的 SHA-256。APK 内的模型权重约 24 MB，WASM 约 9 MB。两者随 Web 资源进入 staging 清单。构建机需要联网下载安装依赖，游戏端语义检索可以离线运行。

模型用于中文语义检索。Android WebView 通过独立 Worker 运行，初始化失败时沿用其他记忆检索来源。例行实录和时政摘要默认由结构化账本在本地生成，主推演仍通过配置的 API 运行。商业分发前需核对项目说明中标注为学术用途的 CHGIS 地图数据及其替代方案。
