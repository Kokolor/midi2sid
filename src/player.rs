//! Génération du player 6502 (routine "play" à 50 Hz), encodage des données
//! du morceau et construction du fichier PSID.
//!
//! Format des flux de voix :
//!   $00-$5F note, instrument, arpège, durée  -> note jouée (gate on)
//!   $60 durée                                -> silence (gate off)
//!   $61 durée                                -> prolonge l'événement courant
//!   $62                                      -> fin : on boucle au début

use crate::asm::*;
use crate::model::*;
use crate::ops::Mn::{self, *};

const LOAD: u16 = 0x1000;
const PTR: u8 = 0xFB;
const TI: u8 = 0xF0;
const TN: u8 = 0xF1;
const TF: u8 = 0xF2;
const TT: u8 = 0xF4;
const TS: u8 = 0xF6;

const VARS: &[&str] = &[
    "ptrLo", "ptrHi", "cnt", "note", "instr", "arp", "arpPos", "wavPos", "gate", "wave", "wnote", "pwLo", "pwHi",
    "pwDir", "vibCnt", "vibDir", "vibOfsLo", "vibOfsHi", "vibDelay",
];
const GLOBALS: &[&str] = &["fcut", "fsweep", "fres", "ftype", "froute"];
const ITABLES: &[&str] = &[
    "iAD", "iSR", "iWave", "iPwLo", "iPwHi", "iPwSpeed", "iPwMin", "iPwMax", "iVibDelay", "iVibSpeed", "iVibShift",
    "iFilt", "iCut", "iRes", "iFSweep", "iFlags",
];

fn ab(n: &str) -> Arg {
    Arg::A(l(n))
}
fn ax(n: &str) -> Arg {
    Arg::X(l(n))
}
fn ay(n: &str) -> Arg {
    Arg::Y(l(n))
}
fn ayo(n: &str, o: i32) -> Arg {
    Arg::Y(lo(n, o))
}
use Arg::{Acc, Imm, Imp, Indy, Zp};

pub struct PlayerImage {
    pub load: u16,
    pub init: u16,
    pub play: u16,
    pub data: Vec<u8>,
}

/// Table de fréquences PAL pour les notes 0..95 (Do0..Si7).
pub fn freq_table() -> Vec<u16> {
    (0..96)
        .map(|i| {
            let hz = 440.0 * 2f64.powf((i as f64 + 12.0 - 69.0) / 12.0);
            (hz * 16_777_216.0 / PAL_CLOCK).round().min(65535.0) as u16
        })
        .collect()
}

pub fn sid_note(midi: u8) -> u8 {
    (midi as i32 - 12).clamp(0, 95) as u8
}

