//! 远端应用未读角标提取与通知监控辅助（借鉴 OpenUU NotificationBadgeMonitor）。
//!
//! 跨平台纯函数：从窗口标题前缀/后缀安全识别 `(3)` / `[12]` / `(99+)` / `（5）` 等未读计数，
//! 并显式过滤 `(x64)`、`(2026)`、`[Beta]` 等非未读数字噪音。

/// 从窗口标题提取未读计数徽章文本（如 `"3"` / `"99+"`），无则返回 `None`。
pub fn extract_unread_badge(title: &str) -> Option<String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(badge) = parse_leading_bracket(trimmed) {
        return Some(badge);
    }
    parse_trailing_bracket(trimmed)
}

fn is_valid_badge_token(inner: &str) -> Option<String> {
    let s = inner.trim();
    if s.is_empty() || s.len() > 4 {
        return None;
    }
    let has_plus = s.ends_with('+');
    let digits = if has_plus { &s[..s.len() - 1] } else { s };
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let val: u32 = digits.parse().ok()?;
    // 排除年份 (e.g. 2024/2025/2026) 或 0
    if val == 0 || (!has_plus && val >= 1900) {
        return None;
    }
    Some(s.to_string())
}

fn parse_leading_bracket(s: &str) -> Option<String> {
    let pairs = [('(', ')'), ('[', ']'), ('（', '）'), ('【', '】')];
    let first = s.chars().next()?;
    let close = pairs.iter().find(|&&(o, _)| o == first)?.1;
    let rest = &s[first.len_utf8()..];
    let end = rest.find(close)?;
    is_valid_badge_token(&rest[..end])
}

fn parse_trailing_bracket(s: &str) -> Option<String> {
    let pairs = [('(', ')'), ('[', ']'), ('（', '）'), ('【', '】')];
    let last = s.chars().last()?;
    let open = pairs.iter().find(|&&(_, c)| c == last)?.0;
    let prefix = &s[..s.len() - last.len_utf8()];
    let start = prefix.rfind(open)?;
    is_valid_badge_token(&prefix[start + open.len_utf8()..])
}

#[cfg(test)]
mod tests {
    use super::extract_unread_badge;

    #[test]
    fn extracts_leading_and_trailing_unread_counts() {
        assert_eq!(extract_unread_badge("(3) 微信"), Some("3".to_string()));
        assert_eq!(extract_unread_badge("（12）企业微信 - 产品群"), Some("12".to_string()));
        assert_eq!(extract_unread_badge("[99+] Slack"), Some("99+".to_string()));
        assert_eq!(extract_unread_badge("Discord (5)"), Some("5".to_string()));
    }

    #[test]
    fn ignores_non_badge_numbers_and_tags() {
        assert_eq!(extract_unread_badge("App (x64)"), None);
        assert_eq!(extract_unread_badge("Report (2026)"), None);
        assert_eq!(extract_unread_badge("OpenUU (0)"), None);
        assert_eq!(extract_unread_badge("Visual Studio Code"), None);
    }
}
