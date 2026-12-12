//! Fonctions natives de l'application desktop : dialogues Ouvrir / Enregistrer et accès aux fichiers.
//! Sur le site web, seule la route `/api/native` existe et répond `native: false`.
//! Les routes natives exigent l'en-tête `x-m2s-token` (jeton aléatoire injecté dans la fenêtre) :
//! une page web tierce ne peut donc pas les appeler sur le port local.
#[cfg(not(feature = "desktop"))]
use axum::{routing::get, Json, Router};

#[cfg(not(feature = "desktop"))]
pub fn routes(app: Router, _token: Option<String>) -> Router {
    app.route("/api/native", get(|| async { Json(serde_json::json!({ "native": false })) }))
}

#[cfg(feature = "desktop")]
pub use desktop::routes;

#[cfg(feature = "desktop")]
mod desktop {
    use axum::{
        body::Bytes,
        extract::{Query, State},
        http::{header, HeaderMap, StatusCode},
        response::{IntoResponse, Response},
        routing::{get, post},
        Json, Router,
    };
    use serde::Deserialize;

    #[derive(Clone)]
    struct Tok(Option<String>);

    fn check(t: &Tok, h: &HeaderMap) -> Result<(), Response> {
        match (&t.0, h.get("x-m2s-token").and_then(|v| v.to_str().ok())) {
            (Some(a), Some(b)) if a == b => Ok(()),
            _ => Err((StatusCode::FORBIDDEN, "jeton invalide").into_response()),
        }
    }

    fn json_err(e: impl ToString) -> Response {
        (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e.to_string() }))).into_response()
    }

    fn dialog(exts: &str) -> rfd::AsyncFileDialog {
        let list: Vec<&str> = exts.split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
        let d = rfd::AsyncFileDialog::new();
        if list.is_empty() { d } else { d.add_filter(list.join(", "), &list) }
    }

    #[derive(Deserialize)]
    struct SaveQ {
        #[serde(default)]
        name: String,
        #[serde(default)]
        path: String,
        #[serde(default)]
        ext: String,
    }

    /// Écrit le corps de la requête dans `path`, ou dans un fichier choisi via le dialogue.
    async fn save(State(t): State<Tok>, h: HeaderMap, Query(q): Query<SaveQ>, body: Bytes) -> Response {
        if let Err(r) = check(&t, &h) { return r; }
        let path = if q.path.is_empty() {
            match dialog(&q.ext).set_file_name(&q.name).save_file().await {
                Some(f) => f.path().to_path_buf(),
                None => return Json(serde_json::json!({ "cancelled": true })).into_response(),
            }
        } else {
            std::path::PathBuf::from(&q.path)
        };
        match std::fs::write(&path, &body) {
            Ok(_) => Json(serde_json::json!({ "path": path.to_string_lossy(), "name": path.file_name().map(|n| n.to_string_lossy().to_string()) })).into_response(),
            Err(e) => json_err(format!("Écriture impossible : {e}")),
        }
    }

    #[derive(Deserialize)]
    struct OpenQ {
        #[serde(default)]
        ext: String,
        #[serde(default)]
        path: String,
    }

    /// Lit `path`, ou un fichier choisi via le dialogue. Réponse : octets + en-tête x-path.
    async fn open(State(t): State<Tok>, h: HeaderMap, Query(q): Query<OpenQ>) -> Response {
        if let Err(r) = check(&t, &h) { return r; }
        let path = if q.path.is_empty() {
            match dialog(&q.ext).pick_file().await {
                Some(f) => f.path().to_path_buf(),
                None => return StatusCode::NO_CONTENT.into_response(),
            }
        } else {
            std::path::PathBuf::from(&q.path)
        };
        match std::fs::read(&path) {
            Ok(b) => {
                let p = path.to_string_lossy().to_string();
                let mut r = (StatusCode::OK, [(header::CONTENT_TYPE, "application/octet-stream")], b).into_response();
                if let Ok(v) = urlencode(&p).parse() { r.headers_mut().insert("x-path", v); }
                r
            }
            Err(e) => json_err(format!("Lecture impossible : {e}")),
        }
    }

    fn urlencode(s: &str) -> String {
        s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
    }

    pub fn routes(app: Router, token: Option<String>) -> Router {
        let native = token.is_some();
        let sub = Router::new()
            .route("/api/native/save", post(save))
            .route("/api/native/open", post(open))
            .with_state(Tok(token));
        app.route("/api/native", get(move || async move { Json(serde_json::json!({ "native": native })) }))
            .merge(sub)
    }
}