fn emit_code(a: &mut Asm) {
    let op = |a: &mut Asm, m: Mn, g: Arg| a.op(m, g);

    op(a, JMP, ab("init"));
    op(a, JMP, ab("play"));

    // ---------------- init ----------------
    a.label("init");
    op(a, LDA, Imm(0));
    op(a, LDX, Imm((VARS.len() * 3 + GLOBALS.len() + 25) as u8));
    a.label("init_clr");
    op(a, STA, Arg::X(lo("vars", -1)));
    op(a, DEX, Imp);
    op(a, BNE, br("init_clr"));
    op(a, LDX, Imm(2));
    a.label("init_v");
    op(a, LDA, ax("startLo"));
    op(a, STA, ax("ptrLo"));
    op(a, LDA, ax("startHi"));
    op(a, STA, ax("ptrHi"));
    op(a, LDA, Imm(1));
    op(a, STA, ax("cnt"));
    op(a, DEX, Imp);
    op(a, BPL, br("init_v"));
    op(a, LDA, Imm(0x10));
    op(a, STA, ab("ftype"));
    op(a, LDA, Imm(0x80));
    op(a, STA, ab("fcut"));
    op(a, RTS, Imp);

    // ---------------- play ----------------
    a.label("play");
    op(a, LDX, Imm(2));
    a.label("play_v");
    op(a, JSR, ab("voice"));
    op(a, DEX, Imp);
    op(a, BPL, br("play_v"));
    // balayage du filtre
    op(a, LDA, ab("fsweep"));
    op(a, BEQ, br("fs_done"));
    op(a, BMI, br("fs_neg"));
    op(a, CLC, Imp);
    op(a, ADC, ab("fcut"));
    op(a, BCC, br("fs_st"));
    op(a, LDA, Imm(0xFF));
    op(a, BNE, br("fs_st"));
    a.label("fs_neg");
    op(a, CLC, Imp);
    op(a, ADC, ab("fcut"));
    op(a, BCS, br("fs_st"));
    op(a, LDA, Imm(0));
    a.label("fs_st");
    op(a, STA, ab("fcut"));
    a.label("fs_done");
    op(a, LDA, Imm(0));
    op(a, STA, Arg::A(lo("shadow", 21)));
    op(a, LDA, ab("fcut"));
    op(a, STA, Arg::A(lo("shadow", 22)));
    op(a, LDA, ab("fres"));
    op(a, ORA, ab("froute"));
    op(a, STA, Arg::A(lo("shadow", 23)));
    op(a, LDA, ab("ftype"));
    op(a, ORA, Imm(0x0F));
    op(a, STA, Arg::A(lo("shadow", 24)));
    op(a, LDX, Imm(24));
    a.label("play_cp");
    op(a, LDA, ax("shadow"));
    op(a, STA, Arg::X(R::N(0xD400)));
    op(a, DEX, Imp);
    op(a, BPL, br("play_cp"));
    op(a, RTS, Imp);

    // ---------------- voice (X = voix) ----------------
    a.label("voice");
    op(a, LDA, ax("instr"));
    op(a, STA, Zp(TI));
    op(a, DEC, ax("cnt"));
    op(a, BNE, br("v_cont"));
    op(a, JSR, ab("readev"));
    op(a, JMP, ab("fx"));
    a.label("v_cont");
    // Hard restart : dans les 2 dernières trames avant une note.
    op(a, LDA, ax("cnt"));
    op(a, CMP, Imm(3));
    op(a, BCS, br("fx"));
    op(a, LDA, ax("ptrLo"));
    op(a, STA, Zp(PTR));
    op(a, LDA, ax("ptrHi"));
    op(a, STA, Zp(PTR + 1));
    op(a, LDY, Imm(0));
    op(a, LDA, Indy(PTR));
    op(a, CMP, Imm(0x60));
    op(a, BCS, br("fx"));
    op(a, INY, Imp);
    op(a, LDA, Indy(PTR));
    op(a, TAY, Imp);
    op(a, LDA, ay("iFlags"));
    op(a, AND, Imm(1));
    op(a, BEQ, br("fx"));
    op(a, LDA, Imm(0));
    op(a, STA, ax("gate"));
    op(a, LDY, ax("regOff"));
    op(a, STA, ayo("shadow", 5));
    op(a, STA, ayo("shadow", 6));

    a.label("fx");
    // table d'ondes
    op(a, LDY, ax("wavPos"));
    op(a, LDA, ay("waveT"));
    op(a, CMP, Imm(0xFF));
    op(a, BNE, br("fx_wok"));
    op(a, LDA, ay("noteT"));
    op(a, STA, ax("wavPos"));
    op(a, TAY, Imp);
    op(a, LDA, ay("waveT"));
    a.label("fx_wok");
    op(a, STA, ax("wave"));
    op(a, LDA, ay("noteT"));
    op(a, STA, ax("wnote"));
    op(a, INC, ax("wavPos"));
    // calcul de la note
    op(a, LDA, ax("wnote"));
    op(a, BMI, br("fx_abs"));
    op(a, CMP, Imm(0x40));
    op(a, BCC, br("fx_pos"));
    op(a, ORA, Imm(0x80));
    a.label("fx_pos");
    op(a, CLC, Imp);
    op(a, ADC, ax("note"));
    op(a, STA, Zp(TN));
    // arpège
    op(a, LDY, ax("arpPos"));
    op(a, LDA, ay("arpT"));
    op(a, CMP, Imm(0x80));
    op(a, BNE, br("fx_aok"));
    op(a, LDY, ax("arp"));
    op(a, LDA, ay("arpStart"));
    op(a, TAY, Imp);
    op(a, LDA, ay("arpT"));
    a.label("fx_aok");
    op(a, INY, Imp);
    op(a, PHA, Imp);
    op(a, TYA, Imp);
    op(a, STA, ax("arpPos"));
    op(a, PLA, Imp);
    op(a, CLC, Imp);
    op(a, ADC, Zp(TN));
    op(a, JMP, ab("fx_hav"));
    a.label("fx_abs");
    op(a, AND, Imm(0x7F));
    a.label("fx_hav");
    op(a, CMP, Imm(96));
    op(a, BCC, br("fx_nok"));
    op(a, CMP, Imm(0xE0));
    op(a, BCS, br("fx_nz"));
    op(a, LDA, Imm(95));
    op(a, BNE, br("fx_nok"));
    a.label("fx_nz");
    op(a, LDA, Imm(0));
    a.label("fx_nok");
    op(a, TAY, Imp);
    op(a, LDA, ay("freqLo"));
    op(a, STA, Zp(TF));
    op(a, LDA, ay("freqHi"));
    op(a, STA, Zp(TF + 1));
    // vibrato
    op(a, LDY, Zp(TI));
    op(a, LDA, ay("iVibShift"));
    op(a, BEQ, br("fx_novib"));
    op(a, STA, Zp(TS));
    op(a, LDA, ax("vibDelay"));
    op(a, BEQ, br("fx_dovib"));
    op(a, DEC, ax("vibDelay"));
    op(a, JMP, ab("fx_novib"));
    a.label("fx_dovib");
    op(a, LDA, Zp(TF));
    op(a, STA, Zp(TT));
    op(a, LDA, Zp(TF + 1));
    op(a, STA, Zp(TT + 1));
    op(a, LDY, Zp(TS));
    a.label("fx_vsh");
    op(a, LSR, Zp(TT + 1));
    op(a, ROR, Zp(TT));
    op(a, DEY, Imp);
    op(a, BNE, br("fx_vsh"));
    op(a, LDA, ax("vibDir"));
    op(a, BNE, br("fx_vdn"));
    op(a, CLC, Imp);
    op(a, LDA, ax("vibOfsLo"));
    op(a, ADC, Zp(TT));
    op(a, STA, ax("vibOfsLo"));
    op(a, LDA, ax("vibOfsHi"));
    op(a, ADC, Zp(TT + 1));
    op(a, STA, ax("vibOfsHi"));
    op(a, JMP, ab("fx_vcn"));
    a.label("fx_vdn");
    op(a, SEC, Imp);
    op(a, LDA, ax("vibOfsLo"));
    op(a, SBC, Zp(TT));
    op(a, STA, ax("vibOfsLo"));
    op(a, LDA, ax("vibOfsHi"));
    op(a, SBC, Zp(TT + 1));
    op(a, STA, ax("vibOfsHi"));
    a.label("fx_vcn");
    op(a, DEC, ax("vibCnt"));
    op(a, BNE, br("fx_vap"));
    op(a, LDY, Zp(TI));
    op(a, LDA, ay("iVibSpeed"));
    op(a, STA, ax("vibCnt"));
    op(a, LDA, ax("vibDir"));
    op(a, EOR, Imm(1));
    op(a, STA, ax("vibDir"));
    a.label("fx_vap");
    op(a, CLC, Imp);
    op(a, LDA, Zp(TF));
    op(a, ADC, ax("vibOfsLo"));
    op(a, STA, Zp(TF));
    op(a, LDA, Zp(TF + 1));
    op(a, ADC, ax("vibOfsHi"));
    op(a, STA, Zp(TF + 1));
    a.label("fx_novib");
    // modulation de largeur d'impulsion
    op(a, LDY, Zp(TI));
    op(a, LDA, ay("iPwSpeed"));
    op(a, BEQ, br("fx_nopw"));
    op(a, STA, Zp(TT));
    op(a, LDA, ax("pwDir"));
    op(a, BNE, br("fx_pdn"));
    op(a, CLC, Imp);
    op(a, LDA, ax("pwLo"));
    op(a, ADC, Zp(TT));
    op(a, STA, ax("pwLo"));
    op(a, LDA, ax("pwHi"));
    op(a, ADC, Imm(0));
    op(a, STA, ax("pwHi"));
    op(a, CMP, ay("iPwMax"));
    op(a, BCC, br("fx_nopw"));
    op(a, LDA, Imm(1));
    op(a, STA, ax("pwDir"));
    op(a, BNE, br("fx_nopw"));
    a.label("fx_pdn");
    op(a, SEC, Imp);
    op(a, LDA, ax("pwLo"));
    op(a, SBC, Zp(TT));
    op(a, STA, ax("pwLo"));
    op(a, LDA, ax("pwHi"));
    op(a, SBC, Imm(0));
    op(a, STA, ax("pwHi"));
    op(a, CMP, ay("iPwMin"));
    op(a, BCS, br("fx_nopw"));
    op(a, LDA, Imm(0));
    op(a, STA, ax("pwDir"));
    a.label("fx_nopw");
    // écriture dans le registre fantôme
    op(a, LDY, ax("regOff"));
    op(a, LDA, Zp(TF));
    op(a, STA, ayo("shadow", 0));
    op(a, LDA, Zp(TF + 1));
    op(a, STA, ayo("shadow", 1));
    op(a, LDA, ax("pwLo"));
    op(a, STA, ayo("shadow", 2));
    op(a, LDA, ax("pwHi"));
    op(a, STA, ayo("shadow", 3));
    op(a, LDA, ax("wave"));
    op(a, ORA, ax("gate"));
    op(a, STA, ayo("shadow", 4));
    op(a, RTS, Imp);

    // ---------------- lecture d'événement ----------------
    a.label("readev");
    op(a, LDA, ax("ptrLo"));
    op(a, STA, Zp(PTR));
    op(a, LDA, ax("ptrHi"));
    op(a, STA, Zp(PTR + 1));
    op(a, LDY, Imm(0));
    op(a, LDA, Indy(PTR));
    op(a, CMP, Imm(0x60));
    op(a, BCC, br("re_note"));
    op(a, BEQ, br("re_rest"));
    op(a, CMP, Imm(0x61));
    op(a, BEQ, br("re_tie"));
    op(a, LDA, ax("startLo"));
    op(a, STA, ax("ptrLo"));
    op(a, LDA, ax("startHi"));
    op(a, STA, ax("ptrHi"));
    op(a, JMP, ab("readev"));
    a.label("re_rest");
    op(a, LDA, Imm(0));
    op(a, STA, ax("gate"));
    a.label("re_tie");
    op(a, INY, Imp);
    op(a, LDA, Indy(PTR));
    op(a, STA, ax("cnt"));
    op(a, LDA, Imm(2));
    op(a, JMP, ab("re_adv"));
    a.label("re_note");
    op(a, STA, ax("note"));
    op(a, INY, Imp);
    op(a, LDA, Indy(PTR));
    op(a, STA, ax("instr"));
    op(a, STA, Zp(TI));
    op(a, INY, Imp);
    op(a, LDA, Indy(PTR));
    op(a, STA, ax("arp"));
    op(a, INY, Imp);
    op(a, LDA, Indy(PTR));
    op(a, STA, ax("cnt"));
    op(a, JSR, ab("trig"));
    op(a, LDA, Imm(4));
    a.label("re_adv");
    op(a, CLC, Imp);
    op(a, ADC, ax("ptrLo"));
    op(a, STA, ax("ptrLo"));
    op(a, BCC, br("re_done"));
    op(a, INC, ax("ptrHi"));
    a.label("re_done");
    op(a, RTS, Imp);

    // ---------------- déclenchement de note ----------------
    a.label("trig");
    op(a, LDY, ax("arp"));
    op(a, LDA, ay("arpStart"));
    op(a, STA, ax("arpPos"));
    op(a, LDY, Zp(TI));
    op(a, LDA, ay("iWave"));
    op(a, STA, ax("wavPos"));
    op(a, LDA, ay("iPwLo"));
    op(a, STA, ax("pwLo"));
    op(a, LDA, ay("iPwHi"));
    op(a, STA, ax("pwHi"));
    op(a, LDA, Imm(0));
    op(a, STA, ax("pwDir"));
    op(a, STA, ax("vibDir"));
    op(a, STA, ax("vibOfsLo"));
    op(a, STA, ax("vibOfsHi"));
    op(a, LDA, ay("iVibDelay"));
    op(a, STA, ax("vibDelay"));
    op(a, LDA, ay("iVibSpeed"));
    op(a, LSR, Acc);
    op(a, STA, ax("vibCnt"));
    op(a, LDA, Imm(1));
    op(a, STA, ax("gate"));
    op(a, LDA, ay("iAD"));
    op(a, PHA, Imp);
    op(a, LDA, ay("iSR"));
    op(a, LDY, ax("regOff"));
    op(a, STA, ayo("shadow", 6));
    op(a, PLA, Imp);
    op(a, STA, ayo("shadow", 5));
    op(a, LDY, Zp(TI));
    op(a, LDA, ay("iFilt"));
    op(a, BPL, br("tr_nof"));
    op(a, AND, Imm(0x70));
    op(a, STA, ab("ftype"));
    op(a, LDA, ay("iCut"));
    op(a, STA, ab("fcut"));
    op(a, LDA, ay("iRes"));
    op(a, STA, ab("fres"));
    op(a, LDA, ay("iFSweep"));
    op(a, STA, ab("fsweep"));
    op(a, LDA, ab("froute"));
    op(a, ORA, ax("bitMask"));
    op(a, STA, ab("froute"));
    op(a, RTS, Imp);
    a.label("tr_nof");
    op(a, LDA, ax("bitMask"));
    op(a, EOR, Imm(0xFF));
    op(a, AND, ab("froute"));
    op(a, STA, ab("froute"));
    op(a, RTS, Imp);
}

