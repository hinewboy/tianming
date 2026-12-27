# Android 离线问对

普通问对使用 Qwen3.5 非思考模式，目标是 20 秒内完成。模式 1 在 14 秒之后遇到句末才停，最多等待原生推理 60 秒。模型正常结束时接受短句，超时或到生成上限时只保留已完句子。没有生成完整句子时返回失败。每 240 毫秒轮询一次当前请求的台词预览，写入存档时只用最终答复。

明确要求“深思”“详陈”“细说”等会触发模式 3，最多 128 个思考 token 或自处理提示起 12 秒，随后最多 320 个回答 token。原生预算 90 秒。若提示处理耗时已经超过 12 秒，直接进入回答。语气编号独立采样，结合玩家话语核验后才能影响忠诚和压力。回合模式 2 维持候选选择。

用 node web/scripts/smoke-local-dialogue.cjs 检查桥接协议和前情选取，用 node web/scripts/smoke-endturn-mode-parity.js 检查回合路径。两者均不衡量模型质量。

断网真机验收时，依次询问粮饷不足如何守关、继续分析第二种建议、今天吃饭了没有。检查追问能承接前文、换话题不复述军议、界面只显示答复，切换人物后旧答复不落账。记录冷启动、连续提问耗时、发热及进后台恢复表现。

## 从 APK 复测模型

`test/LocalInferencePlugin.java` 是桌面 JNI 测试入口，必须独立编译，不能放入 Android DEX。用 JDK 17 执行 `javac -d "$HOST_CLASSES" mobile/native-inference/test/LocalInferencePlugin.java`。在桌面用同版本 llama.cpp 和 JDK 的 JNI 头编译 inference.cpp 为共享库。如果使用动态 GGML 后端，设置 LD_LIBRARY_PATH 和 GGML_BACKEND_PATH 指向对应的库目录和 CPU 后端文件。

执行 `node mobile/native-inference/test/benchmark.cjs "$HOST_CLASSES" "$HOST_LIB" "$APK" "$OFFSET"`。OFFSET 取打包脚本最后打印的模型偏移。标准错误中的 FIRST_MS 是每 50 毫秒采样到第一个台词字节的时间，TOTAL_MS 为 JNI 生成时间。标准输出第一轮还包含进程启动与模型加载时间。测试桥接模拟 Capacitor 和回合结算，真实读取包内模型，不代表 Android UI 渲染或手机耗时。
