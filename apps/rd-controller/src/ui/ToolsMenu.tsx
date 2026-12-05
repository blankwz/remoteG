import { useCallback, useEffect, useRef, useState } from "react";
import { TOOL_REGISTRY } from "../tools/registry";
import { loadAdvancedMode, subscribeAdvancedMode } from "./advancedMode";
import { IconClose, IconFolder, IconMonitor, IconMore, IconPlug, IconPower, IconTerminal } from "./Icon";
import { useDismiss } from "./useDismiss";
import styles from "./ToolsMenu.module.css";

// Add future tools here; each entry resolves to its own tool route.
const icons = { files: IconFolder, terminal: IconTerminal, tunnels: IconPlug, launcher: IconMonitor, wake: IconPower };

function ToolsPanel({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [advanced, setAdvanced] = useState(loadAdvancedMode);
  useEffect(() => subscribeAdvancedMode(setAdvanced), []);
  useEffect(() => { root.current?.querySelector<HTMLElement>("a")?.focus(); }, []);
  useDismiss(true, root, onClose, { trap: true });
  return <div className={styles.backdrop}>
    <section className={styles.panel} ref={root} role="dialog" aria-modal="true" aria-label="更多工具">
      <header><h2>工具</h2><button type="button" aria-label="关闭工具" onClick={onClose}><IconClose size={18} /></button></header>
      <div className={styles.list}>{TOOL_REGISTRY.map(tool => { const Icon = icons[tool.id]; return <a key={tool.id} href={tool.href} onClick={onClose}>
        <Icon size={23} /><span><b>{tool.name}</b><small>{tool.detail}</small></span><span aria-hidden="true" className={styles.chevron}>›</span>
      </a>; })}</div>
      {advanced && <details className={styles.teaching}><summary>开发者说明：场景、来源与复用模块</summary>{TOOL_REGISTRY.map(tool => <section key={tool.id}><h3>{tool.name}</h3><p>适用场景：{tool.scenario}</p><p>参考来源：{tool.source}</p><p>作用对象：{tool.ends}</p><p>生效时机：{tool.timing}</p><p>复用模块：<code>{tool.modules}</code></p></section>)}</details>}
      <footer><span>选择工具后可独立使用</span><button type="button" onClick={onClose}>关闭</button></footer>
    </section>
  </div>;
}

export function ToolsMenu({ className, placement = "below" }: { className?: string; placement?: "above" | "below" }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useDismiss(menuOpen, root, useCallback(() => setMenuOpen(false), []), { menu: true, menuScope: menu });
  const closePanel = useCallback(() => { setPanelOpen(false); trigger.current?.focus(); }, []);
  return <div ref={root} className={styles.wrap} data-placement={placement}>
    <button ref={trigger} className={`${className ?? ""} ${styles.trigger}`} type="button" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}><IconMore size={16} />更多</button>
    {menuOpen && <div ref={menu} role="menu" aria-label="更多" className={styles.menu}>
      <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setPanelOpen(true); }}>工具<span aria-hidden="true">›</span></button>
    </div>}
    {panelOpen && <ToolsPanel onClose={closePanel} />}
  </div>;
}