fn encode_voice(notes: &[Note], length: u32, arp_ids: &mut dyn FnMut(&[i8]) -> u8, ninst: usize) -> Vec<u8> {
    let mut sorted: Vec<&Note> = notes.iter().filter(|n| n.len > 0).collect();
    sorted.sort_by_key(|n| n.start);
    let mut out = Vec::new();
    let mut t: u32 = 0;
    let push_len = |out: &mut Vec<u8>, kind_first: Option<[u8; 3]>, mut len: u32, rest: bool| {
        let first = len.min(255);
        if let Some(h) = kind_first {
            out.extend_from_slice(&h);
            out.push(first as u8);
        } else {
            out.push(if rest { 0x60 } else { 0x61 });
            out.push(first as u8);
        }
        len -= first;
        while len > 0 {
            let c = len.min(255);
            out.push(if rest { 0x60 } else { 0x61 });
            out.push(c as u8);
            len -= c;
        }
    };
    for (i, n) in sorted.iter().enumerate() {
        if n.start < t {
            continue; // chevauchement résiduel : ignoré
        }
        if n.start > t {
            push_len(&mut out, None, n.start - t, true);
        }
        // une note est coupée par la suivante (voix monophonique)
        let mut len = n.len;
        if let Some(nx) = sorted.get(i + 1) {
            if nx.start > n.start && nx.start < n.start + len {
                len = nx.start - n.start;
            } else if nx.start >= n.start + len && nx.start - (n.start + len) <= 2 {
                // petit silence absorbé : le hard restart s'occupe du gate off
                len = nx.start - n.start;
            }
        }
        let arp = if n.chord.len() > 1 { arp_ids(&n.chord) } else { 0 };
        let instr = (n.instr as usize).min(ninst - 1) as u8;
        push_len(&mut out, Some([sid_note(n.pitch), instr, arp]), len, false);
        t = n.start + len;
    }
    if t < length.max(1) {
        push_len(&mut out, None, length.max(1) - t, true);
    }
    if out.is_empty() {
        out.extend_from_slice(&[0x60, 50]);
    }
    out.push(0x62);
    out
}

