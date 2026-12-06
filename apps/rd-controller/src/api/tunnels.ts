import { call } from "./bridge";

export interface TunnelRule {
  id: string;
  name: string;
  deviceId: string;
  protocol: "tcp" | "udp";
  listenAddr: string;
  target: string;
  sshUser: string;
}

export interface TunnelView extends TunnelRule {
  runtime: {
    running: boolean;
    activeConnections: number;
    totalConnections: number;
    sentBytes: number;
    receivedBytes: number;
    failures: number;
    lastError: string | null;
  } | null;
  sshCommand: string | null;
}

export const tunnelList = (): Promise<TunnelView[]> => call("tunnel_list");
export const tunnelSave = (rule: TunnelRule): Promise<TunnelView[]> => call("tunnel_save", { rule });
export const tunnelStart = (id: string): Promise<TunnelView[]> => call("tunnel_start", { id });
export const tunnelStop = (id: string): Promise<TunnelView[]> => call("tunnel_stop", { id });
export const tunnelDelete = (id: string): Promise<TunnelView[]> => call("tunnel_delete", { id });
