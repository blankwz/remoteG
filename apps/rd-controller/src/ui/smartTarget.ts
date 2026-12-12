/**
 * 智能设备码/地址输入框格式化器（借鉴 OpenUU SmartTargetTextBox）。
 *
 * - 纯数字输入（4..9 位）自动按 `XXX XXX XXX` 分组展示，且精确锚定光标不跳位；
 * - 深度链接（`rd://` / `openuu://`）与 IP:Port 自动去除首尾空白；
 * - 保留打包文本（`连接地址：xxx 配对码：123456`）原样，交由页面上层拆分逻辑解析。
 */
export function formatTargetWithCaret(
  raw: string,
  caret: number,
): { value: string; caret: number } {
  if (/[\n\r|｜,，;；]|连接地址|配对码/.test(raw)) {
    return { value: raw, caret };
  }

  const trimmed = raw.trim();
  // 深度链接或明显包含 IP/域名分隔符（点号、冒号、斜杠）：仅做首尾去空白
  if (
    /^(rd|openuu):\/\//i.test(trimmed) ||
    /[.:/\[\]]/.test(trimmed) ||
    /[a-zA-Z]/.test(trimmed)
  ) {
    if (trimmed === raw) {
      return { value: raw, caret };
    }
    const leadingSpaces = raw.length - raw.trimStart().length;
    const nextCaret = Math.max(0, Math.min(trimmed.length, caret - leadingSpaces));
    return { value: trimmed, caret: nextCaret };
  }

  // 纯数字或带空格的数字：9 位设备码按 3-3-3 分组
  const digitsOnly = raw.replace(/\s+/g, "");
  if (!/^\d*$/.test(digitsOnly)) {
    return { value: raw, caret };
  }
  if (digitsOnly.length <= 3 || digitsOnly.length > 9) {
    return { value: digitsOnly, caret: Math.min(caret, digitsOnly.length) };
  }

  // 统计原始光标前有多少个数字，再在新串中定位相同数量数字后的下标
  let digitsBeforeCaret = 0;
  const safeCaret = Math.max(0, Math.min(raw.length, caret));
  for (let i = 0; i < safeCaret; i += 1) {
    if (/\d/.test(raw[i] ?? "")) {
      digitsBeforeCaret += 1;
    }
  }

  const groups: string[] = [];
  for (let i = 0; i < digitsOnly.length; i += 3) {
    groups.push(digitsOnly.slice(i, i + 3));
  }
  const formatted = groups.join(" ");

  let newCaret = 0;
  let seen = 0;
  while (newCaret < formatted.length && seen < digitsBeforeCaret) {
    if (/\d/.test(formatted[newCaret] ?? "")) {
      seen += 1;
    }
    newCaret += 1;
  }
  return { value: formatted, caret: newCaret };
}
