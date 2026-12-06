// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { fileCancel, fileSend, type XferProgress } from "../api/files";
import { cancelTransfer, enqueueTransfers, joinPath, parentPath, pauseQueue, useTransferQueue } from "./transferQueue";
vi.mock("../api/files", () => ({ fileSend: vi.fn(), filePull: vi.fn(), fileCancel: vi.fn().mockResolvedValue(undefined) }));

describe("file queue lifecycle", () => {
  it("keeps Unix and Windows roots and separators valid", () => {
    expect(joinPath("/", "a")).toBe("/a");
    expect(joinPath("C:\\", "a")).toBe("C:\\a");
    expect(parentPath("/home/a")).toBe("/home");
    expect(parentPath("C:\\a")).toBe("C:\\");
    expect(parentPath("C:\\")).toBe("__DRIVES__");
    expect(parentPath("\\\\?\\C:\\")).toBe("__DRIVES__");
  });
  it("pauses subsequent files without aborting the active file", async () => {
    let finish: () => void = () => undefined;
    const send = vi.mocked(fileSend);
    send.mockReset().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
    enqueueTransfers("queue-pause", "send", [{ name: "a", path: "/local/a", size: 1 }, { name: "b", path: "/local/b", size: 1 }], "/remote");
    expect(send).toHaveBeenCalledTimes(1);
    pauseQueue("queue-pause", true); finish();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(send).toHaveBeenCalledTimes(1);
    pauseQueue("queue-pause", false);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]?.[3]).toBe("/remote");
  });
  it("waits for a transfer id before issuing early cancellation", async () => {
    let progress: ((p: XferProgress) => void) | undefined;
    let reject: (e: Error) => void = () => undefined;
    vi.mocked(fileSend).mockReset().mockImplementation((_id, _paths, callback) => { progress = callback; return new Promise((_resolve, fail) => { reject = fail; }); });
    const { result, unmount } = renderHook(() => useTransferQueue("queue-cancel"));
    act(() => enqueueTransfers("queue-cancel", "send", [{ name: "c", path: "/local/c", size: 1 }], "/remote"));
    const jobId = result.current.jobs[0]!.id;
    await act(async () => { await cancelTransfer("queue-cancel", jobId); });
    expect(vi.mocked(fileCancel).mock.calls.some(call => call[0] === "queue-cancel")).toBe(false);
    await act(async () => { progress?.({ xferId: 91, name: "c", bytes: 0, total: 1, phase: "sending", message: null }); });
    expect(fileCancel).toHaveBeenCalledWith("queue-cancel", 91);
    await act(async () => { reject(new Error("传输已取消")); });
    await waitFor(() => expect(result.current.jobs[0]?.phase).toBe("cancelled"));
    expect(JSON.parse(localStorage.getItem("rd.fileQueue.v1.queue-cancel") ?? "[]")[0].phase).toBe("cancelled");
    unmount();
  });
});
