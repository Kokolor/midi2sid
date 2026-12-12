//! Répartition des canaux MIDI sur les trois voix monophoniques du SID.

use crate::midi::MidiSong;
use crate::model::*;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct VoiceMap {
    /// Sources MIDI (identifiant piste+canal) envoyées vers cette voix. Vide = voix muette.
    pub sources: Vec<u8>,
    /// Index d'instrument, ou -1 = kit de batterie automatique.
    pub instrument: i32,
    /// "last", "high", "low" ou "arp".
    pub mode: String,
    #[serde(default)]
    pub transpose: i32,
}

#[derive(Deserialize)]
pub struct ArrangeRequest {
    pub midi: MidiSong,
    pub voices: Vec<VoiceMap>,
    #[serde(default)]
    pub instruments: Option<Vec<Instrument>>,
    #[serde(default)]
    pub chip: Option<String>,
}

#[derive(Clone)]
struct Src {
    start: u32,
    end: u32,
    pitch: i32,
    instr: u8,
    prio: i32,
}

fn drum_priority(instr: u8) -> i32 {
    match instr {
        DRUM_KICK => 5,
        DRUM_SNARE => 4,
        DRUM_TOM => 3,
        DRUM_CYMBAL => 2,
        _ => 1,
    }
}

/// Proposition automatique : mélodie, basse et batterie (ou accords).
pub fn auto_map(song: &MidiSong) -> Vec<VoiceMap> {
    let empty = || VoiceMap { sources: vec![], instrument: 0, mode: "last".into(), transpose: 0 };
    let mut maps = vec![empty(), empty(), empty()];
    let max_notes = song.channels.iter().filter(|c| !c.is_drum).map(|c| c.notes.len()).max().unwrap_or(0);
    let mut cands: Vec<&crate::midi::MidiChannel> = song
        .channels
        .iter()
        .filter(|c| !c.is_drum && c.notes.len() * 10 >= max_notes)
        .collect();
    let drums = song.channels.iter().find(|c| c.is_drum);

    // Mélodie : canal le plus aigu.
    cands.sort_by(|a, b| b.avg_pitch.partial_cmp(&a.avg_pitch).unwrap());
    if let Some(m) = cands.first() {
        maps[0] = VoiceMap {
            sources: vec![m.id],
            instrument: 0,
            mode: if m.polyphony > 1 { "high".into() } else { "last".into() },
            transpose: 0,
        };
    }
    // Basse : canal le plus grave restant.
    if cands.len() > 1 {
        let b = cands.last().unwrap();
        maps[1] = VoiceMap {
            sources: vec![b.id],
            instrument: 1,
            mode: if b.polyphony > 1 { "low".into() } else { "last".into() },
            transpose: if b.avg_pitch > 60.0 { -12 } else { 0 },
        };
    }
    // Troisième voix : batterie, sinon accords en arpège.
    if let Some(d) = drums {
        maps[2] = VoiceMap { sources: vec![d.id], instrument: -1, mode: "last".into(), transpose: 0 };
    } else if cands.len() > 2 {
        let mut rest: Vec<_> = cands[1..cands.len() - 1].to_vec();
        rest.sort_by_key(|c| std::cmp::Reverse(c.notes.len()));
        let c = rest[0];
        let arp = c.polyphony >= 3;
        maps[2] = VoiceMap {
            sources: vec![c.id],
            instrument: if arp { 3 } else { 9 },
            mode: if arp { "arp".into() } else { "high".into() },
            transpose: 0,
        };
    }
    maps
}

