import type { DeviceDto } from "../api/devices";
import { t, useLocale } from "../i18n";
import styles from "./MultiHostDock.module.css";

interface Props {
  devices: readonly DeviceDto[];
  busyId: string | null;
  onOpenDevice: (d: DeviceDto) => void;
  onDisconnectDevice: (d: DeviceDto) => void;
  onDisconnectAll: () => void;
}

/**
 * 多宿主机并发会话快捷控制条（借鉴 OpenUU MultiHostAppDrawer）。
 * 仅在存在至少 2 台在线设备时显示，可一键切入任意宿主桌面或断开。
 */
export function MultiHostDock({
  devices,
  busyId,
  onOpenDevice,
  onDisconnectDevice,
  onDisconnectAll,
}: Props) {
  const [locale] = useLocale();
  const active = devices.filter((d) => d.online);
  if (active.length < 2) return null;

  return (
    <section className={styles.dock} aria-label="活跃多机控制台">
      <div className={styles.head}>
        <span>
          {t("dock.title_prefix", locale)}（{active.length} {t("dock.online_suffix", locale)}）
        </span>
        {active.length >= 2 && (
          <button
            type="button"
            className={styles.disconnectBtn}
            disabled={busyId !== null}
            onClick={onDisconnectAll}
          >
            {t("dock.disconnect_all", locale)}
          </button>
        )}
      </div>
      <div className={styles.chips}>
        {active.map((d) => (
          <div key={d.id} className={styles.chip}>
            <span className={styles.dot} aria-hidden="true" />
            <span>{d.name}</span>
            <button
              type="button"
              className={styles.chipBtn}
              disabled={busyId !== null}
              onClick={() => onOpenDevice(d)}
            >
              {t("dock.enter_desktop", locale)}
            </button>
            <button
              type="button"
              className={styles.disconnectBtn}
              disabled={busyId !== null}
              onClick={() => onDisconnectDevice(d)}
            >
              {t("dock.disconnect", locale)}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
