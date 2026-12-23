//! Only the native app owns Keychain access. Rune gets the authenticated OpenCode
//! server connection and two account actions, never the provider credential.
use crate::broker::Broker;
use serde_json::{Value, json};
use std::io;
use std::sync::{OnceLock, mpsc::SyncSender};
use std::time::Duration;

static ACTIONS: OnceLock<SyncSender<Value>> = OnceLock::new();

pub fn notice(message: &str) {
    rfd::MessageDialog::new()
        .set_title("TrustedCowork")
        .set_description(message)
        .show();
}

fn account(sign_in: bool) {
    if let Some(sender) = ACTIONS.get() {
        let _ = sender.try_send(json!({"event": if sign_in { "login" } else { "logout" }}));
    }
}

fn listen(mut host: Broker) {
    // Keychain may wait for the user indefinitely. Keep all account actions
    // serialized here, without blocking Rune's first window or its event loop.
    let notify = |message: &'static str| {
        dispatch2::DispatchQueue::main().exec_async(move || notice(message));
    };
    let mut connected = match host.reconnect() {
        Ok(true) => true,
        Ok(false) => {
            notify("Use TrustedCowork > Sign in with TrustedRouter to connect your account.");
            false
        }
        Err(_) => {
            notify(
                "Could not read TrustedRouter credentials from Keychain. Sign in from the TrustedCowork menu.",
            );
            false
        }
    };
    let mut pending = false;
    while let Ok(message) = host.incoming.recv() {
        let result = match message["event"].as_str() {
            Some("login") if connected => {
                notify("Already signed in with TrustedRouter.");
                continue;
            }
            Some("login") if !pending => {
                pending = true;
                host.send(&json!({"action":"login"}))
            }
            Some("logout") => {
                pending = false;
                host.send(&json!({"action":"logout"}))
            }
            Some("reconnect") if pending => host.reconnect().map(|_| ()),
            Some("connected") => {
                connected = true;
                if pending {
                    pending = false;
                    notify("Signed in with TrustedRouter.");
                }
                continue;
            }
            Some("signed-out") => {
                connected = false;
                pending = false;
                notify("Signed out of TrustedRouter.");
                continue;
            }
            Some("keychain-error" | "login-failed" | "error") => {
                pending = false;
                notify("Could not complete the account change. Check Keychain and try again.");
                continue;
            }
            Some("closed") => break,
            _ => continue,
        };
        if result.is_err() {
            notify("Could not connect to TrustedRouter. Check Keychain and restart TrustedCowork.");
            break;
        }
    }
}

pub fn run() -> io::Result<()> {
    // Never load a stored credential in a remote-controlled or redirected run.
    if [
        "OPENCODE_DRIVE",
        "OPENCODE_SERVER_URL",
        "RUNE_DIRS_ROOT",
        "OPENCODE_DESKTOP_CLI_DEV",
    ]
    .iter()
    .any(|k| std::env::var_os(k).is_some())
        || std::env::args_os()
            .skip(1)
            .any(|a| a.to_string_lossy().starts_with("--"))
    {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let mut host = Broker::spawn()?;
    host.send(&json!({"action":"attach"}))?;
    let mut ready = host
        .incoming
        .recv_timeout(Duration::from_secs(45))
        .map_err(|_| io::ErrorKind::TimedOut)?;
    let port = ready["port"]
        .as_u64()
        .and_then(|p| u16::try_from(p).ok())
        .filter(|p| *p != 0);
    let Value::String(password) = ready["password"].take() else {
        return Err(io::ErrorKind::InvalidData.into());
    };
    let password = zeroize::Zeroizing::new(password);
    if ready["event"] != "engine" || password.len() != 43 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    opencode_desktop::bind_local_engine(
        port.ok_or(io::ErrorKind::InvalidData)?,
        &password,
        account,
    );
    ACTIONS
        .set(host.actions.clone())
        .map_err(|_| io::ErrorKind::AlreadyExists)?;
    std::thread::spawn(move || listen(host));
    opencode_desktop::run_native();
    Ok(())
}
