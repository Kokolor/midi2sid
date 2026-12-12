//! Lecture des fichiers MIDI standard et conversion du temps en trames PAL.

use crate::model::FRAME_RATE;
use midly::{MetaMessage, MidiMessage, Smf, Timing, TrackEventKind};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MidiNote {
    pub start: u32,
    pub len: u32,
    pub pitch: u8,
    pub vel: u8,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MidiChannel {
    /// Identifiant unique de la source (piste + canal), utilisé par le mapping.
    pub id: u8,
    /// Canal MIDI 0..15.
    pub channel: u8,
    /// Index de la piste d'origine dans le fichier.
    pub track: u16,
    pub name: String,
    pub program: u8,
    pub is_drum: bool,
    pub notes: Vec<MidiNote>,
    pub min_pitch: u8,
    pub max_pitch: u8,
    pub avg_pitch: f32,
    pub polyphony: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MidiSong {
    pub name: String,
    pub bpm: f64,
    pub frames_per_beat: f64,
    pub beats_per_bar: u32,
    pub length: u32,
    pub channels: Vec<MidiChannel>,
}

struct TempoSeg {
    tick: u64,
    sec: f64,
    sec_per_tick: f64,
}

pub fn parse_midi(bytes: &[u8]) -> Result<MidiSong, String> {
    let smf = Smf::parse(bytes).map_err(|e| format!("Fichier MIDI invalide : {e}"))?;

    // Événements à temps absolu, toutes pistes confondues.
    let mut events = Vec::new();
    let mut track_names: Vec<String> = Vec::new();
    for (ti, track) in smf.tracks.iter().enumerate() {
        let mut tick: u64 = 0;
        let mut name = String::new();
        for (ei, ev) in track.iter().enumerate() {
            tick += ev.delta.as_int() as u64;
            if let TrackEventKind::Meta(MetaMessage::TrackName(n)) = ev.kind {
                if name.is_empty() {
                    name = String::from_utf8_lossy(n).trim().to_string();
                }
            }
            events.push((tick, ti, ei, ev.kind));
        }
        track_names.push(name);
    }
    events.sort_by_key(|e| (e.0, e.1, e.2));

    // Carte des tempos.
    let (ticks_per_beat, fixed_spt) = match smf.header.timing {
        Timing::Metrical(t) => (t.as_int().max(1) as f64, None),
        Timing::Timecode(fps, sub) => (1.0, Some(1.0 / (fps.as_f32() as f64 * sub as f64))),
    };
    let mut segs = vec![TempoSeg { tick: 0, sec: 0.0, sec_per_tick: fixed_spt.unwrap_or(0.5 / ticks_per_beat) }];
    let mut first_tempo: Option<f64> = None;
    let mut beats_per_bar = 4;
    let mut got_ts = false;
    for (tick, _, _, kind) in &events {
        match kind {
            TrackEventKind::Meta(MetaMessage::Tempo(us)) if fixed_spt.is_none() => {
                let spb = us.as_int() as f64 / 1_000_000.0;
                if first_tempo.is_none() {
                    first_tempo = Some(spb);
                }
                let last = segs.last().unwrap();
                let sec = last.sec + (*tick - last.tick) as f64 * last.sec_per_tick;
                if last.tick == *tick {
                    segs.pop();
                }
                segs.push(TempoSeg { tick: *tick, sec, sec_per_tick: spb / ticks_per_beat });
            }
            TrackEventKind::Meta(MetaMessage::TimeSignature(n, _, _, _)) if !got_ts => {
                beats_per_bar = (*n as u32).clamp(1, 16);
                got_ts = true;
            }
            _ => {}
        }
    }
    let to_sec = |tick: u64| -> f64 {
        let idx = segs.partition_point(|s| s.tick <= tick).saturating_sub(1);
        let s = &segs[idx];
        s.sec + (tick - s.tick) as f64 * s.sec_per_tick
    };
    let to_frame = |tick: u64| -> u32 { (to_sec(tick) * FRAME_RATE).round() as u32 };

    // Reconstruction des notes par canal.
    struct ChanAcc {
        notes: Vec<MidiNote>,
        open: Vec<Vec<(u32, u8)>>, // par touche : (début, vélocité)
        program: u8,
        name: String,
    }
    // Une source = (piste, canal) : les DAW exportent souvent plusieurs
    // pistes (instruments) sur le même canal MIDI.
    let mut keys: Vec<(usize, u8)> = Vec::new();
    let mut chans: Vec<ChanAcc> = Vec::new();

    for (tick, ti, _, kind) in &events {
        if let TrackEventKind::Midi { channel, message } = kind {
            let key = (*ti, channel.as_int());
            let idx = match keys.iter().position(|k| *k == key) {
                Some(i) => i,
                None => {
                    keys.push(key);
                    chans.push(ChanAcc { notes: Vec::new(), open: vec![Vec::new(); 128], program: 0, name: String::new() });
                    keys.len() - 1
                }
            };
            let c = &mut chans[idx];
            if c.name.is_empty() && !track_names[*ti].is_empty() {
                c.name = track_names[*ti].clone();
            }
            let f = to_frame(*tick);
            match message {
                MidiMessage::NoteOn { key, vel } if vel.as_int() > 0 => {
                    c.open[key.as_int() as usize].push((f, vel.as_int()));
                }
                MidiMessage::NoteOn { key, .. } | MidiMessage::NoteOff { key, .. } => {
                    let k = key.as_int();
                    let open = &mut c.open[k as usize];
                    if !open.is_empty() {
                        let (s, v) = open.remove(0);
                        c.notes.push(MidiNote { start: s, len: (f.saturating_sub(s)).max(1), pitch: k, vel: v });
                    }
                }
                MidiMessage::ProgramChange { program } => c.program = program.as_int(),
                _ => {}
            }
        }
    }

    let mut length = 0;
    let mut channels = Vec::new();
    for (gi, mut c) in chans.into_iter().enumerate() {
        let (track, ci) = keys[gi];
        // Notes jamais relâchées : durée d'une seconde.
        for (k, open) in c.open.iter().enumerate() {
            for (s, v) in open {
                c.notes.push(MidiNote { start: *s, len: 50, pitch: k as u8, vel: *v });
            }
        }
        if c.notes.is_empty() {
            continue;
        }
        c.notes.sort_by_key(|n| (n.start, n.pitch));
        let min_pitch = c.notes.iter().map(|n| n.pitch).min().unwrap();
        let max_pitch = c.notes.iter().map(|n| n.pitch).max().unwrap();
        let avg_pitch = c.notes.iter().map(|n| n.pitch as f32).sum::<f32>() / c.notes.len() as f32;
        // Polyphonie maximale (balayage).
        let mut pts: Vec<(u32, i32)> = Vec::new();
        for n in &c.notes {
            pts.push((n.start, 1));
            pts.push((n.start + n.len, -1));
        }
        pts.sort_by_key(|p| (p.0, p.1));
        let (mut cur, mut poly) = (0i32, 0i32);
        for p in pts {
            cur += p.1;
            poly = poly.max(cur);
        }
        for n in &c.notes {
            length = length.max(n.start + n.len);
        }
        if channels.len() >= 250 {
            break;
        }
        channels.push(MidiChannel {
            id: channels.len() as u8,
            channel: ci,
            track: track as u16,
            name: c.name,
            program: c.program,
            is_drum: ci == 9,
            notes: c.notes,
            min_pitch,
            max_pitch,
            avg_pitch,
            polyphony: poly.max(1) as u32,
        });
    }
    if channels.is_empty() {
        return Err("Ce fichier MIDI ne contient aucune note.".into());
    }

    let spb = fixed_spt.map(|_| 0.5).or(first_tempo).unwrap_or(0.5);
    let name = track_names.iter().find(|n| !n.is_empty()).cloned().unwrap_or_default();
    Ok(MidiSong {
        name,
        bpm: 60.0 / spb,
        frames_per_beat: spb * FRAME_RATE,
        beats_per_bar,
        length,
        channels,
    })
}
