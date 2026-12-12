//! Application desktop MIDI2SID : le même serveur et la même interface web, dans une fenêtre native.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::hash::{BuildHasher, Hasher};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use wry::{WebContext, WebViewBuilder};

enum UserEvent {
    Title(String),
}

/// Jeton aléatoire protégeant les routes natives.
fn token() -> String {
    let mut s = String::new();
    for i in 0..4u64 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(i ^ std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos() as u64);
        s.push_str(&format!("{:016x}", h.finish()));
    }
    s
}

/// Dossier des données de la fenêtre (stockage local, projets récents…).
fn data_dir() -> std::path::PathBuf {
    let base = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(std::env::temp_dir);
    let d = base.join("MIDI2SID");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn main() -> wry::Result<()> {
    let tok = token();
    // serveur local sur un port libre, dans son propre thread
    let (tx, rx) = std::sync::mpsc::channel();
    let t2 = tok.clone();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().expect("runtime");
        rt.block_on(async move {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("port");
            tx.send(listener.local_addr().unwrap().port()).unwrap();
            axum::serve(listener, midi2sid::server::router(Some(t2))).await.unwrap();
        });
    });
    let port = rx.recv().expect("serveur");

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let window = WindowBuilder::new()
        .with_title("MIDI2SID")
        .with_inner_size(LogicalSize::new(1440.0, 900.0))
        .with_min_inner_size(LogicalSize::new(1000.0, 640.0))
        .build(&event_loop)
        .expect("fenêtre");

    let mut ctx = WebContext::new(Some(data_dir()));
    let _webview = WebViewBuilder::with_web_context(&mut ctx)
        .with_url(format!("http://127.0.0.1:{port}/"))
        .with_initialization_script(&format!("window.__M2S_TOKEN = '{tok}'; window.__M2S_DESKTOP = true;"))
        .with_document_title_changed_handler(move |t| { let _ = proxy.send_event(UserEvent::Title(t)); })
        .build(&window)?;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(UserEvent::Title(t)) => window.set_title(&t),
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *control_flow = ControlFlow::Exit,
            _ => {}
        }
    });
}
