import { useSyncExternalStore } from "react";

export type UpdateChannel = "stable" | "beta";

const UPDATE_CHANNEL_KEY = "rd.updateChannel";
const listeners = new Set<() => void>();

export function loadUpdateChannel(): UpdateChannel {
  try {
    return window.localStorage.getItem(UPDATE_CHANNEL_KEY) === "beta" ? "beta" : "stable";
  } catch {
    return "stable";
  }
}

export function saveUpdateChannel(channel: UpdateChannel): void {
  try {
    window.localStorage.setItem(UPDATE_CHANNEL_KEY, channel);
  } catch {
    // 忽略存储限制
  }
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeUpdateChannel(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdateChannel(): [UpdateChannel, (ch: UpdateChannel) => void] {
  const ch = useSyncExternalStore<UpdateChannel>(
    subscribeUpdateChannel,
    loadUpdateChannel,
    () => "stable",
  );
  return [ch, saveUpdateChannel];
}

/** 识别版本号是否为预发布/Beta 构建。 */
export function isBetaBuild(version: string): boolean {
  return /-(alpha|beta|exp|rc)/i.test(version);
}
