// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installSystemInsets, syncSystemInsets } from "./systemInsets";
afterEach(() => { delete (window as unknown as { RdSystemInsets?: unknown }).RdSystemInsets; document.documentElement.removeAttribute("style"); vi.unstubAllGlobals(); });
function bridge(value: unknown) {
  (window as unknown as { RdSystemInsets: unknown }).RdSystemInsets = { snapshot: () => JSON.stringify(value) };
}
describe("Android系统栏安全区", () => {
  it("像素转换为CSS尺寸，旋转通知后使用新的四边尺寸", () => {
    vi.stubGlobal("devicePixelRatio", 2); bridge({ top: 104, left: 0, right: 0, bottom: 48 });
    const off = installSystemInsets(); expect(document.documentElement.style.getPropertyValue("--rd-system-inset-top")).toBe("52px");
    bridge({ top: 48, left: 104, right: 0, bottom: 48 }); window.dispatchEvent(new Event("rd:system-insets"));
    expect(document.documentElement.style.getPropertyValue("--rd-system-inset-top")).toBe("24px");
    expect(document.documentElement.style.getPropertyValue("--rd-system-inset-left")).toBe("52px"); off();
  });
  it("缺少原生桥或数据无效时保留CSS env回退", () => {
    syncSystemInsets(); expect(document.documentElement.style.length).toBe(0);
    bridge({ top: "10px; color:red", left: 0, right: 0, bottom: 0 }); syncSystemInsets();
    expect(document.documentElement.style.length).toBe(0);
  });
});
