// Internationalisation FR / EN.
// L'interface est écrite en français ; en anglais, chaque texte affiché
// (nœuds texte, title, placeholder) est traduit à la volée par un
// MutationObserver, y compris le contenu généré dynamiquement. Les textes
// dessinés sur canvas ou passés à confirm() utilisent t().

const EN = {
  // ---- barre du haut / menus
  'MIDI2SID — Studio SID': 'MIDI2SID — SID Studio',
  'studio 6581 · 8580': 'studio 6581 · 8580',
  'Fichier': 'File',
  'Nouveau projet vide': 'New empty project',
  'Importer un MIDI…': 'Import a MIDI file…',
  'Réassigner les canaux MIDI…': 'Reassign MIDI channels…',
  'Ouvrir un projet (.json)…': 'Open a project (.json)…',
  'Enregistrer le projet': 'Save project',
  'Lecteur de fichiers .sid…': '.sid file player…',
  'Charger la démo': 'Load the demo',
  'Titre du morceau': 'Song title',
  'Début (Origine)': 'Start (Home)',
  'Lecture / pause (Espace)': 'Play / pause (Space)',
  'Stop': 'Stop',
  'Boucle (L) — Maj+glisser sur la règle pour définir la zone': 'Loop (L) — Shift+drag on the ruler to set the range',
  'Suivre la tête de lecture': 'Follow the playhead',
  'Rendu SID': 'SID render',
  'Modèle de puce SID': 'SID chip model',
  'Volume': 'Volume',
  'Exporter': 'Export',
  '— fichier PSID pour C64 / lecteurs': '— PSID file for C64 / players',
  '— audio rendu': '— rendered audio',
  '— projet éditable': '— editable project',
  'Métadonnées (auteur, année)…': 'Metadata (author, year)…',
  'Langue': 'Language',

  // ---- accueil
  'Transformez vos MIDI en': 'Turn your MIDI files into',
  'musique SID': 'SID music',
  'Assignez les canaux aux 3 voix du Commodore 64, choisissez des sons emblématiques (PWM, arpèges, basses filtrées, batterie bruitée), éditez dans le piano roll et exportez en':
    'Assign channels to the 3 voices of the Commodore 64, pick iconic sounds (PWM, arpeggios, filtered basses, noise drums), edit in the piano roll and export to',
  'Glissez un fichier .mid ici': 'Drop a .mid file here',
  'ou un .sid pour l\'écouter, ou un projet .json': 'or a .sid to listen to it, or a .json project',
  'Importer un MIDI': 'Import a MIDI file',
  'Essayer la démo': 'Try the demo',
  'Projet vide': 'Empty project',
  'Lecteur .sid': '.sid player',

  'Le studio en ligne': 'The online studio',
  'MIDI & SID': 'MIDI & SID',
  'Composez pour les 3 voix du Commodore 64, convertissez vos MIDI, écoutez et exportez en': 'Compose for the 3 voices of the Commodore 64, convert your MIDI files, listen and export to',
  'Projet en cours :': 'Current project:',
  'Reprendre →': 'Resume →',
  'Composer': 'Compose',
  'Piano roll vierge, 3 voix SID, 18 instruments prêts à jouer.': 'Blank piano roll, 3 SID voices, 18 ready-to-play instruments.',
  'Convertir un MIDI': 'Convert a MIDI file',
  'Assignez les canaux aux voix, choisissez les sons, ajustez.': 'Assign channels to voices, pick the sounds, fine-tune.',
  'Écouter des SID': 'Listen to SID files',
  'Lecteur .sid avec émulation 6502 + SID et sous-morceaux.': '.sid player with 6502 + SID emulation and subtunes.',
  'Projets récents': 'Recent projects',
  ', ou': ', or', 'ou': 'or',
  'sauvegardés dans ce navigateur': 'saved in this browser',
  'Démarrer': 'Get started',
  'Glissez un fichier ici': 'Drop a file here',
  '.mid, .sid ou projet .json': '.mid, .sid or .json project',
  '♫ Ouvrir la démo': '♫ Open the demo',
  'Accueil': 'Home',
  'studio MIDI · SID': 'MIDI · SID studio',
  '— MIDI (une piste par voix)': '— MIDI (one track per voice)',
  'Fichier MIDI exporté.': 'MIDI file exported.',
  'Retirer de la liste': 'Remove from list',
  'Aucun projet pour l\'instant. Composez ou importez un MIDI : vos projets apparaîtront ici.': 'No projects yet. Compose or import a MIDI file: your projects will show up here.',

  'Paramètres': 'Settings', 'Paramètres…': 'Settings…', 'Ctrl+,': 'Ctrl+,',
  'Nouveau projet…': 'New project…', 'Mes projets': 'My projects', '+ Nouveau projet': '+ New project',
  'Enregistrés dans ce navigateur': 'Saved in this browser',
  'Général': 'General', 'Auteur par défaut': 'Default author',
  'Nouveaux projets': 'New projects', 'Puce SID': 'SID chip',
  '6581 (son chaud, filtre doux)': '6581 (warm sound, soft filter)', '8580 (son net, filtre fort)': '8580 (clean sound, strong filter)',
  'Tempo (BPM)': 'Tempo (BPM)', 'Temps par mesure': 'Beats per bar', 'Longueur (mesures)': 'Length (bars)',
  'Éditeur': 'Editor', 'Grille par défaut': 'Default grid',
  'Suivre la tête de lecture': 'Follow the playhead', 'Afficher les autres voix': 'Show other voices',
  'Projets': 'Projects', 'Sauvegarde automatique': 'Autosave', 'Tout effacer…': 'Clear all…', 'Projets effacés.': 'Projects cleared.',
  'Effacer tous les projets enregistrés dans ce navigateur ? Cette action est définitive.': 'Delete all projects saved in this browser? This cannot be undone.',
  'Nouveau projet': 'New project', 'Composition directe pour les 3 voix du SID': 'Compose directly for the 3 SID voices',
  'Partir d\'un MIDI…': 'Start from a MIDI file…', 'Annuler': 'Cancel', 'Créer': 'Create',
  'Renommer': 'Rename', 'Exporter (.json)': 'Export (.json)', 'Nouveau nom du projet :': 'New project name:', '(copie)': '(copy)',

  'Vue : pistes MIDI (composition) ou voix SID (résultat)': 'View: MIDI tracks (composition) or SID voices (result)',
  '🎹 Pistes MIDI': '🎹 MIDI tracks', '▦ Voix SID': '▦ SID voices', 'Pistes MIDI': 'MIDI tracks',
  'Mélodie': 'Melody', 'Basse': 'Bass', 'Piste': 'Track', '— muette': '— muted',
  'Voix SID de destination': 'Target SID voice', 'Programme General MIDI': 'General MIDI program',
  'Supprimer la piste': 'Delete track', '+ Piste': '+ Track', '+ Batterie': '+ Drums',
  'Chaque piste est polyphonique. Les pistes routées vers une même voix SID y sont fusionnées (mode et instrument dans « Réglages des voix SID »).':
    'Each track is polyphonic. Tracks routed to the same SID voice are merged into it (mode and instrument in "SID voice settings").',
  '⚙ Réglages des voix SID': '⚙ SID voice settings', 'Actions': 'Actions',
  'Routage modifié': 'Routing changed', 'Piste modifiée': 'Track changed', 'Piste renommée': 'Track renamed',
  'Piste supprimée': 'Track deleted', 'Piste ajoutée': 'Track added', 'Pistes MIDI créées': 'MIDI tracks created', 'Voix SID réglées': 'SID voices set',
  'Créer des pistes MIDI à partir des 3 voix SID ? Les voix seront ensuite recalculées depuis les pistes (un instrument par voix).':
    'Create MIDI tracks from the 3 SID voices? The voices will then be recomputed from the tracks (one instrument per voice).',
  'Les voix SID ont été retouchées : toute modification des pistes MIDI les recalculera.': 'The SID voices were edited by hand: any change to the MIDI tracks will recompute them.',
  'Type': 'Type', 'Pistes MIDI → voix SID': 'MIDI tracks → SID voices', '3 voix SID directes': '3 SID voices, direct',
  'Erreur : ': 'Error: ',

  'Options d\'édition': 'Editing options', 'Zoom': 'Zoom', 'Afficher les autres pistes / voix': 'Show other tracks / voices',
  'Raccourcis clavier': 'Keyboard shortcuts', 'Panneau latéral (Tab)': 'Side panel (Tab)', 'Voix active (1, 2, 3)': 'Active voice (1, 2, 3)',
  'Instrument du crayon': 'Pencil instrument', 'Infos du morceau': 'Song info',
  'Panneau latéral': 'Side panel', 'Basculer le panneau latéral': 'Toggle the side panel',

  'Playlist': 'Playlist', 'Pattern': 'Pattern', 'Voix SID': 'SID voices', 'Patterns': 'Patterns', 'Pistes': 'Tracks',
  'Playlist (arrangement), Pattern (composition) ou Voix SID (résultat)': 'Playlist (arrangement), Pattern (composition) or SID voices (result)',
  'Nouveau': 'New', 'Nouveau pattern': 'New pattern', 'Dupliquer le pattern': 'Duplicate pattern', 'Renommer le pattern': 'Rename pattern',
  'Supprimer le pattern': 'Delete pattern', 'Longueur du pattern (mesures)': 'Pattern length (bars)', '+ Pattern': '+ Pattern',
  'Nom du pattern :': 'Pattern name:', 'Import': 'Import', 'Auto': 'Auto',
  'Clic : choisir pour la playlist · double-clic : éditer': 'Click: pick for the playlist · double-click: edit',
  'Clic dans la grille : placer · glisser : déplacer (Maj : au temps) · Alt+glisser : copier · clic droit : retirer · double-clic : éditer.':
    'Click in the grid: place · drag: move (Shift: by beat) · Alt+drag: copy · right click: remove · double-click: edit.',
  'Cliquez dans la grille pour placer le pattern sélectionné.': 'Click in the grid to place the selected pattern.',
  'Clip supprimé': 'Clip removed', 'Playlist modifiée': 'Playlist changed', 'Pattern créé': 'Pattern created', 'Pattern dupliqué': 'Pattern duplicated',
  'Pattern renommé': 'Pattern renamed', 'Pattern supprimé': 'Pattern deleted', 'Longueur du pattern': 'Pattern length',
  'Réglages des voix SID': 'SID voice settings', 'Réassigner les canaux MIDI': 'Reassign MIDI channels',
  'Arpège d\'accords': 'Chord arpeggio', 'Kit batterie automatique': 'Automatic drum kit', 'Proposition automatique': 'Auto-assign',
  'Ouvrir la démo': 'Open the demo', 'Aa': 'Aa',

  'Importer un MIDI…': 'Import a MIDI file…', 'Importer un MIDI dans un pattern…': 'Import a MIDI file into a pattern…',
  'Créer un pattern à partir d\'un fichier .mid': 'Create a pattern from a .mid file', 'MIDI importé dans un pattern': 'MIDI imported into a pattern',

  'Tempo du morceau (les notes restent sur les mêmes temps)': 'Song tempo (notes stay on the same beats)', 'Tempo modifié': 'Tempo changed',

  'Quantifier (sélection ou piste)': 'Quantize (selection or track)',

  'Cale début et durée sur la grille (Q)': 'Snaps start and length to the grid (Q)',

  'Crayon : clic pour placer. Sélection (ou Ctrl+glisser) : cadre. Maj+clic : ajouter à la sélection. Glisser : déplacer (Maj : au temps), Alt : copier. Suppr / clic droit : retirer. Ctrl+D : dupliquer. U : rendre unique. Double-clic : éditer.':
    'Pencil: click to place. Select (or Ctrl+drag): box. Shift+click: add to selection. Drag: move (Shift: by beat), Alt: copy. Del / right click: remove. Ctrl+D: duplicate. U: make unique. Double-click: edit.',
  'Clips dupliqués': 'Clips duplicated', 'Pattern rendu unique': 'Pattern made unique',

  'Raccourcis clavier…': 'Keyboard shortcuts…', 'Sur Mac, Ctrl correspond à Cmd': 'On Mac, Ctrl means Cmd', 'Rechercher un raccourci…': 'Search shortcuts…',
  'Général': 'General', 'Transport': 'Transport', 'Piano roll (Pattern et Voix SID)': 'Piano roll (Pattern and SID voices)', 'Vue': 'View',
  'Afficher cette aide': 'Show this help', 'Nouveau projet': 'New project', 'Enregistrer le projet (.json)': 'Save project (.json)',
  'Rétablir': 'Redo', 'Panneau latéral': 'Side panel', 'Échap': 'Esc', 'Fermer la fenêtre / désélectionner': 'Close dialog / deselect',
  'Clic sur la règle': 'Click on the ruler', 'Déplacer la tête de lecture': 'Move the playhead', 'Outil crayon': 'Pencil tool', 'Outil sélection': 'Select tool',
  'Transposer d\'un demi-ton': 'Transpose by a semitone', 'Maj + ↑ ↓': 'Shift + ↑ ↓', 'Transposer d\'une octave': 'Transpose by an octave',
  'Maj + ← →': 'Shift + ← →', 'Décaler d\'une trame': 'Shift by one frame', 'Double-clic (sélection)': 'Double-click (select)', 'Double-clic': 'Double-click', 'Supprimer la note': 'Delete the note',
  'Clic sur le clavier': 'Click on the keyboard', 'Écouter une note': 'Play a note',
  'Clic (crayon)': 'Click (pencil)', 'Placer le pattern choisi': 'Place the selected pattern', 'Glisser dans le vide (sélection)': 'Drag on empty space (select)',
  'Cadre de sélection': 'Selection box', 'Ajouter / retirer de la sélection': 'Add / remove from selection', 'Glisser': 'Drag', 'Déplacer (à la mesure)': 'Move (by bar)',
  'Maj + glisser': 'Shift + drag', 'Déplacer au temps': 'Move by beat', 'Copier les clips': 'Copy clips', 'Suppr / clic droit': 'Del / right click',
  'Retirer les clips': 'Remove clips', 'Dupliquer la sélection': 'Duplicate selection', '← → (Maj)': '← → (Shift)', 'Décaler d\'une mesure (d\'un temps)': 'Shift by a bar (a beat)',
  '↑ ↓': '↑ ↓', 'Changer de ligne': 'Change lane', 'U': 'U', 'Rendre unique': 'Make unique', 'Éditer le pattern': 'Edit the pattern', 'Molette': 'Wheel', 'Défilement': 'Scroll',
  '+ / −': '+ / −', 'D / B': 'D / B', 'S / V': 'S / V', 'Ctrl+Y': 'Ctrl+Y',

  'Ouvrir un projet…': 'Open project…', 'Enregistrer': 'Save', 'Enregistrer sous…': 'Save as…', 'Ctrl+Maj+O': 'Ctrl+Shift+O', 'Ctrl+Maj+S': 'Ctrl+Shift+S',
  '— projet éditable': '— editable project', 'Fichiers récents': 'Recent files', 'projets enregistrés sur cet ordinateur': 'projects saved on this computer',
  'Enregistrer le projet': 'Save project', 'Ouvrir un projet': 'Open project',

  'HH fermé': 'Closed HH', 'HH pédale': 'Pedal HH', 'HH ouvert': 'Open HH',

  '↑ ↓ (ou Maj)': '↑ ↓ (or Shift)', '← → (ou Maj)': '← → (or Shift)', 'Ctrl + ↑ ↓': 'Ctrl + ↑ ↓', 'Ctrl + ← →': 'Ctrl + ← →',
  'Transposer d\'un demi-ton (sélection, sinon toute la piste)': 'Transpose by a semitone (selection, or the whole track)', 'Transposé': 'Transposed',
  'Morceau': 'Song', 'Réglages globaux — les notes restent sur les mêmes temps': 'Global settings — notes stay on the same beats', 'Longueur (mesures)': 'Length (bars)', 'Puce SID': 'SID chip', 'Publié': 'Released', 'Appliquer': 'Apply', 'Réglages du morceau': 'Song settings', 'Réglages du morceau (tempo, mesure, longueur)': 'Song settings (tempo, time signature, length)', 'Réglages du morceau : tempo, mesure, longueur (Ctrl+I)': 'Song settings: tempo, time signature, length (Ctrl+I)', 'Réglages du morceau…': 'Song settings…',
  // ---- barre d'outils
  'Crayon (D) — cliquer pour poser, glisser pour allonger': 'Pencil (D) — click to place, drag to lengthen',
  '✎ Crayon': '✎ Pencil',
  'Sélection (S) — cadre de sélection': 'Select (S) — selection box',
  '⬚ Sélection': '⬚ Select',
  'Voix': 'Voice',
  'Instrument': 'Instrument',
  'Grille': 'Grid',
  '1/1 temps': '1/1 beat',
  'triolet': 'triplet',
  'trame (1/50 s)': 'frame (1/50 s)',
  'Accord': 'Chord',
  '— note simple —': '— single note —',
  'Majeur': 'Major',
  'Mineur': 'Minor',
  '7e': '7th',
  'Diminué': 'Diminished',
  'Quinte': 'Fifth',
  'Quinte+octave': 'Fifth+octave',
  'Octave': 'Octave',
  'Afficher les notes des autres voix': 'Show notes of the other voices',
  'autres voix': 'other voices',
  'Dézoomer (-)': 'Zoom out (-)',
  'Tout afficher': 'Fit all',
  'Zoomer (+)': 'Zoom in (+)',
  'Annuler (Ctrl+Z)': 'Undo (Ctrl+Z)',
  'Rétablir (Ctrl+Maj+Z)': 'Redo (Ctrl+Shift+Z)',
  'Raccourcis': 'Shortcuts',
  'Instruments': 'Instruments',
  'Sélection': 'Selection',
  'Registres': 'Registers',
  'Prêt.': 'Ready.',

  'Gamme': 'Scale',
  'Gamme : les rangées hors gamme sont assombries': 'Scale: rows outside the scale are darkened',
  'Détecter la tonalité d\'après les notes': 'Detect the key from the notes',
  'Chromatique (aucune)': 'Chromatic (none)',
  'Mineur naturel': 'Natural minor',
  'Mineur harmonique': 'Harmonic minor',
  'Mineur mélodique': 'Melodic minor',
  'Dorien': 'Dorian', 'Phrygien': 'Phrygian', 'Lydien': 'Lydian', 'Mixolydien': 'Mixolydian', 'Locrien': 'Locrian',
  'Pentatonique majeure': 'Major pentatonic', 'Pentatonique mineure': 'Minor pentatonic', 'Blues': 'Blues',
  'Gamme modifiée': 'Scale changed',

  // ---- panneau des voix
  'Muet (M)': 'Mute (M)',
  'Solo': 'Solo',
  '⇄ Réassigner les canaux MIDI': '⇄ Reassign MIDI channels',
  'Notes': 'Notes',
  'Durée': 'Length',
  'Mesures': 'Bars',
  'BPM grille': 'Grid BPM',
  'Mémoire C64': 'C64 memory',
  'Tempo de la grille (ne déplace pas les notes)': 'Grid tempo (does not move notes)',
  'Longueur du morceau (mesures)': 'Song length (bars)',

  // ---- sélection
  'Aucune note sélectionnée.': 'No note selected.',
  'Cliquez une note, Maj+clic pour en ajouter, ou glissez un cadre avec l\'outil Sélection. Ctrl+A sélectionne toute la voix.':
    'Click a note, Shift+click to add more, or drag a box with the Select tool. Ctrl+A selects the whole voice.',
  'Hauteurs': 'Pitches',
  'Début': 'Start',
  '(plusieurs)': '(several)',
  'Accord (arpège 50 Hz)': 'Chord (50 Hz arpeggio)',
  'L\'arpège alterne les notes de l\'accord à chaque trame : la polyphonie façon C64.':
    'The arpeggio cycles through the chord notes every frame: C64-style polyphony.',
  'Transposer': 'Transpose',
  'Durée & placement': 'Length & placement',
  'Legato': 'Legato',
  'Prolonge chaque note jusqu\'à la suivante': 'Extends each note up to the next one',
  'Quantifier': 'Quantize',
  'Cale début et durée sur la grille': 'Snaps start and length to the grid',
  'Staccato': 'Staccato',
  'Dupliquer →': 'Duplicate →',
  'Déplacer vers la voix': 'Move to voice',
  'Suppr.': 'Delete',

  // ---- registres
  'Adr.': 'Addr.',
  'Registre': 'Register',
  'Val.': 'Val.',
  'Décodé': 'Decoded',
  'CONTRÔLE': 'CONTROL',
  'FILTRE & VOLUME': 'FILTER & VOLUME',
  'Valeurs écrites par le player 6502 à chaque trame, pendant la lecture.': 'Values written by the 6502 player every frame, during playback.',

  // ---- messages d'état
  'Modifié': 'Modified',
  'Annulé': 'Undone',
  'Rétabli': 'Redone',
  'Tempo de la grille': 'Grid tempo',
  'Longueur modifiée': 'Length changed',
  'Instrument appliqué': 'Instrument applied',
  'Accord appliqué': 'Chord applied',
  'Transposé': 'Transposed',
  'Durée ÷2': 'Length ÷2',
  'Durée ×2': 'Length ×2',
  'Quantifié': 'Quantized',
  'Dupliqué': 'Duplicated',
  'Déplacé': 'Moved',
  'Note ajoutée': 'Note added',
  'Notes modifiées': 'Notes edited',
  'Notes effacées': 'Notes erased',
  'Note effacée': 'Note erased',
  'Instrument ajouté': 'Instrument added',
  'Instrument supprimé': 'Instrument deleted',
  'Projet enregistré': 'Project saved',
  'Titre modifié': 'Title changed',
  'Métadonnées': 'Metadata',
  'Rendu WAV…': 'Rendering WAV…',
  'Serveur injoignable': 'Server unreachable',
  'Projet vide créé : dessinez des notes au crayon.': 'Empty project created: draw notes with the pencil.',
  'Projet chargé.': 'Project loaded.',
  'WAV exporté.': 'WAV exported.',
  'Projet invalide': 'Invalid project',
  'Réponse de rendu invalide': 'Invalid render response',
  'Sans titre': 'Untitled',
  'Nouveau morceau': 'New song',

  // ---- aide
  'Raccourcis du piano roll': 'Piano roll shortcuts',
  'Lecture / pause': 'Play / pause', 'Espace': 'Space',
  'Retour au début': 'Back to start', 'Origine': 'Home',
  'Crayon / Sélection': 'Pencil / Select',
  'Voix active': 'Active voice',
  'Poser une note (crayon)': 'Place a note (pencil)', 'Clic': 'Click',
  'Changer la durée': 'Change length', 'Glisser bord droit': 'Drag right edge',
  'Gomme': 'Eraser', 'Clic droit (glisser)': 'Right click (drag)',
  'Dupliquer les notes': 'Duplicate notes', 'Alt + glisser': 'Alt + drag',
  'Sans grille': 'Ignore grid', 'Ctrl + glisser': 'Ctrl + drag',
  'Ajouter à la sélection': 'Add to selection', 'Maj + clic': 'Shift + click',
  'Tout sélectionner': 'Select all',
  'Copier / couper / coller (à la tête)': 'Copy / cut / paste (at playhead)',
  'Dupliquer après': 'Duplicate after',
  'Supprimer': 'Delete', 'Suppr': 'Del',
  'Transposer (octave)': 'Transpose (octave)', '↑ ↓ (Maj)': '↑ ↓ (Shift)',
  'Décaler d\'un pas de grille': 'Shift by one grid step',
  'Annuler / rétablir': 'Undo / redo', 'Ctrl+Z / Ctrl+Maj+Z': 'Ctrl+Z / Ctrl+Shift+Z',
  'Zoom horizontal': 'Horizontal zoom', 'Ctrl + molette': 'Ctrl + wheel',
  'Zoom vertical': 'Vertical zoom', 'Alt + molette': 'Alt + wheel',
  'Défilement horizontal': 'Horizontal scroll', 'Maj + molette': 'Shift + wheel',
  'Définir la boucle': 'Set loop range', 'Maj + glisser règle': 'Shift + drag ruler',
  'Boucle on/off': 'Loop on/off',
  'Muet voix active': 'Mute active voice',
  'Déplacer la vue': 'Pan the view', 'Clic molette': 'Middle click',

  // ---- métadonnées
  'Métadonnées du SID': 'SID metadata',
  '31 caractères max (en-tête PSID)': '31 characters max (PSID header)',
  'Titre': 'Title', 'Auteur': 'Author', 'Publié': 'Released',
  'Votre nom': 'Your name', '2026 Mon groupe': '2026 My group',

  // ---- lecteur SID
  'Lecteur SID': 'SID player',
  '▶ Lire': '▶ Play',
  '❚❚ Pause': '❚❚ Pause',
  'Rendu…': 'Rendering…',
  'Chargement': 'Load address',
  'Init / Play': 'Init / Play',
  'Taille': 'Size',
  'Vidéo': 'Video',
  'Auteur inconnu': 'Unknown author',
  'inconnu': 'unknown',
  'Émulation 6502 + SID intégrée. Les morceaux RSID qui dépendent finement du matériel peuvent mal sonner.':
    'Built-in 6502 + SID emulation. RSID tunes that rely on precise hardware timing may sound wrong.',

  // ---- instruments
  'Écouter (double-clic dans la liste)': 'Listen (double-click in the list)',
  '▶ Tester': '▶ Test',
  'Nouvel instrument': 'New instrument',
  '+ Nouveau': '+ New',
  'Dupliquer': 'Duplicate',
  '⧉ Dupliquer': '⧉ Duplicate',
  'Catégorie': 'Category',
  'Coupe le gate et remet l\'ADSR à zéro 2 trames avant chaque note : attaque nette et sans le bogue ADSR':
    'Closes the gate and resets the ADSR 2 frames before each note: crisp attack, no ADSR bug',
  'Hard restart (attaque nette)': 'Hard restart (crisp attack)',
  'Enveloppe ADSR': 'ADSR envelope',
  'Attaque': 'Attack', 'Déclin': 'Decay', 'Maintien': 'Sustain', 'Relâche': 'Release',
  'Table d\'ondes': 'Wave table',
  '+ Étape': '+ Step',
  'Note': 'Note',
  'Note absolue (sinon décalage relatif)': 'Absolute note (otherwise relative offset)',
  'Point de boucle': 'Loop point',
  'Note absolue 0..95 (48 = Do4)': 'Absolute note 0..95 (48 = C4)',
  'Décalage en demi-tons': 'Offset in semitones',
  'Supprimer l\'étape': 'Delete step',
  'Une étape par trame (1/50 s). Double-cliquez une ligne pour y placer la boucle ↻. Les notes absolues servent aux percussions.':
    'One step per frame (1/50 s). Double-click a row to place the loop ↻ there. Absolute notes are used for percussion.',
  'Triangle': 'Triangle', 'Dent de scie': 'Sawtooth', 'Impulsion (pulse)': 'Pulse',
  'Bruit': 'Noise', 'Synchro dure (voix précédente)': 'Hard sync (previous voice)', 'Modulation en anneau': 'Ring modulation',
  'Impulsion (PWM)': 'Pulse (PWM)',
  'Largeur': 'Width', 'Min': 'Min', 'Max': 'Max', 'Vitesse': 'Speed',
  'Vibrato': 'Vibrato', 'Profondeur': 'Depth', 'Délai': 'Delay',
  'Filtre': 'Filter', 'actif': 'on',
  'Passe-bas': 'Low-pass', 'Passe-bande': 'Band-pass', 'Passe-haut': 'High-pass',
  'Coupure': 'Cutoff', 'Résonance': 'Resonance', 'Balayage': 'Sweep',
  'Le SID n\'a qu\'un filtre : le dernier instrument filtré déclenché en impose les réglages.':
    'The SID has a single filter: the last filtered instrument triggered sets its parameters.',
  'Perso': 'Custom',

  // ---- mapping
  'Assigner les canaux MIDI aux voix SID': 'Assign MIDI channels to SID voices',
  'Canaux MIDI — glissez-les vers une voix': 'MIDI channels — drag them onto a voice',
  '3 voix du SID 6581 — monophoniques': '3 voices of the SID 6581 — monophonic',
  'Astuce C64 : mélangez batterie et basse sur une même voix pour libérer une voix. Avec « Arpège d\'accords », les accords sont joués en arpège rapide à 50 Hz, le son typique des musiques C64.':
    'C64 tip: mix drums and bass on the same voice to free up a voice. With "Chord arpeggio", chords are played as a fast 50 Hz arpeggio, the signature sound of C64 music.',
  'Écouter ce canal seul': 'Listen to this channel alone',
  'Glissez un canal ici': 'Drop a channel here',
  '(voix vide = silence)': '(empty voice = silence)',
  'Retirer': 'Remove',
  '+ Ajouter un canal…': '+ Add a channel…',
  '🥁 Kit batterie automatique': '🥁 Automatic drum kit',
  'Dernière note jouée': 'Last note played',
  'Note la plus aiguë': 'Highest note',
  'Note la plus grave': 'Lowest note',
  'Arpège d\'accords ♫': 'Chord arpeggio ♫',
  'Polyphonie → mono': 'Polyphony → mono',
  'Transposition': 'Transposition',
  '▶ Écouter la voix': '▶ Listen to voice',
  'Mélodie conseillée': 'Suggested: melody',
  'Basse conseillée': 'Suggested: bass',
  'Batterie / accords': 'Drums / chords',
  '▶ Écouter le mélange': '▶ Listen to the mix',
  '✨ Proposition automatique': '✨ Auto-assign',
  'Tout vider': 'Clear all',
  'Convertir et éditer →': 'Convert and edit →',
  'Fermer': 'Close',
  'Batterie': 'Drums',
  'percussions': 'drums',
  'mono': 'mono',

  // ---- erreurs serveur
  'Ce fichier MIDI ne contient aucune note.': 'This MIDI file contains no notes.',
  '64 instruments au maximum.': '64 instruments maximum.',
  'Tables d\'ondes trop longues (255 pas au total).': 'Wave tables too long (255 steps in total).',
  'Ce n\'est pas un fichier .sid (PSID/RSID).': 'This is not a .sid file (PSID/RSID).',
  'En-tête SID corrompu.': 'Corrupted SID header.',
  'Données SID manquantes.': 'Missing SID data.',
};

