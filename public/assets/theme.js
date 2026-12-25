/* Tapis Rouge — thèmes : modèles prêts (cinéma, anniversaire…) et réglages libres (couleurs, polices, décor).
   Le même fichier sert au serveur (require) et aux pages (window.TR.theme). Les fonds restent sombres :
   c'est ce qui se lit le mieux sur un grand écran dans une salle obscure, et sur les téléphones. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TR = root.TR || {}; root.TR.theme = api; }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // ------------------------------------------------------------ polices
  const FONTS = {
    cinzel: { label: 'Cinzel (gravé, cinéma)', css: "'Cinzel', 'Trajan Pro', Georgia, serif", for: ['titre'] },
    cormorant: { label: 'Cormorant (élégant)', css: "'Cormorant Garamond', Georgia, serif", for: ['titre', 'voix'] },
    lilita: { label: 'Lilita (gourmand)', css: "'Lilita One', 'Arial Rounded MT Bold', system-ui, sans-serif", for: ['titre'] },
    fredoka: { label: 'Fredoka (arrondi)', css: "'Fredoka', 'Arial Rounded MT Bold', system-ui, sans-serif", for: ['titre', 'texte', 'voix'] },
    mountains: { label: 'Mountains of Christmas (conte)', css: "'Mountains of Christmas', Georgia, serif", for: ['titre'] },
    montserrat: { label: 'Montserrat (moderne)', css: "'Montserrat', 'Helvetica Neue', Arial, sans-serif", for: ['titre', 'texte', 'voix'] },
    playfair: { label: 'Playfair (italique classique)', css: "'Playfair Display', Georgia, serif", for: ['titre', 'voix'] },
    lora: { label: 'Lora (italique doux)', css: "'Lora', Georgia, serif", for: ['voix'] },
    pacifico: { label: 'Pacifico (manuscrit festif)', css: "'Pacifico', 'Brush Script MT', cursive", for: ['voix'] },
    greatvibes: { label: 'Great Vibes (calligraphie)', css: "'Great Vibes', 'Brush Script MT', cursive", for: ['voix'] },
    josefin: { label: 'Josefin Sans (années 30)', css: "'Josefin Sans', 'Futura', 'Century Gothic', system-ui, sans-serif", for: ['texte'] },
    nunito: { label: 'Nunito (rond et lisible)', css: "'Nunito', system-ui, sans-serif", for: ['texte'] },
    raleway: { label: 'Raleway (fin)', css: "'Raleway', 'Helvetica Neue', Arial, sans-serif", for: ['texte'] },
  };
  const fontsFor = (role) => Object.keys(FONTS).filter((k) => FONTS[k].for.includes(role));

  // ------------------------------------------------------------ choix proposés
  const RIDEAUX = { velours: 'Rideau de velours', tissu: 'Rideau de satin', aucun: 'Pas de rideau' };
  const CADRES = { artdeco: 'Cadre art déco', fin: 'Filet fin', aucun: 'Sans cadre' };
  // décors animés ajoutés par défaut aux slides de titre (une slide peut toujours choisir le sien)
  const MOTIFS = { '': 'Aucun', lumiere: 'Lumière de scène', paillettes: 'Paillettes', confettis: 'Confettis', ballons: 'Ballons',
    bulles: 'Bulles', etoiles: 'Étoiles filantes', flocons: 'Flocons de neige', petales: 'Pétales', guirlande: 'Guirlande lumineuse' };
  const CABINES = { cinema: 'Cadres cinéma', fete: 'Cadres de fête' };

  // ------------------------------------------------------------ modèles
  const PRESETS = {
    cinema: {
      mots: { nom: 'Votre nom de star', entrer: 'Entrer dans la salle' },
      label: 'Cinéma', desc: 'Tapis rouge, velours et dorures', icon: '🎬',
      colors: { fond: '#000000', surface: '#0c0a08', accent: '#d4af5a', rideau: '#8e1622', texte: '#f4ecda', doux: '#a89f8e' },
      fonts: { titre: 'cinzel', voix: 'playfair', texte: 'josefin' },
      rideau: 'velours', cadre: 'artdeco', motif: '', cabine: 'cinema', confetti: ['#d4af5a', '#f5e3a8', '#8e1622', '#fff3c9'],
      teams: ['🍿 Les Pop-Corn Stars', '🎞️ Les Bobines d’Or', '🎬 Les Claps de Fin', '🌟 Les Étoiles Filantes', '🎭 Les Seconds Rôles', '🕶️ Les Paparazzis', '📽️ Les Projectionnistes', '🎟️ Les Avant-Premières',
        '🏆 Les Statuettes', '🌴 Les Palmes d’Or', '🎼 Les Bandes Originales', '💥 Les Effets Spéciaux', '🤸 Les Cascadeurs', '🎥 Les Caméras Cachées', '🦁 Les Lions d’Or', '🎤 Les Doublures'],
      avatars: ['🎬', '🍿', '🎭', '⭐', '🎥', '🎞️', '🎟️', '👑', '🕶️', '🎩', '💃', '🕺', '🦁', '🤖', '👽', '🧛', '🦸', '🧙', '🐧', '🦄', '🌹', '🥂', '🎷', '🚀'],
    },
    anniversaire: {
      mots: { nom: 'Votre prénom (ou surnom)', entrer: 'Entrer dans la fête' },
      label: 'Anniversaire', desc: 'Ballons, confettis et bougies', icon: '🎂',
      colors: { fond: '#140a24', surface: '#1c1030', accent: '#ffcf4a', rideau: '#e0457b', texte: '#fff7ea', doux: '#bcaad2' },
      fonts: { titre: 'lilita', voix: 'pacifico', texte: 'nunito' },
      rideau: 'tissu', cadre: 'fin', motif: 'confettis', cabine: 'fete', confetti: ['#ffcf4a', '#ff5d8f', '#5ad1ff', '#9b6bff', '#6de39b'],
      teams: ['🎈 Les Ballons', '🎂 Les Gâteaux', '🎁 Les Cadeaux', '🍭 Les Bonbons', '🎉 Les Confettis', '🕯️ Les Bougies', '🥳 Les Fêtards', '🎊 Les Serpentins',
        '🍰 Les Parts de Gâteau', '🎶 Les Joyeux Anniversaires', '🧁 Les Cupcakes', '🍬 Les Caramels', '🪅 Les Piñatas', '🥤 Les Limonades', '🎀 Les Rubans', '🎵 Les Chanteurs'],
      avatars: ['🎈', '🎂', '🎁', '🍭', '🎉', '🥳', '🧁', '🍰', '🎀', '🪅', '🍬', '⭐', '🦄', '🐱', '🐶', '🦊', '🐼', '🐸', '🌈', '🍕', '🍩', '🎸', '🚀', '👑'],
    },
    enfants: {
      mots: { nom: 'Ton prénom', entrer: 'C’est parti !' },
      label: 'Fête d’enfants', desc: 'Couleurs vives, étoiles et ballons', icon: '🧸',
      colors: { fond: '#0b1a44', surface: '#10245a', accent: '#ffd23f', rideau: '#ff7a3d', texte: '#ffffff', doux: '#aac0ec' },
      fonts: { titre: 'fredoka', voix: 'fredoka', texte: 'fredoka' },
      rideau: 'tissu', cadre: 'fin', motif: 'ballons', cabine: 'fete', confetti: ['#ffd23f', '#ff7a3d', '#3ddcff', '#7cf08a', '#ff6fb5'],
      teams: ['🦁 Les Lions', '🐼 Les Pandas', '🦊 Les Renards', '🐬 Les Dauphins', '🦄 Les Licornes', '🐸 Les Grenouilles', '🐝 Les Abeilles', '🐧 Les Pingouins',
        '🐯 Les Tigres', '🐨 Les Koalas', '🦒 Les Girafes', '🐙 Les Pieuvres', '🦖 Les Dinosaures', '🐢 Les Tortues', '🦉 Les Hiboux', '🐞 Les Coccinelles'],
      avatars: ['🦁', '🐼', '🦊', '🐬', '🦄', '🐸', '🐝', '🐧', '🐯', '🐨', '🦒', '🐙', '🦖', '🐢', '🦉', '🐞', '🐱', '🐶', '🐰', '🐻', '🚀', '🌈', '⚽', '🎨'],
    },
    mariage: {
      mots: { nom: 'Votre prénom', entrer: 'Rejoindre la fête' },
      label: 'Mariage', desc: 'Champagne, pétales et calligraphie', icon: '💍',
      colors: { fond: '#130d11', surface: '#1b1317', accent: '#e8cba6', rideau: '#b36b78', texte: '#fcf4ec', doux: '#bba9a2' },
      fonts: { titre: 'cormorant', voix: 'greatvibes', texte: 'raleway' },
      rideau: 'tissu', cadre: 'fin', motif: 'petales', cabine: 'fete', confetti: ['#e8cba6', '#f6dfe3', '#ffffff', '#c98a95'],
      teams: ['💍 Les Alliances', '🥂 Les Coupes de Champagne', '💐 Les Bouquets', '🕊️ Les Colombes', '💌 Les Mots Doux', '🌹 Les Roses', '🎻 Les Violons', '🍰 Les Pièces Montées',
        '💃 Les Premières Danses', '🌸 Les Pétales', '🎩 Les Témoins', '👰 Les Voiles', '🍾 Les Bouchons', '💎 Les Diamants', '🕯️ Les Chandeliers', '🎶 Les Valses'],
      avatars: ['💍', '🥂', '💐', '🕊️', '💌', '🌹', '🎻', '🍰', '💃', '🕺', '🌸', '🎩', '👰', '🤵', '🍾', '💎', '🕯️', '🎶', '🦢', '🌷', '🍓', '☀️', '🌙', '⭐'],
    },
    noel: {
      mots: { nom: 'Votre prénom (ou surnom)', entrer: 'Rejoindre la fête' },
      label: 'Noël / fin d’année', desc: 'Sapin, flocons et rouge et or', icon: '🎄',
      colors: { fond: '#03130d', surface: '#0a1c15', accent: '#e9c46a', rideau: '#b3202c', texte: '#f8f3e9', doux: '#a8b8ad' },
      fonts: { titre: 'mountains', voix: 'playfair', texte: 'nunito' },
      rideau: 'velours', cadre: 'fin', motif: 'flocons', cabine: 'fete', confetti: ['#e9c46a', '#ffffff', '#b3202c', '#2f9e5b'],
      teams: ['🎄 Les Sapins', '⛄ Les Bonshommes de Neige', '🦌 Les Rennes', '🎁 Les Paquets Cadeaux', '❄️ Les Flocons', '🔔 Les Clochettes', '🍪 Les Biscuits', '⭐ Les Étoiles du Berger',
        '🧦 Les Chaussettes', '🕯️ Les Bougies', '🍫 Les Chocolats', '🎅 Les Lutins', '🛷 Les Traîneaux', '🌟 Les Guirlandes', '🍊 Les Mandarines', '🥨 Les Bretzels'],
      avatars: ['🎄', '⛄', '🦌', '🎁', '❄️', '🔔', '🍪', '⭐', '🧦', '🕯️', '🍫', '🎅', '🤶', '🛷', '🌟', '🍊', '🧣', '🧤', '🐻‍❄️', '🦉', '🎿', '☃️', '🥂', '🍷'],
    },
    sobre: {
      mots: { nom: 'Votre nom', entrer: 'Rejoindre la soirée' },
      label: 'Sobre', desc: 'Moderne et épuré, pour une soirée plus formelle', icon: '✦',
      colors: { fond: '#0d1015', surface: '#151a22', accent: '#7fb0ff', rideau: '#2e4a7a', texte: '#f2f4f8', doux: '#9aa4b2' },
      fonts: { titre: 'montserrat', voix: 'lora', texte: 'montserrat' },
      rideau: 'aucun', cadre: 'aucun', motif: '', cabine: 'fete', confetti: ['#7fb0ff', '#ffffff', '#b8c7e0'],
      teams: ['🔴 Les Rouges', '🔵 Les Bleus', '🟢 Les Verts', '🟡 Les Jaunes', '🟣 Les Violets', '🟠 Les Orange', '⚪ Les Blancs', '⚫ Les Noirs',
        '🟤 Les Bruns', '💠 Les Turquoise', '🔶 Les Ambre', '🔷 Les Saphir', '❤️ Les Rubis', '💚 Les Émeraude', '💜 Les Améthyste', '🤍 Les Perle'],
      avatars: ['✦', '⭐', '🌙', '☀️', '🌍', '🚀', '🎯', '💡', '📚', '🎨', '🎵', '⚡', '🔥', '🌊', '🌿', '🍀', '🦉', '🦊', '🐺', '🦅', '🐋', '🐝', '🏔️', '🧭'],
    },
  };
  const PRESET_KEYS = Object.keys(PRESETS);

  // ------------------------------------------------------------ couleurs
  const HEX = /^#[0-9a-f]{6}$/i;
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const rgbHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function rgbHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hslHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return rgbHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  }
  const mix = (a, b, t) => { const x = hexRgb(a), y = hexRgb(b); return rgbHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); };
  const rgbList = (h) => hexRgb(h).join(',');
  // luminance relative (WCAG)
  function lum(h) {
    const c = hexRgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // garde une couleur dans des limites de clarté (fonds sombres, textes clairs)
  function clampL(h, lo, hi) {
    const [hh, s, l] = rgbHsl(hexRgb(h));
    return l < lo || l > hi ? hslHex(hh, s, Math.max(lo, Math.min(hi, l))) : h;
  }

  // ------------------------------------------------------------ normalisation
  const pickKey = (v, obj, def) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(obj, v) ? v : def);
  const color = (v, def) => (typeof v === 'string' && HEX.test(v.trim()) ? v.trim().toLowerCase() : def);
  function normalize(t) {
    t = t && typeof t === 'object' ? t : {};
    const preset = pickKey(t.preset, PRESETS, 'cinema');
    const P = PRESETS[preset];
    const c = t.colors && typeof t.colors === 'object' ? t.colors : {};
    const f = t.fonts && typeof t.fonts === 'object' ? t.fonts : {};
    const colors = {
      fond: clampL(color(c.fond, P.colors.fond), 0, 0.2),
      accent: clampL(color(c.accent, P.colors.accent), 0.45, 0.85),
      rideau: clampL(color(c.rideau, P.colors.rideau), 0.18, 0.6),
      texte: clampL(color(c.texte, P.colors.texte), 0.82, 1),
    };
    // la surface (panneaux de la régie et des téléphones) et le texte secondaire suivent le fond et le texte
    colors.surface = c.fond || c.texte ? mix(colors.fond, colors.texte, 0.045) : P.colors.surface;
    colors.doux = c.texte || c.fond ? mix(colors.texte, colors.fond, 0.38) : P.colors.doux;
    const font = (role) => { const k = pickKey(f[role], FONTS, P.fonts[role]); return FONTS[k].for.includes(role) ? k : P.fonts[role]; };
    return {
      preset, colors,
      fonts: { titre: font('titre'), voix: font('voix'), texte: font('texte') },
      rideau: pickKey(t.rideau, RIDEAUX, P.rideau),
      cadre: pickKey(t.cadre, CADRES, P.cadre),
      motif: pickKey(t.motif, MOTIFS, P.motif),
      cabine: pickKey(t.cabine, CABINES, P.cabine),
    };
  }
  // un modèle choisi : ses réglages, sans retouche
  const fromPreset = (key) => normalize({ preset: key });
  // les retouches par rapport au modèle (ce qu'on enregistre)
  function diff(t) {
    t = normalize(t);
    const P = normalize({ preset: t.preset });
    const out = { preset: t.preset };
    const cs = {};
    for (const k of ['fond', 'accent', 'rideau', 'texte']) if (t.colors[k] !== P.colors[k]) cs[k] = t.colors[k];
    if (Object.keys(cs).length) out.colors = cs;
    const fs = {};
    for (const k of ['titre', 'voix', 'texte']) if (t.fonts[k] !== P.fonts[k]) fs[k] = t.fonts[k];
    if (Object.keys(fs).length) out.fonts = fs;
    for (const k of ['rideau', 'cadre', 'motif', 'cabine']) if (t[k] !== P[k]) out[k] = t[k];
    return out;
  }

  // ------------------------------------------------------------ variables CSS
  function vars(t) {
    t = normalize(t);
    const C = t.colors;
    const [h, s, l] = rgbHsl(hexRgb(C.accent));
    const tone = (k, lt) => hslHex(h, Math.min(1, s * k), lt); // même teinte, saturation et clarté choisies
    const clair = tone(1.38, 0.81);
    const sombre = hslHex(h, s, l * 0.58);
    const velours = mix(C.rideau, '#000000', 0.36);
    const lueur = tone(1.7, 0.87);
    // plis du rideau : du plus sombre au plus clair
    const r = (k) => (k >= 0 ? mix(C.rideau, '#000000', k) : mix(C.rideau, '#ffffff', -k));
    return {
      '--fond': C.fond, '--noir': C.fond, '--scene': C.surface, '--scene-rgb': rgbList(C.surface), '--fond-rgb': rgbList(C.fond),
      '--velours': velours, '--velours-vif': C.rideau, '--velours-vif-rgb': rgbList(C.rideau),
      '--or': C.accent, '--or-rgb': rgbList(C.accent), '--or-clair': clair, '--or-sombre': sombre,
      '--or-1': tone(1.7, 0.92), '--or-2': sombre, '--or-3': tone(1.2, 0.72),
      '--ivoire': C.texte, '--ivoire-rgb': rgbList(C.texte), '--fume': C.doux, '--lueur-rgb': rgbList(lueur),
      '--or-degrade': `linear-gradient(180deg, ${tone(1.75, 0.89)} 0%, ${tone(1.22, 0.68)} 36%, ${tone(0.97, 0.44)} 52%, ${tone(1.17, 0.69)} 70%, ${tone(1.75, 0.87)} 100%)`,
      '--sur-or': contrast(C.accent, '#1a1208') >= contrast(C.accent, '#ffffff') ? '#1a1208' : '#ffffff', // texte posé sur la couleur principale
      '--rideau-1': r(0.76), '--rideau-2': r(0.45), '--rideau-3': r(0.12), '--rideau-4': r(-0.12), '--rideau-5': r(0.25), '--rideau-6': r(0.64),
      // panneaux (régie, téléphones), champs de saisie, plaques sombres teintées
      '--panel-0': mix(C.fond, C.surface, 0.9), '--panel': mix(C.surface, C.texte, 0.04), '--panel-2': mix(C.surface, C.texte, 0.075), '--champ': mix(C.fond, C.surface, 0.85),
      '--or-fonce': hslHex(h, s * 0.65, 0.14), '--velours-fonce': mix(C.rideau, '#000000', 0.7),
      '--f-titre': FONTS[t.fonts.titre].css, '--f-voix': FONTS[t.fonts.voix].css, '--f-texte': FONTS[t.fonts.texte].css,
    };
  }
  function css(t) {
    const v = vars(t);
    return ':root{' + Object.entries(v).map(([k, x]) => `${k}:${x}`).join(';') + '}';
  }
  function classes(t) {
    t = normalize(t);
    return ['th-' + t.preset, 'th-rideau-' + t.rideau, 'th-cadre-' + t.cadre, 'th-titre-' + t.fonts.titre];
  }
  // côté page : applique le thème tout de suite (variables, classes), sans recharger
  let current = null;
  function apply(t, doc) {
    current = normalize(t);
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    let el = doc.getElementById('tr-theme');
    if (!el) { el = doc.createElement('style'); el.id = 'tr-theme'; doc.head.appendChild(el); }
    el.textContent = css(t);
    const html = doc.documentElement;
    for (const c of [...html.classList]) if (c.startsWith('th-')) html.classList.remove(c);
    html.classList.add(...classes(t));
    const meta = doc.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', normalize(t).colors.fond);
  }
  const teamNames = (t) => PRESETS[normalize(t).preset].teams.slice();
  const words = (t) => Object.assign({}, PRESETS[normalize(t).preset].mots);
  const avatars = (t) => PRESETS[normalize(t).preset].avatars.slice();
  const confetti = (t) => { const n = normalize(t); return n.preset === 'cinema' || n.preset === 'sobre' ? [n.colors.accent, vars(n)['--or-clair'], n.colors.rideau, n.colors.texte] : PRESETS[n.preset].confetti.slice(); };

  // décor animé d'une slide : le sien, sinon celui du thème pour les slides d'ambiance (« aucun » : aucun décor)
  const AMBIANCE = ['titre', 'rejoindre', 'entracte'];
  function decoFor(slide, t) {
    if (!slide) return '';
    if (slide.anim === 'aucun') return '';
    if (slide.anim) return slide.anim;
    return AMBIANCE.includes(slide.type) && t ? normalize(t).motif : '';
  }
  if (typeof window !== 'undefined' && window.TR_EVENT && window.TR_EVENT.theme) current = normalize(window.TR_EVENT.theme);
  return { get current() { return current; }, decoFor, FONTS, fontsFor, RIDEAUX, CADRES, MOTIFS, CABINES, PRESETS, PRESET_KEYS, normalize, fromPreset, diff, vars, css, classes, apply,
    teamNames, avatars, confetti, words, mix, contrast };
});
