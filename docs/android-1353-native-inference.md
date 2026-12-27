# Android 1.3.5.3 原生推理测试

保留用户提供的原 APK 的应用 ID、版本号、原生组件和基线地图资源。本次测试 APK 添加 Capacitor 本地推理插件，使用 ARM64 的 llama.cpp。常规安卓回合默认走本地规则；在网络可用且有 API 密钥时，玩家可在过回合确认框选择「本回合使用云端推演」。普通问对由包内模型处理；联网、有密钥且符合复杂话题条件时走既有云端问对。无密钥或断网时保留本地问对与回合。

- 原生模型使用 mmap、512 tokens 上下文、最多 4 个推理线程和单任务队列。初次使用从 APK 解出约 1.11 GB 权重到应用私有目录，需预留额外存储。空闲 90 秒后释放模型。
- 问对回看存档中最新史记和该官员近期对话，排除已标记冲突的历史。数值仍由现有事务和规则引擎结算。模型在已观察的记录类别中选取史记标题，超时用规则标题；模型没有财政、官职或地图写权限。
- 本地回合的科举到期按历法产生礼部奏请，沿用原来的玩家议筹入口。联网云端回合仍可使用原科举判断。
- 参考 [inkle Ink](https://github.com/inkle/ink) 的可序列化剧情状态，把已提交史记和人物对话作为提示输入。沿用天命的存档与事务，未引入 Ink 运行时。此次没有训练模型权重。

## 固定构建输入

- [llama.cpp b6500](https://github.com/ggml-org/llama.cpp/tree/a7a98e0fffed794396b3fbad4dcdbbc184963645)，MIT。
- [Qwen3 1.7B Q4_K_M 量化权重](https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/tree/d7f544eead698dbd1f15126ef60b45a1e1933222)，Apache-2.0。SHA-256：`b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897`。
- CMake 使用 Android NDK 27 工具链，`ANDROID_ABI=arm64-v8a`、`ANDROID_PLATFORM=android-23`、`ANDROID_STL=c++_static`、`LLAMA_SOURCE=<llama.cpp 检出位置>`，构建目标 `tianming_local`。Java 插件以 Capacitor Android 6.2.1 与 Android SDK 为编译依赖，用 D8 生成单独的 dex。
- 运行 `mobile/native-inference/package-android.sh` 将 Web 变更、模型、许可、库和插件加入原 APK，签名并检查原资产。模型文件与 APK 只发发行附件。
- Android 端仍需用 12 GB 真机验证首次权重解包、问对延迟、发热与连续读档运行。原 APK 若使用不同签名，不能被该测试包覆盖。
