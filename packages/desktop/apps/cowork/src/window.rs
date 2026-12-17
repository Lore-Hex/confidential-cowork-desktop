use crate::broker::Broker;
use opencode_kit::model::{Transcript, parse_messages};
use rune::tok::type_;
use rune::{App, AppSpec, Cx, El, ScrollSpec, TextEdit, Tx, Waker, col, el, row, text};
use rune_knobs::Knobs;
use serde_json::{Value, json};
use session_view::composer::{ComposerHost, dock};
use session_view::palette::{Pal, pal};
use session_view::{TimelineHost, ViewState};

#[derive(Default)]
struct State {
    manual: Option<rune::SecretInput>,
    broker: Option<Broker>,
    ready: bool,
    waiting: bool,
    busy: bool,
    picker: bool,
    session: String,
    directory: String,
    model: String,
    models: Vec<ModelChoice>,
    history: Vec<Value>,
    pending: Option<Value>,
    notice: &'static str,
    edit: TextEdit,
    talk: Option<Transcript>,
    view: ViewState,
    knobs: Knobs,
    clock: f64,
}

impl TimelineHost for State {
    fn knobs(&self) -> &Knobs {
        &self.knobs
    }
    fn clock(&self) -> f64 {
        self.clock
    }
    fn now_ms(&self) -> i64 {
        opencode_platform::wall_ms()
    }
    fn active_session_id(&self) -> Option<&str> {
        Some(&self.session)
    }
    fn with_transcript<R>(&self, session: &str, f: impl FnOnce(&Transcript) -> R) -> Option<R> {
        self.talk.as_ref().filter(|t| t.session == session).map(f)
    }
    fn is_session_live(&self, session: &str) -> bool {
        self.busy && self.session == session
    }
    session_view::delegate_view_state!(view);
}

impl ComposerHost for State {
    fn composer_edit(&self) -> &TextEdit {
        &self.edit
    }
    fn composer_edit_mut(&mut self) -> &mut TextEdit {
        &mut self.edit
    }
    fn composer_busy(&self) -> bool {
        self.busy
    }
    fn composer_send(&mut self, tx: &mut Tx) {
        if !self.ready || self.busy || self.pending.is_some() || self.edit.text.trim().is_empty() {
            return;
        }
        if !self.models.iter().any(|m| m.id == self.model) {
            self.picker = true;
            self.notice = "Select an available model to continue.";
            return;
        }
        self.busy = true;
        self.dispatch(json!({"action":"send", "model":self.model,"text":self.edit.text}));
        tx.follow_edge();
    }
    fn composer_stop(&mut self, _tx: &mut Tx) {
        self.dispatch(json!({"action":"stop"}));
    }
}

fn field(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_default().to_owned()
}

impl State {
    fn dispatch(&mut self, command: Value) {
        self.notice = "";
        if !self
            .broker
            .as_mut()
            .is_some_and(|b| b.send(&command).is_ok())
        {
            self.event(json!({"event":"closed"}));
        }
    }

    fn reconnect(&mut self) {
        self.waiting = true;
        self.notice = "Connecting to NYTE TrustedRouter…";
        match self.broker.as_mut().map(Broker::reconnect) {
            Some(Ok(true)) => {}
            Some(Ok(false)) => self.event(json!({"event":"signed-out"})),
            _ => self.event(json!({"event":"keychain-error"})),
        }
    }

