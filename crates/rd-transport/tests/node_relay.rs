//! Actual repository Node relay + production QUIC-over-WebSocket transport.
use rd_proto::v0::{envelope, Envelope, Hello, HelloAck};
use rd_transport::{Identity, RelayEndpoint};
use std::{
    path::PathBuf,
    process::{Child, Command, Stdio},
    time::Duration,
};
struct OwnedNode(Child);
impl Drop for OwnedNode {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "requires local Node.js; invokes exact deployment relay source"]
async fn real_node_relay_quic_fingerprints_and_control_roundtrip() -> anyhow::Result<()> {
    tokio::time::timeout(Duration::from_secs(20), async {
        let reservation = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let address = reservation.local_addr()?; drop(reservation);
        let source = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../switchboard/deploy/rd-relay/node/relay.mjs");
        let mut command = Command::new("node");
        command.arg(source).arg(address.port().to_string()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x0800_0000); }
        let mut process = OwnedNode(command.spawn()?);
        for _ in 0..100 {
            anyhow::ensure!(process.0.try_wait()?.is_none(), "Node relay exited");
            if tokio::net::TcpStream::connect(address).await.is_ok() { break; }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let endpoint = RelayEndpoint::Ws(format!("ws://{address}"));
        let agent = Identity::generate("real-node-agent")?;
        let controller = Identity::generate("real-node-controller")?;
        let fp = agent.fingerprint(); let ctrl_fp = controller.fingerprint();
        let server = rd_transport::bind_via_relay_ep(&endpoint, &agent).await?;
        let accepter = tokio::spawn(async move {
            let conn = server.accept().await?;
            anyhow::ensure!(conn.peer_fingerprint() == ctrl_fp, "controller identity mismatch");
            let (mut tx, mut rx) = conn.accept_control().await?;
            let request = rx.recv().await?.ok_or_else(|| anyhow::anyhow!("missing request"))?;
            anyhow::ensure!(matches!(request.msg, Some(envelope::Msg::Hello(ref hello)) if hello.device_name == "real-node-test"));
            tx.send(&Envelope { req_id: request.req_id, msg: Some(envelope::Msg::HelloAck(HelloAck { host_name: "real-node-response".into(), ..Default::default() })) }).await?;
            let _ = rx.recv().await; // Keep peer alive until the controller closes.
            anyhow::Ok(())
        });
        let conn = rd_transport::connect_via_relay_ep(&endpoint, fp, &controller, Some(fp)).await?;
        anyhow::ensure!(conn.peer_fingerprint() == fp, "agent identity mismatch");
        let (mut tx, mut rx) = conn.open_control().await?;
        tx.send(&Envelope { req_id: 77, msg: Some(envelope::Msg::Hello(Hello { device_name: "real-node-test".into(), ..Default::default() })) }).await?;
        let response = rx.recv().await?.ok_or_else(|| anyhow::anyhow!("missing response"))?;
        anyhow::ensure!(response.req_id == 77 && matches!(response.msg, Some(envelope::Msg::HelloAck(ref ack)) if ack.host_name == "real-node-response"));
        conn.close(0, "real node test complete");
        accepter.await??;
        println!("Real Node relay: QUIC mTLS fingerprints and production control stream roundtrip passed.");
        anyhow::Ok(())
    }).await??;
    Ok(())
}
