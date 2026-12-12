fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/audio_sck.m");
        cc::Build::new()
            .file("src/audio_sck.m")
            .flag("-fobjc-arc")
            .flag("-Wno-deprecated-declarations")
            .compile("rd_mac_audio_sck");
        println!("cargo:rustc-link-lib=framework=ScreenCaptureKit");
        println!("cargo:rustc-link-lib=framework=CoreMedia");
        println!("cargo:rustc-link-lib=framework=CoreAudio");
        println!("cargo:rustc-link-lib=framework=Foundation");
    }
}