// Textes contenant des valeurs variables.
const PATTERNS = [
  [/^Projet enregistré : (.*)$/, 'Project saved: $1'],
  [/^Écriture impossible : (.*)$/, 'Cannot write file: $1'],
  [/^Lecture impossible : (.*)$/, 'Cannot read file: $1'],
  [/^(\d+) clips supprimés$/, '$1 clips deleted'],
  [/^Pattern créé : (\d+) notes, (\d+) nouvelle\(s\) piste\(s\)\.$/, 'Pattern created: $1 notes, $2 new track(s).'],
  [/^Supprimer le pattern « (.*) » et ses clips \?$/, 'Delete pattern "$1" and its clips?'],
  [/^(\d+) mes\. · (\d+) notes · ×(\d+)$/, '$1 bars · $2 notes · ×$3'],
  [/^Supprimer la piste « (.*) » et ses (\d+) notes \?$/, 'Delete track "$1" and its $2 notes?'],
  [/^(\d+) note\(s\) · (.*)$/, '$1 note(s) · $2'],
  [/^→ Voix (\d)$/, '→ Voice $1'],
  [/^Supprimer « (.*) » de vos projets \?$/, 'Delete "$1" from your projects?'],
  [/^(\S+) (.*) · (\d+) note\(s\) hors gamme$/, (m, r, s, n) => `${r} ${tr(s)} · ${n} note(s) outside the scale`],
  [/^Rendu SID en (\d+) ms$/, 'SID render in $1 ms'],
  [/^Sélection \((\d+)\)$/, 'Selection ($1)'],
  [/^(\d+) notes? · voix (\d)$/, (m, n, v) => `${n} note${n > 1 ? 's' : ''} · voice ${v}`],
  [/^(.*) \(trame (\d+)\)$/, '$1 (frame $2)'],
  [/^(\d+) trames · ([\d.]+) temps$/, '$1 frames · $2 beats'],
  [/^(\d+) note\(s\) supprimée\(s\)$/, '$1 note(s) deleted'],
  [/^(\d+) note\(s\) copiée\(s\)$/, '$1 note(s) copied'],
  [/^(\d+) note\(s\) collée\(s\)$/, '$1 note(s) pasted'],
  [/^Notes déplacées vers la voix (\d)$/, 'Notes moved to voice $1'],
  [/^rés\. (\d+) · voix (.*)$/, 'res. $1 · voices $2'],
  [/^Voix (\d)$/, 'Voice $1'],
  [/^VOIX (\d)$/, 'VOICE $1'],
  [/^Puce (\d+)$/, 'Chip $1'],
  [/^Puce : auto \((.*)\)$/, (m, a) => `Chip: auto (${tr(a)})`],
  [/^Sous-morceau (\d+)(.*)$/, 'Subtune $1$2'],
  [/^Perso : (.*)$/, 'Custom: $1'],
  [/^Programme (\d+)$/, 'Program $1'],
  [/^([\d.]+) Ko$/, '$1 KB'],
  [/^(\d+) o$/, '$1 B'],
  [/^Auteur inconnu ·\s?(.*)$/, 'Unknown author · $1'],
  [/^(.*?)canal (\d+)(?: · piste (\d+))?$/, (m, a, c, p) => `${a ? tr(a.replace(/ · $/, '')) + ' · ' : ''}channel ${c}${p ? ' · track ' + p : ''}`],
  [/^Conversion terminée : (\d+) notes sur 3 voix\.$/, 'Conversion done: $1 notes on 3 voices.'],
  [/^Fichier SID exporté \(([\d.]+) Ko\) — lisible par VICE, sidplayfp, JSIDPlay…$/, 'SID file exported ($1 KB) — playable in VICE, sidplayfp, JSIDPlay…'],
  [/^Démo introuvable : (.*)$/, (m, e) => 'Demo not found: ' + tr(e)],
  [/^Impossible d'ouvrir le projet : (.*)$/, (m, e) => 'Cannot open the project: ' + tr(e)],
  [/^Erreur : (.*)$/, (m, e) => 'Error: ' + tr(e)],
  [/^Fichier MIDI invalide : (.*)$/, 'Invalid MIDI file: $1'],
  [/^Morceau trop long pour la mémoire du C64 \((\d+) octets, max (\d+)\)\.$/, 'Song too long for C64 memory ($1 bytes, max $2).'],
  [/^« (.*) » est utilisé par (\d+) note\(s\)\. Elles passeront à l'instrument 0\. Supprimer \?$/, '"$1" is used by $2 note(s). They will switch to instrument 0. Delete?'],
];

// Noms des instruments prédéfinis (renommés lors du changement de langue).
export const PRESET_NAMES = [
  ['Lead Pulse PWM', 'PWM Pulse Lead'], ['Basse Pulse', 'Pulse Bass'], ['Basse Filtrée', 'Filtered Bass'],
  ['Arpège Accords', 'Chord Arpeggio'], ['Grosse caisse', 'Kick drum'], ['Caisse claire', 'Snare'],
  ['Charleston', 'Hi-hat'], ['Cymbale', 'Cymbal'], ['Tom', 'Tom'], ['Cuivres Saw', 'Saw Brass'],
  ['Flûte Triangle', 'Triangle Flute'], ['Sync Lead', 'Sync Lead'], ['Cloche Ring', 'Ring Bell'],
  ['Nappe PWM', 'PWM Pad'], ['Lead Octave', 'Octave Lead'], ['Carré Chiptune', 'Chiptune Square'],
  ['Basse Saw Pluck', 'Saw Pluck Bass'], ['Lead Filtre Wah', 'Wah Filter Lead'], ['Nouvel instrument', 'New instrument'],
];
const PRESET_CATS = [['Basse', 'Bass'], ['Arpège', 'Arpeggio'], ['Batterie', 'Drums'], ['Nappe', 'Pad'], ['Perso', 'Custom']];

let lang = localStorage.getItem('m2s-lang') || ((navigator.language || 'fr').toLowerCase().startsWith('fr') ? 'fr' : 'en');
export const getLang = () => lang;

/** Traduit une chaîne française (texte exact ou motif). */
export function tr(s) {
  if (lang === 'fr' || s == null) return s;
  const norm = String(s).replace(/\s+/g, ' ').trim();
  if (!norm) return s;
  let out = EN[norm];
  if (out === undefined) {
    for (const [re, rep] of PATTERNS) {
      if (re.test(norm)) { out = norm.replace(re, rep); break; }
    }
  }
  if (out === undefined) return s;
  const lead = String(s).match(/^\s*/)[0], trail = String(s).match(/\s*$/)[0];
  return lead + out + trail;
}
export const t = tr;

/** Renomme instruments prédéfinis et catégories vers la langue courante. */
export function localizeInstruments(list) {
  for (const ins of list || []) {
    for (const [fr, en] of PRESET_NAMES) {
      if (lang === 'en' && ins.name === fr) { ins.name = en; break; }
      if (lang === 'fr' && ins.name === en) { ins.name = fr; break; }
    }
    for (const [fr, en] of PRESET_CATS) {
      if (lang === 'en' && ins.category === fr) ins.category = en;
      else if (lang === 'fr' && ins.category === en) ins.category = fr;
    }
  }
  return list;
}

// ------------------------------------------------ traduction du DOM
const textOrig = new WeakMap(); // nœud texte -> { fr, shown }
const attrOrig = new WeakMap(); // élément -> { [attr]: { fr, shown } }
const ATTRS = ['title', 'placeholder'];

function doText(node) {
  const p = node.parentNode;
  if (!p || p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE') return;
  let rec = textOrig.get(node);
  const cur = node.nodeValue;
  if (!rec || cur !== rec.shown) { rec = { fr: cur, shown: cur }; textOrig.set(node, rec); }
  const want = lang === 'fr' ? rec.fr : tr(rec.fr);
  if (want !== cur) { rec.shown = want; node.nodeValue = want; }
}

function doAttrs(el) {
  for (const a of ATTRS) {
    if (!el.hasAttribute || !el.hasAttribute(a)) continue;
    let recs = attrOrig.get(el);
    if (!recs) { recs = {}; attrOrig.set(el, recs); }
    const cur = el.getAttribute(a);
    let rec = recs[a];
    if (!rec || cur !== rec.shown) rec = recs[a] = { fr: cur, shown: cur };
    const want = lang === 'fr' ? rec.fr : tr(rec.fr);
    if (want !== cur) { rec.shown = want; el.setAttribute(a, want); }
  }
}

function walk(root) {
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 11) return;
  if (root.nodeType === 1) doAttrs(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n;
  while ((n = it.nextNode())) {
    if (n.nodeType === 3) doText(n); else doAttrs(n);
  }
}

let observer = null;
export function startI18n() {
  walk(document.body);
  document.title = lang === 'fr' ? 'MIDI2SID — Studio SID' : 'MIDI2SID — SID Studio';
  document.documentElement.lang = lang;
  observer = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLang(l) {
  lang = l;
  localStorage.setItem('m2s-lang', l);
  walk(document.body);
  document.title = lang === 'fr' ? 'MIDI2SID — Studio SID' : 'MIDI2SID — SID Studio';
  document.documentElement.lang = lang;
}
