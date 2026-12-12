import { call, isTauriRuntime } from "./bridge";

export type AndroidHostMode = "basic" | "enhanced";

export interface AndroidHostStatusDto {
  supported: boolean;
  hostMode: AndroidHostMode;
  isActive: boolean;
  privilegeBadge: "inactive" | "wireless_adb" | "root" | string;
  pairingPort: number;
  connectPort: number;
  isListeningMdns: boolean;
  isBusy: boolean;
  hasRootCandidate: boolean;
  statusMessage: string;
  lastError: string;
}

export type AndroidHostAction =
  | "getStatus"
  | "setHostMode"
  | "startWirelessDiscovery"
  | "stopWirelessDiscovery"
  | "submitPairingCode"
  | "tryRootActivate"
  | "stopHostService";

const DEFAULT_UNSUPPORTED: AndroidHostStatusDto = {
  supported: false,
  hostMode: "basic",
  isActive: false,
  privilegeBadge: "inactive",
  pairingPort: 0,
  connectPort: 0,
  isListeningMdns: false,
  isBusy: false,
  hasRootCandidate: false,
  statusMessage: "",
  lastError: "",
};

export function isAndroidClient(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
}

export async function runAndroidHostAction(
  action: AndroidHostAction,
  value?: string,
): Promise<AndroidHostStatusDto> {
  if (!isTauriRuntime()) {
    return DEFAULT_UNSUPPORTED;
  }
  return call<AndroidHostStatusDto>("android_host_action", {
    action,
    value: value ?? null,
  });
}
