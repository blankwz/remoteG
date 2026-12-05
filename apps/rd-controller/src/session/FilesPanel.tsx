import { useCallback, useRef } from "react";
import { FileTransferWorkspace } from "../files/FileTransferWorkspace";
import { IconClose } from "../ui/Icon";
import { useDismiss } from "../ui/useDismiss";
import styles from "../files/FileTransferWorkspace.module.css";

export function FilesPanel({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const dismiss = useCallback(() => closeRef.current(), []);
  useDismiss(true, root, dismiss, { trap: true });
  return <div className={styles.overlay}>
    <div ref={root} className={styles.dialog} role="dialog" aria-modal="true" aria-label="文件传输">
      <header className={styles.dialogHeader}><h1>文件传输</h1><button type="button" aria-label="关闭文件传输面板" onClick={onClose}><IconClose size={18} /></button></header>
      <div className={styles.dialogBody}><FileTransferWorkspace deviceId={deviceId} /></div>
    </div>
  </div>;
}
