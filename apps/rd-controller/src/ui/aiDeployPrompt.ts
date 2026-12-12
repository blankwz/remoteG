/**
 * 自建私有中转与空间站 AI 自动部署提示词（借鉴 OpenUU 网络页 AI 部署辅助）。
 */
export const AI_SELFHOST_DEPLOY_PROMPT = `请帮我把 remoteG 的自建中转与空间站发现服务部署到我的服务器或 Cloudflare 账号，要求：
1. 如需免服务器公网发现与房间信令，进入仓库 workers/rd-waystation/ 目录，检查 wrangler.jsonc 并执行 \`pnpm install && npx wrangler deploy\`；
2. 如需高带宽 UDP/TCP 媒体中转（rd-relay），在我的 Linux VPS（Docker / systemd）上拉起仓库 switchboard/deploy/rd-relay/ 套件并放行对应 UDP/TLS 端口；
3. 部署完成后输出：
   - 空间站信令地址（用于客户端「中间站」页填入）
   - rd-relay 中继地址（用于「设置 → 远程访问」）
   - 健康检查 curl 验证命令。`;
