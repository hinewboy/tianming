# Android 1.3.5.3 离线问对

Android 端「问对」在无密钥、设备离线或输入属于常见寒暄时使用包内 Qwen2.5 0.5B Instruct Q4_K_M。其他有密钥的在线问对使用原云端入口。问对结果写入现有对话历史，忠诚、压力和数值结算仍由游戏代码控制。无密钥或设备报告离线时，回合走本地规则。云端在线回合的 API 开销尚未测量。

每次最多运行一个 Worker，单线程，384 tokens 上下文，最多生成 16 tokens，首个句末标点时提前结束。超时或内存门槛触发后显示原有兜底台词。每次问对结束释放 Worker，避免在过回合时常驻模型内存。

## APK 资源

- 权重放在 `assets/public/vendor/models/qwen2.5-0.5b-instruct-q4_k_m.gguf`，491,400,032 字节，SHA-256 为 `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`。
- [Qwen 官方 GGUF 固定版本](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67)，模型采用 Apache-2.0，许可文本随 APK 放在权重旁。
- 运行时和 MIT 许可位于 `web/vendor/wllama/`。正式构建的 Capacitor Web 目录应保留整个运行时目录，以及模型与许可证。
- 原包的游戏资产须通过 `mobile/scripts/audit-apk-assets.py verify`。模型不进入 Git 历史。
