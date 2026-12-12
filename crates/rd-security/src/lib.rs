//! rd-security — 身份持久化、信任列表与 SPAKE2 配对（05_api §1、11_security 安全方案）。
//!
//! - [`store`]：身份证书的加密持久化（Windows DPAPI / macOS 钥匙串），`identity.bin`；
//! - [`trust`]：对端证书指纹信任列表（`trusted.json`，临时文件 + rename 原子写）；
//! - [`pairing`]：6 位一次性配对码 + SPAKE2（Ed25519）+ HMAC-SHA256 指纹绑定确认，
//!   以及 5 次失败锁定 10 分钟（Agent 全局）；
//! - [`license`]：授权码离线验签（T-029 商业化；免费版门控常量在此）。

pub mod license;
pub mod pairing;
pub mod store;
pub mod trust;

pub use license::{
    dev_seed_hex, load_license, sign_payload, verify_license, License, LicenseError, Plan,
    FREE_CONN_MAX, FREE_DEVICE_MAX, LICENSE_PUBKEY_HEX,
};
pub use pairing::{AgentPairing, ControllerPairing, PairError, PairStep};
pub use sb_identity;
pub use store::load_or_create_identity;
pub use trust::{TrustStore, TrustedPeer};

/// Switchboard `sb-identity` 字节级兼容转换辅助（T7.1）：
/// 将 `rd-transport` 自签身份映射为 `sb_core::identity::Fingerprint`，确保已有配对 100% 不失效。
pub fn to_sb_fingerprint(fp: &rd_transport::Fingerprint) -> sb_core::identity::Fingerprint {
    sb_core::identity::Fingerprint(fp.0)
}

#[cfg(test)]
mod sb_compat_tests {
    use super::*;
    use sb_core::identity::{Identity as SbIdentityTrait, TrustDecision, TrustStore as SbTrustStore};

    #[test]
    fn rd_security_identity_and_trust_store_are_byte_compatible_with_sb_identity() {
        let dir = tempfile::tempdir().unwrap();
        let rd_id = rd_transport::Identity::generate("compat-peer").unwrap();
        let rd_fp = rd_id.fingerprint();
        let sb_fp = sb_identity::fingerprint_from_cert_der(rd_id.cert_der.as_ref());
        assert_eq!(rd_fp.0, sb_fp.0);
        assert_eq!(rd_fp.hex(), sb_fp.to_hex());
        assert!(rd_fp.short_hex().starts_with(&sb_fp.short_hex()));

        // TrustStore JSON 双向加载验证
        let trust_path = dir.path().join("trusted.json");
        let mut rd_store = TrustStore::open(&trust_path).unwrap();
        rd_store.add(rd_fp, "office-pc".into()).unwrap();

        let sb_store = sb_identity::FileTrustStore::open(&trust_path).unwrap();
        assert_eq!(sb_store.check(&sb_fp), TrustDecision::Trusted);

        // sb-identity 生成的证书与指纹格式同样与 rd_transport 一致
        let sb_id = sb_identity::Ed25519Identity::generate("sb-peer").unwrap();
        let rd_fp2 = rd_transport::Fingerprint::from_cert_der(sb_id.cert_der());
        assert_eq!(rd_fp2.0, sb_id.fingerprint().0);
    }
}
