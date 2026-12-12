//! Table des opcodes 6502 (officiels + illégaux courants), partagée par
//! l'assembleur et l'émulateur.

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Mode {
    Imp,
    Acc,
    Imm,
    Zp,
    Zpx,
    Zpy,
    Abs,
    Absx,
    Absy,
    Ind,
    Indx,
    Indy,
    Rel,
}

impl Mode {
    pub fn len(self) -> u16 {
        match self {
            Mode::Imp | Mode::Acc => 1,
            Mode::Imm | Mode::Zp | Mode::Zpx | Mode::Zpy | Mode::Indx | Mode::Indy | Mode::Rel => 2,
            Mode::Abs | Mode::Absx | Mode::Absy | Mode::Ind => 3,
        }
    }
}

#[allow(clippy::upper_case_acronyms)]
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Mn {
    ADC, AND, ASL, BCC, BCS, BEQ, BIT, BMI, BNE, BPL, BRK, BVC, BVS, CLC, CLD, CLI, CLV, CMP, CPX,
    CPY, DEC, DEX, DEY, EOR, INC, INX, INY, JMP, JSR, LDA, LDX, LDY, LSR, NOP, ORA, PHA, PHP, PLA,
    PLP, ROL, ROR, RTI, RTS, SBC, SEC, SED, SEI, STA, STX, STY, TAX, TAY, TSX, TXA, TXS, TYA,
    // Illégaux
    LAX, SAX, DCP, ISC, SLO, RLA, SRE, RRA, ANC, ALR, JAM,
}

use Mn::*;
use Mode::*;

