// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesPanel } from "./FilesPanel";
import { pauseQueue } from "../files/transferQueue";

afterEach(cleanup);

describe("双栏文件传输", () => {
  it("parent refresh keeps address input focus and Escape uses the latest close handler", async () => {
    const first = vi.fn(); const latest = vi.fn();
    const view = render(<FilesPanel deviceId="files-focus" onClose={first} />);
    await screen.findByText("项目说明.txt");
    const input = screen.getByRole("textbox", { name: "本机路径" });
    input.focus();
    view.rerender(<FilesPanel deviceId="files-focus" onClose={latest} />);
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(latest).toHaveBeenCalledTimes(1); expect(first).not.toHaveBeenCalled();
  });
  it("opens both local and remote directories and never transfers on a file click", async () => {
    render(<FilesPanel deviceId="files-layout" onClose={() => undefined} />);
    await screen.findByText("report.pdf");
    expect(screen.getByText("项目说明.txt")).toBeTruthy();
    expect(screen.getByRole("region", { name: "本机文件浏览器" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "远端文件浏览器" })).toBeTruthy();
    fireEvent.click(screen.getByText("report.pdf"));
    expect((screen.getByRole("checkbox", { name: "选择远端文件 report.pdf" }) as HTMLInputElement).checked).toBe(true);
    const queue = screen.getByRole("region", { name: "传输列表" });
    expect(within(queue).queryByText("report.pdf")).toBeNull();
  });

  it("explicit send transfers to the opposite current directory and preserves queue after remount", async () => {
    const first = render(<FilesPanel deviceId="files-download" onClose={() => undefined} />);
    await screen.findByText("report.pdf");
    fireEvent.click(screen.getByRole("checkbox", { name: "选择远端文件 report.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "取回选中文件到本机" }));
    first.unmount();
    render(<FilesPanel deviceId="files-download" onClose={() => undefined} />);
    const queue = screen.getByRole("region", { name: "传输列表" });
    await waitFor(() => expect(within(queue).getByText("已完成")).toBeTruthy());
    expect(within(queue).getByText("C:\\Users\\RemoteUser\\report.pdf")).toBeTruthy();
    expect(within(queue).getByText("C:\\Users\\LocalUser\\report.pdf")).toBeTruthy();
    expect((within(queue).getByRole("button", { name: "打开文件夹" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("local selection sends a real source path to the remote chosen directory", async () => {
    render(<FilesPanel deviceId="files-upload" onClose={() => undefined} />);
    await screen.findByText("项目说明.txt");
    fireEvent.click(screen.getByRole("checkbox", { name: "选择本机文件 项目说明.txt" }));
    fireEvent.click(screen.getByRole("button", { name: "发送选中文件到远端" }));
    const queue = screen.getByRole("region", { name: "传输列表" });
    await waitFor(() => expect(within(queue).getByText("已完成")).toBeTruthy());
    expect(within(queue).getByText("C:\\Users\\LocalUser\\项目说明.txt")).toBeTruthy();
    expect(within(queue).getByText("C:\\Users\\RemoteUser\\项目说明.txt")).toBeTruthy();
    fireEvent.click(within(queue).getByRole("button", { name: "清除已完成" }));
    expect(within(queue).queryByText("项目说明.txt")).toBeNull();
  });

  it("paused queue can cancel a waiting file without transferring it", async () => {
    pauseQueue("files-paused", true);
    render(<FilesPanel deviceId="files-paused" onClose={() => undefined} />);
    await screen.findByText("项目说明.txt");
    fireEvent.click(screen.getByRole("checkbox", { name: "选择本机文件 项目说明.txt" }));
    fireEvent.click(screen.getByRole("button", { name: "发送选中文件到远端" }));
    const queue = screen.getByRole("region", { name: "传输列表" });
    expect(within(queue).getByText("等待中")).toBeTruthy();
    fireEvent.click(within(queue).getByRole("button", { name: "取消" }));
    expect(within(queue).getByText("已取消")).toBeTruthy();
  });

  it("disk navigation and close do not start transfers", async () => {
    const onClose = vi.fn();
    render(<FilesPanel deviceId="files-navigation" onClose={onClose} />);
    await screen.findByText("项目说明.txt");
    const local = screen.getByRole("region", { name: "本机文件浏览器" });
    fireEvent.click(within(local).getByRole("button", { name: "此电脑" }));
    await within(local).findByText("C:\\");
    fireEvent.doubleClick(within(local).getByText("C:\\"));
    await waitFor(() => expect((within(local).getByRole("textbox", { name: "本机路径" }) as HTMLInputElement).value).toBe("C:\\"));
    fireEvent.click(screen.getByRole("button", { name: "关闭文件传输面板" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports dragging files between local and remote panes without self-drop transfer", async () => {
    const createTransferData = () => {
      const store = new Map<string, string>();
      return {
        get types() {
          return Array.from(store.keys());
        },
        setData: (type: string, value: string) => store.set(type, value),
        getData: (type: string) => store.get(type) ?? "",
        effectAllowed: "all",
        dropEffect: "copy",
      };
    };

    render(<FilesPanel deviceId="files-dnd" onClose={() => undefined} />);
    await screen.findByText("项目说明.txt");
    await screen.findByText("report.pdf");

    const localPane = screen.getByRole("region", { name: "本机文件浏览器" });
    const remotePane = screen.getByRole("region", { name: "远端文件浏览器" });
    const queue = screen.getByRole("region", { name: "传输列表" });

    // 同侧拖拽不应触发传输
    const selfDt = createTransferData();
    const localRow = within(localPane).getByText("项目说明.txt").closest("tr")!;
    fireEvent.dragStart(localRow, { dataTransfer: selfDt });
    fireEvent.dragOver(localPane, { dataTransfer: selfDt });
    fireEvent.drop(localPane, { dataTransfer: selfDt });
    expect(within(queue).queryByText("项目说明.txt")).toBeNull();

    // 本机 -> 远端跨栏拖拽立即入队发送
    fireEvent.dragOver(remotePane, { dataTransfer: selfDt });
    fireEvent.drop(remotePane, { dataTransfer: selfDt });
    await waitFor(() => expect(within(queue).getByText("C:\\Users\\RemoteUser\\项目说明.txt")).toBeTruthy());

    // 远端 -> 本机跨栏拖拽立即入队拉取
    const pullDt = createTransferData();
    const remoteRow = within(remotePane).getByText("report.pdf").closest("tr")!;
    fireEvent.dragStart(remoteRow, { dataTransfer: pullDt });
    fireEvent.dragOver(localPane, { dataTransfer: pullDt });
    fireEvent.drop(localPane, { dataTransfer: pullDt });
    await waitFor(() => expect(within(queue).getByText("C:\\Users\\LocalUser\\report.pdf")).toBeTruthy());
  });
});
