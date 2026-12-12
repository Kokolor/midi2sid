//! Serveur HTTP commun au site web et à l'application desktop.
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Query},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use crate::model::{self, Instrument, Note, Project, VoiceTrack};
use crate::{arrange, midi, player, render};
use serde::Deserialize;
use tower_http::services::ServeDir;

fn err(msg: impl Into<String>) -> Response {
    (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": msg.into() }))).into_response()
}

fn binary(bytes: Vec<u8>, mime: &'static str, filename: Option<String>) -> Response {
    let mut r = (StatusCode::OK, [(header::CONTENT_TYPE, mime)], bytes).into_response();
    if let Some(f) = filename {
        let safe: String = f.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' }).collect();
        r.headers_mut().insert(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{safe}\"").parse().unwrap(),
        );
    }
    r
}

async fn presets() -> Json<Vec<Instrument>> {
    Json(model::default_instruments())
}

async fn parse_midi(body: Bytes) -> Response {
    match midi::parse_midi(&body) {
        Ok(song) => {
            let suggestion = arrange::auto_map(&song);
            Json(serde_json::json!({ "song": song, "suggestion": suggestion })).into_response()
        }
        Err(e) => err(e),
    }
}

async fn do_arrange(Json(req): Json<arrange::ArrangeRequest>) -> Response {
    Json(arrange::arrange(&req)).into_response()
}

#[derive(Deserialize)]
struct RenderReq {
    project: Project,
    #[serde(default)]
    mute: [bool; 3],
}

async fn do_render(Json(req): Json<RenderReq>) -> Response {
    let r = tokio::task::spawn_blocking(move || render::render_project(&req.project, req.mute)).await.unwrap();
    match r {
        Ok(r) => {
            let mut resp = binary(r.to_bytes(), "application/octet-stream", None);
            resp.headers_mut().insert("x-sid-bytes", r.data_size.into());
            resp
        }
        Err(e) => err(e),
    }
}

#[derive(Deserialize)]
struct PreviewReq {
    instrument: Instrument,
    pitch: u8,
    #[serde(default)]
    chord: Vec<i8>,
    #[serde(default = "default_frames")]
    frames: u32,
    #[serde(default)]
    chip: Option<String>,
}
fn default_frames() -> u32 {
    20
}

async fn do_preview(Json(req): Json<PreviewReq>) -> Response {
    let frames = req.frames.clamp(1, 500);
    let p = Project {
        title: String::new(),
        author: String::new(),
        released: String::new(),
        chip: req.chip.unwrap_or_else(|| "6581".into()),
        frames_per_beat: 25.0,
        beats_per_bar: 4,
        length: frames + 45,
        instruments: vec![req.instrument],
        voices: vec![
            VoiceTrack { notes: vec![Note { start: 1, len: frames, pitch: req.pitch, instr: 0, chord: req.chord }] },
            VoiceTrack::default(),
            VoiceTrack::default(),
        ],
    };
    match render::render_project(&p, [false; 3]) {
        Ok(r) => binary(r.to_bytes(), "application/octet-stream", None),
        Err(e) => err(e),
    }
}

fn file_base(p: &Project) -> String {
    let t = p.title.trim();
    if t.is_empty() {
        "morceau".into()
    } else {
        t.to_string()
    }
}

async fn export_sid(Json(p): Json<Project>) -> Response {
    match player::build_psid(&p) {
        Ok(b) => binary(b, "application/octet-stream", Some(format!("{}.sid", file_base(&p)))),
        Err(e) => err(e),
    }
}

async fn export_wav(Json(p): Json<Project>) -> Response {
    let name = format!("{}.wav", file_base(&p));
    let r = tokio::task::spawn_blocking(move || render::render_project(&p, [false; 3])).await.unwrap();
    match r {
        Ok(r) => binary(r.to_wav(), "audio/wav", Some(name)),
        Err(e) => err(e),
    }
}

async fn sid_info(body: Bytes) -> Response {
    match render::sid_info(&body) {
        Ok(i) => Json(i).into_response(),
        Err(e) => err(e),
    }
}

#[derive(Deserialize)]
struct SidRenderQ {
    #[serde(default = "one")]
    song: u16,
    #[serde(default = "secs")]
    seconds: u32,
    chip: Option<String>,
}
fn one() -> u16 {
    1
}
fn secs() -> u32 {
    180
}

