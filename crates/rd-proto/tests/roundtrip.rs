use prost::Message;

#[test]
fn legacy_hello_does_not_enable_codec_switch_and_new_flag_roundtrips() {
    let old_wire = [0x08, 0x01, 0x12, 0x03, b'o', b'l', b'd'];
    let mut hello = Hello::decode(&old_wire[..]).unwrap();
    assert!(!hello.supports_codec_switch);
    assert_eq!(hello.device_name, "old");
    hello.supports_codec_switch = true;
    assert!(
        Hello::decode(hello.encode_to_vec().as_slice())
            .unwrap()
            .supports_codec_switch
    );
}
use rd_proto::v0::{envelope::Msg, Envelope, Hello};

#[test]
fn hello_roundtrip() {
    let original = Envelope {
        req_id: 42,
        msg: Some(Msg::Hello(Hello {
            supports_codec_switch: false,
            proto_ver: 0,
            device_name: "controller-dev".to_owned(),
            decode_caps: vec![],
            supports_444: false,
            media_fec: false,
        })),
    };

    let bytes = original.encode_to_vec();
    let decoded = Envelope::decode(bytes.as_slice()).expect("decode");
    assert_eq!(original, decoded);
}