pub fn arrange(req: &ArrangeRequest) -> Project {
    let instruments = req.instruments.clone().unwrap_or_else(default_instruments);
    let ninst = instruments.len().max(1) as i32;
    let mut voices = Vec::new();
    let mut end_max = 0;

    for vi in 0..3 {
        let Some(map) = req.voices.get(vi) else {
            voices.push(VoiceTrack::default());
            continue;
        };
        let mut srcs = Vec::new();
        for ch in &req.midi.channels {
            if !map.sources.contains(&ch.id) {
                continue;
            }
            for n in &ch.notes {
                let (instr, pitch, prio) = if ch.is_drum && (map.instrument < 0 || map.instrument >= ninst) {
                    let ins = gm_drum_instrument(n.pitch);
                    (ins, n.pitch as i32, 100 + drum_priority(ins))
                } else if ch.is_drum {
                    (map.instrument as u8, n.pitch as i32 + map.transpose, 100)
                } else {
                    let ins = if map.instrument < 0 || map.instrument >= ninst { 0 } else { map.instrument as u8 };
                    (ins, n.pitch as i32 + map.transpose, n.pitch as i32)
                };
                srcs.push(Src { start: n.start, end: n.start + n.len.max(1), pitch, instr, prio });
            }
        }
        let notes = monophonize(srcs, &map.mode);
        for n in &notes {
            end_max = end_max.max(n.start + n.len);
        }
        voices.push(VoiceTrack { notes });
    }

    let fpb = req.midi.frames_per_beat.max(1.0);
    let bar = fpb * req.midi.beats_per_bar as f64;
    let length = (((end_max + 25) as f64 / bar).ceil() * bar).round() as u32;

    Project {
        title: if req.midi.name.is_empty() { "Sans titre".into() } else { req.midi.name.clone() },
        author: String::new(),
        released: String::new(),
        chip: req.chip.clone().unwrap_or_else(|| "6581".into()),
        frames_per_beat: fpb,
        beats_per_bar: req.midi.beats_per_bar,
        length: length.max(50),
        instruments,
        voices,
    }
}

fn monophonize(mut srcs: Vec<Src>, mode: &str) -> Vec<Note> {
    if srcs.is_empty() {
        return Vec::new();
    }
    srcs.sort_by_key(|s| (s.start, -s.pitch));

    // Les fins de notes qui débordent légèrement sur la note suivante (legato)
    // sont coupées, sinon le mode "plus haute"/"plus basse" créerait des
    // micro-notes parasites.
    if mode != "last" {
        let starts: Vec<u32> = srcs.iter().map(|s| s.start).collect();
        for s in srcs.iter_mut() {
            let idx = starts.partition_point(|&t| t < s.start + 2);
            if let Some(&next) = starts.get(idx) {
                if next < s.end && s.end - next <= 4 {
                    s.end = next;
                }
            }
        }
        srcs.retain(|s| s.end > s.start);
    }

    let mut pts: Vec<u32> = srcs.iter().flat_map(|s| [s.start, s.end]).collect();
    pts.sort_unstable();
    pts.dedup();

    let mut interrupted = vec![false; srcs.len()];
    let mut out: Vec<(Vec<usize>, u32, u32)> = Vec::new(); // (identité, début, fin)
    let mut prev_sel: Vec<usize> = Vec::new();

    for w in pts.windows(2) {
        let (t0, t1) = (w[0], w[1]);
        let active: Vec<usize> = (0..srcs.len())
            .filter(|&i| srcs[i].start <= t0 && srcs[i].end > t0 && !interrupted[i])
            .collect();
        if active.is_empty() {
            prev_sel.clear();
            continue;
        }
        let sel: Vec<usize> = match mode {
            "high" => vec![*active.iter().max_by_key(|&&i| (srcs[i].pitch, srcs[i].start)).unwrap()],
            "low" => vec![*active.iter().min_by_key(|&&i| (srcs[i].pitch, -(srcs[i].start as i64))).unwrap()],
            "arp" => {
                let mut a = active.clone();
                a.sort_by_key(|&i| srcs[i].pitch);
                a
            }
            _ => {
                // Dernière note jouée (à égalité : priorité, utile pour la batterie).
                let best = *active.iter().max_by_key(|&&i| (srcs[i].start, srcs[i].prio)).unwrap();
                // Une note interrompue ne reprend que s'il lui reste du temps.
                for &p in &prev_sel {
                    if p != best && srcs[p].end > t0 && srcs[p].end - t0 < 6 {
                        interrupted[p] = true;
                    }
                }
                vec![best]
            }
        };
        match out.last_mut() {
            Some((id, _, end)) if *id == sel && *end == t0 => *end = t1,
            _ => out.push((sel.clone(), t0, t1)),
        }
        prev_sel = sel;
    }

    out.into_iter()
        .map(|(id, start, end)| {
            let root = &srcs[id[0]];
            let mut chord: Vec<i8> = Vec::new();
            if id.len() > 1 {
                for &i in &id {
                    let off = (srcs[i].pitch - root.pitch).clamp(0, 48) as i8;
                    if !chord.contains(&off) {
                        chord.push(off);
                    }
                }
                chord.truncate(6);
                if chord.len() < 2 {
                    chord.clear();
                }
            }
            Note {
                start,
                len: end - start,
                pitch: root.pitch.clamp(12, 107) as u8,
                instr: root.instr,
                chord,
            }
        })
        .collect()
}
