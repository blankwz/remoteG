// Standalone helper for embedders and integration tests. The controller embeds
// the same entry point in its own executable and needs no extra installed file.
#![cfg_attr(windows, windows_subsystem = "windows")]
fn main() {
    std::process::exit(rd_ssh::try_askpass_main().unwrap_or(1));
}
