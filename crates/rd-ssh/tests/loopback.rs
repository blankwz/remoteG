//! Real system OpenSSH -> owned loopback Paramiko fixture, opt-in prerequisites.
//! No VPS/systemd acceptance claim. RD_SSH_FIXTURE_DIR points to server.json.
use rd_ssh::{Connection, HostKey};
use std::{path::PathBuf, time::Duration};

#[tokio::test]
#[ignore = "requires running scripts/ssh-fixture.py; set RD_SSH_FIXTURE_DIR"]
async fn real_password_key_upload_identity_timeout_and_cleanup() {
    let directory =
        PathBuf::from(std::env::var_os("RD_SSH_FIXTURE_DIR").expect("fixture directory"));
    let data: serde_json::Value =
        serde_json::from_slice(&std::fs::read(directory.join("server.json")).unwrap()).unwrap();
    let port = data["port"].as_u64().unwrap() as u16;
    let key: HostKey = serde_json::from_value(data.clone()).unwrap();
    let helper = std::env::var_os("RD_SSH_ASKPASS_HELPER")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_rd-ssh-askpass")));
    let password = "fixture-only p@ss'汉字$42";
    let timeout = Duration::from_secs(10);
    let temp = tempfile::tempdir().unwrap();
    let known = temp.path().join("known_hosts");
    let inspection = rd_ssh::inspect_host("127.0.0.1", port, &[&known])
        .await
        .unwrap();
    assert_eq!(inspection.status, "new");
    assert_eq!(inspection.selected.public_key, key.public_key);
    let connection = Connection::new(
        "127.0.0.1",
        port,
        "fixture",
        key.clone(),
        Some(password.into()),
        &helper,
    )
    .await
    .unwrap();
    let output = connection
        .run(None, None, "probe", &[], timeout)
        .await
        .unwrap();
    assert!(output.success, "{}", output.stderr);
    assert!(output.stdout.starts_with("RD_SSH_OK"));
    rd_ssh::remember_host(&known, "127.0.0.1", port, connection.key()).unwrap();
    assert_eq!(
        rd_ssh::inspect_host("127.0.0.1", port, &[&known])
            .await
            .unwrap()
            .status,
        "known"
    );
    let payload: Vec<u8> = (0..1_000_000).map(|n| (n % 251) as u8).collect();
    let uploaded = connection
        .run(None, None, "upload", &payload, timeout)
        .await
        .unwrap();
    assert!(uploaded.success, "{}", uploaded.stderr);
    let uploaded: serde_json::Value = serde_json::from_str(&uploaded.stdout).unwrap();
    assert_eq!(uploaded["bytes"], payload.len());
    assert_eq!(
        uploaded["sha256"],
        "2c030d49ec131bfbbb446ad21e7a2f12cdb4f2f4f3fda3ac709dd2e68a4646c7"
    );
    let redacted = connection
        .run(None, None, "redact", &[], timeout)
        .await
        .unwrap();
    assert!(!redacted.stdout.contains(password));
    assert!(!redacted.stderr.contains(password));
    assert!(redacted.stdout.contains("已隐藏"));
    let failed = connection
        .run(None, None, "fail", &[], timeout)
        .await
        .unwrap();
    assert!(!failed.success);
    assert_eq!(failed.code, Some(23));
    assert!(connection
        .run(None, None, "sleep", &[], Duration::from_millis(500))
        .await
        .err()
        .unwrap()
        .contains("超时"));
    assert!(connection
        .run(None, None, "overflow", &[], timeout)
        .await
        .err()
        .unwrap()
        .contains("2MiB"));
    let wrong = Connection::new(
        "127.0.0.1",
        port,
        "fixture",
        key.clone(),
        Some("wrong-fixture-password".into()),
        &helper,
    )
    .await
    .unwrap();
    assert!(
        !wrong
            .run(None, None, "probe", &[], timeout)
            .await
            .unwrap()
            .success
    );
    let keyed = Connection::new("127.0.0.1", port, "fixture", key, None, &helper)
        .await
        .unwrap();
    let output = keyed
        .run(
            Some(&directory.join("client.pem")),
            None,
            "probe",
            &[],
            timeout,
        )
        .await
        .unwrap();
    assert!(output.success, "{}", output.stderr);
    let other: HostKey =
        serde_json::from_slice(&std::fs::read(directory.join("other-key.json")).unwrap()).unwrap();
    rd_ssh::remember_host(&known, "127.0.0.1", port, &other).unwrap();
    assert_eq!(
        rd_ssh::inspect_host("127.0.0.1", port, &[&known])
            .await
            .unwrap()
            .status,
        "changed"
    );
    let rejected = Connection::new(
        "127.0.0.1",
        port,
        "fixture",
        other,
        Some(password.into()),
        &helper,
    )
    .await
    .unwrap();
    let events = || {
        std::fs::read_to_string(directory.join("events.jsonl"))
            .unwrap()
            .lines()
            .filter(|line| line.contains("password-auth"))
            .count()
    };
    let before = events();
    let output = rejected
        .run(None, None, "probe", &[], timeout)
        .await
        .unwrap();
    assert!(!output.success);
    assert!(output.stderr.contains("Host key verification failed"));
    assert_eq!(
        before,
        events(),
        "Password must not reach a server under a mismatched pin"
    );
    std::fs::write(
        &known,
        format!(
            "@revoked [127.0.0.1]:{port} {} {}\n",
            keyed.key().algorithm,
            keyed.key().public_key
        ),
    )
    .unwrap();
    assert!(rd_ssh::inspect_host("127.0.0.1", port, &[&known])
        .await
        .err()
        .unwrap()
        .contains("撤销"));
    drop((connection, wrong, keyed, rejected));
    println!("Real OpenSSH password/key, 1MB hashed upload, host inspection, stderr/exit, redaction, timeout and output limit passed.");
}
