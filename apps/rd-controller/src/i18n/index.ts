import { useSyncExternalStore } from "react";

export type Locale = "zh-CN" | "zh-TW" | "en-US" | "ja-JP" | "ko-KR";

export const SUPPORTED_LOCALES: readonly { id: Locale; label: string }[] = [
  { id: "zh-CN", label: "简体中文" },
  { id: "zh-TW", label: "繁體中文" },
  { id: "en-US", label: "English" },
  { id: "ja-JP", label: "日本語" },
  { id: "ko-KR", label: "한국어" },
];

const LOCALE_KEY = "rd.locale";
const listeners = new Set<() => void>();

const DICT: Record<Locale, Record<string, string>> = {
  "zh-CN": {
    "nav.devices": "设备",
    "nav.waystation": "空间站",
    "nav.lab": "实验室",
    "nav.tunnels": "隧道",
    "nav.settings": "设置",
    "nav.mode_pro": "高级模式",
    "nav.mode_simple": "简洁模式",
    "settings.title": "设置",
    "settings.language": "界面语言（Language）",
    "settings.language_hint": "免重启热切换界面语言偏好（默认简体中文）。",
    "settings.update_channel": "更新通道",
    "dock.title_prefix": "多机并发控制台",
    "dock.online_suffix": "台在线",
    "dock.enter_desktop": "进入桌面",
    "dock.disconnect": "断开",
    "dock.disconnect_all": "全部断开",
    "session.control_center": "控制中心",
    "session.from_host": "来自",
    "session.audio_on": "声音开",
    "session.audio_off": "静音",
    "session.popout_tab": "拆出为独立窗口",
    "waystation.deploy_btn": "部署空间站",
    "waystation.join_btn": "进入房间并自动上线",
    "waystation.joining_btn": "正在采集通道并入房…",
    "waystation.members_title": "房间成员",
    "files.local_badge": "本地",
    "files.remote_badge": "远端",
    "files.send_btn": "发送",
    "files.queue_title": "传输列表",
    "files.pause_queue": "暂停队列",
    "files.resume_queue": "继续队列",
    "files.cancel_all": "全部取消",
    "files.clear_done": "清除已完成",
    "devices.this_desktop": "你的桌面 · THIS DESKTOP",
    "devices.hero_title": "控制远程桌面",
    "devices.hero_badge": "连接后直达完整桌面",
    "devices.connect_btn": "连接桌面",
    "devices.connecting_btn": "连接中…",
    "devices.resume_label": "继续上次",
    "devices.resume_go": "进入桌面 →",
    "devices.my_devices": "我的设备",
    "devices.empty_title": "还没有已保存的设备",
  },
  "zh-TW": {
    "nav.devices": "裝置",
    "nav.waystation": "空間站",
    "nav.lab": "實驗室",
    "nav.tunnels": "隧道",
    "nav.settings": "設定",
    "nav.mode_pro": "進階模式",
    "nav.mode_simple": "簡潔模式",
    "settings.title": "設定",
    "settings.language": "介面語言（Language）",
    "settings.language_hint": "免重啟熱切換介面語言偏好（預設繁體／簡體中文）。",
    "settings.update_channel": "更新通道",
    "dock.title_prefix": "多機並發控制台",
    "dock.online_suffix": "台線上",
    "dock.enter_desktop": "進入桌面",
    "dock.disconnect": "中斷連線",
    "dock.disconnect_all": "全部中斷",
    "session.control_center": "控制中心",
    "session.from_host": "來自",
    "session.audio_on": "聲音開",
    "session.audio_off": "靜音",
    "session.popout_tab": "拆出為獨立視窗",
    "waystation.deploy_btn": "部署空間站",
    "waystation.join_btn": "進入房間並自動上線",
    "waystation.joining_btn": "正在採集通道並入房…",
    "waystation.members_title": "房間成員",
    "files.local_badge": "本機",
    "files.remote_badge": "遠端",
    "files.send_btn": "傳送",
    "files.queue_title": "傳輸列表",
    "files.pause_queue": "暫停佇列",
    "files.resume_queue": "繼續佇列",
    "files.cancel_all": "全部取消",
    "files.clear_done": "清除已完成",
    "devices.this_desktop": "你的桌面 · THIS DESKTOP",
    "devices.hero_title": "控制遠端桌面",
    "devices.hero_badge": "連線後直達完整桌面",
    "devices.connect_btn": "連線桌面",
    "devices.connecting_btn": "連線中…",
    "devices.resume_label": "繼續上次",
    "devices.resume_go": "進入桌面 →",
    "devices.my_devices": "我的裝置",
    "devices.empty_title": "還沒有已儲存的裝置",
  },
  "en-US": {
    "nav.devices": "Devices",
    "nav.waystation": "Waystation",
    "nav.lab": "Lab",
    "nav.tunnels": "Tunnels",
    "nav.settings": "Settings",
    "nav.mode_pro": "Pro Mode",
    "nav.mode_simple": "Simple Mode",
    "settings.title": "Settings",
    "settings.language": "Interface Language",
    "settings.language_hint": "Hot-switch UI language without restart.",
    "settings.update_channel": "Update Channel",
    "dock.title_prefix": "Multi-Host Console",
    "dock.online_suffix": "Online",
    "dock.enter_desktop": "Open Desktop",
    "dock.disconnect": "Disconnect",
    "dock.disconnect_all": "Disconnect All",
    "session.control_center": "Control Center",
    "session.from_host": "From",
    "session.audio_on": "Audio On",
    "session.audio_off": "Muted",
    "session.popout_tab": "Pop out to separate window",
    "waystation.deploy_btn": "Deploy Waystation",
    "waystation.join_btn": "Join Room & Go Online",
    "waystation.joining_btn": "Gathering endpoints…",
    "waystation.members_title": "Room Members",
    "files.local_badge": "Local",
    "files.remote_badge": "Remote",
    "files.send_btn": "Send",
    "files.queue_title": "Transfer Queue",
    "files.pause_queue": "Pause Queue",
    "files.resume_queue": "Resume Queue",
    "files.cancel_all": "Cancel All",
    "files.clear_done": "Clear Completed",
    "devices.this_desktop": "THIS DESKTOP",
    "devices.hero_title": "Control Remote Desktop",
    "devices.hero_badge": "Full desktop directly on connect",
    "devices.connect_btn": "Connect",
    "devices.connecting_btn": "Connecting…",
    "devices.resume_label": "Resume Last",
    "devices.resume_go": "Open Desktop →",
    "devices.my_devices": "My Devices",
    "devices.empty_title": "No saved devices yet",
  },
  "ja-JP": {
    "nav.devices": "デバイス",
    "nav.waystation": "ウェイステーション",
    "nav.lab": "ラボ",
    "nav.tunnels": "トンネル",
    "nav.settings": "設定",
    "nav.mode_pro": "詳細モード",
    "nav.mode_simple": "シンプル",
    "settings.title": "設定",
    "settings.language": "表示言語（Language）",
    "settings.language_hint": "再起動なしで表示言語を即座に切り替えます。",
    "settings.update_channel": "更新チャンネル",
    "dock.title_prefix": "マルチホストコンソール",
    "dock.online_suffix": "台オンライン",
    "dock.enter_desktop": "デスクトップ",
    "dock.disconnect": "切断",
    "dock.disconnect_all": "すべて切断",
    "session.control_center": "コントロール",
    "session.from_host": "接続先:",
    "session.audio_on": "音声オン",
    "session.audio_off": "ミュート",
    "session.popout_tab": "別ウィンドウで開く",
    "waystation.deploy_btn": "ウェイステーション配備",
    "waystation.join_btn": "ルームに参加して公開",
    "waystation.joining_btn": "接続経路を取得中…",
    "waystation.members_title": "ルームメンバー",
    "files.local_badge": "ローカル",
    "files.remote_badge": "リモート",
    "files.send_btn": "送信",
    "files.queue_title": "転送キュー",
    "files.pause_queue": "一時停止",
    "files.resume_queue": "再開",
    "files.cancel_all": "すべてキャンセル",
    "files.clear_done": "完了を消去",
    "devices.this_desktop": "このデスクトップ · THIS DESKTOP",
    "devices.hero_title": "リモートデスクトップ接続",
    "devices.hero_badge": "接続後すぐフルデスクトップへ",
    "devices.connect_btn": "接続する",
    "devices.connecting_btn": "接続中…",
    "devices.resume_label": "前回の接続",
    "devices.resume_go": "デスクトップ →",
    "devices.my_devices": "マイデバイス",
    "devices.empty_title": "保存済みデバイスはありません",
  },
  "ko-KR": {
    "nav.devices": "장치",
    "nav.waystation": "웨이 스테이션",
    "nav.lab": "실험실",
    "nav.tunnels": "터널",
    "nav.settings": "설정",
    "nav.mode_pro": "고급 모드",
    "nav.mode_simple": "간편 모드",
    "settings.title": "설정",
    "settings.language": "인터페이스 언어 (Language)",
    "settings.language_hint": "재시작 없이 UI 언어를 즉시 전환합니다.",
    "settings.update_channel": "업데이트 채널",
    "dock.title_prefix": "멀티 호스트 콘솔",
    "dock.online_suffix": "대 온라인",
    "dock.enter_desktop": "데스크톱",
    "dock.disconnect": "연결 끊기",
    "dock.disconnect_all": "모두 끊기",
    "session.control_center": "제어 센터",
    "session.from_host": "호스트:",
    "session.audio_on": "소리 켜짐",
    "session.audio_off": "음소거",
    "session.popout_tab": "별도 창으로 분리",
    "waystation.deploy_btn": "웨이 스테이션 배포",
    "waystation.join_btn": "방 입장 및 온라인 전환",
    "waystation.joining_btn": "네트워크 경로 수집 중…",
    "waystation.members_title": "방 멤버",
    "files.local_badge": "로컬",
    "files.remote_badge": "원격",
    "files.send_btn": "전송",
    "files.queue_title": "전송 대기열",
    "files.pause_queue": "일시 정지",
    "files.resume_queue": "재개",
    "files.cancel_all": "모두 취소",
    "files.clear_done": "완료 항목 지우기",
    "devices.this_desktop": "이 데스크톱 · THIS DESKTOP",
    "devices.hero_title": "원격 데스크톱 제어",
    "devices.hero_badge": "연결 즉시 전체 데스크톱 진입",
    "devices.connect_btn": "연결",
    "devices.connecting_btn": "연결 중…",
    "devices.resume_label": "최근 연결",
    "devices.resume_go": "데스크톱 열기 →",
    "devices.my_devices": "내 장치",
    "devices.empty_title": "저장된 장치가 아직 없습니다",
  },
};

export function normalizeLocale(raw: string | null | undefined): Locale {
  return SUPPORTED_LOCALES.find((l) => l.id === raw)?.id ?? "zh-CN";
}

export function loadLocale(): Locale {
  try {
    return normalizeLocale(window.localStorage.getItem(LOCALE_KEY));
  } catch {
    return "zh-CN";
  }
}

export function saveLocale(locale: Locale): void {
  const safe = normalizeLocale(locale);
  try {
    window.localStorage.setItem(LOCALE_KEY, safe);
  } catch {
    // 忽略受限存储
  }
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocale(): [Locale, (locale: Locale) => void] {
  const loc = useSyncExternalStore<Locale>(subscribeLocale, loadLocale, () => "zh-CN");
  return [loc, saveLocale];
}

export function t(key: string, locale: Locale = loadLocale()): string {
  return DICT[locale][key] ?? DICT["zh-CN"][key] ?? key;
}
