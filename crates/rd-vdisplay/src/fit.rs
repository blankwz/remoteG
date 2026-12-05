//! 屏幕档位数学。
//!
//! 移植自 snug 的 `Sources/SnugCore/PhoneScreen/ScreenFit.swift`
//! （derived from zephyr4123/snug，MIT）。语义保持逐条一致，仅把 Swift 的
//! `CGFloat`/`ClosedRange` 换成 Rust 的 `f64`：
//!
//! - 比例跟着手机走：`手机屏幕高宽比 − 上下各让出的工具栏余量`；
//! - 基准宽度：从 540 起找最窄一档，使「宽 × 比例」不小于 800（矮屏靠加宽
//!   才够高，比例不小于 1 时 800 宽一定够）；
//! - 档位：基准宽度到 1080，每 10 点一档，建屏时一次登记全部档位；
//! - 选档：窗口在基准档铺不下时，按超出比例往上找装得下的最窄一档。
//!
//! 与 macOS 的差异（见预研报告 §1.6）：这里不做 2 倍高清门槛判定，档位
//! 直接作为虚拟显示器支持的显示模式登记；Windows 侧的 DPI 由系统按显示器
//! 单独管理。

/// 设计宽度：面板与手势阈值按这一档设计。
pub const DESIGN_WIDTH: u32 = 540;
/// 最窄档（macOS「2 倍高清」门槛宽度；Windows 目前仅作档位下限）。
pub const MIN_WIDTH: u32 = 540;
/// 最矮高度门槛：基准档的「宽 × 比例」不足这个值时加宽基准档。
pub const MIN_HEIGHT: f64 = 800.0;
/// 最宽一档。
pub const MAX_WIDTH: u32 = 1080;
/// 相邻两档差（点）。
///
/// 180 = 540/720/900/1080 四档（与控制端换档 UI 一致）。原 10（55 档）在
/// Windows IddCx 驱动上换档时系统逐模式过渡——用户肉眼可见分辨率一点点
/// 爬、屏幕闪十几次（2026-11-21 手测 §5.11 反馈；agent 侧 CCD 一次到位、
/// 渐进发生在驱动/系统层的模式表应用）。四档把过渡次数压到 ≤3，选档精度
/// 损失可接受（内容完整优先，两档之间取大档）。
pub const STEP: u32 = 180;
/// 高宽比下限（最方到正方形）。
pub const RATIO_MIN: f64 = 1.0;
/// 高宽比上限（最长 2）。
pub const RATIO_MAX: f64 = 2.0;
/// 画面上下各让出的高度（点）：对齐 UU 工具栏余量。
pub const UU_INSET: f64 = 91.0;
/// 不知道逻辑宽度时（安卓/手填）按这个估，安卓常见 360–412dp。
pub const ASSUMED_POINTS: f64 = 400.0;
/// 默认刷新率；显式配置仍可选择60Hz等低刷新档。
pub const REFRESH_RATE: u32 = 144;

/// 用户手机的一块屏：物理像素宽高 + 逻辑宽度（点）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhoneSpec {
    pub width: u32,
    pub height: u32,
    /// 逻辑宽度（点）；`None` = 未知，按 [`ASSUMED_POINTS`] 估。
    pub points: Option<u32>,
}

impl PhoneSpec {
    /// 没选过手机时的规格：17 Pro Max（1320×2868 像素，440 点宽）。
    pub const fn standard() -> Self {
        Self {
            width: 1320,
            height: 2868,
            points: Some(440),
        }
    }

    /// 像素宽高有效性（0 或倒置的高宽视为无效，调用方回落 [`Self::standard`]）。
    pub fn is_valid(&self) -> bool {
        self.width > 0 && self.height >= self.width
    }

