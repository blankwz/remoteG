import { CONNECTION_LEARNING, TUNING_LEARNING } from "./learning";
import styles from "./LearningGuide.module.css";

export function LearningGuide({ kind }: { kind: "connections" | "tuning" }) {
  const entries = kind === "connections" ? Object.values(CONNECTION_LEARNING) : TUNING_LEARNING;
  return (
    <details className={styles.guide}>
      <summary>{kind === "connections" ? "连接方案" : "调优参数"}：场景、来源与生效范围</summary>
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