pub fn build_player(p: &Project, mute: [bool; 3]) -> Result<PlayerImage, String> {
    let insts: Vec<Instrument> = if p.instruments.is_empty() { default_instruments() } else { p.instruments.clone() };
    if insts.len() > 64 {
        return Err("64 instruments au maximum.".into());
    }

    // Tables d'ondes
    let mut wave_t: Vec<u8> = Vec::new();
    let mut note_t: Vec<u8> = Vec::new();
    let mut wave_start = Vec::new();
    for ins in &insts {
        let start = wave_t.len();
        wave_start.push(start as u8);
        let steps: Vec<WaveStep> = if ins.wave.is_empty() {
            vec![WaveStep { wave: W_PULSE, note: 0, absolute: false }]
        } else {
            ins.wave.iter().take(32).cloned().collect()
        };
        for s in &steps {
            let w = s.wave & 0xFE;
            wave_t.push(if w == 0xFF { 0xFE } else { w });
            note_t.push(if s.absolute {
                0x80 | (s.note.clamp(0, 95) as u8)
            } else {
                (s.note.clamp(-64, 63) as u8) & 0x7F
            });
        }
        let lp = (ins.wave_loop as usize).min(steps.len() - 1);
        wave_t.push(0xFF);
        note_t.push((start + lp) as u8);
        if wave_t.len() > 255 {
            return Err("Tables d'ondes trop longues (255 pas au total).".into());
        }
    }

    // Arpèges : id 0 = aucun
    let mut arp_t: Vec<u8> = vec![0, 0x80];
    let mut arp_start: Vec<u8> = vec![0];
    let mut chords: Vec<Vec<i8>> = vec![Vec::new()];
    let mut get_arp = |c: &[i8]| -> u8 {
        if let Some(i) = chords.iter().position(|x| x.as_slice() == c) {
            return i as u8;
        }
        if chords.len() >= 255 || arp_t.len() + c.len() + 1 > 255 {
            return 0;
        }
        arp_start.push(arp_t.len() as u8);
        for &o in c {
            arp_t.push((o.clamp(-48, 48) as u8) & 0x7F);
        }
        arp_t.push(0x80);
        chords.push(c.to_vec());
        (chords.len() - 1) as u8
    };
    // décalages négatifs : on garde 7 bits signés côté player (ADC 8 bits)
    let mut streams = Vec::new();
    for v in 0..3 {
        let notes: &[Note] = if mute[v] { &[] } else { p.voices.get(v).map(|t| t.notes.as_slice()).unwrap_or(&[]) };
        streams.push(encode_voice(notes, p.length, &mut get_arp, insts.len()));
    }
    // Les décalages d'arpège sont ajoutés en 8 bits : on convertit les
    // valeurs 7 bits négatives en vrai complément à deux.
    let arp_t: Vec<u8> = arp_t.iter().map(|&b| if b != 0x80 && b & 0x40 != 0 { b | 0x80 } else { b }).collect();

    let mut a = Asm::new(LOAD);
    emit_code(&mut a);

    // Variables
    a.label("vars");
    for v in VARS {
        a.label(v);
        a.bytes(&[0, 0, 0]);
    }
    for g in GLOBALS {
        a.label(g);
        a.byte(0);
    }
    a.label("shadow");
    a.bytes(&[0; 25]);

    a.label("regOff");
    a.bytes(&[0, 7, 14]);
    a.label("bitMask");
    a.bytes(&[1, 2, 4]);
    a.label("startLo");
    for v in 0..3 {
        a.byte_lo(l(&format!("voice{v}")));
    }
    a.label("startHi");
    for v in 0..3 {
        a.byte_hi(l(&format!("voice{v}")));
    }
    let ft = freq_table();
    a.label("freqLo");
    for f in &ft {
        a.byte(*f as u8);
    }
    a.label("freqHi");
    for f in &ft {
        a.byte((*f >> 8) as u8);
    }

    // Tables d'instruments (une colonne par paramètre)
    let cols: Vec<Vec<u8>> = ITABLES
        .iter()
        .map(|t| {
            insts
                .iter()
                .enumerate()
                .map(|(i, ins)| {
                    let pmax = ((ins.pw_max.min(0xFFF) >> 8) as u8).clamp(2, 0x0F);
                    let pmin = ((ins.pw_min.min(0xFFF) >> 8) as u8).clamp(1, pmax - 1);
                    match *t {
                        "iAD" => (ins.attack.min(15) << 4) | ins.decay.min(15),
                        "iSR" => (ins.sustain.min(15) << 4) | ins.release.min(15),
                        "iWave" => wave_start[i],
                        "iPwLo" => ins.pw_start.min(0xFFF) as u8,
                        "iPwHi" => (ins.pw_start.min(0xFFF) >> 8) as u8,
                        "iPwSpeed" => ins.pw_speed,
                        "iPwMin" => pmin,
                        "iPwMax" => pmax,
                        "iVibDelay" => ins.vib_delay,
                        "iVibSpeed" => ins.vib_speed.max(2),
                        "iVibShift" => {
                            if ins.vib_depth == 0 {
                                0
                            } else {
                                (10 - ins.vib_depth.min(8) as i32).clamp(2, 9) as u8
                            }
                        }
                        "iFilt" => {
                            if ins.filter {
                                0x80 | ((ins.filter_type & 7) << 4)
                            } else {
                                0
                            }
                        }
                        "iCut" => ins.cutoff,
                        "iRes" => ins.resonance.min(15) << 4,
                        "iFSweep" => ins.filter_sweep as u8,
                        "iFlags" => ins.hard_restart as u8,
                        _ => 0,
                    }
                })
                .collect()
        })
        .collect();
    for (name, col) in ITABLES.iter().zip(cols) {
        a.label(name);
        a.bytes(&col);
    }
    a.label("waveT");
    a.bytes(&wave_t);
    a.label("noteT");
    a.bytes(&note_t);
    a.label("arpT");
    a.bytes(&arp_t);
    a.label("arpStart");
    a.bytes(&arp_start);
    for (v, s) in streams.iter().enumerate() {
        a.label(&format!("voice{v}"));
        a.bytes(s);
    }
    let data = a.finish();
    if LOAD as usize + data.len() > 0xD000 {
        return Err(format!(
            "Morceau trop long pour la mémoire du C64 ({} octets, max {}).",
            data.len(),
            0xD000 - LOAD as usize
        ));
    }
    Ok(PlayerImage { load: LOAD, init: LOAD, play: LOAD + 3, data })
}