    /// 换算高宽比：`高/宽 − 2·余量/逻辑宽`，夹到 [`RATIO_MIN`]..=[`RATIO_MAX`]。
    pub fn ratio(&self) -> f64 {
        let points = self
            .points
            .filter(|p| *p > 0)
            .map(f64::from)
            .unwrap_or(ASSUMED_POINTS);
        let raw = f64::from(self.height) / f64::from(self.width) - 2.0 * UU_INSET / points;
        raw.clamp(RATIO_MIN, RATIO_MAX)
    }
}

/// 一套档位（比例 + 基准宽 + 全部可登记宽度）。
#[derive(Debug, Clone, PartialEq)]
pub struct ScreenFit {
    /// 高宽比（宽 × 比例 = 高）。
    pub ratio: f64,
    /// 基准宽：资源库与能铺满的窗口用这一档。
    pub base_width: u32,
    /// 全部档位宽度（基准档起，每 10 点一档，到 1080）。
    pub widths: Vec<u32>,
    /// Requested OS mode rate, never an observed capture/display FPS.
    pub refresh_rate_hz: u32,
}

impl ScreenFit {
    /// 按手机规格算档位。
    pub fn for_phone(phone: &PhoneSpec) -> Self {
        let phone = if phone.is_valid() {
            *phone
        } else {
            PhoneSpec::standard()
        };
        Self::for_ratio(phone.ratio())
    }

    /// 默认档位（17 Pro Max，540×950）。
    pub fn standard() -> Self {
        Self::for_phone(&PhoneSpec::standard())
    }

    /// 按高宽比算档位（比例先夹到允许范围）。
    pub fn for_ratio(ratio: f64) -> Self {
        let ratio = if ratio.is_finite() {
            ratio.clamp(RATIO_MIN, RATIO_MAX)
        } else {
            RATIO_MIN
        };
        // 最窄一档起，找「宽 × 比例」不低于 800 的第一档作基准；凑不到用最宽档。
        let base_width = (MIN_WIDTH..=MAX_WIDTH)
            .step_by(STEP as usize)
            .find(|w| (f64::from(*w) * ratio).round() >= MIN_HEIGHT)
            .unwrap_or(MAX_WIDTH);
        let widths = (base_width..=MAX_WIDTH)
            .step_by(STEP as usize)
            .collect::<Vec<_>>();
        Self {
            ratio,
            base_width,
            widths,
            refresh_rate_hz: REFRESH_RATE,
        }
    }

    /// A single desktop mode independent of the phone's portrait tier limits.
    pub fn fixed_size(width: u32, height: u32) -> Result<Self, crate::Error> {
        let fit = Self {
            ratio: f64::from(height) / f64::from(width),
            base_width: width,
            widths: vec![width],
            refresh_rate_hz: REFRESH_RATE,
        };
        fit.validate()?;
        Ok(fit)
    }

    pub fn with_refresh_rate(mut self, hz: u32) -> Result<Self, crate::Error> {
        self.refresh_rate_hz = hz;
        self.validate()?;
        Ok(self)
    }

    pub fn validate(&self) -> Result<(), crate::Error> {
        if !(20..=360).contains(&self.refresh_rate_hz)
            || !self.ratio.is_finite()
            || self.ratio <= 0.0
            || !self.contains(self.base_width)
            || self.widths.windows(2).any(|w| w[0] >= w[1])
            || self
                .widths
                .iter()
                .any(|w| !(64..=16384).contains(w) || !(64..=16384).contains(&self.size(*w).1))
        {
            return Err(crate::Error::InvalidOptions(
                "模式需要64～16384像素、递增档位和20～360Hz".into(),
            ));
        }
        Ok(())
    }

    /// 某一档的逻辑尺寸（点）：`(宽, 高)`，高按比例四舍五入。
    pub fn size(&self, width: u32) -> (u32, u32) {
        (width, (f64::from(width) * self.ratio).round() as u32)
    }

    /// 这一档是否已登记。
    pub fn contains(&self, width: u32) -> bool {
        self.widths.contains(&width)
    }

