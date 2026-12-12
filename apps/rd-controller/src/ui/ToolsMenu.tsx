import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOOL_REGISTRY, toolHrefForDevice } from "../tools/registry";
import { loadAdvancedMode, subscribeAdvancedMode } from "./advancedMode";
import { IconClose, IconFolder, IconMonitor, IconPlug, IconPower, IconTerminal, IconTools } from "./Icon";
import { useDismiss } from "./useDismiss";
import styles from "./ToolsMenu.module.css";

// Add future tools here; each entry resolves to its own tool route.
const icons = { files: IconFolder, terminal: IconTerminal, tunnels: IconPlug, launcher: IconMonitor, wake: IconPower };

export interface DeviceToolsTarget {
  id: string;
  name: string;
  addr?: string;
  online?: boolean;
  macAddrs?: string[];
}

function ToolsPanel({ device, onClose }: { device: DeviceToolsTarget; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [advanced, setAdvanced] = useState(loadAdvancedMode);
  useEffect(() => subscribeAdvancedMode(setAdvanced), []);
  useEffect(() => { root.current?.querySelector<HTMLElement>("a")?.focus(); }, []);
  useDismiss(true, root, onClose, { trap: true });
  return createPortal(
    <div className={styles.backdrop}>
      <section className={styles.panel} ref={root} role="dialog" aria-modal="true" aria-label={`${device.name} 工具`}>
        <header>
          <div className={styles.titleBlock}>
            <h2>{device.name} · 工具</h2>
            <p className={styles.deviceMeta}>
              {typeof device.online === "boolean" && (
                <span className={styles.statusTag} data-online={device.online}>
                  {device.online ? "在线" : "离线"}
                </span>
              )}
              {device.addr && <span className={styles.deviceAddr}>{device.addr}</span>}
            </p>
          </div>
          <button type="button" aria-label="关闭工具" onClick={onClose}><IconClose size={18} /></button>
        </header>
        <div className={styles.list}>{TOOL_REGISTRY.map(tool => {
          const Icon = icons[tool.id];
          return <a key={tool.id} href={toolHrefForDevice(tool.id, device.id)} onClick={onClose}>
            <Icon size={23} /><span><b>{tool.name}</b><small>{tool.detail}</small></span><span aria-hidden="true" className={styles.chevron}>›</span>
          </a>;
        })}</div>
        {advanced && <details className={styles.teaching}><summary>开发者说明：场景、来源与复用模块</summary>{TOOL_REGISTRY.map(tool => <section key={tool.id}><h3>{tool.name}</h3><p>适用场景：{tool.scenario}</p><p>参考来源：{tool.source}</p><p>作用对象：{tool.ends}</p><p>生效时机：{tool.timing}</p><p>复用模块：<code>{tool.modules}</code></p></section>)}</details>}
        <footer><span>针对「{device.name}」执行，无需进入桌面</span><button type="button" onClick={onClose}>关闭</button></footer>
      </section>
    </div>,
    document.body,
  );
}

/** 设备卡片「工具」按钮：点击一步打开绑定到该设备的工具列表。 */
export function DeviceToolsButton({
  device,
  className,
  disabled,
}: {
  device: DeviceToolsTarget;
  className?: string;
  disabled?: boolean;
}) {
  const [panelOpen, setPanelOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const closePanel = useCallback(() => {
    setPanelOpen(false);
    trigger.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
        aria-label={`${device.name} 的工具`}
        title={`打开 ${device.name} 的设备工具（文件传输、终端、端口映射、快速启动、远程开机）`}
        onClick={() => setPanelOpen(true)}
      >
        <IconTools size={14} />
        <span>工具</span>
      </button>
      {panelOpen && <ToolsPanel device={device} onClose={closePanel} />}
    </>
  );
}
