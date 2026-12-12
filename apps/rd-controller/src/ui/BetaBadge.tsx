/** 橙色 BETA 预发布通道胶囊徽章（借鉴 OpenUU BetaVersionTag）。 */
export function BetaBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: compact ? "1px 5px" : "2px 7px",
        borderRadius: 999,
        fontSize: compact ? 9.5 : 10.5,
        fontWeight: 700,
        letterSpacing: "0.04em",
        color: "#fb923c",
        background: "rgba(249, 115, 22, 0.16)",
        border: "1px solid rgba(249, 115, 22, 0.36)",
        lineHeight: 1.25,
      }}
      title="当前处于 Beta 测试更新通道"
    >
      BETA
    </span>
  );
}
