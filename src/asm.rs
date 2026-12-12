//! Mini-assembleur 6502 en une passe avec résolution des étiquettes.

use crate::ops::{encode, Mn, Mode};
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub enum R {
    N(u16),
    L(String, i32),
}

pub fn l(name: &str) -> R {
    R::L(name.to_string(), 0)
}
pub fn lo(name: &str, off: i32) -> R {
    R::L(name.to_string(), off)
}

#[allow(dead_code)]
#[derive(Clone, Debug)]
pub enum Arg {
    Imp,
    Acc,
    Imm(u8),
    Zp(u8),
    Zpx(u8),
    Zpy(u8),
    Indx(u8),
    Indy(u8),
    A(R),
    X(R),
    Y(R),
    Ind(R),
    Br(String),
}

pub fn br(name: &str) -> Arg {
    Arg::Br(name.to_string())
}

enum Fix {
    Word(usize, R),
    Lo(usize, R),
    Hi(usize, R),
    Rel(usize, String),
}

pub struct Asm {
    pub org: u16,
    pub code: Vec<u8>,
    labels: HashMap<String, u16>,
    fixes: Vec<Fix>,
}

impl Asm {
    pub fn new(org: u16) -> Self {
        Asm { org, code: Vec::new(), labels: HashMap::new(), fixes: Vec::new() }
    }

    pub fn pc(&self) -> u16 {
        self.org.wrapping_add(self.code.len() as u16)
    }

    pub fn label(&mut self, name: &str) {
        let pc = self.pc();
        if self.labels.insert(name.to_string(), pc).is_some() {
            panic!("étiquette dupliquée : {name}");
        }
    }

    pub fn byte(&mut self, b: u8) {
        self.code.push(b);
    }
    pub fn bytes(&mut self, b: &[u8]) {
        self.code.extend_from_slice(b);
    }
    pub fn byte_lo(&mut self, r: R) {
        self.fixes.push(Fix::Lo(self.code.len(), r));
        self.code.push(0);
    }
    pub fn byte_hi(&mut self, r: R) {
        self.fixes.push(Fix::Hi(self.code.len(), r));
        self.code.push(0);
    }

    pub fn op(&mut self, mn: Mn, arg: Arg) {
        let mode = match &arg {
            Arg::Imp => Mode::Imp,
            Arg::Acc => Mode::Acc,
            Arg::Imm(_) => Mode::Imm,
            Arg::Zp(_) => Mode::Zp,
            Arg::Zpx(_) => Mode::Zpx,
            Arg::Zpy(_) => Mode::Zpy,
            Arg::Indx(_) => Mode::Indx,
            Arg::Indy(_) => Mode::Indy,
            Arg::A(_) => Mode::Abs,
            Arg::X(_) => Mode::Absx,
            Arg::Y(_) => Mode::Absy,
            Arg::Ind(_) => Mode::Ind,
            Arg::Br(_) => Mode::Rel,
        };
        let opc = encode(mn, mode).unwrap_or_else(|| panic!("mode {mode:?} invalide pour {mn:?}"));
        self.code.push(opc);
        match arg {
            Arg::Imp | Arg::Acc => {}
            Arg::Imm(v) | Arg::Zp(v) | Arg::Zpx(v) | Arg::Zpy(v) | Arg::Indx(v) | Arg::Indy(v) => self.code.push(v),
            Arg::A(r) | Arg::X(r) | Arg::Y(r) | Arg::Ind(r) => {
                self.fixes.push(Fix::Word(self.code.len(), r));
                self.code.extend_from_slice(&[0, 0]);
            }
            Arg::Br(name) => {
                self.fixes.push(Fix::Rel(self.code.len(), name));
                self.code.push(0);
            }
        }
    }

    fn resolve(&self, r: &R) -> u16 {
        match r {
            R::N(n) => *n,
            R::L(name, off) => {
                let base = *self.labels.get(name).unwrap_or_else(|| panic!("étiquette inconnue : {name}"));
                (base as i32 + off) as u16
            }
        }
    }

    pub fn finish(mut self) -> Vec<u8> {
        let fixes = std::mem::take(&mut self.fixes);
        for f in fixes {
            match f {
                Fix::Word(at, r) => {
                    let v = self.resolve(&r);
                    self.code[at] = v as u8;
                    self.code[at + 1] = (v >> 8) as u8;
                }
                Fix::Lo(at, r) => self.code[at] = self.resolve(&r) as u8,
                Fix::Hi(at, r) => self.code[at] = (self.resolve(&r) >> 8) as u8,
                Fix::Rel(at, name) => {
                    let target = self.resolve(&R::L(name.clone(), 0)) as i32;
                    let from = self.org as i32 + at as i32 + 1;
                    let d = target - from;
                    if !(-128..=127).contains(&d) {
                        panic!("branchement hors de portée vers {name} ({d})");
                    }
                    self.code[at] = d as i8 as u8;
                }
            }
        }
        self.code
    }
}
