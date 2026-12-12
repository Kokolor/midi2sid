//! Serveur web MIDI2SID (et conversion en ligne de commande).
use midi2sid::{arrange, midi, player, render, server};
use std::net::SocketAddr;

fn cli(args: &[String]) -> Result<(), String> {
    // midi2sid convert entree.mid sortie.sid [sortie.wav]
    let input = args.get(2).ok_or("fichier MIDI manquant")?;
    let output = args.get(3).ok_or("fichier .sid de sortie manquant")?;
    let bytes = std::fs::read(input).map_err(|e| e.to_string())?;
    let song = midi::parse_midi(&bytes)?;
    let voices = arrange::auto_map(&song);
    let req = arrange::ArrangeRequest { midi: song, voices, instruments: None, chip: None };
    let p = arrange::arrange(&req);
    std::fs::write(output, player::build_psid(&p)?).map_err(|e| e.to_string())?;
    println!("SID écrit : {output}");
    if let Some(w) = args.get(4) {
        let t = std::time::Instant::now();
        let r = render::render_project(&p, [false; 3])?;
        std::fs::write(w, r.to_wav()).map_err(|e| e.to_string())?;
        println!("WAV écrit : {w} ({:.2}s de rendu)", t.elapsed().as_secs_f32());
    }
    Ok(())
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("convert") {
        if let Err(e) = cli(&args) {
            eprintln!("Erreur : {e}");
            std::process::exit(1);
        }
        return;
    }
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8064);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!("MIDI2SID prêt sur http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.expect("port indisponible");
    axum::serve(listener, server::router(None)).await.unwrap();
}
