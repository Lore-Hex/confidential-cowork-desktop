#![forbid(unsafe_code)]

#[cfg(target_os = "macos")]
mod broker;
#[cfg(target_os = "macos")]
mod window;

#[cfg(target_os = "macos")]
fn main() {
    window::launch();
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("Trusted Cowork requires macOS Keychain.");
    std::process::exit(1);
}
