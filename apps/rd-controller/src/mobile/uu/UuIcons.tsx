/**
 * 网易 UU 远程 iOS 风格 — 统一极简线性 SVG 图标库（零 Emoji，对标 Apple SF Symbols / Lucide）。
 */
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconChevronLeft(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M15 18l-6-6 6-6" />
    </Svg>
  );
}

export function IconArrowRight(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </Svg>
  );
}

export function IconMoreVertical(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19" r="1.25" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconDesktop(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.5" y="4" width="19" height="13" rx="2.5" />
      <path d="M8.5 20.5h7" />
      <path d="M12 17v3.5" />
    </Svg>
  );
}

export function IconFolderTransfer(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9z" />
      <path d="M9 13h6" />
      <path d="M13 11l2 2-2 2" />
    </Svg>
  );
}

export function IconEyePlay(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M10 9.5l5 2.5-5 2.5v-5z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconTerminal(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4.5" width="18" height="15" rx="3" />
      <path d="M7.5 10l2.5 2-2.5 2" />
      <path d="M12.5 14h4" />
    </Svg>
  );
}

export function IconGridMore(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </Svg>
  );
}

export function IconPower(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 3v8" />
      <path d="M17.5 6.5a8 8 0 1 1-11 0" />
    </Svg>
  );
}

export function IconLinkAssist(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L10.7 5.22" />
      <path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 1 0 7.07 7.07l1.41-1.41" />
    </Svg>
  );
}

export function IconSettings(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Svg>
  );
}

export function IconSpeed(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M13 2L4.5 13.5H12L11 22l8.5-11.5H12L13 2z" />
    </Svg>
  );
}

export function IconRadar(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="2" />
      <path d="M16.24 7.76a6 6 0 0 1 0 8.49" />
      <path d="M7.76 16.24a6 6 0 0 1 0-8.49" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      <path d="M4.93 19.07a10 10 0 0 1 0-14.14" />
    </Svg>
  );
}

export function IconPlus(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Svg>
  );
}

export function IconPointer(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 3l14 9-6.5 1.5L9 20 5 3z" />
    </Svg>
  );
}

export function IconTouch(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 11V5a1.5 1.5 0 0 1 3 0v5" />
      <path d="M15 9.5a1.5 1.5 0 0 1 3 0v2.5" />
      <path d="M18 11a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-2.5a6 6 0 0 1-5.1-2.85L5.2 14.6a1.5 1.5 0 0 1 2.4-1.8L9 14V7a1.5 1.5 0 0 1 3 0" />
    </Svg>
  );
}

export function IconEye(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </Svg>
  );
}

export function IconEyeOff(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a2.5 2.5 0 0 0 2.8 2.8" />
      <path d="M9.9 5.2A10.7 10.7 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17.5 17.5 0 0 1-3.1 3.9" />
      <path d="M6.4 6.4A17.7 17.7 0 0 0 2 12s3.8 6.5 10 6.5a10.4 10.4 0 0 0 4.3-.9" />
    </Svg>
  );
}

export function IconTrackpad(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 15h18" />
      <path d="M12 15v5" />
    </Svg>
  );
}

export function IconKeyboard(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
      <path d="M6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17.5 9.5h.01" />
      <path d="M7 13h10" />
    </Svg>
  );
}

export function IconDrag(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 3v18M3 12h18" />
      <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
    </Svg>
  );
}

export function IconScreenFit(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="6" y="3" width="12" height="18" rx="2.5" />
      <path d="M10.5 17.5h3" />
    </Svg>
  );
}

export function IconReset(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </Svg>
  );
}

export function IconLock(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5" y="11" width="14" height="9" rx="2.2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </Svg>
  );
}

export function IconUnlock(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5" y="11" width="14" height="9" rx="2.2" />
      <path d="M8 11V7.5a4 4 0 0 1 7.6-1.7" />
    </Svg>
  );
}

export function IconVolumeOn(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
    </Svg>
  );
}

export function IconVolumeOff(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M22 9l-6 6M16 9l6 6" />
    </Svg>
  );
}

export function IconClipboard(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5" y="4" width="14" height="17" rx="2.2" />
      <path d="M9 4.5h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v.5a1 1 0 0 0 1 1z" />
      <path d="M9 11h6M9 15h4" />
    </Svg>
  );
}

export function IconWindow(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9h18" />
    </Svg>
  );
}

/** 精致蓝色流体丝带 SVG 壁纸（复刻 UU 远程官方图 1 / 图 6 / 图 9 卡片质感）。 */
export function UuWallpaperArt() {
  return (
    <svg
      viewBox="0 0 400 250"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
      }}
    >
      <defs>
        <linearGradient id="uuBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d7e8fb" />
          <stop offset="55%" stopColor="#bdd7f6" />
          <stop offset="100%" stopColor="#9ec2ee" />
        </linearGradient>
        <linearGradient id="uuPetal1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4aa8ff" />
          <stop offset="55%" stopColor="#1b6cf2" />
          <stop offset="100%" stopColor="#0c3ca8" />
        </linearGradient>
        <linearGradient id="uuPetal2" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#65c7ff" />
          <stop offset="60%" stopColor="#2679f8" />
          <stop offset="100%" stopColor="#1146b8" />
        </linearGradient>
        <linearGradient id="uuPetal3" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#09318f" />
          <stop offset="60%" stopColor="#1f70f4" />
          <stop offset="100%" stopColor="#7ad4ff" />
        </linearGradient>
      </defs>
      <rect width="400" height="250" fill="url(#uuBg)" />
      {/* 流体折纸层 1 */}
      <path
        d="M95,215 C65,155 110,70 198,42 C262,22 330,45 342,102 C352,152 292,192 222,202 C164,210 116,240 95,215 Z"
        fill="url(#uuPetal1)"
        opacity="0.92"
      />
      {/* 流体折纸层 2 */}
      <path
        d="M128,195 C120,126 176,68 254,60 C312,54 348,96 320,152 C294,202 216,222 158,214 C136,211 130,206 128,195 Z"
        fill="url(#uuPetal2)"
        opacity="0.95"
      />
      {/* 流体折纸层 3（高光中心折痕） */}
      <path
        d="M174,186 C178,136 226,96 286,98 C326,100 338,138 308,176 C276,214 206,228 176,204 C172,200 173,192 174,186 Z"
        fill="url(#uuPetal3)"
        opacity="0.9"
      />
      {/* 柔和底部投影 */}
      <ellipse cx="215" cy="218" rx="110" ry="16" fill="#0b3080" opacity="0.16" />
    </svg>
  );
}
