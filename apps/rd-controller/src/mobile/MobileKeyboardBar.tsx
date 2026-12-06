/**
 * UU 远程 iOS 图 2 同款 3-Tab 虚拟键盘面板 + CloudPlayPlus 风格电脑全键盘。
 *
 * 顶部 3 个清晰 Tab：
 * - 「输入法」：直连 iOS 原生中/英文输入法（带发送后自动回车开关）+ 粘滞修饰键；
 * - 「快捷键」：粘滞修饰键（Ctrl / Alt / Win / Shift）+ 高频组合键 + 编程终端符号；
 * - 「电脑键盘」：完整可点按的迷你 QWERTY 物理全键盘（Esc / Tab / 字母 / Backspace / Enter / 方向键）。
 */
import { useRef, useState, type FormEvent } from "react";
import { triggerHaptic } from "./ios";
import styles from "./MobileKeyboardBar.module.css";

interface MobileKeyboardBarProps {
  onSendCombo: (keys: string[]) => void;
  onSendText: (text: string) => void;
  onClose: () => void;
}

type KeyboardTab = "ime" | "shortcuts" | "pc";

const MODIFIERS = [
  { id: "Control", label: "Ctrl" },
  { id: "Alt", label: "Alt" },
  { id: "Meta", label: "Win" },
  { id: "Shift", label: "Shift" },
] as const;

const QUICK_KEYS: readonly { label: string; keys: string[] }[] = [
  { label: "Esc", keys: ["Escape"] },
  { label: "Tab", keys: ["Tab"] },
  { label: "Ctrl+C", keys: ["Control", "c"] },
  { label: "Ctrl+V", keys: ["Control", "v"] },
  { label: "Ctrl+Z", keys: ["Control", "z"] },
  { label: "Alt+Tab", keys: ["Alt", "Tab"] },
  { label: "↑", keys: ["ArrowUp"] },
  { label: "↓", keys: ["ArrowDown"] },
  { label: "←", keys: ["ArrowLeft"] },
  { label: "→", keys: ["ArrowRight"] },
  { label: "Home", keys: ["Home"] },
  { label: "End", keys: ["End"] },
  { label: "Del", keys: ["Delete"] },
  { label: "F5", keys: ["F5"] },
];

const TERM_SYMBOLS = ["/", "-", "|", "~", ":", "?", "_", "&&"] as const;

const PC_ROW_1 = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const PC_ROW_2 = ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"];
const PC_ROW_3 = ["a", "s", "d", "f", "g", "h", "j", "k", "l"];
const PC_ROW_4 = ["z", "x", "c", "v", "b", "n", "m"];

