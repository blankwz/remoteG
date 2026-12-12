// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  isBetaBuild,
  loadUpdateChannel,
  saveUpdateChannel,
} from "./updateChannel";

describe("updateChannel", () => {
  it("defaults to stable and persists beta channel selection", () => {
    saveUpdateChannel("stable");
    expect(loadUpdateChannel()).toBe("stable");
    saveUpdateChannel("beta");
    expect(loadUpdateChannel()).toBe("beta");
    saveUpdateChannel("stable");
  });

  it("detects prerelease version tags accurately", () => {
    expect(isBetaBuild("0.4.7")).toBe(false);
    expect(isBetaBuild("0.8.0-exp.1")).toBe(true);
    expect(isBetaBuild("0.5.0-beta.2")).toBe(true);
    expect(isBetaBuild("1.0.0-rc1")).toBe(true);
  });
});
