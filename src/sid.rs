//! Synthèse SID (MOS 6581 / 8580) : oscillateurs 24 bits, bruit LFSR,
//! enveloppes ADSR fidèles (y compris le bogue de délai), sync, modulation
//! en anneau et filtre multimode à variables d'état. Suréchantillonnage x4.

use crate::model::PAL_CLOCK;

const RATE_PERIOD: [i32; 16] = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
const OVERSAMPLE: usize = 4;

#[derive(Clone, Copy, PartialEq)]
enum EnvState {
    Attack,
    DecaySustain,
    Release,
}

#[derive(Clone)]
struct Voice {
    acc: u32,
    freq: u16,
    pw: u16,
    ctrl: u8,
    ad: u8,
    sr: u8,
    lfsr: u32,
    env: u8,
    state: EnvState,
    rate_cnt: i32,
    exp_cnt: u8,
    msb_rose: bool,
}

impl Voice {
    fn new() -> Self {
        Voice {
            acc: 0,
            freq: 0,
            pw: 0,
            ctrl: 0,
            ad: 0,
            sr: 0,
            lfsr: 0x7FFFF8,
            env: 0,
            state: EnvState::Release,
            rate_cnt: 0,
            exp_cnt: 0,
            msb_rose: false,
        }
    }

    fn period(&self) -> i32 {
        let r = match self.state {
            EnvState::Attack => self.ad >> 4,
            EnvState::DecaySustain => self.ad & 0x0F,
            EnvState::Release => self.sr & 0x0F,
        };
        RATE_PERIOD[r as usize]
    }

    /// Changement de taux : reproduit le bogue ADSR (le compteur doit
    /// déborder à $7FFF s'il a déjà dépassé la nouvelle période).
    fn rate_changed(&mut self) {
        if self.rate_cnt >= self.period() {
            self.rate_cnt -= 0x8000;
        }
    }

    fn set_ctrl(&mut self, v: u8) {
        let gate_was = self.ctrl & 1;
        self.ctrl = v;
        if v & 0x08 != 0 {
            self.acc = 0;
            self.lfsr = 0x7FFFF8;
        }
        if gate_was == 0 && v & 1 != 0 {
            self.state = EnvState::Attack;
            self.rate_changed();
        } else if gate_was != 0 && v & 1 == 0 {
            self.state = EnvState::Release;
            self.rate_changed();
        }
    }

    fn clock_env(&mut self, cycles: i32) {
        self.rate_cnt += cycles;
        loop {
            let period = self.period();
            if self.rate_cnt < period {
                break;
            }
            self.rate_cnt -= period;
            if self.state == EnvState::Attack {
                self.exp_cnt = 0;
                if self.env == 0xFF {
                    self.state = EnvState::DecaySustain;
                    continue;
                }
                self.env = self.env.saturating_add(1);
                if self.env == 0xFF {
                    self.state = EnvState::DecaySustain;
                }
                continue;
            }
            let exp_period = match self.env {
                0x5D..=0xFF => 1,
                0x36..=0x5C => 2,
                0x1A..=0x35 => 4,
                0x0E..=0x19 => 8,
                0x06..=0x0D => 16,
                _ => 30,
            };
            self.exp_cnt += 1;
            if self.exp_cnt < exp_period {
                continue;
            }
            self.exp_cnt = 0;
            match self.state {
                EnvState::DecaySustain => {
                    let sus = (self.sr >> 4) * 0x11;
                    if self.env > sus {
                        self.env -= 1;
                    }
                }
                EnvState::Release => {
                    if self.env > 0 {
                        self.env -= 1;
                    }
                }
                EnvState::Attack => {}
            }
        }
    }

    fn noise_out(&self) -> u32 {
        let r = self.lfsr;
        (((r & 0x100000) >> 9)
            | ((r & 0x040000) >> 8)
            | ((r & 0x004000) >> 5)
            | ((r & 0x000800) >> 3)
            | ((r & 0x000200) >> 2)
            | ((r & 0x000020) << 1)
            | ((r & 0x000004) << 3)
            | ((r & 0x000001) << 4))
            << 4
    }

