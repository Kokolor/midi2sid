//! Exécution d'un programme SID (le nôtre ou un fichier .sid externe) dans
//! l'émulateur 6502, et rendu audio + journal des registres par trame.

use crate::cpu::{Bus, Cpu};
use crate::model::{Project, FRAME_CYCLES};
use crate::player::{build_player, PlayerImage};
use crate::sid::Sid;
use serde::Serialize;

pub const SAMPLE_RATE: u32 = 44_100;
/// Octets par trame dans le journal : 25 registres + 3 niveaux d'enveloppe.
pub const FRAME_DUMP: usize = 28;

struct C64 {
    ram: Vec<u8>,
    sid: Sid,
    raster: u16,
}

impl Bus for C64 {
    fn read(&mut self, addr: u16) -> u8 {
        match addr {
            0xD400..=0xD7FF => self.sid.read(addr as u8),
            0xD011 => ((self.raster >> 1) & 0x80) as u8 | 0x1B,
            0xD012 => {
                self.raster = (self.raster + 1) % 312;
                self.raster as u8
            }
            _ => self.ram[addr as usize],
        }
    }
    fn write(&mut self, addr: u16, val: u8) {
        match addr {
            0xD400..=0xD7FF => self.sid.write(addr as u8, val),
            _ => self.ram[addr as usize] = val,
        }
    }
}

pub struct RenderResult {
    pub samples: Vec<f32>,
    pub dump: Vec<u8>,
    pub frames: u32,
    /// Taille du programme C64 (player + données), en octets.
    pub data_size: usize,
}

impl RenderResult {
    /// Format binaire envoyé au navigateur :
    /// "M2S1" | u32 trames | u32 échantillons | u32 fréquence | journal | PCM i16
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(16 + self.dump.len() + self.samples.len() * 2);
        out.extend_from_slice(b"M2S1");
        out.extend_from_slice(&self.frames.to_le_bytes());
        out.extend_from_slice(&(self.samples.len() as u32).to_le_bytes());
        out.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        out.extend_from_slice(&self.dump);
        for s in &self.samples {
            let v = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
            out.extend_from_slice(&v.to_le_bytes());
        }
        out
    }

    pub fn to_wav(&self) -> Vec<u8> {
        let data_len = (self.samples.len() * 2) as u32;
        let mut w = Vec::with_capacity(44 + data_len as usize);
        w.extend_from_slice(b"RIFF");
        w.extend_from_slice(&(36 + data_len).to_le_bytes());
        w.extend_from_slice(b"WAVEfmt ");
        w.extend_from_slice(&16u32.to_le_bytes());
        w.extend_from_slice(&1u16.to_le_bytes());
        w.extend_from_slice(&1u16.to_le_bytes());
        w.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
        w.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
        w.extend_from_slice(&2u16.to_le_bytes());
        w.extend_from_slice(&16u16.to_le_bytes());
        w.extend_from_slice(b"data");
        w.extend_from_slice(&data_len.to_le_bytes());
        for s in &self.samples {
            let v = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
            w.extend_from_slice(&v.to_le_bytes());
        }
        w
    }
}

struct Tune {
    load: u16,
    data: Vec<u8>,
    init: u16,
    play: u16,
    cia_speed: bool,
}

fn run_tune(t: &Tune, song: u8, frames: u32, is_8580: bool, mute: [bool; 3]) -> RenderResult {
    let mut c64 = C64 { ram: vec![0; 65536], sid: Sid::new(SAMPLE_RATE, is_8580), raster: 0 };
    c64.sid.mute = mute;
    // Bouchons KERNAL : fin d'interruption standard.
    c64.ram[0xEA31..0xEA34].copy_from_slice(&[0x4C, 0x81, 0xEA]);
    c64.ram[0xEA81..0xEA87].copy_from_slice(&[0x68, 0xA8, 0x68, 0xAA, 0x68, 0x40]);
    c64.ram[0xFFFE] = 0x48;
    c64.ram[0xFFFF] = 0xFF;
    c64.ram[0xFF48..0xFF4B].copy_from_slice(&[0x6C, 0x14, 0x03]); // JMP ($0314)
    c64.ram[0x0314] = 0x31;
    c64.ram[0x0315] = 0xEA;
    c64.ram[0x01] = 0x37;
    let end = (t.load as usize + t.data.len()).min(65536);
    c64.ram[t.load as usize..end].copy_from_slice(&t.data[..end - t.load as usize]);

    let mut cpu = Cpu::new();
    cpu.call(&mut c64, t.init, song, 5_000_000);

    let mut samples = Vec::with_capacity(frames as usize * 900);
    let mut dump = Vec::with_capacity(frames as usize * FRAME_DUMP);
    for _ in 0..frames {
        if t.play != 0 {
            cpu.call(&mut c64, t.play, 0, 60_000);
        } else {
            let kernal = c64.ram[0x01] & 0x02 != 0;
            if kernal {
                let v = c64.ram[0x0314] as u16 | ((c64.ram[0x0315] as u16) << 8);
                cpu.call_irq(&mut c64, v, true, 60_000);
            } else {
                let v = c64.ram[0xFFFE] as u16 | ((c64.ram[0xFFFF] as u16) << 8);
                cpu.call_irq(&mut c64, v, false, 60_000);
            }
        }
        let mut frame_cycles = FRAME_CYCLES;
        if t.cia_speed {
            let timer = c64.ram[0xDC04] as u32 | ((c64.ram[0xDC05] as u32) << 8);
            if timer > 1000 {
                frame_cycles = timer + 1;
            }
        }
        dump.extend_from_slice(&c64.sid.regs[0..25]);
        for v in 0..3 {
            dump.push(c64.sid.env(v));
        }
        c64.sid.run(frame_cycles, &mut samples);
    }
    RenderResult { samples, dump, frames, data_size: t.data.len() }
}

