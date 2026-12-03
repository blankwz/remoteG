//! rd-relay 服务端入口：`rd-relay [bind_addr] [--secret <key>]` 或 `rd-relay --listen <bind_addr>`（默认 0.0.0.0:21118）。
//!
//! 部署即拷这一个 exe（Linux/Windows 单文件、无依赖），systemd/schtasks
//! 拉起即可；不需要域名/证书/Docker（流量只是密文转发）。
//! 可选 `--secret <key>` 或环境变量 `RD_RELAY_SECRET` 开启 coturn 风格 HMAC-SHA256 限时防白嫖鉴权。

use std::net::SocketAddr;

fn parse_cli_args<I: IntoIterator<Item = String>>(
    args: I,
) -> anyhow::Result<(SocketAddr, Option<String>)> {
    let mut iter = args.into_iter().skip(1);
    let mut raw_bind: Option<String> = None;
    let mut secret: Option<String> = std::env::var("RD_RELAY_SECRET")
        .ok()
        .filter(|s| !s.trim().is_empty());

    while let Some(arg) = iter.next() {
        if arg == "--listen" || arg == "-l" {
            raw_bind =
                Some(iter.next().ok_or_else(|| {
                    anyhow::anyhow!("{arg} 缺少监听地址参数（示例 0.0.0.0:21118）")
                })?);
        } else if let Some(v) = arg.strip_prefix("--listen=") {
            raw_bind = Some(v.to_string());
        } else if arg == "--secret" || arg == "-s" {
            secret = Some(
                iter.next()
                    .ok_or_else(|| anyhow::anyhow!("{arg} 缺少共享密钥参数"))?,
            );
        } else if let Some(v) = arg.strip_prefix("--secret=") {
            secret = Some(v.to_string());
        } else if raw_bind.is_none() {
            raw_bind = Some(arg);
        }
    }

    let raw = raw_bind.unwrap_or_else(|| format!("0.0.0.0:{}", rd_relay::DEFAULT_PORT));
    let bind = raw
        .parse()
        .map_err(|e| anyhow::anyhow!("监听地址格式错误（示例 0.0.0.0:21118）: {e}"))?;
    Ok((bind, secret))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();
    let (bind, secret) = parse_cli_args(std::env::args())?;
    rd_relay::spawn_with_secret(bind, secret).await?;
    // spawn 已把收包循环放后台；主任务挂起即可（进程退出=服务退出）
    std::future::pending::<()>().await;
    Ok(())
}

#[cfg(test)]
mod cli_tests {
    use super::*;

    #[test]
    fn parse_bind_supports_positional_listen_and_secret_flag() {
        assert_eq!(
            parse_cli_args(["rd-relay".into()]).unwrap().0,
            "0.0.0.0:21118".parse().unwrap()
        );
        assert_eq!(
            parse_cli_args(["rd-relay".into(), "0.0.0.0:21119".into()])
                .unwrap()
                .0,
            "0.0.0.0:21119".parse().unwrap()
        );
        assert_eq!(
            parse_cli_args([
                "rd-relay".into(),
                "--listen".into(),
                "0.0.0.0:21120".into(),
                "--secret".into(),
                "s3cr3t".into(),
            ])
            .unwrap(),
            ("0.0.0.0:21120".parse().unwrap(), Some("s3cr3t".into()))
        );
        assert_eq!(
            parse_cli_args([
                "rd-relay".into(),
                "--listen=127.0.0.1:21121".into(),
                "--secret=abc".into(),
            ])
            .unwrap(),
            ("127.0.0.1:21121".parse().unwrap(), Some("abc".into()))
        );
    }
}
