//! Émulateur 6502 minimal (instructions officielles + illégales courantes)
//! avec un bus mémoire C64 simplifié : 64 Ko de RAM et le SID en $D400.

use crate::ops::{decode_table, Mn, Mode};

pub trait Bus {
    fn read(&mut self, addr: u16) -> u8;
    fn write(&mut self, addr: u16, val: u8);
}

const C: u8 = 0x01;
const Z: u8 = 0x02;
const I: u8 = 0x04;
const D: u8 = 0x08;
const B: u8 = 0x10;
const U: u8 = 0x20;
const V: u8 = 0x40;
const N: u8 = 0x80;

pub struct Cpu {
    pub a: u8,
    pub x: u8,
    pub y: u8,
    pub sp: u8,
    pub p: u8,
    pub pc: u16,
    pub jammed: bool,
    table: [(Mn, Mode, u8); 256],
}

impl Default for Cpu {
    fn default() -> Self {
        Self::new()
    }
}

impl Cpu {
    pub fn new() -> Self {
        Cpu { a: 0, x: 0, y: 0, sp: 0xFF, p: U | I, pc: 0, jammed: false, table: decode_table() }
    }

    fn push<M: Bus>(&mut self, m: &mut M, v: u8) {
        m.write(0x100 | self.sp as u16, v);
        self.sp = self.sp.wrapping_sub(1);
    }
    fn pull<M: Bus>(&mut self, m: &mut M) -> u8 {
        self.sp = self.sp.wrapping_add(1);
        m.read(0x100 | self.sp as u16)
    }
    fn nz(&mut self, v: u8) {
        self.p &= !(N | Z);
        if v == 0 {
            self.p |= Z;
        }
        self.p |= v & N;
    }
    fn flag(&mut self, f: u8, on: bool) {
        if on {
            self.p |= f
        } else {
            self.p &= !f
        }
    }

    /// Appelle une sous-routine (JSR simulé) et exécute jusqu'au retour.
    /// Renvoie le nombre de cycles consommés.
    pub fn call<M: Bus>(&mut self, m: &mut M, addr: u16, a: u8, max_cycles: u32) -> u32 {
        self.a = a;
        self.x = 0;
        self.y = 0;
        self.sp = 0xFF;
        // adresse de retour = $0000 (sentinelle)
        self.push(m, 0xFF);
        self.push(m, 0xFF);
        self.pc = addr;
        self.run_until_sentinel(m, max_cycles)
    }

    /// Simule une interruption IRQ via le vecteur donné, terminée par RTI.
    pub fn call_irq<M: Bus>(&mut self, m: &mut M, addr: u16, kernal_style: bool, max_cycles: u32) -> u32 {
        self.sp = 0xFF;
        self.push(m, 0x00);
        self.push(m, 0x00);
        self.push(m, self.p & !B);
        if kernal_style {
            // Le KERNAL empile A, X, Y avant de sauter via ($0314).
            self.push(m, self.a);
            self.push(m, self.x);
            self.push(m, self.y);
        }
        self.p |= I;
        self.pc = addr;
        self.run_until_sentinel(m, max_cycles)
    }

    fn run_until_sentinel<M: Bus>(&mut self, m: &mut M, max_cycles: u32) -> u32 {
        let mut cyc = 0;
        self.jammed = false;
        while self.pc != 0x0000 && cyc < max_cycles && !self.jammed {
            cyc += self.step(m) as u32;
        }
        cyc
    }

    fn rd16<M: Bus>(m: &mut M, a: u16) -> u16 {
        m.read(a) as u16 | ((m.read(a.wrapping_add(1)) as u16) << 8)
    }
    fn rd16_zp<M: Bus>(m: &mut M, a: u8) -> u16 {
        m.read(a as u16) as u16 | ((m.read(a.wrapping_add(1) as u16) as u16) << 8)
    }

    fn adc(&mut self, v: u8) {
        let c = (self.p & C) as u16;
        if self.p & D != 0 {
            let mut lo = (self.a & 0x0F) as u16 + (v & 0x0F) as u16 + c;
            let mut hi = (self.a >> 4) as u16 + (v >> 4) as u16;
            if lo > 9 {
                lo += 6;
                hi += 1;
            }
            let bin = self.a as u16 + v as u16 + c;
            self.flag(Z, bin & 0xFF == 0);
            self.flag(N, hi & 0x08 != 0);
            self.flag(V, ((self.a ^ v) & 0x80 == 0) && (((hi << 4) as u8 ^ self.a) & 0x80 != 0));
            if hi > 9 {
                hi += 6;
            }
            self.flag(C, hi > 15);
            self.a = (((hi << 4) | (lo & 0x0F)) & 0xFF) as u8;
        } else {
            let r = self.a as u16 + v as u16 + c;
            self.flag(C, r > 0xFF);
            self.flag(V, (!(self.a ^ v) & (self.a ^ r as u8) & 0x80) != 0);
            self.a = r as u8;
            self.nz(self.a);
        }
    }
    fn sbc(&mut self, v: u8) {
        if self.p & D != 0 {
            let c = 1 - (self.p & C) as i16;
            let bin = self.a as i16 - v as i16 - c;
            let mut lo = (self.a & 0x0F) as i16 - (v & 0x0F) as i16 - c;
            let mut hi = (self.a >> 4) as i16 - (v >> 4) as i16;
            if lo < 0 {
                lo -= 6;
                hi -= 1;
            }
            if hi < 0 {
                hi -= 6;
            }
            self.flag(C, bin >= 0);
            self.flag(V, ((self.a ^ v) & (self.a ^ bin as u8) & 0x80) != 0);
            self.nz(bin as u8);
            self.a = (((hi << 4) | (lo & 0x0F)) & 0xFF) as u8;
        } else {
            self.adc(!v);
        }
    }
    fn cmp(&mut self, r: u8, v: u8) {
        let t = r.wrapping_sub(v);
        self.flag(C, r >= v);
        self.nz(t);
    }