    fn event(&mut self, mut v: Value) {
        match v["event"].as_str().unwrap_or_default() {
            "ready" => {
                self.models = v["models"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(ModelChoice::parse)
                    .collect();
                self.model = field(&v, "model");
                self.directory = field(&v, "directory");
                self.waiting = false;
                self.ready = true;
                self.notice = "";
            }
            "reconnect" => self.reconnect(),
            "history" => self.history = v["items"].as_array().cloned().unwrap_or_default(),
            "selected" => {
                self.model = field(&v, "model");
                self.session = field(&v, "session");
                self.directory = field(&v, "directory");
                self.talk = None;
                self.pending = None;
                self.picker = false;
            }
            "accepted" => {
                self.edit = TextEdit::new("");
                self.edit.focused = true;
            }
            "transcript" if v["session"] == self.session => {
                self.pending = v["pending"].is_object().then(|| v["pending"].take());
                self.talk = Some(Transcript::new(self.session.clone(), parse_messages(&v)));
            }
            "done" => self.busy = false,
            "error" => {
                self.busy = false;
                self.notice = "Request failed. Check the model and account before retrying.";
            }
            name @ ("signed-out" | "login-failed" | "closed" | "offline" | "keychain-error") => {
                let broker = self.broker.take();
                let view = std::mem::take(&mut self.view);
                *self = Self {
                    broker,
                    view,
                    ..Self::default()
                };
                self.notice = match name {
                    "login-failed" => "Sign-in did not complete. Try again.",
                    "keychain-error" => "Keychain unavailable. Access is required.",
                    "offline" => "Could not start the confidential runtime. Retry the connection.",
                    "closed" => "Runtime unavailable. Reopen Trusted Cowork.",
                    _ => "",
                }
            }
            _ => {}
        }
    }
}

fn setup(s: &mut State, wake: Waker) {
    s.view.setup(wake.clone(), false);
    s.broker = Broker::spawn(wake).ok();
    if s.broker.is_none() {
        s.notice = "Trusted Cowork runtime not found.";
        return;
    }
    s.reconnect();
}

fn poll(s: &mut State, now: f64, tx: &mut Tx) -> bool {
    s.clock = now;
    let mut changed = false;
    while let Some(event) = s.broker.as_ref().and_then(|b| b.incoming.try_recv().ok()) {
        s.event(event);
        changed = true;
    }
    changed | session_view::poll(s, now, tx)
}

fn action(p: &Pal, label: &str, f: impl Fn(&mut State) + 'static) -> El {
    row()
        .px(12.0)
        .py(9.0)
        .radius(6.0)
        .fill(p.layer1)
        .hover(p.hover)
        .child(
            text(label.to_owned())
                .font(type_::BODY)
                .color(p.text)
                .wrap(),
        )
        .on_press(f)
}

fn auth(s: &State, p: &Pal) -> El {
    let mut body = col()
        .w_full()
        .h_full()
        .center()
        .gap(16.0)
        .fill(p.bg_base)
        .child(text("NYTE").color(p.muted).font(type_::LABEL))
        .child(text("Trusted Cowork").color(p.text).font(type_::TITLE));
    if !s.notice.is_empty() {
        body = body.child(text(s.notice).color(p.muted).font(type_::BODY).wrap());
    }
    if s.waiting {
        return body.child(action(p, "Cancel", |s| {
            s.dispatch(json!({"action":"cancel"}))
        }));
    }
    if !s.notice.is_empty() {
        body = body.child(action(p, "Reconnect", State::reconnect));
    }
    if let Some(key) = &s.manual {
        return body
            .child(
                rune::secret_input(key, type_::BODY)
                    .key("api-key")
                    .label("NYTE TrustedRouter API key")
                    .w(320.0)
                    .h(42.0)
                    .padding(12.0)
                    .radius(6.0)
                    .fill(p.bg_deep)
                    .color(p.text)
                    .on_secret_edit(|s: &mut State| s.manual.as_mut().expect("API key form")),
            )
            .child(
                row()
                    .gap(8.0)
                    .child(action(p, "Cancel", |s| s.manual = None))
                    .child(action(p, "Connect", |s| {
                        let saved = s.manual.take().is_some_and(|key| {
                            key.expose_secret(|value| {
                                s.broker.as_ref().is_some_and(|broker| broker.save(value))
                            })
                        });
                        if saved {
                            s.reconnect();
                        } else {
                            s.notice = "Could not store the key in Keychain.";
                        }
                    })),
            );
    }
    body.child(action(p, "Sign in with TrustedRouter", |s| {
        s.waiting = true;
        s.dispatch(json!({"action":"login"}));
        s.notice = "Waiting for browser authorization…";
    }))
    .child(action(p, "Use API key", |s| {
        s.manual = Some(rune::SecretInput::default().single_line())
    }))
}

fn sidebar(s: &State, p: &Pal, titlebar_inset: f32) -> El {
    let mut list = col().key("chats").w_full().grow(1.0).min_h(0.0).gap(3.0);
    if !s.busy && s.pending.is_none() {
        for item in &s.history {
            let id = field(item, "id");
            let title = field(item, "title");
            let selected = id == s.session;
            let key = id.clone();
            list = list.child(
                action(
                    p,
                    if title.is_empty() { "Untitled" } else { &title },
                    move |s| {
                        s.dispatch(json!({"action":"open","id":id}));
                    },
                )
                .key(key)
                .fill(if selected { p.pressed } else { p.bg_deep }),
            );
        }
    }
    let mut bar = col()
        .h_full()
        .w(235.0)
        .padding(14.0)
        .gap(12.0)
        .fill(p.bg_deep)
        .child(
            row()
                .pl(titlebar_inset)
                .window_drag()
                .child(text("Trusted Cowork").font(type_::BODY).color(p.text)),
        );
    if !s.busy && s.pending.is_none() {
        bar = bar
            .child(action(p, "New chat", |s| {
                s.dispatch(json!({"action":"new"}))
            }))
            .child(action(p, "Open folder…", |s| {
                if let Some(path) = rfd::FileDialog::new().pick_folder()
                    && let Some(path) = path.to_str()
                {
                    s.dispatch(json!({"action":"folder","path":path}));
                }
            }));
    }
    bar.child(
        text(s.directory.clone())
            .font(type_::LABEL)
            .color(p.muted)
            .w_full()
            .truncate_middle()
            .help(&s.directory),
    )
    .child(list.scroll(ScrollSpec::default()))
    .child(action(p, "Sign out", |s| {
        s.dispatch(json!({"action":"logout"}));
        s.ready = false;
        s.waiting = true;
        s.notice = "Signing out…";
    }))
}

struct ModelChoice {
    id: String,
    providers: String,
    trusted: bool,
    tools: bool,
}

impl ModelChoice {
    fn parse(model: &Value) -> Option<Self> {
        let trusted = match model["privacyTier"].as_u64()? {
            4 => true,
            3 => false,
            _ => return None,
        };
        let providers = model["providers"]
            .as_array()?
            .iter()
            .map(|id| match id.as_str()? {
                "tinfoil" => Some("Tinfoil"),
                "privatemode" => Some("PrivateMode"),
                "maple" => Some("Maple"),
                "chutes" => Some("Chutes"),
                "phala" => Some("Phala"),
                "confidential-ai" => Some("Confidential AI"),
                "" => None,
                other => Some(other),
            })
            .collect::<Option<Vec<_>>>()?;
        if providers.is_empty() {
            return None;
        }
        Some(Self {
            id: model["id"].as_str()?.to_owned(),
            providers: providers.join(", "),
            trusted,
            tools: model["tools"].as_bool()?,
        })
    }

