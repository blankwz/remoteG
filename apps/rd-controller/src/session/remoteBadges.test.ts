import { describe, expect, it } from "vitest";
import {
  applyBadgeUpdate,
  extractBadgeFromTitle,
  formatNotificationToast,
  lookupBadgeForTitle,
  sumRemoteBadges,
} from "./remoteBadges";

describe("remoteBadges", () => {
  it("extracts unread count badges and rejects non-badge numbers", () => {
    expect(extractBadgeFromTitle("(3) 微信")).toBe("3");
    expect(extractBadgeFromTitle("（12）企业微信")).toBe("12");
    expect(extractBadgeFromTitle("[99+] Slack")).toBe("99+");
    expect(extractBadgeFromTitle("Discord (5)")).toBe("5");
    expect(extractBadgeFromTitle("App (x64)")).toBeNull();
    expect(extractBadgeFromTitle("Report (2026)")).toBeNull();
    expect(extractBadgeFromTitle("Mail (0)")).toBeNull();
  });

  it("formats remote notification toast concisely", () => {
    expect(
      formatNotificationToast({
        deviceId: "d1",
        appId: "WeChat",
        title: "微信",
        body: "收到一条新消息",
      }),
    ).toBe("微信：收到一条新消息");
  });

  it("aggregates, clears, sums, and matches badges against window titles", () => {
    let badges: Record<string, string> = {};
    badges = applyBadgeUpdate(badges, { appId: " WeChat ", badgeText: "3" });
    badges = applyBadgeUpdate(badges, { appId: "Slack", badgeText: "99+" });
    expect(badges).toEqual({ wechat: "3", slack: "99+" });
    expect(sumRemoteBadges(badges)).toBe(102);
    expect(lookupBadgeForTitle(badges, "Work - SLACK Desktop")).toBe("99+");
    expect(lookupBadgeForTitle(badges, "Terminal")).toBeNull();

    badges = applyBadgeUpdate(badges, { appId: "WECHAT", badgeText: "" });
    expect(badges).toEqual({ slack: "99+" });
    expect(sumRemoteBadges(badges)).toBe(99);
  });
});
