// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { loadLocale, normalizeLocale, saveLocale, SUPPORTED_LOCALES, t } from "./index";

describe("i18n hot-switch store", () => {
  it("persists all 5 locales and translates keys without restart", () => {
    expect(SUPPORTED_LOCALES.map((l) => l.id)).toEqual([
      "zh-CN",
      "zh-TW",
      "en-US",
      "ja-JP",
      "ko-KR",
    ]);

    saveLocale("zh-CN");
    expect(loadLocale()).toBe("zh-CN");
    expect(t("nav.devices")).toBe("设备");

    saveLocale("zh-TW");
    expect(loadLocale()).toBe("zh-TW");
    expect(t("nav.devices")).toBe("裝置");

    saveLocale("en-US");
    expect(loadLocale()).toBe("en-US");
    expect(t("nav.devices")).toBe("Devices");
    expect(t("devices.hero_title")).toBe("Control Remote Desktop");
    expect(t("devices.my_devices")).toBe("My Devices");
    expect(t("session.control_center")).toBe("Control Center");
    expect(t("waystation.deploy_btn")).toBe("Deploy Waystation");
    expect(t("files.queue_title")).toBe("Transfer Queue");

    saveLocale("ja-JP");
    expect(loadLocale()).toBe("ja-JP");
    expect(t("nav.devices")).toBe("デバイス");
    expect(t("devices.hero_title")).toBe("リモートデスクトップ接続");
    expect(t("session.popout_tab")).toBe("別ウィンドウで開く");

    saveLocale("ko-KR");
    expect(loadLocale()).toBe("ko-KR");
    expect(t("nav.devices")).toBe("장치");

    expect(normalizeLocale("fr-FR")).toBe("zh-CN");
    saveLocale("zh-CN");
  });
});