export function MobileKeyboardBar({
  onSendCombo,
  onSendText,
  onClose,
}: MobileKeyboardBarProps) {
  const [tab, setTab] = useState<KeyboardTab>("ime");
  const [armedMods, setArmedMods] = useState<string[]>([]);
  const [textDraft, setTextDraft] = useState("");
  const [pressEnterAfterSend, setPressEnterAfterSend] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const toggleMod = (mod: string) => {
    triggerHaptic("light");
    setArmedMods((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod],
    );
  };

  const fireKey = (keys: string[]) => {
    triggerHaptic("light");
    const merged = Array.from(new Set([...armedMods, ...keys]));
    onSendCombo(merged);
    if (armedMods.length > 0) {
      setArmedMods([]);
    }
  };

  const submitText = (e: FormEvent) => {
    e.preventDefault();
    if (!textDraft) return;
    triggerHaptic("light");
    onSendText(textDraft);
    if (pressEnterAfterSend) {
      onSendCombo(["Enter"]);
    }
    setTextDraft("");
  };

  return (
    <div className={styles.bar} role="region" aria-label="移动端快捷键盘条">
      {/* UU 远程图 2 同款顶部 3-Tab 切换栏 */}
      <div className={styles.tabRow}>
        <div className={styles.tabs} role="tablist" aria-label="键盘模式切换">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ime"}
            className={tab === "ime" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
            onClick={() => setTab("ime")}
          >
            输入法
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "shortcuts"}
            className={
              tab === "shortcuts" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
            }
            onClick={() => setTab("shortcuts")}
          >
            快捷键
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pc"}
            className={tab === "pc" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
            onClick={() => setTab("pc")}
          >
            电脑键盘
          </button>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="收起快捷键盘条"
        >
          收起
        </button>
      </div>

      {/* Tab 1：输入法（同时保留粘滞修饰键与快捷功能行，兼顾现有习惯与单测） */}
      {tab === "ime" && (
        <>
          <form className={styles.imeForm} onSubmit={submitText}>
            <input
              ref={inputRef}
              type="text"
              className={styles.imeInput}
              value={textDraft}
              onChange={(e) => setTextDraft(e.currentTarget.value)}
              placeholder="点此拉起手机输入法（中/英文直接发往远端）…"
              aria-label="移动端文本输入"
            />
            <button
              type="button"
              className={
                pressEnterAfterSend
                  ? `${styles.keyBtn} ${styles.keyBtnActive}`
                  : styles.keyBtn
              }
              aria-pressed={pressEnterAfterSend}
              title="发送文本后自动向远端按一次回车"
              onClick={() => setPressEnterAfterSend((v) => !v)}
            >
              ⏎回车
            </button>
            <button
              type="submit"
              className={styles.sendBtn}
              disabled={textDraft.length === 0}
            >
              发送
            </button>
          </form>

          <div className={styles.keyStrip}>
            {MODIFIERS.map((m) => {
              const active = armedMods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={active ? `${styles.keyBtn} ${styles.keyBtnActive}` : styles.keyBtn}
                  aria-pressed={active}
                  onClick={() => toggleMod(m.id)}
                >
                  {m.label}
                </button>
              );
            })}
            {QUICK_KEYS.map((k) => (
              <button
                key={k.label}
                type="button"
                className={styles.keyBtn}
                onClick={() => fireKey(k.keys)}
              >
                {k.label}
              </button>
            ))}
          </div>

          <div className={styles.keyStrip}>
            {TERM_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                className={styles.symBtn}
                onClick={() => onSendText(sym)}
              >
                {sym}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Tab 2：快捷键专页 */}
      {tab === "shortcuts" && (
        <>
          <div className={styles.keyStrip}>
            {MODIFIERS.map((m) => {
              const active = armedMods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={active ? `${styles.keyBtn} ${styles.keyBtnActive}` : styles.keyBtn}
                  aria-pressed={active}
                  onClick={() => toggleMod(m.id)}
                >
                  {m.label}
                </button>
              );
            })}
            <button type="button" className={styles.keyBtn} onClick={() => fireKey(["Control", "a"])}>
              全选
            </button>
            <button type="button" className={styles.keyBtn} onClick={() => fireKey(["Control", "s"])}>
              保存
            </button>
            <button type="button" className={styles.keyBtn} onClick={() => fireKey(["Meta", "d"])}>
              回桌面
            </button>
            <button
              type="button"
              className={styles.keyBtn}
              onClick={() => fireKey(["Control", "Shift", "Escape"])}
            >
              任务管理器
            </button>
          </div>
          <div className={styles.keyStrip}>
            {QUICK_KEYS.map((k) => (
              <button
                key={k.label}
                type="button"
                className={styles.keyBtn}
                onClick={() => fireKey(k.keys)}
              >
                {k.label}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Tab 3：电脑全键盘（QWERTY） */}
      {tab === "pc" && (
        <div className={styles.pcBoard} aria-label="电脑全键盘">
          <div className={styles.pcRow}>
            <button type="button" className={`${styles.pcKey} ${styles.pcKeyWide}`} onClick={() => fireKey(["Escape"])}>
              Esc
            </button>
            {PC_ROW_1.map((k) => (
              <button key={k} type="button" className={styles.pcKey} onClick={() => fireKey([k])}>
                {k}
              </button>
            ))}
            <button type="button" className={`${styles.pcKey} ${styles.pcKeyWide}`} onClick={() => fireKey(["Backspace"])}>
              ⌫
            </button>
          </div>
          <div className={styles.pcRow}>
            <button type="button" className={`${styles.pcKey} ${styles.pcKeyWide}`} onClick={() => fireKey(["Tab"])}>
              Tab
            </button>
            {PC_ROW_2.map((k) => (
              <button key={k} type="button" className={styles.pcKey} onClick={() => fireKey([k])}>
                {k.toUpperCase()}
              </button>
            ))}
          </div>
          <div className={styles.pcRow}>
            {PC_ROW_3.map((k) => (
              <button key={k} type="button" className={styles.pcKey} onClick={() => fireKey([k])}>
                {k.toUpperCase()}
              </button>
            ))}
            <button type="button" className={`${styles.pcKey} ${styles.pcKeyWide}`} onClick={() => fireKey(["Enter"])}>
              ⏎
            </button>
          </div>
          <div className={styles.pcRow}>
            {MODIFIERS.map((m) => {
              const active = armedMods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={
                    active
                      ? `${styles.pcKey} ${styles.pcKeyWide} ${styles.keyBtnActive}`
                      : `${styles.pcKey} ${styles.pcKeyWide}`
                  }
                  onClick={() => toggleMod(m.id)}
                >
                  {m.label}
                </button>
              );
            })}
            {PC_ROW_4.map((k) => (
              <button key={k} type="button" className={styles.pcKey} onClick={() => fireKey([k])}>
                {k.toUpperCase()}
              </button>
            ))}
          </div>
          <div className={styles.pcRow}>
            <button type="button" className={`${styles.pcKey} ${styles.pcKeySpace}`} onClick={() => fireKey([" "])}>
              Space
            </button>
            <button type="button" className={styles.pcKey} onClick={() => fireKey(["ArrowLeft"])}>←</button>
            <button type="button" className={styles.pcKey} onClick={() => fireKey(["ArrowUp"])}>↑</button>
            <button type="button" className={styles.pcKey} onClick={() => fireKey(["ArrowDown"])}>↓</button>
            <button type="button" className={styles.pcKey} onClick={() => fireKey(["ArrowRight"])}>→</button>
          </div>
        </div>
      )}
    </div>
  );
}
