# MIDI2SID — studio SID pour Commodore 64

Application web en Rust qui convertit des fichiers MIDI en musique SID (C64),
avec mapping des canaux vers les 3 voix, instruments emblématiques, écoute,
piano roll et export `.sid` / `.wav`.

## Lancer

```powershell
cargo run --release
```

Puis ouvrir <http://127.0.0.1:8064> (port modifiable avec la variable `PORT`).

L'interface est disponible en français et en anglais (sélecteur **FR / EN** en
haut à droite, mémorisé dans le navigateur ; par défaut selon la langue du
navigateur). Les traductions sont dans `web/js/i18n.js`.

Conversion en ligne de commande (mapping automatique) :

```powershell
cargo run --release -- convert morceau.mid morceau.sid morceau.wav
```

## Fonctionnement

| Module | Rôle |
|---|---|
| `src/midi.rs` | lecture SMF (format 0/1, carte des tempos), notes converties en trames PAL (50,12 Hz) |
| `src/arrange.rs` | canaux MIDI → 3 voix monophoniques (dernière note, plus aiguë, plus grave, ou arpège d'accords), kit de batterie GM automatique |
| `src/player.rs` | player 6502 généré par un mini-assembleur (`src/asm.rs`) : tables d'ondes, PWM, vibrato, filtre, arpèges, hard restart ; construction du fichier PSID v2 |
| `src/cpu.rs` | émulateur 6502 (officiels + illégaux courants) |
| `src/sid.rs` | synthèse SID 6581/8580 : oscillateurs 24 bits, LFSR, ADSR (y compris le bogue de délai), sync, ring, filtre multimode, suréchantillonnage x4 |
| `src/render.rs` | exécute le programme C64 trame par trame → audio + journal des registres ; lit aussi les `.sid` externes |
| `web/` | interface (JS sans dépendances) : mapping par glisser-déposer, piano roll canvas, éditeur d'instruments, oscilloscopes, registres |

L'écoute dans l'éditeur exécute **le même code 6502** que celui exporté dans le
`.sid` : ce que vous entendez est ce que jouera un vrai C64 (à l'émulation près).

Le `.sid` est chargé en `$1000` (init `$1000`, play `$1003`, 50 Hz) et peut
occuper jusqu'à `$CFFF`.

## Application desktop

Le site et l'application partagent **le même code** : l'application ouvre l'interface `web/`
dans une fenêtre native (WebView2 sous Windows) et embarque le même serveur Rust.

```
cargo run --release --features desktop --bin midi2sid-desktop
```

L'exécutable `target/release/midi2sid-desktop.exe` est autonome : en dehors du dossier du
projet, les fichiers de `web/` sont embarqués dedans (en développement, ils sont lus sur le disque,
donc une modification de `web/` s'applique au site comme à l'application).

Enregistrement des projets (fichiers `.m2s`) :

| | Application | Site (Chrome / Edge) | Autres navigateurs |
|---|---|---|---|
| Enregistrer (Ctrl+S) | réécrit le fichier ouvert | réécrit le fichier ouvert | téléchargement |
| Enregistrer sous (Ctrl+Maj+S) | dialogue natif | dialogue du navigateur | téléchargement |
| Ouvrir (Ctrl+Maj+O) | dialogue natif + fichiers récents | dialogue du navigateur | sélecteur de fichier |
