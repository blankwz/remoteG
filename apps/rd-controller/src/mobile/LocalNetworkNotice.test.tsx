// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocalNetworkNotice } from "./LocalNetworkNotice";
const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/bridge", () => ({ call }));
afterEach(() => { cleanup(); call.mockReset(); });
describe("Android局域网权限提示", () => {
  it("非必要权限不展示，回到应用时重新检查撤销状态", async () => {
    let access = { required: false, granted: true, requested: false };
    call.mockImplementation(() => Promise.resolve(access));
    render(<LocalNetworkNotice />);
    await waitFor(() => expect(call).toHaveBeenCalled());
    expect(screen.queryByLabelText("局域网访问权限")).toBeNull();
    access = { required: true, granted: false, requested: true };
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText("打开应用设置")).toBeTruthy();
    expect(call.mock.calls.every(([, args]) => args.action === "check")).toBe(true);
  });
  it("拒绝后不自行重复请求，用户可允许或打开本应用设置", async () => {
    call.mockImplementation((_cmd, args) => Promise.resolve({ required: true, granted: args.action === "request", requested: true }));
    render(<LocalNetworkNotice />);
    fireEvent.click(await screen.findByText("打开应用设置"));
    await waitFor(() => expect(call.mock.calls.some(([, args]) => args.action === "settings")).toBe(true));
    await waitFor(() => expect((screen.getByText("允许局域网访问") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByText("允许局域网访问"));
    await waitFor(() => expect(screen.queryByLabelText("局域网访问权限")).toBeNull());
  });
});
