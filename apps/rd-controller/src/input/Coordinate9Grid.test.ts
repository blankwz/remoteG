/**
 * Phase 2 本地自动化验收：前端 9 宫格鼠标坐标映射精度门禁（误差 ≤ 1 px）。
 *
 * 覆盖：
 * - 100% / 125% / 150% / 200% DPR；
 * - 容器带上下黑边（宽屏在窄容器）与左右黑边（竖屏在宽容器）；
 * - SCALE / FIT / NATIVE 三种显示模式；
 * - 移动端横竖屏（1080×2400 / 2400×1080）；
 * - CSS 回归防线：校验 Session.module.css 的 .videoCanvas 与 .tileCanvas 均含 width:100% / height:100%
 *   （曾缺失导致 HiDPI 下 canvas 按物理尺寸撑爆 .surface，产生 25%~100% 鼠标坐标偏移）。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { mapGroupPoint } from "./InputMapper";
import { effectiveDpr } from "../session/SessionStore";

interface NineGridCase {
  name: string;
  physW: number;
  physH: number;
  dpr: number;
  zoom: number;
  fit: "SCALE" | "FIT" | "NATIVE";
  containerW: number;
  containerH: number;
}

const CASES: NineGridCase[] = [
  { name: "1080p 100% DPR SCALE 满屏", physW: 1920, physH: 1080, dpr: 1, zoom: 1, fit: "SCALE", containerW: 1920, containerH: 1080 },
  { name: "1080p 125% DPR SCALE 左右黑边", physW: 1920, physH: 1080, dpr: 1.25, zoom: 1, fit: "SCALE", containerW: 1600, containerH: 800 },
  { name: "2K 150% DPR SCALE 上下黑边", physW: 2560, physH: 1440, dpr: 1.5, zoom: 1, fit: "SCALE", containerW: 1200, containerH: 900 },
  { name: "4K 200% DPR SCALE 16:10 留黑边", physW: 3840, physH: 2160, dpr: 2.0, zoom: 1, fit: "SCALE", containerW: 1440, containerH: 900 },
  { name: "2K 150% DPR FIT 100%", physW: 2560, physH: 1440, dpr: 1.5, zoom: 1, fit: "FIT", containerW: 1707, containerH: 960 },
  { name: "2K 150% DPR NATIVE 150%", physW: 2560, physH: 1440, dpr: 1.5, zoom: 1.5, fit: "NATIVE", containerW: 1200, containerH: 800 },
  { name: "移动端竖屏 SCALE 上下黑边", physW: 1920, physH: 1080, dpr: 3.0, zoom: 1, fit: "SCALE", containerW: 390, containerH: 844 },
  { name: "移动端横屏 SCALE 左右黑边", physW: 1920, physH: 1080, dpr: 3.0, zoom: 1, fit: "SCALE", containerW: 844, containerH: 390 },
];

function nineGridPoints(w: number, h: number): Array<{ x: number; y: number }> {
  const m = 20;
  const xs = [m, Math.round(w / 2), w - m];
  const ys = [m, Math.round(h / 2), h - m];
  const pts: Array<{ x: number; y: number }> = [];
  for (const y of ys) {
    for (const x of xs) {
      pts.push({ x, y });
    }
  }
  return pts;
}

describe("Phase 2 前端 9 宫格坐标映射门禁（误差 ≤ 1 px）", () => {
  for (const tc of CASES) {
    it(tc.name, () => {
      const effDpr = effectiveDpr(tc.dpr, tc.zoom);
      const cssW = tc.physW / effDpr;
      const cssH = tc.physH / effDpr;
      const scale =
        tc.fit === "SCALE"
          ? Math.min(tc.containerW / cssW, tc.containerH / cssH)
          : 1;
      const snapPx = (v: number) => Math.round(v * tc.dpr) / tc.dpr;
      const rectW = snapPx(tc.fit === "SCALE" ? cssW * scale : cssW);
      const rectH = snapPx(tc.fit === "SCALE" ? cssH * scale : cssH);
      // 模拟 stageCenter 居中留黑边后的 canvas 左上角偏移
      const offsetLeft = Math.max(0, (tc.containerW - rectW) / 2);
      const offsetTop = Math.max(0, (tc.containerH - rectH) / 2);

      let maxErr = 0;
      for (const target of nineGridPoints(tc.physW, tc.physH)) {
        // 用户点击屏幕上对应的可视像素位置（相对视口）
        const clientX = offsetLeft + (target.x / tc.physW) * rectW;
        const clientY = offsetTop + (target.y / tc.physH) * rectH;
        const mapped = mapGroupPoint(
          clientX - offsetLeft,
          clientY - offsetTop,
          rectW,
          rectH,
          tc.physW,
          tc.physH,
        );
        const errX = Math.abs(mapped.x - target.x);
        const errY = Math.abs(mapped.y - target.y);
        maxErr = Math.max(maxErr, errX, errY);
        expect(errX).toBeLessThanOrEqual(1);
        expect(errY).toBeLessThanOrEqual(1);
      }
      expect(maxErr).toBeLessThanOrEqual(1);
    });
  }

  it("CSS 回归防线：.videoCanvas 与 .tileCanvas 必须设置 width/height: 100% 以匹配 HiDPI .surface", () => {
    const cssPath = resolve(__dirname, "../session/Session.module.css");
    const css = readFileSync(cssPath, "utf8");
    const videoBlock = /\.videoCanvas\s*\{[^}]*\}/s.exec(css)?.[0] ?? "";
    const tileBlock = /\.tileCanvas\s*\{[^}]*\}/s.exec(css)?.[0] ?? "";
    expect(videoBlock).toContain("width: 100%");
    expect(videoBlock).toContain("height: 100%");
    expect(tileBlock).toContain("width: 100%");
    expect(tileBlock).toContain("height: 100%");
  });
});