    /// 档位屏的**客户区容量**：整屏尺寸减外框装饰（边框+标题栏）。
    ///
    /// 取 Windows 11 @150% 的实测外框差（宽 16 / 高 62；100% 缩放下装饰更小，
    /// 容量略保守 → 选档略偏大，保守方向安全）。选档判定用**客户区口径**：
    /// fit 铺满把窗口客户区铺到接近整屏，若按外框口径则外框恒比屏大 → 联动
    /// 选档永远想再升一档，与手动换档/当前档冲突（t15 真机复现：手动 1080
    /// 被联动 1080→1050→1030→1020 连降震荡）。客户区口径下「铺满 = 需求 ≈
    /// 容量」自洽稳定，真实窗口内容超容量仍精确升档。
    pub fn client_capacity(&self, width: u32) -> (u32, u32) {
        const FRAME_W: u32 = 16;
        const FRAME_H: u32 = 62;
        let (w, h) = self.size(width);
        (w.saturating_sub(FRAME_W), h.saturating_sub(FRAME_H))
    }

    /// 能装下全部窗口外框的最窄档；空集 = 基准档；全部档位都装不下 → 最宽档封顶。
    ///
    /// 与 [`ScreenFit::width_to_fit`]（单窗口、以 current 为锚、只升不降）互补：
    /// 编排层维护「当前在虚拟屏上的全部 rd 窗口**客户区**」需求表，窗口开/
    /// 关/resize 后对整表重算（可升可降）。判定按**客户区口径**（窗口内容
    /// 真需求 vs 档位客户区容量，见 [`Self::client_capacity`]）：铺满场景
    /// 「需求≈容量」自洽稳定，内容超容量精确升档。容差 2 点吸收取整误差。
    pub fn width_for_windows(&self, windows: &[(u32, u32)]) -> u32 {
        const TOLERANCE: f64 = 2.0;
        if windows.is_empty() {
            return self.base_width;
        }
        self.widths
            .iter()
            .copied()
            .find(|w| {
                let (aw, ah) = {
                    let (cw, ch) = self.client_capacity(*w);
                    (f64::from(cw), f64::from(ch))
                };
                windows.iter().all(|(ww, wh)| {
                    let (ww, wh) = (f64::from(*ww), f64::from(*wh));
                    ww <= aw + TOLERANCE && wh <= ah + TOLERANCE
                })
            })
            .unwrap_or_else(|| *self.widths.last().unwrap_or(&self.base_width))
    }

    /// 窗口该用哪一档。
    ///
    /// `window` 是按 `current` 档铺过之后读回的实际客户区，`area` 是当档可放
    /// 区域：装得下就仍是 `current`；App 不让缩到那么小，就按超出比例往上
    /// 找装得下的最窄一档，超过最宽一档就用最宽一档。
    ///
    /// 先乘后除：`540 × (580 / 540)` 在浮点里是 580.0000000000001，向上取整
    /// 会多进一档——与 snug 同款防溢出写法。
    pub fn width_to_fit(&self, window: (u32, u32), area: (u32, u32), current: u32) -> u32 {
        const TOLERANCE: f64 = 2.0;
        if area.0 == 0 || area.1 == 0 {
            return current;
        }
        let (ww, wh) = (f64::from(window.0), f64::from(window.1));
        let (aw, ah) = (f64::from(area.0), f64::from(area.1));
        if ww <= aw + TOLERANCE && wh <= ah + TOLERANCE {
            return current;
        }
        let base = f64::from(current);
        let needed = (base * ww / aw).max(base * wh / ah);
        self.widths
            .iter()
            .copied()
            .find(|w| f64::from(*w) >= needed.ceil())
            .unwrap_or_else(|| *self.widths.last().unwrap_or(&self.base_width))
    }

    /// 屏上的点比设计宽度小了几倍（面板与手势阈值按它放大）。
    pub fn scale(&self, screen_width: u32) -> f64 {
        f64::from(screen_width) / f64::from(DESIGN_WIDTH)
    }