    fn badge(&self) -> &'static str {
        if self.trusted {
            "Trusted"
        } else {
            "Verified/Confidential"
        }
    }

    fn button(&self, p: &Pal, selected: bool, compact: bool) -> El {
        let tint = if self.trusted { p.success } else { p.info };
        let capability = if self.tools { "Tools" } else { "Chat only" };
        let detail = format!("{}  ·  {capability}", self.providers);
        let (button, details) = if compact {
            (col().items_start(), col().w_full())
        } else {
            (row().center_y(), col().grow(1.0).min_w(0.0))
        };
        button
            .w_full()
            .gap(8.0)
            .px(12.0)
            .py(8.0)
            .radius(6.0)
            .fill(if selected { p.pressed } else { p.layer1 })
            .hover(p.hover)
            .label(format!("{}, {}, {detail}", self.id, self.badge()))
            .child(
                details
                    .gap(3.0)
                    .child(
                        text(self.id.clone())
                            .w_full()
                            .font(type_::BODY)
                            .color(p.text)
                            .wrap(),
                    )
                    .child(
                        text(detail)
                            .w_full()
                            .font(type_::LABEL)
                            .color(p.muted)
                            .wrap(),
                    ),
            )
            .child(
                row()
                    .px(8.0)
                    .py(4.0)
                    .radius(5.0)
                    .fill(tint.alpha(if p.dark { 0.16 } else { 0.09 }))
                    .child(text(self.badge()).color(tint).font(type_::LABEL)),
            )
    }
}

