import { describe, expect, it } from "vitest";
import { formatTargetWithCaret } from "./smartTarget";

describe("formatTargetWithCaret", () => {
  it("formats 9-digit device codes into 3-3-3 groups while preserving caret", () => {
    expect(formatTargetWithCaret("601550599", 9)).toEqual({
      value: "601 550 599",
      caret: 11,
    });
    // 光标位于第 4 个数字前（'6015|50599'），格式化后应位于 '601 5|50 599' -> index 5
    expect(formatTargetWithCaret("601550599", 4)).toEqual({
      value: "601 550 599",
      caret: 5,
    });
  });

  it("trims whitespace around IP/host/deep-link without mangling internal text", () => {
    expect(formatTargetWithCaret("  192.168.1.10:21118  ", 22)).toEqual({
      value: "192.168.1.10:21118",
      caret: 18,
    });
    expect(formatTargetWithCaret(" rd://connect/abc ", 17)).toEqual({
      value: "rd://connect/abc",
      caret: 16,
    });
  });

  it("preserves packed multi-field connect text untouched", () => {
    const packed = "连接地址：192.168.1.10  配对码：123456";
    expect(formatTargetWithCaret(packed, packed.length)).toEqual({
      value: packed,
      caret: packed.length,
    });
  });
});