    /// Sortie de forme d'onde 12 bits.
    fn wave_out(&self, ring_src_acc: u32) -> u32 {
        let sel = self.ctrl >> 4;
        if sel == 0 {
            return 0x800;
        }
        let mut out = 0xFFF;
        if sel & 1 != 0 {
            let msb = if self.ctrl & 0x04 != 0 { (self.acc ^ ring_src_acc) & 0x800000 } else { self.acc & 0x800000 };
            let t = if msb != 0 { !self.acc } else { self.acc };
            out &= (t >> 11) & 0xFFF;
        }
        if sel & 2 != 0 {
            out &= self.acc >> 12;
        }
        if sel & 4 != 0 {
            out &= if (self.acc >> 12) >= self.pw as u32 { 0xFFF } else { 0 };
        }
        if sel & 8 != 0 {
            out &= self.noise_out();
        }
        out
    }
}

pub struct Sid {
    v: [Voice; 3],
    pub regs: [u8; 32],
    fc: u16,
    res: u8,
    filt: u8,
    mode_vol: u8,
    is_8580: bool,
    // filtre
    lp: f32,
    bp: f32,
    hp: f32,
    // post-traitement
    dc: f32,
    dc_prev: f32,
    lpf: f32,
    cycles_per_sample: f64,
    budget: f64,
    sub_frac: f64,
    pub sample_rate: u32,
    w0: f32,
    damp: f32,
    filter_dirty: bool,
    pub mute: [bool; 3],
}

impl Sid {
    pub fn new(sample_rate: u32, is_8580: bool) -> Self {
        let mut s = Sid {
            v: [Voice::new(), Voice::new(), Voice::new()],
            regs: [0; 32],
            fc: 0,
            res: 0,
            filt: 0,
            mode_vol: 0,
            is_8580,
            lp: 0.0,
            bp: 0.0,
            hp: 0.0,
            dc: 0.0,
            dc_prev: 0.0,
            lpf: 0.0,
            cycles_per_sample: PAL_CLOCK / sample_rate as f64,
            budget: 0.0,
            sub_frac: 0.0,
            sample_rate,
            w0: 0.0,
            damp: 1.4,
            filter_dirty: true,
            mute: [false; 3],
        };
        s.update_filter();
        s
    }

    pub fn write(&mut self, reg: u8, val: u8) {
        let reg = reg & 0x1F;
        self.regs[reg as usize] = val;
        if reg < 21 {
            let vi = (reg / 7) as usize;
            let v = &mut self.v[vi];
            match reg % 7 {
                0 => v.freq = (v.freq & 0xFF00) | val as u16,
                1 => v.freq = (v.freq & 0x00FF) | ((val as u16) << 8),
                2 => v.pw = (v.pw & 0x0F00) | val as u16,
                3 => v.pw = (v.pw & 0x00FF) | (((val & 0x0F) as u16) << 8),
                4 => v.set_ctrl(val),
                5 => {
                    v.ad = val;
                    v.rate_changed();
                }
                _ => {
                    v.sr = val;
                    v.rate_changed();
                }
            }
            return;
        }
        match reg {
            21 => self.fc = (self.fc & 0x7F8) | (val & 7) as u16,
            22 => self.fc = (self.fc & 7) | ((val as u16) << 3),
            23 => {
                self.res = val >> 4;
                self.filt = val & 0x0F;
            }
            24 => self.mode_vol = val,
            _ => {}
        }
        self.filter_dirty = true;
    }

    pub fn read(&mut self, reg: u8) -> u8 {
        match reg & 0x1F {
            0x1B => (self.v[2].wave_out(self.v[1].acc) >> 4) as u8,
            0x1C => self.v[2].env,
            0x19 | 0x1A => 0xFF,
            _ => 0,
        }
    }

    pub fn env(&self, v: usize) -> u8 {
        self.v[v].env
    }

    fn update_filter(&mut self) {
        let fs = (self.sample_rate as usize * OVERSAMPLE) as f32;
        let x = self.fc as f32 / 2047.0;
        let fc_hz = if self.is_8580 {
            30.0 + x * 12000.0
        } else {
            // courbe non linéaire typique du 6581
            200.0 + 15000.0 * x.powf(1.85) + 1200.0 * x * x * x * x * x * x * x * x
        };
        let fc_hz = fc_hz.min(fs * 0.22);
        self.w0 = 2.0 * (std::f32::consts::PI * fc_hz / fs).sin();
        let q = if self.is_8580 { 0.707 + 1.3 * self.res as f32 / 15.0 } else { 0.707 + 2.2 * self.res as f32 / 15.0 };
        self.damp = 1.0 / q;
        self.filter_dirty = false;
    }