async fn sid_render(Query(q): Query<SidRenderQ>, body: Bytes) -> Response {
    let chip = q.chip.as_deref().map(|c| c == "8580");
    let r = tokio::task::spawn_blocking(move || render::render_sid_file(&body, q.song, q.seconds, chip)).await.unwrap();
    match r {
        Ok(r) => binary(r.to_bytes(), "application/octet-stream", None),
        Err(e) => err(e),
    }
}


// ------------------------------------------------------------ fichiers web
#[derive(rust_embed::RustEmbed)]
#[folder = "web/"]
struct Assets;

async fn embedded(uri: axum::http::Uri) -> Response {
    let mut path = uri.path().trim_start_matches('/').to_string();
    if path.is_empty() || path.ends_with('/') {
        path.push_str("index.html");
    }
    match Assets::get(&path) {
        Some(f) => {
            let mime = f.metadata.mimetype().to_string();
            ([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "no-cache".to_string())], f.data.into_owned()).into_response()
        }
        None => (StatusCode::NOT_FOUND, "introuvable").into_response(),
    }
}

/// Dossier web sur disque (développement) s'il existe, sinon fichiers embarqués dans l'exécutable.
fn web_dir() -> Option<String> {
    if let Ok(d) = std::env::var("MIDI2SID_WEB") {
        return Some(d);
    }
    let d = concat!(env!("CARGO_MANIFEST_DIR"), "/web");
    std::path::Path::new(d).join("index.html").exists().then(|| d.to_string())
}

/// Routes de l'application. `native` : jeton des fonctions natives (desktop), absent sur le site.
pub fn router(native: Option<String>) -> Router {
    let mut app = Router::new()
        .route("/api/presets", get(presets))
        .route("/api/midi", post(parse_midi))
        .route("/api/arrange", post(do_arrange))
        .route("/api/render", post(do_render))
        .route("/api/preview", post(do_preview))
        .route("/api/export/sid", post(export_sid))
        .route("/api/export/wav", post(export_wav))
        .route("/api/sid/info", post(sid_info))
        .route("/api/sid/render", post(sid_render));
    app = crate::native::routes(app, native);
    let app = match web_dir() {
        Some(d) => app.fallback_service(ServeDir::new(d)),
        None => app.fallback(embedded),
    };
    app.layer(DefaultBodyLimit::max(64 * 1024 * 1024))
}

#[cfg(test)]
mod tests {
    use super::*;


    fn demo_project() -> Project {
        let mut notes = Vec::new();
        for i in 0..16 {
            notes.push(Note { start: i * 12, len: 10, pitch: 60 + (i % 8) as u8, instr: 0, chord: vec![] });
        }
        let bass: Vec<Note> =
            (0..8).map(|i| Note { start: i * 24, len: 20, pitch: 36, instr: 2, chord: vec![] }).collect();
        let drums: Vec<Note> = (0..16)
            .map(|i| Note { start: i * 12, len: 6, pitch: 40, instr: if i % 2 == 0 { 4 } else { 5 }, chord: vec![] })
            .collect();
        let mut p = Project {
            title: "Test".into(),
            author: "moi".into(),
            released: "2026".into(),
            chip: "6581".into(),
            frames_per_beat: 24.0,
            beats_per_bar: 4,
            length: 200,
            instruments: model::default_instruments(),
            voices: vec![VoiceTrack { notes }, VoiceTrack { notes: bass }, VoiceTrack { notes: drums }],
        };
        p.voices[0].notes[3].chord = vec![0, 4, 7];
        p
    }

    #[test]
    fn render_produces_sound() {
        let p = demo_project();
        let r = render::render_project(&p, [false; 3]).unwrap();
        assert_eq!(r.frames, 200);
        let peak = r.samples.iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.05, "peak {peak}");
        // la voix 1 doit avoir une fréquence non nulle et le gate actif à la trame 2
        let f = &r.dump[2 * render::FRAME_DUMP..];
        assert!(f[0] as u16 | (f[1] as u16) << 8 > 0);
        assert_eq!(f[4] & 1, 1);
        assert_eq!(f[4] & 0xF0, model::W_PULSE);
    }

    #[test]
    fn psid_roundtrip() {
        let p = demo_project();
        let sid = player::build_psid(&p).unwrap();
        let info = render::sid_info(&sid).unwrap();
        assert_eq!(info.name, "Test");
        assert_eq!(info.load, 0x1000);
        let r = render::render_sid_file(&sid, 1, 4, None).unwrap();
        let peak = r.samples.iter().fold(0f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.05);
    }
}

