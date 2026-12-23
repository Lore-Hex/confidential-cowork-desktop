//! An embedding application may provide its own authenticated local OpenCode instance.
//! Do not publish its endpoint or credential via the environment or CLI arguments.
use opencode_kit::client::Server;
use std::sync::OnceLock;

pub(crate) struct Managed {
    pub server: Server,
    pub account: fn(bool),
}

pub(crate) static ENGINE: OnceLock<Managed> = OnceLock::new();

pub fn bind_local_engine(port: u16, password: &str, account: fn(bool)) {
    assert!(port != 0 && !password.is_empty());
    let server = Server::anonymous(&format!("http://127.0.0.1:{port}")).with_password(password);
    assert!(ENGINE.set(Managed { server, account }).is_ok());
}