pub fn render_project(p: &Project, mute: [bool; 3]) -> Result<RenderResult, String> {
    let img: PlayerImage = build_player(p, mute)?;
    let tune = Tune { load: img.load, data: img.data, init: img.init, play: img.play, cia_speed: false };
    Ok(run_tune(&tune, 0, p.length.max(1), p.is_8580(), [false; 3]))
}

#[derive(Serialize)]
pub struct SidInfo {
    pub kind: String,
    pub version: u16,
    pub name: String,
    pub author: String,
    pub released: String,
    pub songs: u16,
    pub start_song: u16,
    pub load: u16,
    pub init: u16,
    pub play: u16,
    pub size: usize,
    pub model: String,
    pub clock: String,
}

fn be16(b: &[u8], at: usize) -> u16 {
    ((b[at] as u16) << 8) | b[at + 1] as u16
}
fn cstr(b: &[u8]) -> String {
    b.iter().take_while(|&&c| c != 0).map(|&c| c as char).collect()
}

fn parse_sid(bytes: &[u8]) -> Result<(SidInfo, Tune, u32), String> {
    if bytes.len() < 0x76 + 2 || !(bytes.starts_with(b"PSID") || bytes.starts_with(b"RSID")) {
        return Err("Ce n'est pas un fichier .sid (PSID/RSID).".into());
    }
    let version = be16(bytes, 4);
    let offset = be16(bytes, 6) as usize;
    let mut load = be16(bytes, 8);
    let init = be16(bytes, 0x0A);
    let play = be16(bytes, 0x0C);
    let songs = be16(bytes, 0x0E).max(1);
    let start_song = be16(bytes, 0x10).max(1);
    let speed = u32::from_be_bytes([bytes[0x12], bytes[0x13], bytes[0x14], bytes[0x15]]);
    let flags = if version >= 2 && bytes.len() > 0x78 { be16(bytes, 0x76) } else { 0 };
    if offset > bytes.len() {
        return Err("En-tête SID corrompu.".into());
    }
    let mut data = &bytes[offset..];
    if load == 0 {
        if data.len() < 2 {
            return Err("Données SID manquantes.".into());
        }
        load = data[0] as u16 | ((data[1] as u16) << 8);
        data = &data[2..];
    }
    let init = if init == 0 { load } else { init };
    let model = match (flags >> 4) & 3 {
        2 => "8580",
        3 => "6581/8580",
        1 => "6581",
        _ => "inconnu",
    };
    let clock = match (flags >> 2) & 3 {
        2 => "NTSC",
        3 => "PAL/NTSC",
        1 => "PAL",
        _ => "inconnu",
    };
    let info = SidInfo {
        kind: String::from_utf8_lossy(&bytes[0..4]).into(),
        version,
        name: cstr(&bytes[0x16..0x36]),
        author: cstr(&bytes[0x36..0x56]),
        released: cstr(&bytes[0x56..0x76]),
        songs,
        start_song,
        load,
        init,
        play,
        size: data.len(),
        model: model.into(),
        clock: clock.into(),
    };
    let tune = Tune { load, data: data.to_vec(), init, play, cia_speed: false };
    Ok((info, tune, speed))
}

pub fn sid_info(bytes: &[u8]) -> Result<SidInfo, String> {
    parse_sid(bytes).map(|r| r.0)
}

pub fn render_sid_file(bytes: &[u8], song: u16, seconds: u32, is_8580: Option<bool>) -> Result<RenderResult, String> {
    let (info, mut tune, speed) = parse_sid(bytes)?;
    let song = song.clamp(1, info.songs);
    let bit = (song - 1).min(31);
    tune.cia_speed = speed & (1 << bit) != 0;
    let frames = (seconds.clamp(1, 900) as f64 * crate::model::FRAME_RATE) as u32;
    let chip = is_8580.unwrap_or(info.model == "8580");
    Ok(run_tune(&tune, (song - 1) as u8, frames, chip, [false; 3]))
}
