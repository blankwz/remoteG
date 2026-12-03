/**
 * 「打开」菜单：被控端快捷启动项（内置终端列表 + 用户自定义 .exe 快捷方式持久化）。
 */

export interface CustomLauncherItem {
  id: string;
  name: string;
  cmd: string;
}

export interface TerminalPreset {
  id: string;
  label: string;
  /** 前台在被控端弹窗启动的命令标识 */
  guiCmd: string;
  /** 勾选「后台模式」时内嵌 PTY 使用的 shell */
  ptyShell: string;
}

export const TERMINAL_PRESETS: readonly TerminalPreset[] = [
  { id: "wt", label: "Windows Terminal", guiCmd: "wt", ptyShell: "pwsh.exe" },
  { id: "powershell", label: "PowerShell", guiCmd: "powershell", ptyShell: "powershell.exe" },
  { id: "cmd", label: "命令提示符 (CMD)", guiCmd: "cmd", ptyShell: "cmd.exe" },
  { id: "gitbash", label: "Git Bash", guiCmd: "gitbash", ptyShell: "wsl.exe" },
];

const LAUNCHERS_KEY = "rd.customLaunchers";
const TERM_BG_KEY = "rd.openTermBackground";

export function loadCustomLaunchers(): CustomLauncherItem[] {
  try {
    const raw = window.localStorage.getItem(LAUNCHERS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x): x is CustomLauncherItem =>
        typeof x === "object" &&
        x !== null &&
        typeof x.id === "string" &&
        typeof x.name === "string" &&
        typeof x.cmd === "string",
    );
  } catch {
    return [];
  }
}

export function saveCustomLaunchers(items: CustomLauncherItem[]): void {
  try {
    window.localStorage.setItem(LAUNCHERS_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore
  }
}

export function loadTermBackgroundMode(): boolean {
  try {
    return window.localStorage.getItem(TERM_BG_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveTermBackgroundMode(bg: boolean): void {
  try {
    window.localStorage.setItem(TERM_BG_KEY, bg ? "1" : "0");
  } catch {
    // ignore
  }
}
