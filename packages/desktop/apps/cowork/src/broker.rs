//! The Rune window exchanges actions and display events, never API credentials.
//! The native process owns Keychain. A private stdio lease owns the SDK host and its CLI.
use security_framework::passwords::{
    delete_generic_password, get_generic_password, set_generic_password,
};
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, SyncSender};
use zeroize::Zeroizing;

#[cfg(not(debug_assertions))]
const APP: &str = "com.trustedrouter.cowork.opencodedesktop";
#[cfg(debug_assertions)]
const APP: &str = "com.trustedrouter.cowork.opencodedesktop.rune-dev";
const ACCOUNT: &str = "TrustedRouter";
const PRIVACY: &str = "InferencePrivacy";
const NOT_FOUND: i32 = -25300;

// A project file, tool environment or server config must not be able to opt in.
pub fn privacy() -> opencode_desktop::InferencePrivacy {
    use opencode_desktop::InferencePrivacy;
    let Ok(value) = get_generic_password(APP, PRIVACY) else {
        return InferencePrivacy::Confidential;
    };
    InferencePrivacy::ALL
        .into_iter()
        .find(|mode| mode.id().as_bytes() == value)
        .unwrap_or(InferencePrivacy::Confidential)
}

pub fn save_privacy(mode: opencode_desktop::InferencePrivacy) -> bool {
    set_generic_password(APP, PRIVACY, mode.id().as_bytes()).is_ok()
}

pub struct Broker {
    child: Child,
    input: Option<ChildStdin>,
    pub incoming: Receiver<Value>,
    pub actions: SyncSender<Value>,
}

impl Drop for Broker {
    fn drop(&mut self) {
        drop(self.input.take());
        let _ = self.child.wait();
    }
}

fn write(input: &mut ChildStdin, command: &Value) -> io::Result<()> {
    let bytes = Zeroizing::new(serde_json::to_vec(command)?);
    input.write_all(&bytes)?;
    input.write_all(b"\n")
}

impl Broker {
    pub fn spawn() -> io::Result<Self> {
        let exe = std::env::current_exe()?;
        let bin = exe.parent().ok_or(io::ErrorKind::NotFound)?;
        let home = std::env::home_dir().ok_or(io::ErrorKind::NotFound)?;
        let profile = home.join("Library/Application Support").join(APP);
        let host = bin.join("cowork-host");
        if !cfg!(debug_assertions) {
            let bundle = bin
                .parent()
                .and_then(|p| p.parent())
                .ok_or(io::ErrorKind::NotFound)?;
            if !bin.ends_with("Contents/MacOS")
                || !Command::new("/usr/bin/codesign")
                    .args(["--verify", "--deep", "--strict"])
                    .arg(bundle)
                    .status()?
                    .success()
            {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
        }
        // No working-directory binaries, inherited providers, daemon selectors, or env files.
        let mut child = Command::new(host)
            .env_clear()
            .current_dir("/")
            .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
            .env("HOME", &home)
            .env("COWORK_PROFILE", profile)
            .env("LANG", "en_US.UTF-8")
            .env("DO_NOT_TRACK", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let input = child.stdin.take();
        let stdout = child.stdout.take().ok_or(io::ErrorKind::BrokenPipe)?;
        let (tx, incoming) = mpsc::sync_channel(8);
        let actions = tx.clone();
        std::thread::spawn(move || {
            let send = |event| tx.send(event).is_ok();
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = Zeroizing::new(String::new());
                if !matches!(reader.read_line(&mut line), Ok(n) if n > 0 && n <= 40 * 1024 * 1024) {
                    break;
                }
                let Ok(mut msg) = serde_json::from_str::<Value>(&line) else {
                    break;
                };
                match msg["event"].as_str() {
                    Some("store") => {
                        let Value::String(key) = msg["key"].take() else {
                            break;
                        };
                        let key = Zeroizing::new(key);
                        let ok = !key.is_empty()
                            && key.len() <= 4096
                            && !key.chars().any(char::is_control)
                            && set_generic_password(APP, ACCOUNT, key.as_bytes()).is_ok();
                        msg = json!({"event": if ok {"reconnect"} else {"keychain-error"}});
                    }
                    Some("erase") => {
                        let erased = match delete_generic_password(APP, ACCOUNT) {
                            Ok(()) => true,
                            Err(e) => e.code() == NOT_FOUND,
                        };
                        msg = json!({"event": if erased {"signed-out"} else {"keychain-error"}});
                    }
                    Some("authorize") => {
                        let Some(url) = msg["url"].as_str() else {
                            break;
                        };
                        if url.starts_with("https://trustedrouter.com/")
                            && Command::new("/usr/bin/open")
                                .arg(url)
                                .status()
                                .is_ok_and(|s| s.success())
                        {
                            continue;
                        }
                        msg = json!({"event":"login-failed"});
                    }
                    Some(
                        "engine" | "connected" | "error" | "offline" | "login-failed"
                        | "signed-out",
                    ) => {}
                    _ => break,
                }
                if !send(msg) {
                    return;
                }
            }
            send(json!({"event":"closed"}));
        });
        Ok(Self {
            child,
            input,
            incoming,
            actions,
        })
    }

    pub fn send(&mut self, msg: &Value) -> io::Result<()> {
        write(self.input.as_mut().ok_or(io::ErrorKind::BrokenPipe)?, msg)
    }

    pub fn reconnect(&mut self) -> io::Result<bool> {
        let bytes = match get_generic_password(APP, ACCOUNT) {
            Ok(bytes) => Zeroizing::new(bytes),
            Err(e) if e.code() == NOT_FOUND => return Ok(false),
            Err(_) => return Err(io::ErrorKind::PermissionDenied.into()),
        };
        let key = std::str::from_utf8(&bytes).map_err(|_| io::ErrorKind::InvalidData)?;
        let mut data = Zeroizing::new(Vec::from(br#"{"action":"connect","key":"#.as_slice()));
        serde_json::to_writer(&mut *data, key)?;
        data.push(b'}');
        // Serialize directly into a short-lived buffer, not window state.
        let input = self.input.as_mut().ok_or(io::ErrorKind::BrokenPipe)?;
        input.write_all(&data)?;
        input.write_all(b"\n")?;
        Ok(true)
    }
}
