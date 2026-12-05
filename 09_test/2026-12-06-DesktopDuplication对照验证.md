# Desktop Duplication 整屏对照验证

日期：2026-12-06。基线 `e654085` 加本轮未提交实现；Windows 10 Pro 19045、GTX1060、已安装虚拟屏驱动。结论：新增独立、可复用的DXGI整屏轮询后端及真实GPU租约检查；有效捕获仍约60码/秒，**4K144尚未通过**，没有改变Agent默认WGC路径。

## 实现与边界

`crates/rd-capture-win/src/desktop_duplication.rs` 显式匹配HMONITOR及所属适配器，持帧期间复制至四张自有GPU纹理，通过Arc租约阻止覆盖；没有CPU读回时仍有GPU复制，不称为无复制。消费者须在释放租约前提交GPU读取。Acquire等待上限50ms，超时/指针独立更新/池忙返回None，不合成帧。RAII负责ReleaseFrame与Unmap。DXGI原始QPC ticks按实际频率转换，未混用WGC的100ns时间单位。

该接口尚未接入Agent选择、编码和网络链路；没有完成独立光标合成、旋转、访问丢失自动恢复和运行中模式切换。旋转及受保护内容明确失败，访问/模式错误要求重建原目标。详见 [ADR-0001](../docs/adr/0001-windows-desktop-capture-backends.md)；记录状态为Proposed，未假定已经发生外部评审。

探针三种路径为WGC窗口、WGC整屏和DD整屏；共用源位置、4K尺寸、CRC、每帧真实四角及160×64读回图集。新增可选Present(0)/Present(1)与低频呈现统计，默认原有源行为保留。统计原始错误不丢弃；多显示器下统计可能不可靠，不作为视频速率或物理扫描证据。[微软说明](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nf-dxgi-idxgiswapchain-getframestatistics)

## 八轮原始结果

证据目录中的 `gpu-source-` 后缀标识每轮，不是持续测试或同一二进制的保证；实现迭代边界见下表和manifest。所有轮次的驱动登记、拓扑恢复均为true。144Hz速率诊断要求有效独立码≥模式Hz的95%；所有轮次退出2，不能将结果文件存在当作通过。

| 后缀 | 请求Hz / 后端 / Present | 像素完整性 | 实际观测 | 解释 |
|---|---|---|---|---|
| 1796486579262370 | 144 / DD / 0，统计关闭 | 通过 | 源143.60提交/秒；59.30独立码/秒 | CRC/四角错误均0；速率未过 |
| 1796486921756137 | 144 / DD / 1，统计开启 | 失败 | CRC/四角各263帧失败 | 只作失败诊断，不作为有效视频帧率 |
| 1796487057954690 | 144 / WGC整屏 / 0，统计开启 | 通过 | 源143.63提交/秒；60.01独立码/秒 | 速率未过 |
| 1796487071088764 | 144 / DD / 0，统计开启 | 失败 | CRC/四角各71帧失败 | 不能与上一轮构成有效性能A/B结论 |
| 1796487080686865 | 144 / DD / 1，统计开启 | 通过 | 源60.00提交/秒；60.15独立码/秒 | 测量区间边界不同导致小幅差值；速率未过 |
| 1796487694195559 | 60 / DD / 0，统计开启 | 失败 | 租约检查替换帧四角无效 | 尚未开始五秒速率测量 |
| 1796487983589157 | 60 / DD / 0，统计开启 | 失败 | 租约检查通过；测量有效独立CRC码不足30 | 不生成速率结果；原始samples/invalid仍保留 |
| 1796488122086190 | 144 / DD / 1，统计开启 | 失败 | 首帧4K四角无效 | 最终二进制；尚未开始GPU预热/租约/速率测量 |

前五轮在加入真实四纹理租约检查前完成；第六轮加入检查，第七轮增加失败角点信息，第八轮再补测量失败计数留证。前五轮速率结果不可追溯归于最终二进制。第一轮没有新增的sourcePresentation顶层字段，其source配置和Present(0)日志保留。

若干失败观测的底部角点变白或变暗，前后命中检测仍可能显示窗口覆盖。端点快照不能排除测量过程中的遮挡，也不能据此确定所有失败均由任务栏导致。没有放宽像素门禁、没有强制夺取前台、没有修改系统任务栏设置。八轮包括失败全部归档，不筛选只保留成功轮次。

## GPU租约证据

第七轮的 `desktop-dup-lease-check.json` 记录实际GPU像素，四项全部true：四槽占满阻止投递；缓存克隆继续阻止复用；释放后恢复采集；其余持有纹理内容不变。保留码序号227/232/235，替换码242，每个原始毫秒时间码见JSON。该结果只证明此次租约检查，不代表随后五秒测量通过。

## 自动检查

- `cargo test -p rd-capture-win -p clarity-bench`：捕获11、裁剪7、工具7、图像对比4通过；GUI resize 1项保持忽略，本轮未显式重跑该GUI项。
- Node源追踪/探针选项/控制端状态测试12项通过，包含Present(1)追踪兼容。
- `cargo test -p rd-controller --lib`：108通过、1项VPS忽略。
- 两包 `cargo clippy -p rd-capture-win -p clarity-bench --all-targets -- -D warnings` 通过；并非全工作区Clippy通过。
- 全工作区fmt检查发现既有Agent测试和Controller lab两处格式差异；只格式化本轮Rust文件，没有改动这两处无关代码。

没有执行前端全套、原生控制端视频验收、Apple构建或物理手机测试。没有验证≥200Mbps、HEVC/AV1、端到端P95及长稳144fps。

## 复现与后续

先 `cargo build -p clarity-bench`，关闭其他自建测试窗口，保持测试桌面空闲，再逐条运行：

```powershell
target/debug/clarity-bench.exe gpu-source-probe --apply 144 monitor immediate
target/debug/clarity-bench.exe gpu-source-probe --apply 144 duplication immediate
target/debug/clarity-bench.exe gpu-source-probe --apply 144 duplication vsync
```

每轮首先检查result四个门禁和operationError；失败只按实际阶段解释。再看capture-backend、source配置、CRC/四角、租约检查、计数器和源提交；最后确认登记/拓扑恢复。探针不会安装驱动或撤除其他会话。完整步骤和参数见 [工具说明](../tools/clarity-bench/README.md)。

本轮独立API并未带来144fps证据，不能只归因WGC。后续需先获得稳定完整的同条件像素对照，再检查Windows合成/源呈现/虚拟驱动供帧；在原始数据支持前不切换产品默认后端、不声明瓶颈已定位。

证据：[归档目录](evidence/2026-12-06-desktop-duplication/manifest.json)。manifest含文件字节SHA256、最终工具二进制SHA256及适用轮次，不包含整个桌面截图或其他会话身份。