fn models(s: &State, p: &Pal, compact: bool) -> El {
    let mut list = col().key("choices").gap(4.0).w_full().grow(1.0).min_h(0.0);
    for m in &s.models {
        let id = m.id.clone();
        list = list.child(
            m.button(p, m.id == s.model, compact)
                .key(id.clone())
                .on_press(move |s: &mut State| {
                    s.model.clone_from(&id);
                    s.picker = false;
                    s.notice = "";
                }),
        );
    }
    col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .gap(12.0)
        .child(
            col()
                .w_full()
                .gap(4.0)
                .child(text("NYTE TrustedRouter").font(type_::BODY).color(p.text))
                .child(
                    text("Verified/Confidential & Trusted models only")
                        .font(type_::LABEL)
                        .color(p.muted)
                        .wrap(),
                ),
        )
        .child(list.scroll(ScrollSpec::default()))
}

fn permission(s: &State, p: &Pal, pending: &Value) -> El {
    let reply = |allow| {
        let command =
            json!({"action":"reply","session":s.session,"id":pending["id"],"allow":allow});
        move |s: &mut State| {
            s.pending = None;
            s.dispatch(command.clone());
        }
    };
    let summary = serde_json::to_string_pretty(pending).unwrap_or_default();
    col()
        .w_full()
        .gap(8.0)
        .child(text("Tool approval").font(type_::BODY).color(p.text))
        .child(
            col()
                .key("permission")
                .max_h(220.0)
                .scroll(ScrollSpec::default())
                .child(text(summary).font(type_::BODY).color(p.text).wrap()),
        )
        .child(
            row()
                .gap(8.0)
                .child(action(p, "Deny", reply(false)))
                .child(action(p, "Allow once", reply(true))),
        )
}

fn view(s: &State, cx: &mut Cx<State>) -> El {
    session_view::scroller::set_device_scale(cx.env().scale);
    let p = &pal(cx.system_dark());
    if !s.ready {
        return auth(s, p);
    }
    let compact = cx.window_size().0 < 670.0;
    let mut main = col().h_full().min_w(0.0).grow(1.0).padding(18.0).gap(12.0);
    if !s.busy && s.pending.is_none() {
        main = main.child(if s.picker {
            action(p, "Close models", |s| s.picker = false)
        } else if let Some(model) = s.models.iter().find(|m| m.id == s.model) {
            model
                .button(p, false, compact)
                .on_press(|s: &mut State| s.picker = true)
        } else {
            action(p, "Select model", |s| s.picker = true)
        });
    }
    if !s.notice.is_empty() {
        main = main.child(text(s.notice).font(type_::BODY).color(p.muted).wrap());
    }
    if s.picker && s.pending.is_none() {
        main = main.child(models(s, p, compact));
    } else {
        let timeline = if s.talk.is_some() {
            session_view::timeline_area(s, p, &s.session, s.talk.as_ref(), Vec::new(), None)
        } else {
            el().grow(1.0)
        };
        main = main.child(timeline);
        main = main.child(match &s.pending {
            Some(request) => permission(s, p, request),
            None => dock(s, p),
        });
    }
    row()
        .w_full()
        .h_full()
        .fill(p.bg_base)
        .child(sidebar(s, p, cx.titlebar_inset()))
        .child(main)
        .children(session_view::overlays(s, p, cx))
}

pub fn launch() {
    let spec = AppSpec {
        fonts: rune_theme_opencode::FONTS,
        families: ("Inter", "OpenMono"),
        setup: Some(setup),
        poll: Some(poll),
        ..AppSpec::new("Trusted Cowork", (1152.0, 780.0), State::default, view)
    };
    App::new(spec)
        .args([])
        .chrome(rune::Chrome {
            traffic_lights: Some((14.0, 15.0)),
            ..rune::Chrome::DEFAULT
        })
        .gpu_backend(rune::GpuBackend::Metal)
        .run();
}
