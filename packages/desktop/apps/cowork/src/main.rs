#![forbid(unsafe_code)]

#[cfg(target_os = "macos")]
mod account;
#[cfg(target_os = "macos")]
mod broker;

#[cfg(target_os = "macos")]
fn main() {
    if account::run().is_err() {
        account::notice(
            "TrustedCowork could not start its local engine. Check the connection to TrustedRouter and try again.",
        );
    }
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("Trusted Cowork requires macOS Keychain.");
    std::process::exit(1);
}
