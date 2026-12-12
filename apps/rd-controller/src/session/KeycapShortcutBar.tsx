import styles from "./KeycapShortcutBar.module.css";

interface KeycapDef {
  label: string;
  title: string;
  keys: string[];
}

const KEYCAPS: readonly KeycapDef[] = [
  { label: "Ctrl+C", title: "发送 Ctrl+C 复制", keys: ["Control", "c"] },
  { label: "Ctrl+V", title: "发送 Ctrl+V 粘贴", keys: ["Control", "v"] },
  { label: "Ctrl+W", title: "发送 Ctrl+W 关闭当前标签", keys: ["Control", "w"] },
  { label: "Alt+Tab", title: "发送 Alt+Tab 切换窗口", keys: ["Alt", "Tab"] },
  { label: "Win", title: "打开开始菜单 / ⌘", keys: ["Meta"] },
  { label: "Esc", title: "发送 Esc", keys: ["Escape"] },
];

interface Props {
  disabled?: boolean;
  onSendCombo: (keys: string[]) => void;
}

/**
 * 中性黑曜石立体键帽快捷键栏（借鉴 OpenUU Web 端实体键帽风格）。
 */
export function KeycapShortcutBar({ disabled = false, onSendCombo }: Props) {
  return (
    <div className={styles.bar} role="group" aria-label="快捷组合键键帽栏">
      {KEYCAPS.map((item) => (
        <button
          key={item.label}
          type="button"
          className={styles.keycap}
          disabled={disabled}
          title={item.title}
          onClick={() => onSendCombo(item.keys)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
