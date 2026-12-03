# RD Waystation（《空间站》服务端）

> **零 VPS、0 元部署**：基于 **Cloudflare Workers 免费版 + SQLite Durable Objects** 的房间通信录与 9 位短码信令服务。
> 仅交换连接路由元数据（LAN / `rd-iroh` / `rd-p2p` / 自建中转 9 位 ID / EasyTier），**不中转任何音视频流量**，个人及小团队在免费额度内绰绰有余。

## 3 步一键部署到 Cloudflare（免费）

```bash
cd workers/rd-waystation
npm install
npx wrangler login
npx wrangler deploy
```

部署成功后终端会输出你的专属域名，例如：

```text
https://rd-waystation.<你的子域>.workers.dev
```

把该地址填入 `rd-controller` → **空间站** 的「服务器地址」即可，端口默认 `443`（HTTPS）。

### 可选：开启私有访问令牌（防止陌生人蹭用）

```bash
npx wrangler secret put WAYSTATION_TOKEN
```

设置后，只有持有同一令牌的客户端才能接入你的空间站。

## 本地 / 内网开发测试

```bash
npm run dev
# 本地监听 http://127.0.0.1:8787
```

在客户端「空间站」填入 IP `127.0.0.1`、端口 `8787` 即可联调。

## 接口一览

| 方法 | 路径 | 用途 |
|---|---|---|
| `GET` | `/health` | 健康检查（客户端入房前探测连通性） |
| `POST` | `/api/rooms/:roomId/sync` | 成员入房 / 心跳 / 上报全部连接方式并自动生成 9 位短码 |
| `GET` | `/api/rooms/:roomId/members` | 拉取房间在线成员与各自 9 位短码 |
| `POST` | `/api/rooms/:roomId/leave` | 主动离线退房 |
| `GET` | `/api/codes/:code9` | 通过 9 位数字短码反查目标连接方式（用于手动切换通道） |
