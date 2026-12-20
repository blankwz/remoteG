import {
  CONNECTION_LEARNING,
  SESSION_LEARNING,
  SETTINGS_LEARNING,
  TUNING_LEARNING,
  WAYSTATION_LEARNING,
  type LearningEntry,
} from "./learning";
import styles from "./LearningGuide.module.css";

export type LearningGuideKind =
  | "connections"
  | "tuning"
  | "settings"
  | "waystation"
  | "session";

const GUIDE_META: Record<LearningGuideKind, { label: string; entries: () => LearningEntry[] }> = {
  connections: { label: "连接方案", entries: () => Object.values(CONNECTION_LEARNING) },
  tuning: { label: "调优参数", entries: () => TUNING_LEARNING },
  settings: { label: "设置与基础设施", entries: () => SETTINGS_LEARNING },
  waystation: { label: "空间站与热升级", entries: () => WAYSTATION_LEARNING },
  session: { label: "会话画面、输入与触控", entries: () => SESSION_LEARNING },
};

export function LearningGuide({ kind }: { kind: LearningGuideKind }) {
  const meta = GUIDE_META[kind];
  const entries = meta.entries();
  return (
    <details className={styles.guide}>
      <summary>{meta.label}：场景、来源与生效范围</summary>
      <p className={styles.hint}>展开具体项目查看适用条件和验证边界；说明不会修改配置或发起连接。</p>
      <div className={styles.entries}>
        {entries.map(entry => (
          <details key={entry.title} className={styles.entry}>
            <summary>{entry.title}</summary>
            <dl>
              <dt>适用场景</dt><dd>{entry.scenario}</dd>
              <dt>来源 / 借鉴</dt><dd>{entry.source}</dd>
              <dt>作用对象</dt><dd>{entry.ends}</dd>
              <dt>生效时机</dt><dd>{entry.timing}</dd>
              <dt>复用位置</dt><dd><code>{entry.modules}</code></dd>
              <dt>验证边界</dt><dd>{entry.boundary}</dd>
            </dl>
          </details>
        ))}
      </div>
    </details>
  );
}
