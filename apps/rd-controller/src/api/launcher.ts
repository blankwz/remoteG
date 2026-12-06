import { call } from "./bridge";

export interface LauncherApp {
  id: string; name: string; path: string;
  kind: "executable" | "shortcut" | "app_bundle" | "desktop_entry" | "windows_app";
  source: string; custom: boolean; available: boolean;
}
export interface LauncherCatalog {
  version: number; platform: string; canScan: boolean; canLaunch: boolean;
  applications: LauncherApp[]; warnings: string[]; lastScanUnix: number;
}
export interface LauncherOutcome { catalog: LauncherCatalog; launchedId: string | null; message: string }
export type LauncherAction = "list" | "scan" | "add" | "pin" | "remove" | "launch";
export function launcherAction(deviceId: string | null, action: LauncherAction, fields: { id?: string; name?: string; path?: string } = {}): Promise<LauncherOutcome> {
  return call("launcher_action", { request: { deviceId, action, ...fields } });
}