pub const OPS: &[(u8, Mn, Mode, u8)] = &[
    (0x69, ADC, Imm, 2), (0x65, ADC, Zp, 3), (0x75, ADC, Zpx, 4), (0x6D, ADC, Abs, 4),
    (0x7D, ADC, Absx, 4), (0x79, ADC, Absy, 4), (0x61, ADC, Indx, 6), (0x71, ADC, Indy, 5),
    (0x29, AND, Imm, 2), (0x25, AND, Zp, 3), (0x35, AND, Zpx, 4), (0x2D, AND, Abs, 4),
    (0x3D, AND, Absx, 4), (0x39, AND, Absy, 4), (0x21, AND, Indx, 6), (0x31, AND, Indy, 5),
    (0x0A, ASL, Acc, 2), (0x06, ASL, Zp, 5), (0x16, ASL, Zpx, 6), (0x0E, ASL, Abs, 6), (0x1E, ASL, Absx, 7),
    (0x90, BCC, Rel, 2), (0xB0, BCS, Rel, 2), (0xF0, BEQ, Rel, 2), (0x30, BMI, Rel, 2),
    (0xD0, BNE, Rel, 2), (0x10, BPL, Rel, 2), (0x50, BVC, Rel, 2), (0x70, BVS, Rel, 2),
    (0x24, BIT, Zp, 3), (0x2C, BIT, Abs, 4),
    (0x00, BRK, Imp, 7),
    (0x18, CLC, Imp, 2), (0xD8, CLD, Imp, 2), (0x58, CLI, Imp, 2), (0xB8, CLV, Imp, 2),
    (0xC9, CMP, Imm, 2), (0xC5, CMP, Zp, 3), (0xD5, CMP, Zpx, 4), (0xCD, CMP, Abs, 4),
    (0xDD, CMP, Absx, 4), (0xD9, CMP, Absy, 4), (0xC1, CMP, Indx, 6), (0xD1, CMP, Indy, 5),
    (0xE0, CPX, Imm, 2), (0xE4, CPX, Zp, 3), (0xEC, CPX, Abs, 4),
    (0xC0, CPY, Imm, 2), (0xC4, CPY, Zp, 3), (0xCC, CPY, Abs, 4),
    (0xC6, DEC, Zp, 5), (0xD6, DEC, Zpx, 6), (0xCE, DEC, Abs, 6), (0xDE, DEC, Absx, 7),
    (0xCA, DEX, Imp, 2), (0x88, DEY, Imp, 2),
    (0x49, EOR, Imm, 2), (0x45, EOR, Zp, 3), (0x55, EOR, Zpx, 4), (0x4D, EOR, Abs, 4),
    (0x5D, EOR, Absx, 4), (0x59, EOR, Absy, 4), (0x41, EOR, Indx, 6), (0x51, EOR, Indy, 5),
    (0xE6, INC, Zp, 5), (0xF6, INC, Zpx, 6), (0xEE, INC, Abs, 6), (0xFE, INC, Absx, 7),
    (0xE8, INX, Imp, 2), (0xC8, INY, Imp, 2),
    (0x4C, JMP, Abs, 3), (0x6C, JMP, Ind, 5), (0x20, JSR, Abs, 6),
    (0xA9, LDA, Imm, 2), (0xA5, LDA, Zp, 3), (0xB5, LDA, Zpx, 4), (0xAD, LDA, Abs, 4),
    (0xBD, LDA, Absx, 4), (0xB9, LDA, Absy, 4), (0xA1, LDA, Indx, 6), (0xB1, LDA, Indy, 5),
    (0xA2, LDX, Imm, 2), (0xA6, LDX, Zp, 3), (0xB6, LDX, Zpy, 4), (0xAE, LDX, Abs, 4), (0xBE, LDX, Absy, 4),
    (0xA0, LDY, Imm, 2), (0xA4, LDY, Zp, 3), (0xB4, LDY, Zpx, 4), (0xAC, LDY, Abs, 4), (0xBC, LDY, Absx, 4),
    (0x4A, LSR, Acc, 2), (0x46, LSR, Zp, 5), (0x56, LSR, Zpx, 6), (0x4E, LSR, Abs, 6), (0x5E, LSR, Absx, 7),
    (0xEA, NOP, Imp, 2),
    (0x09, ORA, Imm, 2), (0x05, ORA, Zp, 3), (0x15, ORA, Zpx, 4), (0x0D, ORA, Abs, 4),
    (0x1D, ORA, Absx, 4), (0x19, ORA, Absy, 4), (0x01, ORA, Indx, 6), (0x11, ORA, Indy, 5),
    (0x48, PHA, Imp, 3), (0x08, PHP, Imp, 3), (0x68, PLA, Imp, 4), (0x28, PLP, Imp, 4),
    (0x2A, ROL, Acc, 2), (0x26, ROL, Zp, 5), (0x36, ROL, Zpx, 6), (0x2E, ROL, Abs, 6), (0x3E, ROL, Absx, 7),
    (0x6A, ROR, Acc, 2), (0x66, ROR, Zp, 5), (0x76, ROR, Zpx, 6), (0x6E, ROR, Abs, 6), (0x7E, ROR, Absx, 7),
    (0x40, RTI, Imp, 6), (0x60, RTS, Imp, 6),
    (0xE9, SBC, Imm, 2), (0xE5, SBC, Zp, 3), (0xF5, SBC, Zpx, 4), (0xED, SBC, Abs, 4),
    (0xFD, SBC, Absx, 4), (0xF9, SBC, Absy, 4), (0xE1, SBC, Indx, 6), (0xF1, SBC, Indy, 5),
    (0x38, SEC, Imp, 2), (0xF8, SED, Imp, 2), (0x78, SEI, Imp, 2),
    (0x85, STA, Zp, 3), (0x95, STA, Zpx, 4), (0x8D, STA, Abs, 4), (0x9D, STA, Absx, 5),
    (0x99, STA, Absy, 5), (0x81, STA, Indx, 6), (0x91, STA, Indy, 6),
    (0x86, STX, Zp, 3), (0x96, STX, Zpy, 4), (0x8E, STX, Abs, 4),
    (0x84, STY, Zp, 3), (0x94, STY, Zpx, 4), (0x8C, STY, Abs, 4),
    (0xAA, TAX, Imp, 2), (0xA8, TAY, Imp, 2), (0xBA, TSX, Imp, 2), (0x8A, TXA, Imp, 2),
    (0x9A, TXS, Imp, 2), (0x98, TYA, Imp, 2),
    // --- illégaux courants ---
    (0xA7, LAX, Zp, 3), (0xB7, LAX, Zpy, 4), (0xAF, LAX, Abs, 4), (0xBF, LAX, Absy, 4),
    (0xA3, LAX, Indx, 6), (0xB3, LAX, Indy, 5),
    (0x87, SAX, Zp, 3), (0x97, SAX, Zpy, 4), (0x8F, SAX, Abs, 4), (0x83, SAX, Indx, 6),
    (0xC7, DCP, Zp, 5), (0xD7, DCP, Zpx, 6), (0xCF, DCP, Abs, 6), (0xDF, DCP, Absx, 7),
    (0xDB, DCP, Absy, 7), (0xC3, DCP, Indx, 8), (0xD3, DCP, Indy, 8),
    (0xE7, ISC, Zp, 5), (0xF7, ISC, Zpx, 6), (0xEF, ISC, Abs, 6), (0xFF, ISC, Absx, 7),
    (0xFB, ISC, Absy, 7), (0xE3, ISC, Indx, 8), (0xF3, ISC, Indy, 8),
    (0x07, SLO, Zp, 5), (0x17, SLO, Zpx, 6), (0x0F, SLO, Abs, 6), (0x1F, SLO, Absx, 7),
    (0x1B, SLO, Absy, 7), (0x03, SLO, Indx, 8), (0x13, SLO, Indy, 8),
    (0x27, RLA, Zp, 5), (0x37, RLA, Zpx, 6), (0x2F, RLA, Abs, 6), (0x3F, RLA, Absx, 7),
    (0x3B, RLA, Absy, 7), (0x23, RLA, Indx, 8), (0x33, RLA, Indy, 8),
    (0x47, SRE, Zp, 5), (0x57, SRE, Zpx, 6), (0x4F, SRE, Abs, 6), (0x5F, SRE, Absx, 7),
    (0x5B, SRE, Absy, 7), (0x43, SRE, Indx, 8), (0x53, SRE, Indy, 8),
    (0x67, RRA, Zp, 5), (0x77, RRA, Zpx, 6), (0x6F, RRA, Abs, 6), (0x7F, RRA, Absx, 7),
    (0x7B, RRA, Absy, 7), (0x63, RRA, Indx, 8), (0x73, RRA, Indy, 8),
    (0x0B, ANC, Imm, 2), (0x2B, ANC, Imm, 2), (0x4B, ALR, Imm, 2), (0xEB, SBC, Imm, 2),
    (0x1A, NOP, Imp, 2), (0x3A, NOP, Imp, 2), (0x5A, NOP, Imp, 2), (0x7A, NOP, Imp, 2),
    (0xDA, NOP, Imp, 2), (0xFA, NOP, Imp, 2),
    (0x80, NOP, Imm, 2), (0x82, NOP, Imm, 2), (0x89, NOP, Imm, 2), (0xC2, NOP, Imm, 2), (0xE2, NOP, Imm, 2),
    (0x04, NOP, Zp, 3), (0x44, NOP, Zp, 3), (0x64, NOP, Zp, 3),
    (0x14, NOP, Zpx, 4), (0x34, NOP, Zpx, 4), (0x54, NOP, Zpx, 4), (0x74, NOP, Zpx, 4),
    (0xD4, NOP, Zpx, 4), (0xF4, NOP, Zpx, 4),
    (0x0C, NOP, Abs, 4),
    (0x1C, NOP, Absx, 4), (0x3C, NOP, Absx, 4), (0x5C, NOP, Absx, 4), (0x7C, NOP, Absx, 4),
    (0xDC, NOP, Absx, 4), (0xFC, NOP, Absx, 4),
];

/// Table de décodage : 256 entrées (les opcodes inconnus bloquent le CPU).
pub fn decode_table() -> [(Mn, Mode, u8); 256] {
    let mut t = [(JAM, Imp, 2); 256];
    for &(op, mn, mode, cyc) in OPS {
        t[op as usize] = (mn, mode, cyc);
    }
    t
}

/// Recherche l'opcode d'une instruction (officielle en priorité).
pub fn encode(mn: Mn, mode: Mode) -> Option<u8> {
    OPS.iter().find(|o| o.1 == mn && o.2 == mode).map(|o| o.0)
}
