# ADR-0001：Windows 整屏捕获保留 WGC 并增加 Desktop Duplication 对照

状态：Proposed（显式对照实现；默认后端选择尚未决定）。日期：2026-12-06。

## 背景

最终愿景要求真实4K144、≥200Mbps、完整桌面默认和可复用多方案底座。当前Windows 10 / GTX1060 / 虚拟144Hz场景中，源约144次提交/秒，WGC只有约60次供帧/秒；逐帧CRC/四角已可通过，未发现软件节流或纹理池占用。系统模式、提交和实际帧率必须继续分别验证。证据见 [整屏供帧诊断](../../09_test/2026-12-05-整屏遮挡与供帧诊断.md)。

## 选择与决定

WGC保留为现有窗口/整屏路径。新增基于微软DXGI Desktop Duplication的独立、可轮询整屏后端，在同一源与校验下显式对照。先不改变产品默认选择；有实际收益且兼容性验证充分后，再决定Agent选择与自动回退。

两种后端复用CapturedFrame/GpuSurface、独立GPU纹理租约、BGRA像素和时间校准。DXGI资源在ReleaseFrame后不可继续使用，因此必须在持有帧期间复制到自有纹理，消费者持有租约时不得覆盖。输出必须精确匹配请求的HMONITOR，设备在所属适配器创建；不回退到其他显示器。

轮询接口使用有界超时，不引入隐藏积压队列；鼠标独立更新不充当视频新帧。DXGI原始QPC ticks须按频率转换，不能直接当WGC的100ns单位。模式切换/桌面访问失效返回明确错误，调用者重建目标。旋转、受保护画面及光标组合的限制显式报告，不返回伪成功。

## 其他选项

- 只继续调WGC：保留兼容性，但缺少独立供帧对照，不能证明60fps瓶颈来源。
- 全部切Desktop Duplication：可能适合整屏，但尚无本机高刷收益证据，且不能替代WGC单窗口能力。
- 修改驱动或系统全局显示设置：当前尚未定位到单一根因，对照捕获路径提供更直接的下一步证据。

## 后果与验收

增加一个可独立复用的Windows捕获模块及维护成本；显式路径失败不冒充WGC结果。现有WGC行为和其他平台隔离保持。对照仍要求实际4K尺寸、逐帧CRC/四角、独立码速率、观察器耗时、原始错误和退出恢复；没有144fps或完整链路证据时不宣布目标完成。

初次实测：DD在144Hz模式上约59.3个独立有效码/秒；WGC同类对照约60.0。DD的四纹理占用、缓存克隆背压、释放恢复及保留纹理内容不变已有实机通过证据；另有像素失败轮次全部保留。这些结果不足以选择DD作为默认，也不能把瓶颈单独归于WGC。详见 [2026-12-06对照报告](../../09_test/2026-12-06-DesktopDuplication对照验证.md)。

后续定位补齐Present前源像素抽样及独立输出等待时序：源自检8611次通过，DD60Hz正向门禁通过，144Hz及tearing对照仍未达到目标；有源抽样正确而捕获错误的轮次。输出等待时序不等于视频帧率，仍不足以切换默认后端。见 [源端自检报告](../../09_test/2026-12-06-源端像素自检与输出时序.md)。

依据：[Desktop Duplication](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api)、[AcquireNextFrame](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/nf-dxgi1_2-idxgioutputduplication-acquirenextframe)、[ReleaseFrame](https://learn.microsoft.com/en-us/windows/win32/api/dxgi1_2/nf-dxgi1_2-idxgioutputduplication-releaseframe)。未记录外部人员审批或未发生的评审。