    pub fn step<M: Bus>(&mut self, m: &mut M) -> u8 {
        let opc = m.read(self.pc);
        let (mn, mode, cyc) = self.table[opc as usize];
        let pc1 = self.pc.wrapping_add(1);
        // Résolution de l'adresse effective
        let addr: u16 = match mode {
            Mode::Imp | Mode::Acc => 0,
            Mode::Imm => pc1,
            Mode::Zp => m.read(pc1) as u16,
            Mode::Zpx => m.read(pc1).wrapping_add(self.x) as u16,
            Mode::Zpy => m.read(pc1).wrapping_add(self.y) as u16,
            Mode::Abs => Self::rd16(m, pc1),
            Mode::Absx => Self::rd16(m, pc1).wrapping_add(self.x as u16),
            Mode::Absy => Self::rd16(m, pc1).wrapping_add(self.y as u16),
            Mode::Ind => {
                let p = Self::rd16(m, pc1);
                // bogue du 6502 : pas de franchissement de page
                let hi_addr = (p & 0xFF00) | (p.wrapping_add(1) & 0x00FF);
                m.read(p) as u16 | ((m.read(hi_addr) as u16) << 8)
            }
            Mode::Indx => {
                let z = m.read(pc1).wrapping_add(self.x);
                Self::rd16_zp(m, z)
            }
            Mode::Indy => {
                let z = m.read(pc1);
                Self::rd16_zp(m, z).wrapping_add(self.y as u16)
            }
            Mode::Rel => {
                let off = m.read(pc1) as i8;
                pc1.wrapping_add(1).wrapping_add(off as u16)
            }
        };
        self.pc = self.pc.wrapping_add(mode.len());

        macro_rules! rmw {
            ($f:expr) => {{
                if mode == Mode::Acc {
                    let v = self.a;
                    let r = $f(self, v);
                    self.a = r;
                } else {
                    let v = m.read(addr);
                    let r = $f(self, v);
                    m.write(addr, r);
                }
            }};
        }
        let asl = |c: &mut Cpu, v: u8| {
            c.flag(C, v & 0x80 != 0);
            let r = v << 1;
            c.nz(r);
            r
        };
        let lsr = |c: &mut Cpu, v: u8| {
            c.flag(C, v & 1 != 0);
            let r = v >> 1;
            c.nz(r);
            r
        };
        let rol = |c: &mut Cpu, v: u8| {
            let r = (v << 1) | (c.p & C);
            c.flag(C, v & 0x80 != 0);
            c.nz(r);
            r
        };
        let ror = |c: &mut Cpu, v: u8| {
            let r = (v >> 1) | ((c.p & C) << 7);
            c.flag(C, v & 1 != 0);
            c.nz(r);
            r
        };
        let mut extra = 0u8;
        let branch = |c: &mut Cpu, cond: bool, extra: &mut u8| {
            if cond {
                c.pc = addr;
                *extra = 1;
            }
        };

        match mn {
            Mn::ADC => {
                let v = m.read(addr);
                self.adc(v)
            }
            Mn::SBC => {
                let v = m.read(addr);
                self.sbc(v)
            }
            Mn::AND => {
                self.a &= m.read(addr);
                self.nz(self.a)
            }
            Mn::ORA => {
                self.a |= m.read(addr);
                self.nz(self.a)
            }
            Mn::EOR => {
                self.a ^= m.read(addr);
                self.nz(self.a)
            }
            Mn::ASL => rmw!(asl),
            Mn::LSR => rmw!(lsr),
            Mn::ROL => rmw!(rol),
            Mn::ROR => rmw!(ror),
            Mn::BCC => branch(self, self.p & C == 0, &mut extra),
            Mn::BCS => branch(self, self.p & C != 0, &mut extra),
            Mn::BEQ => branch(self, self.p & Z != 0, &mut extra),
            Mn::BNE => branch(self, self.p & Z == 0, &mut extra),
            Mn::BMI => branch(self, self.p & N != 0, &mut extra),
            Mn::BPL => branch(self, self.p & N == 0, &mut extra),
            Mn::BVC => branch(self, self.p & V == 0, &mut extra),
            Mn::BVS => branch(self, self.p & V != 0, &mut extra),
            Mn::BIT => {
                let v = m.read(addr);
                self.flag(Z, self.a & v == 0);
                self.p = (self.p & !(N | V)) | (v & (N | V));
            }
            Mn::BRK => {
                let ret = self.pc.wrapping_add(1);
                self.push(m, (ret >> 8) as u8);
                self.push(m, ret as u8);
                self.push(m, self.p | B | U);
                self.p |= I;
                self.pc = Self::rd16(m, 0xFFFE);
            }
            Mn::CLC => self.p &= !C,
            Mn::CLD => self.p &= !D,
            Mn::CLI => self.p &= !I,
            Mn::CLV => self.p &= !V,
            Mn::SEC => self.p |= C,
            Mn::SED => self.p |= D,
            Mn::SEI => self.p |= I,
            Mn::CMP => {
                let v = m.read(addr);
                self.cmp(self.a, v)
            }
            Mn::CPX => {
                let v = m.read(addr);
                self.cmp(self.x, v)
            }
            Mn::CPY => {
                let v = m.read(addr);
                self.cmp(self.y, v)
            }
            Mn::DEC => {
                let v = m.read(addr).wrapping_sub(1);
                m.write(addr, v);
                self.nz(v)
            }
            Mn::INC => {
                let v = m.read(addr).wrapping_add(1);
                m.write(addr, v);
                self.nz(v)
            }
            Mn::DEX => {
                self.x = self.x.wrapping_sub(1);
                self.nz(self.x)
            }
            Mn::DEY => {
                self.y = self.y.wrapping_sub(1);
                self.nz(self.y)
            }
            Mn::INX => {
                self.x = self.x.wrapping_add(1);
                self.nz(self.x)
            }
            Mn::INY => {
                self.y = self.y.wrapping_add(1);
                self.nz(self.y)
            }
            Mn::JMP => self.pc = addr,
            Mn::JSR => {
                let ret = self.pc.wrapping_sub(1);
                self.push(m, (ret >> 8) as u8);
                self.push(m, ret as u8);
                self.pc = addr;
            }
            Mn::RTS => {
                let lo = self.pull(m) as u16;
                let hi = self.pull(m) as u16;
                self.pc = ((hi << 8) | lo).wrapping_add(1);
            }
            Mn::RTI => {
                self.p = (self.pull(m) & !B) | U;
                let lo = self.pull(m) as u16;
                let hi = self.pull(m) as u16;
                self.pc = (hi << 8) | lo;
            }
            Mn::LDA => {
                self.a = m.read(addr);
                self.nz(self.a)
            }
            Mn::LDX => {
                self.x = m.read(addr);
                self.nz(self.x)
            }
            Mn::LDY => {
                self.y = m.read(addr);
                self.nz(self.y)
            }
            Mn::STA => m.write(addr, self.a),
            Mn::STX => m.write(addr, self.x),
            Mn::STY => m.write(addr, self.y),
            Mn::NOP => {}
            Mn::PHA => self.push(m, self.a),
            Mn::PHP => self.push(m, self.p | B | U),
            Mn::PLA => {
                self.a = self.pull(m);
                self.nz(self.a)
            }
            Mn::PLP => self.p = (self.pull(m) & !B) | U,
            Mn::TAX => {
                self.x = self.a;
                self.nz(self.x)
            }
            Mn::TAY => {
                self.y = self.a;
                self.nz(self.y)
            }
            Mn::TSX => {
                self.x = self.sp;
                self.nz(self.x)
            }
            Mn::TXA => {
                self.a = self.x;
                self.nz(self.a)
            }
            Mn::TXS => self.sp = self.x,
            Mn::TYA => {
                self.a = self.y;
                self.nz(self.a)
            }
            Mn::LAX => {
                self.a = m.read(addr);
                self.x = self.a;
                self.nz(self.a)
            }
            Mn::SAX => m.write(addr, self.a & self.x),
            Mn::DCP => {
                let v = m.read(addr).wrapping_sub(1);
                m.write(addr, v);
                self.cmp(self.a, v)
            }
            Mn::ISC => {
                let v = m.read(addr).wrapping_add(1);
                m.write(addr, v);
                self.sbc(v)
            }
            Mn::SLO => {
                let v = m.read(addr);
                let r = asl(self, v);
                m.write(addr, r);
                self.a |= r;
                self.nz(self.a)
            }
            Mn::RLA => {
                let v = m.read(addr);
                let r = rol(self, v);
                m.write(addr, r);
                self.a &= r;
                self.nz(self.a)
            }
            Mn::SRE => {
                let v = m.read(addr);
                let r = lsr(self, v);
                m.write(addr, r);
                self.a ^= r;
                self.nz(self.a)
            }
            Mn::RRA => {
                let v = m.read(addr);
                let r = ror(self, v);
                m.write(addr, r);
                self.adc(r)
            }
            Mn::ANC => {
                self.a &= m.read(addr);
                self.nz(self.a);
                self.flag(C, self.a & 0x80 != 0);
            }
            Mn::ALR => {
                let v = self.a & m.read(addr);
                self.a = lsr(self, v);
            }
            Mn::JAM => {
                self.jammed = true;
            }
        }
        cyc + extra
    }
}
