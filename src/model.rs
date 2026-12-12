//! Modèle de données partagé entre le serveur et l'interface (sérialisé en JSON).

use serde::{Deserialize, Serialize};

/// Fréquence de rafraîchissement PAL (VBL) : 985248 Hz / 19656 cycles.
pub const PAL_CLOCK: f64 = 985_248.0;
pub const FRAME_CYCLES: u32 = 19_656;
pub const FRAME_RATE: f64 = PAL_CLOCK / FRAME_CYCLES as f64;

/// Bits de forme d'onde du registre de contrôle SID.
pub const W_TRI: u8 = 0x10;
pub const W_SAW: u8 = 0x20;
pub const W_PULSE: u8 = 0x40;
pub const W_NOISE: u8 = 0x80;
pub const W_SYNC: u8 = 0x02;
pub const W_RING: u8 = 0x04;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct WaveStep {
    /// Bits de forme d'onde (sans le bit gate).
    pub wave: u8,
    /// Décalage de note (relatif) ou note absolue (0..95) si `absolute`.
    pub note: i8,
    #[serde(default)]
    pub absolute: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Instrument {
    pub name: String,
    #[serde(default)]
    pub category: String,
    pub attack: u8,
    pub decay: u8,
    pub sustain: u8,
    pub release: u8,
    pub wave: Vec<WaveStep>,
    /// Index de l'étape vers laquelle boucler à la fin de la table.
    pub wave_loop: u8,
    pub pw_start: u16,
    pub pw_min: u16,
    pub pw_max: u16,
    pub pw_speed: u8,
    pub vib_delay: u8,
    pub vib_speed: u8,
    /// 0 = pas de vibrato, 1..7 profondeur croissante.
    pub vib_depth: u8,
    pub filter: bool,
    /// Bits : 1 = passe-bas, 2 = passe-bande, 4 = passe-haut.
    pub filter_type: u8,
    pub cutoff: u8,
    pub resonance: u8,
    pub filter_sweep: i8,
    pub hard_restart: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Note {
    /// Début en trames (1/50e de seconde).
    pub start: u32,
    pub len: u32,
    /// Hauteur MIDI (60 = Do central).
    pub pitch: u8,
    pub instr: u8,
    /// Accord joué en arpège (décalages en demi-tons). Vide = note simple.
    #[serde(default)]
    pub chord: Vec<i8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct VoiceTrack {
    pub notes: Vec<Note>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Project {
    pub title: String,
    pub author: String,
    pub released: String,
    /// "6581" ou "8580".
    pub chip: String,
    pub frames_per_beat: f64,
    pub beats_per_bar: u32,
    /// Longueur du morceau en trames.
    pub length: u32,
    pub instruments: Vec<Instrument>,
    pub voices: Vec<VoiceTrack>,
}

impl Project {
    pub fn is_8580(&self) -> bool {
        self.chip == "8580"
    }
}

fn ws(wave: u8, note: i8) -> WaveStep {
    WaveStep { wave, note, absolute: false }
}
fn wa(wave: u8, note: i8) -> WaveStep {
    WaveStep { wave, note, absolute: true }
}

#[allow(clippy::too_many_arguments)]
fn inst(name: &str, cat: &str, adsr: [u8; 4], wave: Vec<WaveStep>, wave_loop: u8) -> Instrument {
    Instrument {
        name: name.into(),
        category: cat.into(),
        attack: adsr[0],
        decay: adsr[1],
        sustain: adsr[2],
        release: adsr[3],
        wave,
        wave_loop,
        pw_start: 0x800,
        pw_min: 0x200,
        pw_max: 0xE00,
        pw_speed: 0,
        vib_delay: 0,
        vib_speed: 6,
        vib_depth: 0,
        filter: false,
        filter_type: 1,
        cutoff: 0x60,
        resonance: 8,
        filter_sweep: 0,
        hard_restart: true,
    }
}

/// Instruments emblématiques prédéfinis. L'ordre compte : les index de
/// batterie (`DRUM_*`) y font référence.
pub fn default_instruments() -> Vec<Instrument> {
    let mut v = Vec::new();

    // 0 — Lead pulse façon années 80 : PWM + vibrato retardé.
    let mut i = inst("Lead Pulse PWM", "Lead", [0, 9, 10, 9], vec![ws(W_PULSE, 0)], 0);
    i.pw_start = 0x400;
    i.pw_min = 0x200;
    i.pw_max = 0xE00;
    i.pw_speed = 0x28;
    i.vib_delay = 14;
    i.vib_speed = 6;
    i.vib_depth = 3;
    v.push(i);

    // 1 — Basse pulse percutante.
    let mut i = inst("Basse Pulse", "Basse", [0, 8, 9, 4], vec![ws(W_PULSE, 12), ws(W_PULSE, 0)], 1);
    i.pw_start = 0x300;
    i.pw_min = 0x200;
    i.pw_max = 0x900;
    i.pw_speed = 0x40;
    v.push(i);

    // 2 — Basse filtrée résonante (balayage du filtre).
    let mut i = inst("Basse Filtrée", "Basse", [0, 9, 8, 5], vec![ws(W_SAW, 0)], 0);
    i.filter = true;
    i.filter_type = 1;
    i.cutoff = 0x90;
    i.resonance = 12;
    i.filter_sweep = -3;
    v.push(i);

    // 3 — Arpège d'accords (le son "chip" par excellence).
    let mut i = inst("Arpège Accords", "Arpège", [0, 0, 15, 4], vec![ws(W_PULSE, 0)], 0);
    i.pw_start = 0x600;
    i.pw_speed = 0x18;
    i.pw_min = 0x300;
    i.pw_max = 0xB00;
    v.push(i);

    // 4 — Grosse caisse : bruit puis triangle à hauteur descendante.
    let i = inst(
        "Grosse caisse",
        "Batterie",
        [0, 9, 0, 0],
        vec![
            wa(W_NOISE, 84),
            wa(W_PULSE, 40),
            wa(W_TRI, 34),
            wa(W_TRI, 30),
            wa(W_TRI, 27),
            wa(W_TRI, 24),
            wa(W_TRI, 22),
            wa(W_TRI, 20),
        ],
        7,
    );
    v.push(i);

    // 5 — Caisse claire.
    let i = inst(
        "Caisse claire",
        "Batterie",
        [0, 9, 0, 0],
        vec![wa(W_NOISE, 82), wa(W_PULSE, 48), wa(W_PULSE, 44), wa(W_NOISE, 78), wa(W_NOISE, 76)],
        4,
    );
    v.push(i);

    // 6 — Charleston fermé.
    let i = inst("Charleston", "Batterie", [0, 5, 0, 0], vec![wa(W_NOISE, 94)], 0);
    v.push(i);

    // 7 — Charleston ouvert / cymbale.
    let i = inst("Cymbale", "Batterie", [0, 10, 0, 10], vec![wa(W_NOISE, 92)], 0);
    v.push(i);

    // 8 — Tom (suit la hauteur de la note).
    let i = inst(
        "Tom",
        "Batterie",
        [0, 9, 0, 0],
        vec![ws(W_NOISE, 24), ws(W_TRI, 0), ws(W_TRI, -1), ws(W_TRI, -2), ws(W_TRI, -3), ws(W_TRI, -4)],
        5,
    );
    v.push(i);

    // 9 — Cuivres en dent de scie.
    let mut i = inst("Cuivres Saw", "Lead", [2, 8, 10, 8], vec![ws(W_SAW, 0)], 0);
    i.vib_delay = 18;
    i.vib_depth = 2;
    v.push(i);

    // 10 — Flûte triangle.
    let mut i = inst("Flûte Triangle", "Lead", [3, 6, 12, 8], vec![ws(W_TRI, 0)], 0);
    i.vib_delay = 20;
    i.vib_depth = 2;
    i.vib_speed = 8;
    v.push(i);

    // 11 — Lead synchronisé (sync dur sur la voix précédente).
    let mut i = inst("Sync Lead", "Lead", [0, 9, 10, 8], vec![ws(W_SAW | W_SYNC, 0)], 0);
    i.vib_delay = 12;
    i.vib_depth = 2;
    v.push(i);

    // 12 — Cloche en modulation en anneau.
    let i = inst("Cloche Ring", "FX", [0, 10, 0, 10], vec![ws(W_TRI | W_RING, 0)], 0);
    v.push(i);

    // 13 — Nappe PWM lente.
    let mut i = inst("Nappe PWM", "Nappe", [8, 8, 12, 10], vec![ws(W_PULSE, 0)], 0);
    i.pw_start = 0x200;
    i.pw_min = 0x200;
    i.pw_max = 0xE00;
    i.pw_speed = 0x0C;
    i.vib_delay = 25;
    i.vib_depth = 1;
    i.vib_speed = 10;
    v.push(i);

    // 14 — Lead octave (arpège d'octave à 50 Hz).
    let mut i = inst("Lead Octave", "Arpège", [0, 9, 11, 8], vec![ws(W_PULSE, 0), ws(W_PULSE, 12)], 0);
    i.pw_start = 0x800;
    i.pw_speed = 0x10;
    v.push(i);

    // 15 — Carré pur (onde carrée 50 %).
    let i = inst("Carré Chiptune", "Lead", [0, 6, 12, 6], vec![ws(W_PULSE, 0)], 0);
    v.push(i);

    // 16 — Basse dent de scie "pluck".
    let i = inst("Basse Saw Pluck", "Basse", [0, 7, 6, 4], vec![ws(W_PULSE, 0), ws(W_SAW, 0)], 1);
    v.push(i);

    // 17 — Lead filtré passe-bande.
    let mut i = inst("Lead Filtre Wah", "Lead", [0, 8, 11, 8], vec![ws(W_SAW, 0)], 0);
    i.filter = true;
    i.filter_type = 2;
    i.cutoff = 0x30;
    i.resonance = 14;
    i.filter_sweep = 2;
    i.vib_delay = 16;
    i.vib_depth = 2;
    v.push(i);

    v
}

pub const DRUM_KICK: u8 = 4;
pub const DRUM_SNARE: u8 = 5;
pub const DRUM_HAT: u8 = 6;
pub const DRUM_CYMBAL: u8 = 7;
pub const DRUM_TOM: u8 = 8;

/// Associe une note de batterie General MIDI à un instrument SID.
pub fn gm_drum_instrument(note: u8) -> u8 {
    match note {
        35 | 36 => DRUM_KICK,
        37 | 38 | 39 | 40 => DRUM_SNARE,
        42 | 44 | 54 | 69 | 70 | 82 => DRUM_HAT,
        41 | 43 | 45 | 47 | 48 | 50 | 60..=68 => DRUM_TOM,
        46 | 49 | 51 | 52 | 53 | 55 | 57 | 59 => DRUM_CYMBAL,
        _ => DRUM_HAT,
    }
}