fn put_str(h: &mut [u8], at: usize, s: &str) {
    // Latin-1 limité, 31 caractères max.
    let bytes: Vec<u8> = s.chars().map(|c| if (c as u32) < 256 { c as u8 } else { b'?' }).take(31).collect();
    h[at..at + bytes.len()].copy_from_slice(&bytes);
}

pub fn build_psid(p: &Project) -> Result<Vec<u8>, String> {
    let img = build_player(p, [false; 3])?;
    let mut h = vec![0u8; 0x7C];
    h[0..4].copy_from_slice(b"PSID");
    h[4..6].copy_from_slice(&2u16.to_be_bytes());
    h[6..8].copy_from_slice(&0x7Cu16.to_be_bytes());
    h[8..10].copy_from_slice(&0u16.to_be_bytes());
    h[0x0A..0x0C].copy_from_slice(&img.init.to_be_bytes());
    h[0x0C..0x0E].copy_from_slice(&img.play.to_be_bytes());
    h[0x0E..0x10].copy_from_slice(&1u16.to_be_bytes());
    h[0x10..0x12].copy_from_slice(&1u16.to_be_bytes());
    put_str(&mut h, 0x16, &p.title);
    put_str(&mut h, 0x36, &p.author);
    put_str(&mut h, 0x56, &p.released);
    let model: u16 = if p.is_8580() { 0b10 } else { 0b01 };
    let flags: u16 = (0b01 << 2) | (model << 4);
    h[0x76..0x78].copy_from_slice(&flags.to_be_bytes());
    h.extend_from_slice(&img.load.to_le_bytes());
    h.extend_from_slice(&img.data);
    Ok(h)
}