    fn clock_sub(&mut self, n: u32) -> f32 {
        // oscillateurs
        let mut rose = [false; 3];
        for (i, v) in self.v.iter_mut().enumerate() {
            if v.ctrl & 0x08 != 0 {
                v.acc = 0;
            } else {
                let old = v.acc;
                let delta = v.freq as u32 * n;
                v.acc = (v.acc + delta) & 0xFFFFFF;
                rose[i] = (old & 0x800000) == 0 && (v.acc & 0x800000) != 0;
                // le LFSR avance à chaque front montant du bit 19
                let a = old as i64 - 0x80000;
                let b = a + delta as i64;
                let steps = (b >> 20) - (a >> 20);
                for _ in 0..steps.clamp(0, 4) {
                    let bit = ((v.lfsr >> 22) ^ (v.lfsr >> 17)) & 1;
                    v.lfsr = ((v.lfsr << 1) | bit) & 0x7FFFFF;
                }
            }
            v.msb_rose = rose[i];
            v.clock_env(n as i32);
        }
        // sync dur : voix 0 <- 2, 1 <- 0, 2 <- 1
        for i in 0..3 {
            let src = (i + 2) % 3;
            if self.v[i].ctrl & 0x02 != 0 && rose[src] {
                self.v[i].acc = 0;
            }
        }
        // mixage
        let mut direct = 0.0f32;
        let mut filtered = 0.0f32;
        for i in 0..3 {
            let src = (i + 2) % 3;
            let w = self.v[i].wave_out(self.v[src].acc) as f32;
            let out = (w - 2048.0) / 2048.0 * (self.v[i].env as f32 / 255.0);
            if self.mute[i] {
                continue;
            }
            if self.filt & (1 << i) != 0 {
                filtered += out;
            } else if !(i == 2 && self.mode_vol & 0x80 != 0) {
                direct += out;
            }
        }
        if self.filter_dirty {
            self.update_filter();
        }
        // filtre à variables d'état (Chamberlin)
        let input = filtered * 0.7;
        self.hp = input - self.lp - self.damp * self.bp;
        self.bp += self.w0 * self.hp;
        self.lp += self.w0 * self.bp;
        if !self.is_8580 {
            // légère saturation, caractéristique du 6581
            self.bp = self.bp.clamp(-3.0, 3.0);
            self.bp -= self.bp * self.bp * self.bp * 0.015;
        }
        let mut f = 0.0;
        if self.mode_vol & 0x10 != 0 {
            f += self.lp;
        }
        if self.mode_vol & 0x20 != 0 {
            f += self.bp;
        }
        if self.mode_vol & 0x40 != 0 {
            f += self.hp;
        }
        let vol = (self.mode_vol & 0x0F) as f32 / 15.0;
        (direct * 0.7 + f) * vol
    }

    /// Produit les échantillons correspondant à `cycles` cycles d'horloge.
    pub fn run(&mut self, cycles: u32, out: &mut Vec<f32>) {
        self.budget += cycles as f64;
        let cps = self.cycles_per_sample;
        let sub = cps / OVERSAMPLE as f64;
        let a_lp = 1.0 - (-2.0 * std::f32::consts::PI * 15000.0 / self.sample_rate as f32).exp();
        while self.budget >= cps {
            self.budget -= cps;
            let mut acc = 0.0;
            for _ in 0..OVERSAMPLE {
                self.sub_frac += sub;
                let n = self.sub_frac as u32;
                self.sub_frac -= n as f64;
                acc += self.clock_sub(n);
            }
            let x = acc / OVERSAMPLE as f32;
            // filtre de sortie (passe-bas ~15 kHz + suppression du continu)
            self.lpf += a_lp * (x - self.lpf);
            let y = self.lpf - self.dc_prev + 0.9995 * self.dc;
            self.dc_prev = self.lpf;
            self.dc = y;
            out.push(y * 0.34);
        }
    }
}
