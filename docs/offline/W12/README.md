# W12 · R4 州府覆盖报告

T06 按第二版计划以全部可见地块为分母。外辖地块仍可查方志，没有本朝任免权，计入缺口。测试没有强行改隶或跳过权限检查。逐地结果见 coverage.csv，分剧本断言见 W12-results.json。

| 剧本 | 可见 | 点开方志 | 可管理 | 外辖 |
|---|---:|---:|---:|---:|
| 天启 | 307 | 307 | 195 | 112 |
| 晚唐 | 575 | 575 | 249 | 326 |
| 绍宋 | 566 | 566 | 277 | 289 |
| 合计 | 1448 | 1448 | 721 | 727 |

本朝 721 处逐地增编、任命与兼任，第二名官员沿地图顺序调动。逐地检查任免入口、地图无障碍标注与方志，再保存整个剧本，读档核对首名任命和员额后卸任缩编。外辖检查行政树归属和服务拒绝。测试在隔离存档里制造多人跨区兼任，用于检验一致性。

## W10 差异复查

- 晚唐两处势力名与地块编号相同，改用行政节点优先。室韦诸部、湄公河上游诸部按编号匹配，保留原地名和归属。天启朵甘思等七处也改为优先使用行政树中的实时节点。
- 天启八项原账分项的直接父级改为地图聚合节点，原上级另存 accountingParentId。另有四组外辖共 23 条分账用父级编号指代地图，转存 accountingRegionId。分账没有独立多边形，不计作新增可见地块。
- 绍宋八个同名编制外职位按人物编号区分。没有合并在任者。W10 校验器复查无 P0、P1。824 条 P2 提示含 436 条缺编号、305 条缺主官字段、57 条缺反向地块、16 条同署同名异号、10 条简化边界，按问题条数统计。
- 任免提交同步职位、方志、地图检索、标注和人物记忆。人物记忆接口按姓名定位，同名歧义时跳过写入以避免串人。按原剧本官制开支配置结算，采用与官册相同的实际占员数，未具名者保留，死亡者腾位。回放另设测试科目检查扣款，没有给无俸禄配置的剧本新增开支。

## 复验

在项目根目录运行。public 指向解出的 APK assets/public，out 为新的输出目录。Node 需能加载 Playwright 和 Chromium。W10 验证路径面内命中和点选，W12 使用模拟 Pixel 7、离线模拟桥和合成双指触摸事件。浏览器中的点击与缩放不代表真机手势和性能。

```bash
set -e
t=mobile/native-inference/test
mkdir -p "$out/registry"
node "$t/map-registry.cjs" "$public" "$out/registry"
for sid in sc-tianqi7-1627 sc-tang840-840 sc-jianyan1-1127-shaosong; do
  export REQUIRE_ZERO_EGRESS=1
  node "$t/replay.cjs" "$public" - - - - "$out/$sid" empty w10-mock "$sid"
  if [ "$sid" = sc-jianyan1-1127-shaosong ]; then
    W12_SPLIT=staffing node "$t/replay.cjs" "$public" - - - - "$out/staffing/$sid" empty w12-mock "$sid"
    W12_SPLIT=coverage node "$t/replay.cjs" "$public" - - - - "$out/$sid" empty w12-mock "$sid"
  else
    node "$t/replay.cjs" "$public" - - - - "$out/$sid" empty w12-mock "$sid"
  fi
done
python3 "$t/audit-map.py" "$out" "$out/registry" "$out/tables"
python3 "$t/report-w12.py" "$out" "$out/report"
```

最后一条命令写出逐地明细和汇总。只要可管理数小于可见数，就以失败退出，保持 T06 未通过。

## Android 测试包

- tianming-1.3.5.3-r4-w12-arm64.apk，4,180,268,151 字节，保留 com.tianming.history 1.3.5.3（1355）。
- SHA-256 `4c22031fab09368f03e12d6d3d8602b5011b0eada958a6244b45c92ee4a12bef`
- 1462 条原资产路径通过，签名验证与 16 KiB 页对齐检查通过。测试证书与 R3 一致，和用户原 APK 不同。41 个覆盖文件与本地源码一致。签名工具对 META-INF 元数据给出未保护警告。
- 包内 GGUF 在 1589482496 字节处，未压缩、32 字节对齐。沿用原模型和原生库。宿主模拟桥不测真实推理。三剧本纯离线无密钥回放外发为零。
- W01 匿名天启存档在 R4 网页恢复到第 2 回合，217 人、史记 1 条、本地问对可读，迟到响应未写入。见 legacy-reload.json。
- 绍宋首轮等待府州 SVG 超过 30 秒。复测沿用 W10 的 120 秒等待上限，保留首轮超时记录。该上限仅用于回放。合并回放写出 277 处任免结果后渲染进程退出，未能完成后续检查。全图和专项分进程复测，不能据此认定连续读档稳定。
- 无 ADB 设备。R3 真机覆盖安装、真机旧存档迁移、触控以及连续回合性能未验。此次为 Android 专项测试，没有运行桌面和 OTA 全量发版门禁。