    /// 底部小横条高度（跟档位缩放）。
    pub fn home_bar_height(&self, screen_width: u32) -> u32 {
        (28.0 * self.scale(screen_width)).round() as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standard_phone_is_540x950_base() {
        let fit = ScreenFit::standard();
        assert_eq!(fit.base_width, 540);
        assert_eq!(fit.size(540), (540, 950)); // 17 Pro Max 实测尺寸
        assert!(fit.contains(540) && fit.contains(1080));
        assert_eq!(fit.widths.len(), 4); // 540/720/900/1080（STEP=180）
        assert_eq!(fit.widths.first(), Some(&540));
        assert_eq!(fit.widths.last(), Some(&1080));
    }

    #[test]
    fn squat_ratio_raises_base_width_to_reach_min_height() {
        // 1:1 手机（折叠屏）：540 只有 540 高、720 只有 720 高，均不足 800 →
        // 基准加宽到 900（STEP=180 的档位栅格上首个达标档）。
        let fit = ScreenFit::for_ratio(1.0);
        assert_eq!(fit.base_width, 900);
        assert_eq!(fit.size(900), (900, 900));
        assert_eq!(*fit.widths.first().unwrap(), 900);
    }

    #[test]
    fn ratio_is_clamped_to_range() {
        // 带鱼屏手机：原始比例超出 2 → 夹到 2。
        let tall = PhoneSpec {
            width: 1080,
            height: 3000,
            points: Some(400),
        };
        assert_eq!(ScreenFit::for_phone(&tall).ratio, RATIO_MAX);
        // 方屏手机：原始比例低于 1 → 夹到 1。
        let square = PhoneSpec {
            width: 1080,
            height: 1080,
            points: Some(400),
        };
        assert_eq!(ScreenFit::for_phone(&square).ratio, RATIO_MIN);
    }

    #[test]
    fn invalid_phone_falls_back_to_standard() {
        assert_eq!(
            ScreenFit::for_phone(&PhoneSpec {
                width: 0,
                height: 0,
                points: None
            }),
            ScreenFit::standard()
        );
        // 高 < 宽视为倒置，同样回落。
        let upside = PhoneSpec {
            width: 1200,
            height: 800,
            points: Some(400),
        };
        assert_eq!(ScreenFit::for_phone(&upside), ScreenFit::standard());
    }

    #[test]
    fn ratio_uses_points_when_known_and_assumed_when_not() {
        let known = PhoneSpec {
            width: 1320,
            height: 2868,
            points: Some(440),
        };
        assert!((known.ratio() - (2868.0 / 1320.0 - 2.0 * 91.0 / 440.0)).abs() < 1e-9);
        let unknown = PhoneSpec {
            width: 1320,
            height: 2868,
            points: None,
        };
        assert!((unknown.ratio() - (2868.0 / 1320.0 - 2.0 * 91.0 / 400.0)).abs() < 1e-9);
    }

    #[test]
    fn fit_keeps_current_when_window_fits() {
        let fit = ScreenFit::standard();
        // 窗口 520×900 在 540×950 的可放区域里：保持基准档。
        assert_eq!(fit.width_to_fit((520, 900), (540, 950), 540), 540);
        // 容差 2 点内仍算装得下。
        assert_eq!(fit.width_to_fit((542, 952), (540, 950), 540), 540);
    }

    #[test]
    fn fit_raises_width_when_window_too_wide() {
        let fit = ScreenFit::standard();
        // 550 宽超出 540 档，按比例应升一档（实际比例 1.759 → 约 560）。
        let w = fit.width_to_fit((550, 900), (540, 950), 540);
        assert!(w > 540 && w <= 1080, "{w}");
        assert!(fit.contains(w));
    }

    #[test]
    fn fit_raises_width_when_window_too_tall() {
        let fit = ScreenFit::standard();
        // 只高不宽：窗口 540×1000 超出 950 高 → 也需要加宽（高随之增长）。
        let w = fit.width_to_fit((540, 1000), (540, 950), 540);
        assert!(w > 540, "{w}");
    }

    #[test]
    fn fit_caps_at_max_width() {
        let fit = ScreenFit::standard();
        // 夸张的窗口 → 封顶最宽档。
        assert_eq!(fit.width_to_fit((5000, 5000), (540, 950), 540), MAX_WIDTH);
    }

    #[test]
    fn fit_does_not_over_round_on_float_noise() {
        let fit = ScreenFit::standard();
        // 720 × (1080/720) 的浮点噪声场景：先乘后除后应恰为 1080（不因
        // 1080.0000001 多进一档——四档栅格下即封顶档本身）。
        let w = fit.width_to_fit((1080, 1900), (720, 1267), 720);
        assert_eq!(w, 1080);
    }

    #[test]
    fn degenerate_area_returns_current() {
        let fit = ScreenFit::standard();
        assert_eq!(fit.width_to_fit((800, 800), (0, 0), 700), 700);
    }

    #[test]
    fn width_for_windows_empty_returns_base() {
        let fit = ScreenFit::standard();
        assert_eq!(fit.width_for_windows(&[]), 540);
    }

    /// 铺满自洽不震荡（t15 真机回归）：窗口铺满某档屏后客户区 ≈ 该档客户
    /// 容量，联动选档必须仍落在该档——外框口径时铺满外框恒比屏大，选档
    /// 连降震荡（1080→1050→1030→1020）；客户区口径下「需求=容量」自洽。
    #[test]
    fn width_for_windows_tolerates_fitted_frame_overshoot() {
        let fit = ScreenFit::standard();
        // 铺满 720 档：客户区被 fit 铺到该档客户容量（≈整屏减装饰）
        let cap = fit.client_capacity(720);
        assert_eq!(
            fit.width_for_windows(&[cap]),
            720,
            "铺满客户区应稳定在当前档"
        );
        // 内容真超容量（客户区再大一点）→ 联动升档仍然有效
        assert_eq!(
            fit.width_for_windows(&[(cap.0 + 16, cap.1 + 15)]),
            900,
            "内容超容量应升档"
        );
    }

    #[test]
    fn width_for_windows_picks_narrowest_fitting_tier() {
        let fit = ScreenFit::standard();
        // 客户区口径（容量 = 整屏 - 装饰 16/62）：800×600 客户区需容量宽
        // ≥798 → 720 档容量 (704,1143) 不够 → 900 档 (884,1337) 装得下。
        assert_eq!(fit.width_for_windows(&[(800, 600)]), 900);
        // 两窗口取都能装下的最窄档：(520,900) 需高容量 ≥898 → 550 档；
        // (700,500) 需宽容量 ≥698 → 720 档；合取最窄共同档 = 720。
        assert_eq!(fit.width_for_windows(&[(520, 900), (700, 500)]), 720);
        // 容差 2 点内算装得下：(526,890) 恰在 540 档容量 (524,888)+2 内。
        assert_eq!(fit.width_for_windows(&[(526, 890)]), 540);
    }

    #[test]
    fn width_for_windows_caps_at_max_and_scales_with_height() {
        let fit = ScreenFit::standard();
        // 全部档位容量都装不下 → 封顶 1080。
        assert_eq!(fit.width_for_windows(&[(5000, 5000)]), 1080);
        // 宽小高大的窗口按高定档：900×1600 客户区需高容量 ≥1598 → 1080 档
        // 容量 (1064,1837) 首个装得下（高需求主导时档位跳幅大）。
        assert_eq!(fit.width_for_windows(&[(900, 1600)]), 1080);
    }

    #[test]
    fn scale_and_home_bar_follow_width() {
        let fit = ScreenFit::standard();
        assert_eq!(fit.scale(540), 1.0);
        assert_eq!(fit.home_bar_height(540), 28);
        assert_eq!(fit.home_bar_height(1080), 56);
    }
}
