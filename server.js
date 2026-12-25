'use strict';
/*
 * Tapis Rouge — soirées participatives (cérémonies, anniversaires, fêtes…)
 * Un seul serveur pour plusieurs diaporamas : chacun a son adresse (/mon-anniversaire), son mot de passe,
 * son thème, ses médias, ses participants et son photobooth.
 *   /                       accueil : la liste des diaporamas, leur création (mot de passe principal)
 *   /<adresse>              téléphones des participants
 *   /<adresse>/regie        préparer et animer        /<adresse>/ecran   écran de projection
 *   /<adresse>/cabine       photobooth (iPad)         /<adresse>/photos  photos du photobooth
 * Lancement : node server.js          (en ligne : node server.js --en-ligne, voir MISE-EN-LIGNE.html)
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');
const { Server } = require('socket.io');
const THEME = require('./public/assets/theme.js');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DEMO = path.join(ROOT, 'demo');
const TOOLS = path.join(ROOT, 'outils');

const ARGS = process.argv.slice(2);
const argVal = (name) => { const a = ARGS.find((x) => x.startsWith('--' + name + '=')); return a ? a.slice(name.length + 3) : null; };
// En ligne (Railway, Infomaniak…) : pas de tunnel, pas de navigateur, mot de passe principal obligatoire.
const ENV = process.env;
const ON_RAILWAY = !!(ENV.RAILWAY_ENVIRONMENT || ENV.RAILWAY_PROJECT_ID); // sur Railway, les données doivent aller sur un volume
// (un hébergeur qui fournit le port sans terminal, comme Infomaniak, compte aussi comme « en ligne » si on a oublié --en-ligne)
const ONLINE = !!(ON_RAILWAY || ENV.TAPIS_EN_LIGNE || ARGS.includes('--en-ligne') || (ENV.PORT && !process.stdout.isTTY && !ARGS.includes('--local')));
const STORAGE = ENV.RAILWAY_VOLUME_MOUNT_PATH || ENV.TAPIS_STOCKAGE || argVal('stockage') || null;
const DATA = STORAGE ? path.join(STORAGE, 'data') : path.join(ROOT, 'data');
const EVENTS_DIR = path.join(DATA, 'diaporamas');
const TRASH_DIR = path.join(DATA, 'corbeille');
for (const d of [DATA, EVENTS_DIR]) fs.mkdirSync(d, { recursive: true });
if (!ONLINE) fs.mkdirSync(TOOLS, { recursive: true });

const NO_BROWSER = ONLINE || ARGS.includes('--no-browser');
const NO_TUNNEL = ONLINE || ARGS.includes('--no-tunnel');

// ---------------------------------------------------------------- utilitaires
const newId = () => crypto.randomBytes(5).toString('hex');
const str = (v, max = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const num = (v, min, max, def) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};
const optNum = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));
const bool = (v) => v === true || v === 'true' || v === 1;

const APP_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || ''; } catch { return ''; } })();
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSONSync(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}
// enregistrement différé ; une erreur d'écriture (disque plein, dossier supprimé) est signalée sans arrêter le serveur
function debounce(fn, ms) {
  let t = null;
  const run = () => { t = null; try { fn(); } catch (e) { console.error('Enregistrement impossible :', e.message); } };
  const d = () => { clearTimeout(t); t = setTimeout(run, ms); };
  d.flush = () => { if (t) { clearTimeout(t); run(); } };
  d.cancel = () => { clearTimeout(t); t = null; };
  return d;
}

// ---------------------------------------------------------------- configuration
const CONFIG_FILE = path.join(DATA, 'config.json');
const config = Object.assign(
  { port: 3000, pin: String(Math.floor(1000 + Math.random() * 9000)), internet: true },
  readJSON(CONFIG_FILE, {})
);
if (!config.secret) config.secret = crypto.randomBytes(24).toString('hex');
// espaces et guillemets éventuels autour de la valeur saisie dans l'hébergeur : ignorés
const ENV_PASSWORD = String(ENV.ADMIN_PASSWORD || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
if (ONLINE && !ENV_PASSWORD && !config.ownerHash && !config.onlinePassword) config.onlinePassword = crypto.randomBytes(6).toString('base64url');
writeJSONSync(CONFIG_FILE, config);
const saveConfig = () => writeJSONSync(CONFIG_FILE, config);

// ---------------------------------------------------------------- mots de passe
// Le mot de passe principal ouvre l'accueil (créer, copier, supprimer des diaporamas) et toutes les régies.
// Chaque diaporama a en plus le sien, qui n'ouvre que lui (régie, écran de projection, photobooth).
// En local, l'ordinateur qui fait tourner l'application est reconnu, et le code à 4 chiffres sert de mot de passe principal.
function hashPw(pw) {
  const salt = crypto.randomBytes(12).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function verifyPw(pw, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const got = crypto.scryptSync(String(pw), salt, 32);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function sameText(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function ownerCheck(pw) {
  pw = String(pw || '').trim();
  if (!pw) return false;
  if (ENV_PASSWORD) return sameText(pw, ENV_PASSWORD);
  if (config.ownerHash) return verifyPw(pw, config.ownerHash);
  return sameText(pw, ONLINE ? config.onlinePassword : config.pin);
}
const ownerKey = () => ENV_PASSWORD || config.ownerHash || (ONLINE ? config.onlinePassword : config.pin) || '';
const mac = (key, t) => crypto.createHmac('sha256', config.secret + '|' + key).update(t).digest('base64url').slice(0, 32);
const TOKEN_DAYS = 120;
const fresh = (t) => { const age = Date.now() - parseInt(t, 36); return age >= 0 && age < TOKEN_DAYS * 864e5; };
// jeton du mot de passe principal : « o.<temps>.<signature> »
function ownerToken() { const t = Date.now().toString(36); return 'o.' + t + '.' + mac(ownerKey(), 'owner|' + t); }
function checkOwnerToken(tok) {
  if (typeof tok !== 'string' || tok.length > 120) return false;
  const [k, t, sig] = tok.split('.');
  return k === 'o' && !!t && !!sig && sameText(sig, mac(ownerKey(), 'owner|' + t)) && fresh(t);
}
// jeton d'un diaporama : « e.<temps>.<signature> » (changer son mot de passe invalide ses jetons)
function eventToken(slug, meta) { const t = Date.now().toString(36); return 'e.' + t + '.' + mac(meta.passHash || '-', 'ev|' + slug + '|' + t); }
function checkEventToken(slug, meta, tok) {
  if (checkOwnerToken(tok)) return true;
  if (typeof tok !== 'string' || tok.length > 120 || !meta.passHash) return false;
  const [k, t, sig] = tok.split('.');
  return k === 'e' && !!t && !!sig && sameText(sig, mac(meta.passHash, 'ev|' + slug + '|' + t)) && fresh(t);
}
const failures = new Map(); // ip -> { n, until }
// dernière adresse de la chaîne : celle ajoutée par le relais de l'hébergeur (la première peut être falsifiée)
function clientIp(headers, addr) { return String(headers['x-forwarded-for'] || addr || '').split(',').pop().trim(); }
function lockedFor(ip) { const f = failures.get(ip); return f && f.until > Date.now() ? f.until - Date.now() : 0; }
function noteFailure(ip) {
  const f = failures.get(ip) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= 8) f.until = Date.now() + Math.min(5 * 60e3, 20e3 * 2 ** (f.n - 8));
  failures.set(ip, f);
}

// ---------------------------------------------------------------- réseau
function lanAddress() {
  const nets = os.networkInterfaces();
  const cands = [];
  for (const [name, list] of Object.entries(nets)) for (const n of list || []) {
    if (n.family !== 'IPv4' && n.family !== 4) continue;
    if (n.internal) continue;
    if (/^169\.254\./.test(n.address)) continue;
    let score = 0;
    if (/^192\.168\./.test(n.address)) score += 3;
    if (/^10\./.test(n.address)) score += 2;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(n.address)) score += 1;
    if (/vmware|virtual|vbox|docker|wsl|hyper-v|vethernet|loopback|tailscale|zerotier/i.test(name)) score -= 5;
    cands.push({ address: n.address, score });
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0] ? cands[0].address : null;
}
const net = { port: config.port, lan: null, tunnel: null, tunnelStatus: 'off', tunnelError: '', publicUrl: ENV.PUBLIC_URL || (ENV.RAILWAY_PUBLIC_DOMAIN ? 'https://' + ENV.RAILWAY_PUBLIC_DOMAIN : null) };
// adresse de base pour rejoindre (en ligne : celle du site ; en local : le tunnel Internet ou le Wi-Fi)
function rootUrl(mode) {
  if (ONLINE) return net.publicUrl || '';
  if (mode === 'lan') return net.lan ? `http://${net.lan}:${net.port}` : `http://localhost:${net.port}`;
  if (net.tunnel && net.tunnelStatus === 'on') return net.tunnel;
  return net.lan ? `http://${net.lan}:${net.port}` : `http://localhost:${net.port}`;
}
function learnPublicHost(headers) {
  if (!ONLINE || net.publicUrl) return;
  const host = String(headers['x-forwarded-host'] || headers.host || '').split(',')[0].trim();
  if (!host || /^(localhost|127\.|\[::1\])/.test(host)) return;
  const proto = String(headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  net.publicUrl = `${proto}://${host}`;
}

// ---------------------------------------------------------------- HTTP
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
};
const UPLOAD_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.mp4', '.m4v', '.webm', '.mov', '.ogv', '.mp3', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.flac']);

function isLoopback(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}
function isLocalReq(req) {
  // Les visites qui passent par le tunnel Internet arrivent aussi en local : on les reconnaît à leurs en-têtes.
  return !ONLINE && isLoopback(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'] && !req.headers['cf-ray'];
}

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
async function serveFile(req, res, file, { cache = false } = {}) {
  let stat;
  try { stat = await fsp.stat(file); } catch { return send(res, 404, 'Introuvable'); }
  if (!stat.isFile()) return send(res, 404, 'Introuvable');
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache ? 'public, max-age=86400' : 'no-cache' };
  if (type === 'image/svg+xml') headers['Content-Security-Policy'] = "script-src 'none'";
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    if (m && !m[1] && m[2]) { start = Math.max(0, stat.size - parseInt(m[2], 10)); end = stat.size - 1; }
    if (start >= stat.size || end < start) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}
function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  return p.startsWith(base + path.sep) || p === base ? p : null;
}
function slugFile(name) {
  const ext = path.extname(name).toLowerCase();
  const base = path.basename(name, path.extname(name)).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'media';
  return { base, ext };
}




// ================================================================ un diaporama
// Tout ce qui suit vit dans un diaporama : sa présentation, son direct (participants, réponses, scores),
// ses médias, ses connexions (espace Socket.io « /<adresse> ») et son photobooth.
function makeEvent(slug) {
const BASE = '/' + slug;
const DIR = path.join(EVENTS_DIR, slug);
const MEDIA = path.join(DIR, 'media');
const PHOTO_DIR = path.join(DIR, 'photos');
for (const d of [MEDIA, PHOTO_DIR]) fs.mkdirSync(d, { recursive: true });
const META_FILE = path.join(DIR, 'meta.json');
let disposed = false; // soirée supprimée : plus aucune écriture
const meta = normalizeMeta(readJSON(META_FILE, {}), slug);
const saveMeta = debounce(() => { if (disposed) return; const { slug: _s, ...rest } = meta; writeJSONSync(META_FILE, rest); }, 200);
const nsp = io.of(BASE);
// médias : « /<adresse>/media/fichier » (les anciennes adresses « /media/fichier » ou d'un autre diaporama sont ramenées ici)
const MEDIA_RE = /^(?:\/[a-z0-9-]+)?\/media\/([^/?#\\]+)$/;
function canonMedia(v) { const m = MEDIA_RE.exec(str(v, 400)); return m && !m[1].startsWith('.') ? BASE + '/media/' + m[1] : ''; }
let TEAM_NAMES = THEME.teamNames(meta.theme);
let AVATARS = THEME.avatars(meta.theme);

// ---------------------------------------------------------------- présentation
const TYPES = ['titre', 'rejoindre', 'equipes', 'image', 'video', 'audio', 'qcm', 'vote', 'prix', 'scene', 'duel', 'blindtest', 'nuage', 'cherche', 'arene', 'danse', 'entracte', 'classement', 'final'];
// noms d'équipes proposés (la régie peut les changer)
// (les noms proposés suivent le thème : TEAM_NAMES, plus haut)

function normMedia(m, kinds) {
  if (!m || typeof m !== 'object' || !m.src) return null;
  const src = canonMedia(m.src);
  if (!src) return null;
  let kind = str(m.kind, 10);
  if (!kinds.includes(kind)) kind = guessKind(src);
  if (!kinds.includes(kind)) return null;
  return { src, kind, start: optNum(m.start), end: optNum(m.end), autoplay: bool(m.autoplay), loop: bool(m.loop) };
}
function guessKind(src) {
  const ext = path.extname(src).toLowerCase();
  if (['.mp4', '.webm', '.mov', '.m4v', '.ogv'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.oga', '.flac'].includes(ext)) return 'audio';
  return 'image';
}
function imgSrc(v) {
  return canonMedia(v);
}

// musique de fond propre à une slide : ne rien changer, lancer (la musique de la cérémonie ou une autre), couper
function normMusic(m) {
  m = m && typeof m === 'object' ? m : {};
  const mode = ['keep', 'play', 'stop'].includes(m.mode) ? m.mode : 'keep';
  const src = canonMedia(m.src);
  return { mode, src: src && guessKind(src) === 'audio' ? src : '' };
}
// effets sonores remplaçables par un fichier de la médiathèque
const SFX_NAMES = ['envelope', 'victory', 'tada', 'correct', 'pop', 'roll', 'tick', 'whoosh', 'chime', 'drumroll', 'clap', 'beep'];
// décors animés et ouvertures (dessinés par l'écran de projection, voir public/assets/decors.js)
// « aucun » : pas de décor, même si le thème en propose un ; « » : le décor du thème (slides Titre, Connexion, Entracte)
const DECORS = ['aucun', 'lumiere', 'gala', 'marquise', 'pellicule', 'paillettes', 'popcorn', 'flashs', 'etoiles', 'vieuxfilm', 'confettis', 'ballons', 'bulles', 'flocons', 'petales', 'guirlande'];
const INTROS = ['amorce', 'clap'];
function normSettings(x) {
  x = x && typeof x === 'object' ? x : {};
  const src = canonMedia(x.musicSrc);
  const files = {};
  const fx = x.sfxFiles && typeof x.sfxFiles === 'object' ? x.sfxFiles : {};
  for (const n of SFX_NAMES) { const v = canonMedia(fx[n]); if (v) files[n] = v; }
  return {
    sfx: x.sfx === undefined ? true : bool(x.sfx),
    ambiance: x.ambiance === undefined ? true : bool(x.ambiance),
    sfxVolume: num(x.sfxVolume, 0, 1, 0.8),
    sfxFiles: files,
    musicSrc: src,
    musicVolume: num(x.musicVolume, 0, 1, 0.35),
    rankAuto: true, // les anciens « Classement » des stars sont passés en « auto » (voir normalizePresentation)
    scoreFair: true, // les anciennes « Formation des équipes » en « total » sont passées en « équitable » (idem)
  };
}
function normalizeSlide(s) {
  s = s && typeof s === 'object' ? s : {};
  const type = TYPES.includes(s.type) ? s.type : 'titre';
  const o = { id: /^[a-z0-9]{4,20}$/.test(s.id) ? s.id : newId(), type, notes: str(s.notes, 3000), music: normMusic(s.music),
    anim: DECORS.includes(s.anim) ? s.anim : '', intro: INTROS.includes(s.intro) ? s.intro : '' };
  switch (type) {
    case 'titre':
      o.title = str(s.title, 160); o.subtitle = str(s.subtitle, 240); o.background = imgSrc(s.background);
      o.photowall = wallFlag(s.photowall); // mur de photos du photobooth sous le titre
      break;
    case 'rejoindre':
      o.title = str(s.title, 160); o.subtitle = str(s.subtitle, 240);
      break;
    case 'image':
      o.title = str(s.title, 160); o.caption = str(s.caption, 240); o.image = imgSrc(s.image);
      o.fit = s.fit === 'cover' ? 'cover' : 'contain';
      break;
    case 'video':
    case 'audio':
      o.title = str(s.title, 160); o.media = normMedia(s.media, [type]);
      break;
    case 'qcm': {
      o.title = str(s.title, 120);
      o.question = str(s.question, 300);
      const answers = Array.isArray(s.answers) ? s.answers.slice(0, 6) : [];
      o.answers = answers.map((a) => ({ text: str(a && a.text, 120), correct: bool(a && a.correct) }));
      while (o.answers.length < 2) o.answers.push({ text: '', correct: false });
      o.media = normMedia(s.media, ['image', 'video', 'audio']);
      o.time = num(s.time, 5, 300, 20);
      o.points = [0, 1000, 2000].includes(Number(s.points)) ? Number(s.points) : 1000;
      // choix multiples (comme Kahoot) ou réponse à écrire sur le téléphone
      o.mode = s.mode === 'text' ? 'text' : 'choices';
      o.answer = str(s.answer, 120);
      o.alternatives = str(s.alternatives, 600);
      // indices : jusqu'à 3, qui apparaissent l'un après l'autre (le 1er après hintAfter s, le 2e après 2 × hintAfter…)
      o.hints = (Array.isArray(s.hints) ? s.hints : []).slice(0, 3).map((x) => str(x, 200));
      o.hintAfter = num(s.hintAfter, 3, 300, 10);
      break;
    }
    case 'vote': {
      o.title = str(s.title, 160); o.question = str(s.question, 240);
      const noms = Array.isArray(s.nominees) ? s.nominees.slice(0, 8) : [];
      o.nominees = noms.map((n) => ({ name: str(n && n.name, 80), film: str(n && n.film, 120), image: imgSrc(n && n.image) }));
      while (o.nominees.length < 2) o.nominees.push({ name: '', film: '', image: '' });
      o.time = num(s.time, 0, 600, 0);
      o.live = bool(s.live);
      // les nommés entrent un par un, à chaque « suivant » (anciennes slides : oui aussi)
      o.oneByOne = s.oneByOne === undefined ? true : bool(s.oneByOne);
      break;
    }
    case 'nuage':
      o.question = str(s.question, 240); o.maxWords = num(s.maxWords, 1, 5, 3); o.time = num(s.time, 0, 600, 0);
      break;
    case 'cherche': {
      // chasse aux références : une image pleine de clins d'œil au cinéma ; chacun touche sur son téléphone ce qu'il repère.
      // Les zones (x, y : centre en % de l'image ; r : rayon en % de sa largeur) restent sur le serveur jusqu'à la révélation.
      o.title = str(s.title, 160); o.text = str(s.text, 300); o.image = imgSrc(s.image);
      o.ratio = Math.round(num(s.ratio, 0.1, 10, 1) * 10000) / 10000; // hauteur / largeur de l'image
      const r2 = (v) => Math.round(v * 100) / 100;
      o.spots = (Array.isArray(s.spots) ? s.spots.slice(0, 60) : []).map((p) => ({
        x: r2(num(p && p.x, 0, 100, 50)), y: r2(num(p && p.y, 0, 100, 50)), r: r2(num(p && p.r, 1, 25, 4)),
        film: str(p && p.film, 80).trim(), what: str(p && p.what, 80).trim() }));
      o.time = num(s.time, 0, 900, 120);
      o.points = num(s.points, 0, 5000, 200);
      o.askFilm = s.askFilm === undefined ? true : bool(s.askFilm); // après une bonne zone : « Quel film ? »
      { const c = Math.round(Number(s.choices)); o.choices = c === 0 ? 0 : (c >= 2 && c <= 8 ? c : 4); } // films proposés (0 = tous ceux de l'image, par ordre alphabétique)
      o.firstBonus = s.firstBonus === undefined ? true : bool(s.firstBonus); // +50 % pour la première personne qui trouve
      break;
    }
    case 'arene':
      // jeu d'arène : chacun dirige son personnage sur l'écran géant depuis son téléphone
      o.title = str(s.title, 160); o.text = str(s.text, 400);
      o.time = num(s.time, 30, 600, 120);
      o.points = num(s.points, 0, 1000, 50); // points au classement pour chaque point rapporté pendant la manche
      o.attacks = s.attacks === undefined ? true : bool(s.attacks); // « Coupez ! » : faire lâcher leur butin aux adversaires
      break;
    case 'prix': {
      // remise de prix : la catégorie, les lauréats (nom, quelques mots, photo), puis le coup de cœur du public
      o.title = str(s.title, 160); o.subtitle = str(s.subtitle, 240);
      const list = Array.isArray(s.laureates) ? s.laureates.slice(0, 8) : [];
      o.laureates = list.map((l) => ({ name: str(l && l.name, 80), film: str(l && l.film, 120), text: str(l && l.text, 400), image: imgSrc(l && l.image) }));
      if (!o.laureates.length) o.laureates.push({ name: '', film: '', text: '', image: '' });
      o.vote = s.vote === undefined ? true : bool(s.vote);
      o.time = num(s.time, 0, 600, 0);
      break;
    }
    case 'scene': {
      // activité sur scène : tirage de deux équipes, présentation de l'activité, vainqueur (régie ou vote)
      o.title = str(s.title, 160); o.text = str(s.text, 800);
      o.media = normMedia(s.media, ['image', 'video', 'audio']);
      o.draw = s.draw === undefined ? true : bool(s.draw);
      o.perTeam = num(s.perTeam, 0, 30, 2);
      const t = Array.isArray(s.teams) ? s.teams : [];
      o.teams = [str(t[0], 40).trim() || 'Équipe Rubis', str(t[1], 40).trim() || 'Équipe Saphir'];
      o.winnerMode = s.winnerMode === 'vote' ? 'vote' : 'regie';
      o.time = num(s.time, 0, 600, 0);
      o.points = num(s.points, 0, 5000, 0);
      break;
    }
    case 'duel':
      // duel d'équipes : deux équipes tirées au sort, des stars de chacune montent sur scène, chrono, la régie désigne le vainqueur
      o.title = str(s.title, 160); o.text = str(s.text, 800);
      o.media = normMedia(s.media, ['image', 'video', 'audio']);
      o.perTeam = num(s.perTeam, 1, 10, 2);
      o.time = num(s.time, 0, 900, 60);
      o.points = num(s.points, 0, 5000, 1000);
      break;
    case 'danse':
      // battle de danse : deux équipes tirées au sort choisissent leur danseur sur les téléphones, une vidéo montre
      // la chorégraphie, puis la battle (chrono) : la vidéo tourne en fond et la salle vote en direct
      o.title = str(s.title, 160); o.text = str(s.text, 600);
      o.video = normMedia(s.video, ['video']);
      o.loop = s.loop === undefined ? true : bool(s.loop);
      o.time = num(s.time, 10, 600, 60);
      o.points = num(s.points, 0, 5000, 1000);
      o.teamVote = bool(s.teamVote); // les équipes en scène votent aussi (sinon elles encouragent seulement)
      // les danseurs : deux volontaires choisis par la régie (par défaut), ou deux équipes tirées au sort qui désignent le leur
      o.pick = s.pick === 'teams' ? 'teams' : 'regie';
      o.count = num(s.count, 2, 8, 2); // volontaires : combien de danseurs (la régie peut en ajouter ou en retirer en direct)
      break;
    case 'blindtest':
      // blind test sur scène : un groupe tiré au sort joue une musique de film, la salle devine le titre
      o.title = str(s.title, 160); o.text = str(s.text, 600);
      o.answer = str(s.answer, 120); o.alternatives = str(s.alternatives, 800);
      o.showSecret = s.showSecret === undefined ? true : bool(s.showSecret);
      o.cutMusic = s.cutMusic === undefined ? true : bool(s.cutMusic);
      o.time = num(s.time, 0, 900, 90);
      o.points = num(s.points, 0, 5000, 1000);
      o.playerPoints = num(s.playerPoints, 0, 5000, 500);
      o.media = normMedia(s.media, ['audio']);
      // quand jouer la musique de la slide : dès l'arrivée, quand la salle devine, ou après la réponse
      o.musicWhen = ['start', 'open', 'reveal'].includes(s.musicWhen) ? s.musicWhen : 'start';
      // vidéo (ou image) projetée pendant le chrono, quand la salle devine ; muette sauf si on garde son son
      o.video = normMedia(s.video, ['video', 'image']);
      o.videoSound = bool(s.videoSound);
      break;
    case 'entracte':
      // entracte : compte à rebours géant, texte, média facultatif (souvent en boucle)
      o.title = str(s.title, 160); o.text = str(s.text, 600); o.endText = str(s.endText, 160);
      o.minutes = num(s.minutes, 0.5, 240, 15);
      o.autostart = s.autostart === undefined ? true : bool(s.autostart);
      o.chime = s.chime === undefined ? true : bool(s.chime);
      o.media = normMedia(s.media, ['image', 'video', 'audio']);
      o.photowall = wallFlag(s.photowall); // mur de photos du photobooth
      break;
    case 'final':
      // grand final : podium (3e, 2e, roulement de tambour, 1re), l'équipe gagnante sur scène, l'écran passe au noir,
      // puis la chanson démarre (sur l'écran noir, ou avec le rideau et son texte)
      o.title = str(s.title, 160);
      o.songScreen = s.songScreen === 'curtain' ? 'curtain' : 'black';
      o.by = s.by === 'stars' ? 'stars' : 'equipes';
      o.prize = str(s.prize, 200);
      o.curtainText = s.curtainText === undefined ? 'Place à la danse !' : str(s.curtainText, 120);
      o.media = normMedia(s.media, ['audio']);
      break;
    case 'classement':
      o.title = str(s.title, 160); o.count = num(s.count, 3, 15, 10); o.progressive = s.progressive === undefined ? true : bool(s.progressive);
      o.by = s.by === 'stars' ? 'stars' : 'auto'; // auto : les équipes dès qu'elles sont formées, sinon les stars
      break;
    case 'equipes': {
      // formation des équipes : tirage au sort de toutes les personnes inscrites dans N équipes
      o.title = str(s.title, 160); o.text = str(s.text, 400);
      const list = (Array.isArray(s.teamNames) ? s.teamNames : TEAM_NAMES.slice(0, 8)).map((t) => str(t, 48).replace(/\s+/g, ' ').trim()).slice(0, 16);
      while (list.length < 2) list.push(TEAM_NAMES[list.length]);
      o.teamNames = list.map((t, i) => t || TEAM_NAMES[i % TEAM_NAMES.length]);
      // points d'une équipe : le total des points de ses stars (chaque bonne réponse compte pour l'équipe) ou leur moyenne
      // points d'une équipe : « equitable » (défaut) = total ramené à la taille moyenne des équipes
      o.scoring = ['total', 'moyenne', 'equitable'].includes(s.scoring) ? s.scoring : 'equitable';
      break;
    }
  }
  return o;
}
function normalizePresentation(p) {
  p = p && typeof p === 'object' ? p : {};
  const slides = Array.isArray(p.slides) ? p.slides.slice(0, 300).map(normalizeSlide) : [];
  const seen = new Set();
  for (const s of slides) { while (seen.has(s.id)) s.id = newId(); seen.add(s.id); }
  if (!slides.length) slides.push(normalizeSlide({ type: 'titre', title: 'Nouvelle cérémonie' }));
  // présentation d'une version précédente : ses slides « Classement » affichent désormais les équipes dès qu'elles sont formées
  if (!(p.settings && p.settings.rankAuto)) for (const s of slides) if (s.type === 'classement' && s.by === 'stars') s.by = 'auto';
  // présentation d'une version précédente : les points d'équipe deviennent équitables (équipes de tailles différentes)
  if (!(p.settings && p.settings.scoreFair)) for (const s of slides) if (s.type === 'equipes' && s.scoring === 'total') s.scoring = 'equitable';
  return { title: str(p.title, 120) || meta.title || 'Ma soirée', settings: normSettings(p.settings), slides };
}

const PRES_FILE = path.join(DIR, 'presentation.json');
let pres = normalizePresentation(readJSON(PRES_FILE, null));
if (meta.title !== pres.title) { meta.title = pres.title; saveMeta(); }
writeJSONSync(PRES_FILE, pres);
const savePres = debounce(() => { if (!disposed) writeJSONSync(PRES_FILE, pres); }, 300);

// ---------------------------------------------------------------- état du direct
const LIVE_FILE = path.join(DIR, 'direct.json');
const live = Object.assign({ index: 0, states: {}, players: {}, teams: null, overlay: { qr: false, black: false, board: false }, music: { playing: false, src: '' } }, readJSON(LIVE_FILE, {}));
live.music = Object.assign({ playing: false, src: '' }, live.music);
// les surimpressions (code QR, écran noir, classement) ne survivent pas à un redémarrage :
// sinon le code QR réapparaîtrait à chaque ouverture de l'écran de projection
live.overlay = { qr: false, black: false, board: false };
const saveLive = debounce(() => { if (!disposed) writeJSONSync(LIVE_FILE, live); }, 800);

const timers = new Map();
// ---- indices des questions : ils apparaissent tout seuls au fil du chrono, ou plus tôt sur demande de la régie
const hintTimers = new Map();
const hintsOf = (slide) => (slide && slide.type === 'qcm' && Array.isArray(slide.hints) ? slide.hints.filter((x) => x && x.trim()) : []);
function hintsShown(slide, st) {
  const hs = hintsOf(slide);
  if (!hs.length || !st || st.phase !== 'open') return 0;
  const auto = st.openedAt ? Math.floor((Date.now() - st.openedAt) / (slide.hintAfter * 1000)) : 0;
  return Math.min(hs.length, Math.max(auto, st.hintsGiven || 0));
}
// heure du prochain indice automatique (null s'il n'y en a plus)
function hintNextAt(slide, st) {
  const hs = hintsOf(slide);
  const n = hintsShown(slide, st);
  if (!st || st.phase !== 'open' || !st.openedAt || n >= hs.length) return null;
  return st.openedAt + (n + 1) * slide.hintAfter * 1000;
}
function clearHints(slideId) { const t = hintTimers.get(slideId); if (t) { clearTimeout(t); hintTimers.delete(slideId); } }
function armHints(slide, st) {
  clearHints(slide.id);
  const at = hintNextAt(slide, st);
  if (!at) return;
  hintTimers.set(slide.id, setTimeout(() => {
    hintTimers.delete(slide.id);
    const s = pres.slides.find((x) => x.id === slide.id);
    const cur = s && live.states[s.id];
    if (!cur || cur.phase !== 'open') return;
    changed();
    armHints(s, cur);
  }, Math.max(0, at - Date.now()) + 40));
}

function curSlide() { return pres.slides[live.index] || null; }
function initialPhase(slide) {
  return ['qcm', 'vote', 'prix', 'scene', 'duel', 'danse', 'blindtest', 'nuage', 'cherche', 'arene', 'equipes', 'final'].includes(slide.type) ? 'intro' : 'show';
}
function stateOf(slide) {
  if (!slide) return null;
  let st = live.states[slide.id];
  if (!st) {
    st = live.states[slide.id] = { phase: initialPhase(slide), step: 0, endsAt: null, openedAt: null, answers: {}, votes: {}, words: {}, hidden: [], applied: false };
  }
  return st;
}
function pruneStates() {
  const ids = new Set(pres.slides.map((s) => s.id));
  for (const id of Object.keys(live.states)) if (!ids.has(id)) delete live.states[id];
}

// ---------------------------------------------------------------- joueurs
function connectedPids() {
  const set = new Set();
  for (const [, sock] of nsp.sockets) if (sock.data.role === 'player' && sock.data.pid && live.players[sock.data.pid]) set.add(sock.data.pid);
  return set;
}
function ranking() {
  const list = Object.values(live.players).sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  let rank = 0, last = null;
  list.forEach((p, i) => { if (p.score !== last) { rank = i + 1; last = p.score; } p._rank = rank; });
  return list;
}
function cleanName(n) {
  return str(n, 40).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}
// ---- retrouver son compte après une déconnexion (téléphone changé, navigateur vidé, mode privé…)
// Un compte se reprend en retapant le même nom (majuscules et accents ignorés), seulement si plus aucun
// téléphone n'y est connecté. Le téléphone confirme d'abord (« Bon retour, Olivier ! »).
const nameKey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function reclaimable(name, exceptPid) {
  const k = nameKey(name);
  if (!k) return null;
  const conn = connectedPids();
  return Object.values(live.players).find((p) => p.id !== exceptPid && nameKey(p.name) === k && !conn.has(p.id)) || null;
}
// passe les téléphones d'un compte sur un autre (ils enregistrent le nouvel identifiant)
function movePlayerSockets(from, into) {
  for (const [, s] of nsp.sockets) {
    if (s.data.role !== 'player' || s.data.pid !== from) continue;
    s.leave('p:' + from); s.data.pid = into; s.join('p:' + into);
    s.emit('adopt', { pid: into });
  }
}
// la régie rattache un compte (créé par erreur) à un ancien compte : points additionnés, réponses reprises
function mergePlayers(from, into) {
  const a = live.players[from], b = live.players[into];
  if (!a || !b || from === into) return false;
  b.score += a.score;
  for (const st of Object.values(live.states)) {
    for (const k of ['answers', 'votes', 'words', 'guesses', 'finds', 'wrong', 'choose', 'vol']) {
      const m = st[k];
      if (!m || !(from in m)) continue;
      if (!(into in m)) m[into] = m[from];
      delete m[from];
    }
  }
  if (live.teams) { delete live.teams.of[from]; delete live.teams.seq[from]; }
  delete live.players[from];
  movePlayerSockets(from, into);
  assignLate(into);
  return true;
}
function uniqueName(name, pid) {
  const taken = new Set(Object.values(live.players).filter((p) => p.id !== pid).map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; i < 500; i++) { const c = `${name} ${i}`; if (!taken.has(c.toLowerCase())) return c; }
  return name + ' ' + newId().slice(0, 3);
}

// ---------------------------------------------------------------- équipes formées
// live.teams = { names: [{ name, avatar }], of: { pid: n° d'équipe }, seq: { pid: ordre du tirage }, next, at, step, ms, slideId }
function splitTeamName(t) {
  const m = /^\s*(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*(.*)$/u.exec(t || '');
  return m && m[2].trim() ? { avatar: m[1], name: m[2].trim() } : { avatar: '', name: String(t || '').trim() };
}
function teamsOn() { return live.teams && Array.isArray(live.teams.names) && live.teams.names.length ? live.teams : null; }
// les noms suivent la slide (on peut renommer une équipe après le tirage)
function teamNames() {
  const T = teamsOn();
  if (!T) return [];
  const sl = pres.slides.find((x) => x.id === T.slideId && x.type === 'equipes');
  return sl && sl.teamNames.length === T.names.length ? sl.teamNames.map(splitTeamName) : T.names;
}
function teamOfPid(pid) {
  const T = teamsOn();
  if (!T) return null;
  const i = T.of[pid];
  return Number.isInteger(i) && i >= 0 && i < T.names.length ? i : null;
}
function teamMembers(i) {
  const T = teamsOn();
  if (!T) return [];
  return Object.values(live.players).filter((p) => T.of[p.id] === i).sort((a, b) => (T.seq[a.id] ?? 0) - (T.seq[b.id] ?? 0));
}
// tirage équilibré : on mélange les personnes et on les distribue une à une dans les équipes
function formTeams(slide) {
  const names = slide.teamNames.map(splitTeamName);
  const people = shuffle(Object.values(live.players));
  const order = shuffle(names.map((_, i) => i));
  const of = {}, seq = {};
  people.forEach((p, k) => { of[p.id] = order[k % order.length]; seq[p.id] = k; });
  const n = people.length;
  const step = n ? Math.max(110, Math.min(450, Math.round(9000 / n))) : 0;
  live.teams = { names, of, seq, next: n, at: Date.now(), step, ms: n * step + 1400, slideId: slide.id };
}
// une personne arrivée après le tirage rejoint l'équipe la moins nombreuse
function assignLate(pid) {
  const T = teamsOn();
  if (!T || !live.players[pid] || teamOfPid(pid) !== null) return;
  const counts = T.names.map(() => 0);
  for (const p of Object.values(live.players)) { const i = teamOfPid(p.id); if (i !== null) counts[i]++; }
  const min = Math.min(...counts);
  const cands = counts.map((c, i) => (c === min ? i : -1)).filter((i) => i >= 0);
  T.of[pid] = cands[crypto.randomInt(cands.length)];
  T.seq[pid] = T.next++;
}
function teamInfo(i) { const n = teamNames()[i]; return n ? { i, name: n.name, avatar: n.avatar } : null; }
function squadsView(admin) {
  const T = teamsOn();
  if (!T) return null;
  const connected = admin ? connectedPids() : null;
  return teamNames().map((n, i) => ({ name: n.name, avatar: n.avatar,
    members: teamMembers(i).map((p) => (admin ? { id: p.id, name: p.name, avatar: p.avatar, on: connected.has(p.id) } : { name: p.name, avatar: p.avatar, k: T.seq[p.id] ?? 0 })) }));
}
// points d'une équipe : réglés dans la slide « Formation des équipes »
//  - equitable (défaut) : le total de ses stars, ramené à la taille moyenne des équipes. Une équipe de 4 et une
//    équipe de 3 qui répondent aussi bien ont le même score : 4 000 pts à 4 et 3 000 pts à 3 donnent 3 500 chacune
//    si la taille moyenne est de 3,5. Les jeux d'équipe (points à chaque star) restent équitables aussi.
//  - total : la simple somme (les équipes nombreuses sont avantagées)
//  - moyenne : la moyenne de ses stars
function teamScoreMode() {
  const T = live.teams;
  const s = (T && pres.slides.find((x) => x.id === T.slideId)) || pres.slides.find((x) => x.type === 'equipes');
  return s && ['total', 'moyenne'].includes(s.scoring) ? s.scoring : 'equitable';
}
// taille moyenne des équipes qui ont au moins une star
function teamRefSize() {
  const sizes = teamNames().map((_, i) => teamMembers(i).length).filter((n) => n > 0);
  return sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 1;
}
function teamScore(members, ref) {
  if (!members.length) return 0;
  const sum = members.reduce((t, p) => t + p.score, 0);
  const mode = teamScoreMode();
  if (mode === 'moyenne') return Math.round(sum / members.length);
  if (mode === 'equitable') return Math.round(sum * (ref || teamRefSize()) / members.length);
  return sum;
}
// une phrase sous le classement des équipes quand leurs tailles diffèrent
function teamNote() {
  const sizes = teamNames().map((_, i) => teamMembers(i).length).filter((n) => n > 0);
  if (sizes.length < 2 || Math.max(...sizes) === Math.min(...sizes)) return '';
  const mode = teamScoreMode();
  return mode === 'equitable' ? 'Points pondérés selon la taille des équipes' : mode === 'moyenne' ? 'Moyenne des points des stars de chaque équipe' : '';
}
function teamRanking() {
  const ref = teamRefSize();
  const list = teamNames().map((n, i) => {
    const m = teamMembers(i);
    return { name: n.name, avatar: n.avatar, size: m.length, score: teamScore(m, ref) };
  }).sort((a, b) => b.score - a.score || a.size - b.size);
  let rank = 0, last = null;
  list.forEach((t, i) => { if (t.score !== last) { rank = i + 1; last = t.score; } t.rank = rank; });
  return list;
}
// classement des équipes : slide « Classement » (sauf « les stars ») ou bouton « Classement » de la régie, dès que les équipes sont formées
const byTeams = (slide) => !!teamsOn() && (!slide || slide.type !== 'classement' || slide.by !== 'stars');

// mur de photos du photobooth : une case à cocher (les anciennes slides avaient un lien vers un photobooth séparé)
function wallFlag(x) { return typeof x === 'string' ? x.trim() !== '' : bool(x); }
// grand final : les trois premiers (équipes, ou stars si les équipes ne sont pas formées), figés au premier clic
function finalPodium(slide) {
  const teams = slide.by !== 'stars' && teamsOn() && teamNames().some((_, i) => teamMembers(i).length);
  if (teams) {
    const ref = teamRefSize();
    const list = teamNames().map((n, i) => {
      const m = teamMembers(i);
      return { i, name: n.name, avatar: n.avatar, size: m.length, score: teamScore(m, ref), members: m.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar })) };
    }).filter((t) => t.size).sort((a, b) => b.score - a.score || a.size - b.size).slice(0, 3);
    return { by: 'equipes', list };
  }
  const list = ranking().slice(0, 3).map((p) => ({ i: null, name: p.name, avatar: p.avatar, size: 1, score: p.score, members: [{ id: p.id, name: p.name, avatar: p.avatar }] }));
  return { by: 'stars', list };
}
const FINAL_ORDER = ['intro', 'p3', 'p2', 'drum', 'p1', 'stage', 'black', 'curtain'];
// places visibles à chaque étape (3 = seulement la 3e place)
const finalMinPlace = (phase) => ({ p3: 3, p2: 2, drum: 2, p1: 1, stage: 1, curtain: 1 }[phase] || 4);

// ---------------------------------------------------------------- calculs de résultats
// quiz à réponse écrite : comparaison souple (comme le blind test), la régie peut accepter ou refuser une réponse à la main
const qcmText = (slide) => !!slide && slide.type === 'qcm' && slide.mode === 'text';
// « Le Retour du Jedi » et « retour du jedi » : même réponse
const answerKey = (w) => significant(titleWords(w)).join(' ') || String(w).toLowerCase();
function textOk(st, a) {
  const k = answerKey(a.text);
  if (st.judged && typeof st.judged[k] === 'boolean') return st.judged[k];
  return !!a.ok;
}
function textPoints(slide, st, a) {
  if (!slide.points || !textOk(st, a)) return 0;
  const limit = (slide.time || 20) * 1000;
  return Math.round(slide.points * (1 - Math.min(1, a.ms / limit) / 2));
}
function textGroups(st) {
  const map = new Map();
  for (const a of Object.values(st.answers)) {
    if (typeof a.text !== 'string') continue;
    const key = answerKey(a.text);
    let g = map.get(key);
    if (!g) { g = { key, w: a.text, n: 0, ok: textOk(st, a), auto: !!a.ok, judged: !!(st.judged && typeof st.judged[key] === 'boolean') }; map.set(key, g); }
    g.n++;
  }
  return [...map.values()].sort((x, y) => y.n - x.n || Number(y.ok) - Number(x.ok) || x.w.localeCompare(y.w));
}
function qcmCounts(slide, st) {
  const counts = slide.answers.map(() => 0);
  for (const a of Object.values(st.answers)) if (counts[a.choice] !== undefined) counts[a.choice]++;
  return counts;
}
// options d'un vote : les nommés (vote du public) ou les lauréats (remise de prix)
function voteOptions(slide) {
  if (slide.type === 'scene') return slide.teams.map((name) => ({ name }));
  return slide.type === 'prix' ? slide.laureates : slide.nominees || [];
}
// tirage au sort de deux équipes parmi les téléphones connectés
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
// personnes tirées au sort lors de la dernière activité jouée (hors « toute la salle »)
function lastDrawnIds(slide) {
  let best = null;
  for (const s of pres.slides) {
    if (s.id === slide.id) continue;
    const st = live.states[s.id];
    if (!st || !st.drawAt) continue;
    let ids = null;
    if (s.type === 'scene' && s.draw && s.perTeam > 0 && st.teams) ids = st.teams.flat().map((m) => m.id);
    if (s.type === 'blindtest' && st.performer) ids = st.performer.team != null ? teamMembers(st.performer.team).map((p) => p.id) : [st.performer.id];
    if (ids && (!best || st.drawAt > best.at)) best = { at: st.drawAt, ids };
  }
  return new Set(best ? best.ids : []);
}
function doDraw(slide, st) {
  const pool = shuffle([...connectedPids()].map((id) => live.players[id]).filter(Boolean));
  let picks = pool;
  st.reused = 0;
  if (slide.perTeam > 0) {
    // on évite les personnes déjà montées sur scène au jeu précédent ; s'il manque du monde, on les reprend
    const excluded = lastDrawnIds(slide);
    picks = pool.filter((p) => !excluded.has(p.id)).concat(pool.filter((p) => excluded.has(p.id))).slice(0, slide.perTeam * 2);
    st.reused = picks.filter((p) => excluded.has(p.id)).length;
  }
  const teams = [[], []];
  picks.forEach((p, i) => teams[i % 2].push({ id: p.id, name: p.name, avatar: p.avatar }));
  st.teams = teams;
  st.drawAt = Date.now();
  st.drawMs = picks.length === 0 ? 800 : picks.length <= 8 ? 900 + picks.length * 1500 : Math.min(9000, 3000 + picks.length * 70);
  st.winner = null;
}
// duel d'équipes : une équipe déjà tirée dans un autre duel n'est plus tirée, ni une star déjà montée sur scène pour un duel.
// S'il ne reste plus assez d'équipes ou de stars « neuves », on en reprend (la régie est prévenue).
function duelHistory(slide) {
  const teams = new Set(), players = new Set();
  for (const s of pres.slides) {
    if (s.id === slide.id || s.type !== slide.type) continue;
    const x = live.states[s.id];
    if (!x) continue;
    if (x.duel) for (const t of x.duel.sides) teams.add(t);
    if (x.picks) for (const side of x.picks) for (const id of side) players.add(id);
  }
  return { teams, players };
}
// un duel n'est jamais bloqué : sans équipes formées, son premier tirage les forme (réglages de la slide « Formation des équipes »)
const duelReady = () => !teamsOn() || teamNames().length >= 2;
function duelEnsureTeams() {
  if (teamsOn()) return;
  const eq = pres.slides.find((x) => x.type === 'equipes');
  formTeams(eq || { id: 'auto', teamNames: TEAM_NAMES.slice(0, 8) });
  // la slide « Formation des équipes » montrera ces équipes-là, sans nouveau tirage
  if (eq) stateOf(eq).phase = 'draw';
}
// tri au hasard, puis par priorité (0 = d'abord)
const byRank = (list, rank) => shuffle(list).map((x, k) => [rank(x), k, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((r) => r[2]);
function duelDrawTeams(slide, st, avoid) {
  const used = duelHistory(slide).teams;
  // d'abord les équipes qui ont des stars (une équipe vide n'est tirée que s'il n'y a pas assez de monde, en répétition par exemple)
  const pool = byRank(teamNames().map((_, i) => i), (i) => (teamMembers(i).length ? 0 : 4) + (used.has(i) ? 2 : 0) + (avoid && avoid.includes(i) ? 1 : 0));
  const sides = pool.slice(0, 2);
  st.duel = sides.length === 2 ? { sides, at: Date.now(), ms: 5800, reused: sides.filter((i) => used.has(i)).length } : null;
  st.picks = null; st.picksAt = null; st.picksMs = 0; st.picksReused = 0;
  st.winner = null; st.timer = null;
}
function duelDrawPlayers(slide, st, avoid) {
  if (!st.duel) return;
  const used = duelHistory(slide).players;
  const conn = connectedPids();
  st.picks = st.duel.sides.map((ti) => byRank(teamMembers(ti), (p) => (used.has(p.id) ? 4 : 0) + (conn.has(p.id) ? 0 : 2) + (avoid && avoid.has(p.id) ? 1 : 0)).slice(0, slide.perTeam).map((p) => p.id));
  st.picksReused = st.picks.flat().filter((id) => used.has(id)).length;
  st.picksAt = Date.now();
  const n = Math.max(0, ...st.picks.map((x) => x.length));
  st.picksMs = n ? 500 + 2 * n * 1500 + 1100 : 800;
  st.winner = null; st.timer = null;
}
// ---------------------------------------------------------------- battle de danse
// tirage des deux équipes (comme le duel), puis chaque équipe désigne son danseur sur les téléphones (la régie peut trancher)
function danceDraw(slide, st, avoid) {
  duelDrawTeams(slide, st, avoid);
  st.choose = {}; st.forced = [null, null]; st.picks = null; st.picksAt = null; st.picksMs = 0;
  st.votes = {}; st.cheers = [0, 0]; st.videoAt = null; st.result = null;
}
// les membres d'une équipe en scène, avec les voix reçues de leurs coéquipiers
function danceTally(st, k) {
  if (!st.duel) return [];
  const ti = st.duel.sides[k], conn = connectedPids(), n = {};
  for (const [voter, pick] of Object.entries(st.choose || {})) if (teamOfPid(voter) === ti && teamOfPid(pick) === ti) n[pick] = (n[pick] || 0) + 1;
  return teamMembers(ti).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, n: n[p.id] || 0, on: conn.has(p.id) }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'fr'));
}
const danceVoters = (st, k) => (st.duel ? Object.keys(st.choose || {}).filter((id) => teamOfPid(id) === st.duel.sides[k]).length : 0);
// le danseur de chaque équipe : celui que la régie a choisi, sinon le plus désigné (au hasard en cas d'égalité),
// sinon un membre connecté tiré au sort (de préférence pas déjà monté sur scène pour une autre battle)
function danceLock(slide, st) {
  if (!st.duel) return;
  const used = duelHistory(slide).players, conn = connectedPids();
  st.picks = st.duel.sides.map((ti, k) => {
    const members = teamMembers(ti);
    if (!members.length) return [];
    const forced = st.forced && st.forced[k];
    if (forced && members.some((p) => p.id === forced)) return [forced];
    const tally = danceTally(st, k);
    const top = tally.length && tally[0].n ? tally.filter((x) => x.n === tally[0].n).map((x) => live.players[x.id]).filter(Boolean) : [];
    const pool = top.length ? top : members;
    return [byRank(pool, (p) => (conn.has(p.id) ? 0 : 4) + (used.has(p.id) ? 1 : 0))[0].id];
  });
  st.picksAt = Date.now(); st.picksMs = 3400;
}
const danceIsDancer = (st, pid) => !!(st.picks && st.picks.some((ids) => ids.includes(pid)));
// mode « volontaires » : la régie désigne les danseurs (une star inscrite, ou un simple nom pour quelqu'un sans téléphone)
const danceN = (slide, st) => (slide.pick === 'teams' ? 2 : Math.max(2, Math.min(8, st.castN || slide.count || 2)));
function danceCast(slide, st) { const n = danceN(slide, st); st.cast = (st.cast || []).slice(0, n); while (st.cast.length < n) st.cast.push(null); return st.cast; }
const danceCastReady = (slide, st) => danceCast(slide, st).every(Boolean);
// qui a répondu « oui » sur son téléphone (dans l'ordre des réponses)
const danceVolIds = (st) => Object.entries(st.vol || {}).filter(([id, yes]) => yes && live.players[id]).map(([id]) => id);
// tirage au sort parmi les volontaires pour les places encore vides (les connectés d'abord)
function danceDrawVol(slide, st) {
  const cast = danceCast(slide, st), conn = connectedPids();
  const taken = new Set(cast.filter(Boolean).map((c) => c.id));
  const pool = byRank(danceVolIds(st).filter((id) => !taken.has(id)).map((id) => live.players[id]), (p) => (conn.has(p.id) ? 0 : 4));
  let n = 0;
  for (let k = 0; k < cast.length && pool.length; k++) if (!cast[k]) { const p = pool.shift(); cast[k] = { id: p.id, name: p.name, avatar: p.avatar }; n++; }
  return n;
}
function danceLockCast(slide, st) { st.picks = danceCast(slide, st).map((c) => (c && c.id ? [c.id] : [])); st.picksAt = Date.now(); st.picksMs = 1200 + st.picks.length * 700; }
// les deux danseurs tels que les écrans les montrent
function danceDancers(slide, st) {
  if (slide.pick !== 'teams' && st.cast) return st.cast.map((c) => { if (!c) return null; const p = c.id && live.players[c.id]; return p ? { name: p.name, avatar: p.avatar } : { name: c.name, avatar: c.avatar || '💃' }; });
  return (st.picks || [[], []]).map((ids) => { const p = live.players[ids[0]]; return p ? { name: p.name, avatar: p.avatar } : null; });
}
// mode « volontaires » : la couleur de chaque danseur est celle de son équipe (sinon rubis, saphir, émeraude… s'ils partagent une équipe ou n'en ont pas)
function danceSoloSides(slide, st) {
  const cast = danceCast(slide, st);
  const ti = cast.map((c) => (c && c.id ? teamOfPid(c.id) : null));
  const distinct = ti.every((t) => t != null) && new Set(ti).size === ti.length;
  return cast.map((c, k) => { const t = ti[k] != null ? teamInfo(ti[k]) : null; return { i: distinct ? ti[k] : k, name: t ? t.name : 'Volontaire', avatar: t ? t.avatar : '🙋', solo: !t }; });
}
// qui vote : toute la salle sauf les danseurs ; les équipes en scène seulement si la slide le permet
const danceCanVote = (slide, st, pid) => !!(st.picks && !danceIsDancer(st, pid) && (slide.teamVote || !st.duel || !st.duel.sides.includes(teamOfPid(pid))));
function danceCounts(st) { const n = st.picks ? st.picks.length : 2, c = new Array(n).fill(0); for (const k of Object.values(st.votes || {})) if (Number.isInteger(k) && k >= 0 && k < n) c[k]++; return c; }
function danceEligible(slide, st) { let n = 0; for (const id of connectedPids()) if (live.players[id] && danceCanVote(slide, st, id)) n++; return n; }
// le plus de voix l'emporte ; à égalité (ou sans aucun vote), les premiers ex æquo se partagent la victoire
function danceResult(st) { const c = danceCounts(st), max = Math.max(...c); return { votes: c, winner: c.map((x, k) => (x === max ? k : -1)).filter((k) => k >= 0) }; }
function dancePhase(slide, st, phase, from) {
  if (from === 'reveal' && phase !== 'reveal') unapplyScores(slide, st);
  // la musique de fond se tait pendant la vidéo et la battle (la vidéo a son propre son), puis revient au résultat
  if ((phase === 'video' || phase === 'open') && slide.video && live.music.playing) { live.music.playing = false; st.musicWas = true; }
  if (!['video', 'open'].includes(phase) && st.musicWas) { live.music.playing = true; st.musicWas = false; }
  if (phase === 'video') st.videoAt = Date.now();
  if (phase === 'open') {
    if (slide.video && !st.videoAt) st.videoAt = Date.now();
    if (from !== 'reveal') { st.votes = {}; st.cheers = new Array(st.picks ? st.picks.length : 2).fill(0); }
    st.result = null;
  }
  if (phase === 'reveal') st.result = danceResult(st);
  if (['intro', 'teams', 'choose', 'face'].includes(phase)) st.videoAt = null;
  if (phase === 'choose') { st.picks = null; st.picksAt = null; }
}
// effets visuels des votes et encouragements : directement aux écrans (pas de diffusion complète à chaque tape)
function danceFx(slide, side, k, a) { nsp.to('screens').to('admins').emit('danceFx', { s: slide.id, side, k, a: a || '' }); }

// blind test : un seul groupe tiré au sort. Si les équipes ont été formées, on tire une équipe.
// On évite ceux qui ont déjà joué un blind test et ceux tirés au jeu précédent ; s'il ne reste personne, on les reprend.
const isPerformer = (st, pid) => !!(st.performer && (st.performer.team != null ? teamOfPid(pid) === st.performer.team : st.performer.id === pid));
function setTeamPerformer(st, i) { const t = teamInfo(i); st.performer = t ? { team: i, name: t.name, avatar: t.avatar } : null; }
function doDrawOne(slide, st) {
  st.manual = false;
  st.drawAt = Date.now();
  if (teamsOn()) {
    const played = new Set();
    let last = null;
    for (const s of pres.slides) {
      if (s.id === slide.id || s.type !== 'blindtest') continue;
      const x = live.states[s.id];
      if (!x || !x.performer || x.performer.team == null) continue;
      played.add(x.performer.team);
      if (!last || x.drawAt > last.at) last = { at: x.drawAt, team: x.performer.team };
    }
    const pool = shuffle(teamNames().map((_, i) => i).filter((i) => teamMembers(i).length));
    const fresh = pool.filter((i) => !played.has(i) && (!last || i !== last.team));
    const notLast = pool.filter((i) => !last || i !== last.team);
    const pick = fresh.length ? fresh[0] : notLast.length ? notLast[0] : pool.length ? pool[0] : null;
    st.reused = pick !== null && !fresh.length ? (last && pick === last.team ? 'last' : 'played') : '';
    if (pick === null) st.performer = null; else setTeamPerformer(st, pick);
    st.drawMs = pick !== null ? 4200 : 800;
    return;
  }
  const pool = shuffle([...connectedPids()].map((id) => live.players[id]).filter(Boolean));
  const played = new Set();
  for (const s of pres.slides) {
    if (s.id === slide.id || s.type !== 'blindtest') continue;
    const x = live.states[s.id];
    if (x && x.performer && x.performer.id) played.add(x.performer.id);
  }
  const last = lastDrawnIds(slide);
  const fresh = pool.filter((p) => !played.has(p.id) && !last.has(p.id));
  const notLast = pool.filter((p) => !last.has(p.id));
  const pick = fresh[0] || notLast[0] || pool[0] || null;
  st.reused = pick && !fresh.length ? (last.has(pick.id) ? 'last' : 'played') : '';
  st.performer = pick ? { id: pick.id, name: pick.name, avatar: pick.avatar } : null;
  st.drawMs = pick ? 4200 : 800;
}

// blind test : comparaison souple des titres (majuscules, accents, tirets, articles, petites fautes)
const TITLE_FILLER = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'the', 'a', 'an', 'of', 'et', 'and']);
const GUESS_FILLER = new Set(['c', 'est', 'cest', 'etait', 'ca', 'film', 'je', 'crois', 'pense', 'dirais', 'que', 'qu', 'peut', 'etre']);
const ROMAN = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' }; // « épisode V » = « épisode 5 »
function titleWords(t) {
  return String(t || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' et ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => ROMAN[w] || w);
}
function significant(words, extra) {
  const f = words.filter((w) => !TITLE_FILLER.has(w) && !(extra && extra.has(w)));
  return f.length ? f : words;
}
function lev(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const tolerance = (n) => (n <= 4 ? 0 : n <= 7 ? 1 : n <= 13 ? 2 : 3);
function titleCandidates(slide) {
  const out = [];
  for (const t of [slide.answer, ...String(slide.alternatives || '').split(/\n|;/)]) {
    if (!t || !t.trim()) continue;
    out.push(t);
    const head = t.split(/\s*[:(–—]\s*|\s+-\s+/)[0];   // « Star Wars : Un nouvel espoir » → « Star Wars »
    if (head && head !== t && titleWords(head).join('').length >= 4) out.push(head);
  }
  return out;
}
function titleMatches(slide, guess) {
  const gw = titleWords(guess);
  const g = significant(gw, GUESS_FILLER);
  const gc = g.join('');
  if (!gc) return false;
  for (const cand of titleCandidates(slide)) {
    const aw = titleWords(cand);
    const a = significant(aw);
    const ac = a.join('');
    if (!ac) continue;
    // un nombre doit être exact : 1997 ≠ 1998, « Star Wars 6 » ≠ « Star Wars 5 »
    const digits = (x) => x.replace(/\D/g, '');
    const num = digits(ac);
    const numOk = (x) => !num || digits(x) === num;
    const tol = /^\d+$/.test(ac) ? 0 : tolerance(ac.length);
    if (lev(gc, ac) <= tol && numOk(gc)) return true;
    if (lev(gw.join(''), aw.join('')) <= (/^\d+$/.test(aw.join('')) ? 0 : tolerance(aw.join('').length)) && numOk(gw.join(''))) return true; // « La La Land » écrit « lalaland »
    // le titre noyé dans une phrase courte (« c'est Star Wars 4 »), mais pas une liste de films
    if (ac.length >= 4 && g.length > a.length && g.length - a.length <= 2) {
      for (let i = 0; i + a.length <= g.length; i++) { const part = g.slice(i, i + a.length).join(''); if (lev(part, ac) <= tol && numOk(part)) return true; }
    }
  }
  return false;
}

function teamOf(st, pid) {
  if (!st.teams) return null;
  const i = st.teams.findIndex((t) => t.some((m) => m.id === pid));
  return i >= 0 ? i : null;
}
function prixSteps(slide) { const n = slide.laureates.length; return n + (n > 1 ? 1 : 0); }
const prixVote = (slide) => slide.vote && slide.laureates.length >= 2;
function voteCounts(slide, st) {
  const counts = voteOptions(slide).map(() => 0);
  for (const v of Object.values(st.votes)) if (counts[v] !== undefined) counts[v]++;
  return counts;
}
function winnersOf(counts) {
  const max = Math.max(0, ...counts);
  if (max === 0) return [];
  return counts.map((c, i) => (c === max ? i : -1)).filter((i) => i >= 0);
}
function wordList(st, keyOf = (w) => w.toLowerCase()) {
  const map = new Map();
  for (const words of Object.values(st.words)) for (const w of words) {
    const key = keyOf(w);
    const e = map.get(key) || { w, n: 0 };
    e.n++; map.set(key, e);
  }
  const hidden = new Set(st.hidden);
  return [...map.entries()].filter(([k]) => !hidden.has(k)).map(([, e]) => e).sort((a, b) => b.n - a.n || a.w.localeCompare(b.w)).slice(0, 80);
}
// ---------------------------------------------------------------- chasse aux références
// Chacun touche sur son téléphone les clins d'œil au cinéma qu'il repère dans l'image. Une zone touchée demande
// ensuite « Quel film ? » (4 choix, toujours les mêmes pour cette personne et cette zone) : une mauvaise réponse et la
// zone est perdue pour elle. Un toucher à côté de toute zone fait attendre 2 secondes (pas de tapotage au hasard).
const HUNT_MISS_LOCK = 2000;
const FILM_POOL = ['Titanic', 'Le Parrain', 'Star Wars', 'Jurassic Park', 'Retour vers le futur', 'Harry Potter', 'Le Seigneur des anneaux', 'Pulp Fiction', 'Matrix',
  'Forrest Gump', 'E.T. l’extra-terrestre', 'Les Dents de la mer', 'Indiana Jones', 'Pirates des Caraïbes', 'Le Roi Lion', 'La Reine des neiges', 'Toy Story', 'Shrek',
  'Avatar', 'Gladiator', 'Rocky', 'Grease', 'Le Fabuleux Destin d’Amélie Poulain', 'Intouchables', 'Le Dîner de cons', 'Astérix et Obélix : Mission Cléopâtre',
  'La Grande Vadrouille', 'Mamma Mia !', 'Top Gun', 'James Bond', 'Mission impossible', 'SOS Fantômes', 'Men in Black', 'Le Magicien d’Oz', 'Alien', 'Psychose',
  'Shining', 'Inception', 'La La Land', 'Les Visiteurs', 'Bienvenue chez les Ch’tis', 'Kill Bill', 'Le Grand Bleu', 'Les Choristes', 'Ratatouille', 'King Kong'];
const huntPts = (slide, f) => Math.round(slide.points * (f.first && slide.firstBonus ? 1.5 : 1));
function huntTotals(slide, st) {
  const out = {};
  for (const [pid, list] of Object.entries(st.finds || {})) out[pid] = list.reduce((t, f) => t + huntPts(slide, f), 0);
  return out;
}
// « Quel film ? » : la bonne réponse et d'autres films (ceux des autres zones d'abord, puis des classiques),
// ou tous les films de l'image par ordre alphabétique (choices = 0)
function huntChoices(slide, i) {
  const good = slide.spots[i].film;
  if (slide.choices === 0) {
    const seen = new Set(), all = [];
    for (const p of slide.spots) { const k = nameKey(p.film); if (k && !seen.has(k)) { seen.add(k); all.push(p.film); } }
    all.sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
    return { i, choices: all, correct: all.findIndex((f) => nameKey(f) === nameKey(good)), all: true };
  }
  const nWrong = Math.max(1, (slide.choices || 4) - 1);
  const keys = new Set([nameKey(good)]);
  const others = shuffle(slide.spots.map((p) => p.film).filter(Boolean)).concat(shuffle(FILM_POOL.slice()));
  const wrong = [];
  for (const f of others) {
    const k = nameKey(f);
    if (!k || keys.has(k)) continue;
    keys.add(k); wrong.push(f);
    if (wrong.length >= nWrong) break;
  }
  const choices = shuffle([good, ...wrong]);
  return { i, choices, correct: choices.indexOf(good) };
}
function huntFind(slide, st, pid, i) {
  st.finds = st.finds || {}; st.firstBy = st.firstBy || {}; st.feed = st.feed || [];
  const list = st.finds[pid] || (st.finds[pid] = []);
  if (list.some((f) => f.i === i)) return null;
  const first = st.firstBy[i] == null;
  if (first) st.firstBy[i] = pid;
  const f = { i, ms: Date.now() - (st.openedAt || Date.now()), first };
  list.push(f);
  st.feedK = (st.feedK || 0) + 1;
  st.feed.push({ pid, n: list.length, k: st.feedK });
  if (st.feed.length > 12) st.feed.splice(0, st.feed.length - 12);
  return f;
}
function huntSpotsView(slide, st) {
  const counts = slide.spots.map(() => 0);
  for (const list of Object.values(st.finds || {})) for (const f of list) if (counts[f.i] != null) counts[f.i]++;
  return slide.spots.map((p, i) => {
    const fb = st.firstBy && st.firstBy[i] && live.players[st.firstBy[i]];
    return { x: p.x, y: p.y, r: p.r, film: p.film, what: p.what, n: counts[i], first: fb ? fb.name : '' };
  });
}
function huntBoard(st) {
  return Object.entries(st.finds || {}).filter(([id, l]) => l.length && live.players[id])
    .map(([id, l]) => ({ id, name: live.players[id].name, avatar: live.players[id].avatar, n: l.length, last: l[l.length - 1].ms }))
    .sort((a, b) => b.n - a.n || a.last - b.last);
}

// ---------------------------------------------------------------- jeu d'arène (temps réel)
// Le serveur fait vivre la partie 30 fois par seconde. L'écran de projection reçoit les positions 20 fois par seconde
// (événement « arena »), chaque téléphone son propre état 5 fois par seconde (« arenaMe »), la régie 5 fois par seconde :
// rien de tout cela ne passe par la diffusion habituelle de l'état de la cérémonie.
const ARENA_COUNT = 3200; // « 3, 2, 1… Action ! » avant le départ
// bousculade : deux adversaires (l'un au moins chargé) qui se rentrent dedans à plus de bumpV px/s lâchent tout,
// sont déboussolés (daze) puis protégés un instant (bumpSafe) ; simulation à 40 joueurs : ~4 par joueur et par minute
const AR = { x0: 40, x1: 1880, y0: 152, y1: 1046, R: 30, speed: 430, carryMax: 6, grab: 26, daze: 1000, bumpSafe: 4500, bumpV: 300, dashCd: 5000, dashMs: 900 };
const arenaFoes = (a, b) => (arena.teams ? a.team != null && b.team != null && a.team !== b.team : true);
// objets à ramasser (même ordre que dans stage.js) : 🍿 🎟️ 🎞️ 🎬 ⭐ 🏆 — valeur et fréquence d'apparition
const AR_ITEMS = [{ v: 1, w: 40 }, { v: 2, w: 22 }, { v: 2, w: 18 }, { v: 3, w: 12 }, { v: 5, w: 6 }, { v: 10, w: 0 }];
let arena = null, arenaLoop = null;
const arenaColor = (team, n) => (team != null ? team % 12 : 12 + (n % 10));
const clampPos = (x, y) => ({ x: Math.min(AR.x1 - AR.R, Math.max(AR.x0 + AR.R, x)), y: Math.min(AR.y1 - AR.R, Math.max(AR.y0 + AR.R, y)) });
// les loges : une par équipe, réparties sur une ellipse autour du plateau (4 loges communes sans équipes)
function arenaBases(teams) {
  const cx = (AR.x0 + AR.x1) / 2, cy = (AR.y0 + AR.y1) / 2;
  const n = teams || 4;
  const r = n > 10 ? 62 : n > 8 ? 72 : 86;
  const rx = (AR.x1 - AR.x0) / 2 - r - 26, ry = (AR.y1 - AR.y0) / 2 - r - 22;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = teams ? Math.PI + (i * 2 * Math.PI) / n : Math.PI / 4 + (i * Math.PI) / 2;
    out.push({ x: Math.round(cx + Math.cos(a) * rx), y: Math.round(cy + Math.sin(a) * ry), r });
  }
  return out;
}
const arenaTeamCount = () => (teamsOn() ? teamNames().length : 0);
function arenaNew(slide, st) {
  const teams = arenaTeamCount();
  arena = { slideId: slide.id, st, t: Date.now(), ents: new Map(), items: [], itemId: 1, n: 1, events: [], metaV: 1, metaSentV: 0, metaAt: 0,
    sent: 0, meAt: 0, adminAt: 0, rosterAt: 0, teams, bases: arenaBases(teams), spawnAt: 0, oscarAt: 0 };
}
function arenaHome(e) {
  const b = arena.teams && e.team != null ? arena.bases[e.team % arena.bases.length] : arena.bases[e.n % arena.bases.length];
  const a = Math.random() * Math.PI * 2, d = Math.random() * b.r * 0.75;
  return clampPos(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d);
}
function arenaAdd(pid) {
  if (!live.players[pid]) return null;
  const e = { n: arena.n++, pid, team: arena.teams ? teamOfPid(pid) : null, x: 0, y: 0, vx: 0, vy: 0, ix: 0, iy: 0, last: 0, carry: [],
    stun: 0, shield: 0, daze: 0, gift: null, cutAt: 0, dashAt: 0, dashUntil: 0, ping: 0, on: true, offAt: 0 };
  Object.assign(e, arenaHome(e));
  arena.ents.set(pid, e);
  arena.metaV++;
  return e;
}
function arenaDrop(e) {
  const n = e.carry.length;
  e.carry.forEach((k, j) => {
    const a = (j / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.7, d = 60 + Math.random() * 60;
    const p = clampPos(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d);
    arena.items.push({ id: arena.itemId++, k, x: Math.round(p.x), y: Math.round(p.y) });
  });
  e.carry = [];
}
function arenaRoster(now) {
  const teams = arenaTeamCount();
  if (teams !== arena.teams) { arena.teams = teams; arena.bases = arenaBases(teams); arena.metaV++; }
  const conn = connectedPids();
  for (const pid of conn) {
    const e = arena.ents.get(pid);
    if (!e) { arenaAdd(pid); continue; }
    if (!e.on) { e.on = true; arena.metaV++; }
    const t = arena.teams ? teamOfPid(pid) : null;
    if (t !== e.team) { e.team = t; arena.metaV++; }
  }
  for (const [pid, e] of arena.ents) {
    if (conn.has(pid)) continue;
    if (e.on) { e.on = false; e.offAt = now; e.ix = e.iy = 0; arena.metaV++; }
    else if (now - e.offAt > 10000 || !live.players[pid]) { arenaDrop(e); arena.ents.delete(pid); arena.metaV++; }
  }
}
function arenaPickKind() {
  const tot = AR_ITEMS.reduce((t, it) => t + it.w, 0);
  let r = Math.random() * tot;
  for (let k = 0; k < AR_ITEMS.length; k++) { r -= AR_ITEMS[k].w; if (r < 0) return k; }
  return 0;
}
function arenaSpawnItem(k, central) {
  const cx = (AR.x0 + AR.x1) / 2, cy = (AR.y0 + AR.y1) / 2;
  for (let tries = 0; tries < 24; tries++) {
    const x = central ? cx + (Math.random() - 0.5) * 640 : AR.x0 + 60 + Math.random() * (AR.x1 - AR.x0 - 120);
    const y = central ? cy + (Math.random() - 0.5) * 360 : AR.y0 + 50 + Math.random() * (AR.y1 - AR.y0 - 100);
    if (arena.bases.some((b) => Math.hypot(x - b.x, y - b.y) < b.r + 55)) continue;
    if (arena.items.some((it) => Math.hypot(x - it.x, y - it.y) < 62)) continue;
    const it = { id: arena.itemId++, k, x: Math.round(x), y: Math.round(y) };
    arena.items.push(it);
    return it;
  }
  return null;
}
const arenaItemTarget = () => Math.min(60, 10 + Math.round(arena.ents.size * 0.9));
function arenaPhase(slide, st, phase) {
  if (!arena || arena.slideId !== slide.id || arena.st !== st) arenaNew(slide, st);
  if (phase === 'open') {
    st.banked = {}; st.gift = {};
    arena.items = [];
    arenaRoster(Date.now());
    for (const e of arena.ents.values()) {
      e.carry = []; e.stun = e.shield = e.daze = e.cutAt = e.dashAt = e.dashUntil = 0; e.vx = e.vy = 0; e.gift = null;
      Object.assign(e, arenaHome(e));
    }
    const n0 = Math.round(arenaItemTarget() * 0.6);
    for (let i = 0; i < n0; i++) arenaSpawnItem(arenaPickKind());
    arena.spawnAt = st.goAt; arena.oscarAt = st.goAt + 15000;
    arena.events.push({ t: 'start' });
  }
  if (phase === 'reveal') st.result = arenaResult(slide, st);
}
function arenaResult(slide, st) {
  const b = st.banked || {};
  const list = Object.entries(b).filter(([pid]) => live.players[pid]).map(([pid, pts]) => ({ pid, pts })).sort((x, y) => y.pts - x.pts);
  const res = { top: list.slice(0, 5).map(({ pid, pts }) => ({ name: live.players[pid].name, avatar: live.players[pid].avatar, pts })), total: list.reduce((t, x) => t + x.pts, 0) };
  if (teamsOn()) {
    const ref = teamRefSize(), mode = teamScoreMode();
    res.teams = teamNames().map((n, i) => {
      const m = teamMembers(i);
      const sum = m.reduce((t, p) => t + (b[p.id] || 0), 0) + ((st.gift && st.gift[i]) || 0);
      const pts = !m.length ? 0 : mode === 'moyenne' ? Math.round(sum / m.length) : mode === 'equitable' ? Math.round((sum * ref) / m.length) : sum;
      return { i, name: n.name, avatar: n.avatar, pts, raw: sum, size: m.length };
    }).filter((t) => t.size).sort((x, y) => y.pts - x.pts || x.size - y.size);
    res.note = teamNote();
  }
  return res;
}
// points de chaque joueur dans la manche : ce qu'il a rapporté + sa part des cadeaux reçus par son équipe
function arenaShares(st) {
  const out = Object.assign({}, st.banked || {});
  if (st.gift && teamsOn()) for (const [t, pts] of Object.entries(st.gift)) {
    const m = teamMembers(Number(t));
    for (const p of m) out[p.id] = (out[p.id] || 0) + pts / m.length;
  }
  return out;
}
function arenaTotals(slide, st) {
  const out = {};
  for (const [pid, pts] of Object.entries(arenaShares(st))) out[pid] = Math.round(pts * slide.points);
  return out;
}
// la boucle tourne seulement quand le jeu d'arène est à l'écran (échauffement ou partie)
function arenaSync() {
  const slide = curSlide();
  const st = slide && slide.type === 'arene' ? live.states[slide.id] : null;
  const active = !!st && (st.phase === 'intro' || st.phase === 'open');
  if (active) {
    if (!arena || arena.slideId !== slide.id || arena.st !== st) { arenaNew(slide, st); if (st.phase === 'open') arenaPhase(slide, st, 'open'); }
    if (!arenaLoop) arenaLoop = setInterval(arenaTick, 25); // 40 pas de calcul par seconde, 20 envois
  } else {
    if (arenaLoop) { clearInterval(arenaLoop); arenaLoop = null; }
    if (arena && (!slide || arena.slideId !== slide.id)) arena = null;
  }
}
function arenaTick() {
  const slide = curSlide();
  const st = slide && slide.type === 'arene' ? live.states[slide.id] : null;
  if (!st || !arena || arena.slideId !== slide.id || arena.st !== st || !(st.phase === 'intro' || st.phase === 'open')) { arenaSync(); return; }
  const now = Date.now();
  const dt = Math.min(0.1, Math.max(0, (now - arena.t) / 1000));
  arena.t = now;
  if (now - arena.rosterAt > 1000) { arena.rosterAt = now; arenaRoster(now); }
  const counting = st.phase === 'open' && now < st.goAt;
  const playing = st.phase === 'open' && now >= st.goAt && now < st.endsAt;
  const ents = [...arena.ents.values()];
  for (const e of ents) {
    let ix = e.ix, iy = e.iy;
    if (!e.on || now - e.last > 2500 || now < e.stun || now < (e.daze || 0) || counting || (st.phase === 'open' && now >= st.endsAt)) { ix = 0; iy = 0; }
    const sp = AR.speed * (now < e.dashUntil ? 1.85 : 1) * Math.max(0.66, 1 - 0.055 * e.carry.length);
    const k = 1 - Math.exp(-dt * 11);
    e.vx += (ix * sp - e.vx) * k; e.vy += (iy * sp - e.vy) * k;
    const c = clampPos(e.x + e.vx * dt, e.y + e.vy * dt);
    e.x = c.x; e.y = c.y;
  }
  // personne ne se superpose : on écarte les personnages qui se touchent
  const min = AR.R * 2;
  for (let i = 0; i < ents.length; i++) {
    const a = ents[i];
    if (!a.on) continue;
    for (let j = i + 1; j < ents.length; j++) {
      const b = ents[j];
      if (!b.on) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      if (dx > min || dx < -min || dy > min || dy < -min) continue;
      let d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d = Math.hypot(dx, dy); }
      const push = (min - d) / 2;
      a.x -= (dx / d) * push; a.y -= (dy / d) * push; b.x += (dx / d) * push; b.y += (dy / d) * push;
      // vraie collision : des adversaires, au moins un des deux chargé, qui se rentrent dedans (pas un simple frôlement)
      if (playing && slide.attacks && (a.carry.length || b.carry.length) && arenaFoes(a, b) && now >= a.shield && now >= b.shield && now >= a.stun && now >= b.stun
        && ((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / d > AR.bumpV) arenaBump(a, b, dx / d, dy / d, now);
    }
  }
  for (const e of ents) { const c = clampPos(e.x, e.y); e.x = c.x; e.y = c.y; }
  if (playing) {
    const loose = arena.items.length;
    const target = arenaItemTarget();
    if (loose < target && now >= arena.spawnAt) { arenaSpawnItem(arenaPickKind()); arena.spawnAt = now + (loose < target / 2 ? 90 : 300); }
    if (now >= arena.oscarAt) {
      arena.oscarAt = now + 21000;
      const it = arenaSpawnItem(5, true);
      if (it) arena.events.push({ t: 'oscar', x: it.x, y: it.y });
    }
    st.banked = st.banked || {};
    for (const e of ents) {
      if (!e.on || now < e.stun || now < (e.daze || 0)) continue;
      if (e.carry.length < AR.carryMax) {
        for (let q = arena.items.length - 1; q >= 0; q--) {
          const it = arena.items[q];
          if (Math.abs(it.x - e.x) > AR.R + AR.grab || Math.abs(it.y - e.y) > AR.R + AR.grab || Math.hypot(it.x - e.x, it.y - e.y) > AR.R + AR.grab) continue;
          arena.items.splice(q, 1);
          e.carry.push(it.k);
          arena.events.push({ t: 'pick', n: e.n, k: it.k, x: it.x, y: it.y });
          if (e.carry.length >= AR.carryMax) break;
        }
      }
      if (e.carry.length) {
        const bi = arena.bases.findIndex((b) => Math.hypot(b.x - e.x, b.y - e.y) < b.r);
        if (bi >= 0) {
          const pts = e.carry.reduce((t, k) => t + AR_ITEMS[k].v, 0);
          if (!arena.teams || bi === e.team) {
            st.banked[e.pid] = (st.banked[e.pid] || 0) + pts;
            arena.events.push({ t: 'bank', n: e.n, p: pts, b: bi, x: Math.round(e.x), y: Math.round(e.y) });
          } else {
            // passé chargé dans la loge d'une autre équipe : tout lui est offert
            st.gift = st.gift || {};
            st.gift[bi] = (st.gift[bi] || 0) + pts;
            arena.events.push({ t: 'gift', n: e.n, p: pts, b: bi, x: Math.round(e.x), y: Math.round(e.y) });
            e.gift = { at: now, p: pts, b: bi };
          }
          e.carry = [];
          arena.meAt = 0; // le téléphone l'apprend tout de suite
          saveLive();
        }
      }
    }
  }
  if (now - arena.sent >= 48) arenaSend(now, st);
}
function arenaScores(st) {
  const b = st.banked || {};
  if (arena.teams) {
    const tot = teamNames().map(() => 0);
    for (const [pid, pts] of Object.entries(b)) { const t = teamOfPid(pid); if (t != null && t < tot.length) tot[t] += pts; }
    for (const [t, pts] of Object.entries(st.gift || {})) if (Number(t) < tot.length) tot[Number(t)] += pts;
    return tot.map((pts, i) => [i, pts]);
  }
  const out = [];
  for (const [pid, pts] of Object.entries(b)) { const e = arena.ents.get(pid); if (e) out.push([e.n, pts]); }
  return out.sort((x, y) => y[1] - x[1]).slice(0, 8);
}
function arenaMeta() {
  const names = teamNames();
  return { v: arena.metaV, teams: arena.teams,
    p: [...arena.ents.values()].map((e) => { const p = live.players[e.pid] || {}; return [e.n, p.name || '?', p.avatar || '🎬', arenaColor(e.team, e.n), e.team]; }),
    b: arena.bases.map((b, i) => { const t = arena.teams ? names[i] : null; return [b.x, b.y, b.r, t ? t.name : 'Loge', t ? t.avatar : '🎥', arena.teams ? i % 12 : -1]; }) };
}
function arenaSend(now, st) {
  arena.sent = now;
  const P = [];
  for (const e of arena.ents.values()) {
    let f = 0;
    if (now < e.stun) f |= 1; else if (now < e.shield) f |= 2;
    if (now < e.dashUntil) f |= 4;
    if (now < e.ping) f |= 8;
    if (!e.on) f |= 16;
    if (now < (e.daze || 0)) f |= 32;
    P.push([e.n, Math.round(e.x), Math.round(e.y), f, e.carry.join('')]);
  }
  const ph = st.phase === 'intro' ? 'warm' : now < st.goAt ? 'count' : now < st.endsAt ? 'play' : 'end';
  const frame = { s: arena.slideId, t: now, ph, go: st.goAt || 0, end: st.endsAt || 0, P, I: arena.items.map((it) => [it.id, it.k, it.x, it.y]), E: arena.events, S: arenaScores(st) };
  arena.events = [];
  const meta = arena.metaV !== arena.metaSentV || now - arena.metaAt > 1000;
  if (meta) { frame.M = arenaMeta(); arena.metaSentV = arena.metaV; arena.metaAt = now; }
  nsp.to('screens').volatile.emit('arena', frame);
  if (now - arena.adminAt >= 200) { arena.adminAt = now; nsp.to('admins').volatile.emit('arena', Object.assign({}, frame, { M: frame.M || arenaMeta() })); }
  if (now - arena.meAt >= 200) {
    arena.meAt = now;
    for (const e of arena.ents.values()) {
      if (!e.on) continue;
      nsp.to('p:' + e.pid).volatile.emit('arenaMe', { s: arena.slideId, t: now, ph, go: st.goAt || 0, end: st.endsAt || 0, c: e.carry.join(''), stun: Math.max(0, e.stun - now),
        dash: Math.max(0, e.dashAt - now), dz: Math.max(0, (e.daze || 0) - now), b: (st.banked && st.banked[e.pid]) || 0, col: arenaColor(e.team, e.n),
        g: e.gift && now - e.gift.at < 3500 ? [e.gift.at, e.gift.p, (teamNames()[e.gift.b] || {}).name || 'une autre équipe'] : null });
    }
  }
}
// sprint, « Où suis-je ? »
// deux adversaires se cognent : ils lâchent tout et sont déboussolés une seconde
function arenaBump(a, b, ux, uy, now) {
  const l = a.carry.length + b.carry.length;
  for (const [e, sg] of [[a, -1], [b, 1]]) {
    e.daze = now + AR.daze; e.shield = e.daze + AR.bumpSafe;
    e.vx = sg * ux * 320; e.vy = sg * uy * 320;
    arenaDrop(e);
  }
  arena.events.push({ t: 'bump', a: a.n, b: b.n, l, x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) });
  arena.meAt = 0;
}
function arenaAct(pid, kind) {
  const slide = curSlide();
  const st = slide && slide.type === 'arene' ? live.states[slide.id] : null;
  if (!st || !arena || arena.slideId !== slide.id || !(st.phase === 'intro' || st.phase === 'open')) return { ok: false };
  const e = arena.ents.get(pid) || arenaAdd(pid);
  if (!e) return { ok: false };
  const now = Date.now();
  if (kind === 'ping') { e.ping = now + 2600; arena.events.push({ t: 'ping', n: e.n }); return { ok: true }; }
  if (now < e.stun) return { ok: false, stun: e.stun - now };
  if (kind === 'dash') {
    if (now < e.dashAt) return { ok: false, wait: e.dashAt - now };
    if (st.phase === 'open' && (now < st.goAt || now >= st.endsAt)) return { ok: false };
    e.dashAt = now + AR.dashCd; e.dashUntil = now + AR.dashMs;
    arena.events.push({ t: 'dash', n: e.n });
    arena.meAt = 0;
    return { ok: true };
  }
  return { ok: false };
}

// blind test : même titre malgré les majuscules, accents, tirets ou points d'exclamation
const titleKey = (w) => titleWords(w).join(' ') || w.toLowerCase();
function applyScores(slide, st) {
  if (slide.type === 'cherche' || slide.type === 'arene') {
    if (st.applied) return;
    st.awarded = [];
    const per = slide.type === 'cherche' ? huntTotals(slide, st) : arenaTotals(slide, st);
    for (const [id, pts] of Object.entries(per)) { const p = live.players[id]; if (p && pts > 0) { p.score += pts; st.awarded.push([id, pts]); } }
    st.applied = true;
    return;
  }
  if (slide.type === 'blindtest') {
    if (st.applied || !st.found) return;
    st.awarded = [];
    const give = (id, pts) => { const p = live.players[id]; if (p && pts) { p.score += pts; st.awarded.push([id, pts]); } };
    // en équipes : chaque star de l'équipe reçoit les points (le score d'une équipe est la moyenne de ses stars)
    const crew = (team, pid) => (team != null ? teamMembers(team).map((p) => p.id) : pid ? [pid] : []);
    for (const id of crew(st.found.team, st.found.pid)) give(id, slide.points);
    if (st.performer && !isPerformer(st, st.found.pid)) for (const id of crew(st.performer.team, st.performer.id)) give(id, slide.playerPoints);
    st.applied = true;
    return;
  }
  if (slide.type === 'duel') {
    if (st.applied || !st.duel || !st.winner) return;
    st.awarded = [];
    // toute l'équipe gagnante marque les points (le score d'une équipe est la moyenne de ses stars)
    if (slide.points) for (const side of st.winner) for (const p of teamMembers(st.duel.sides[side])) { p.score += slide.points; st.awarded.push([p.id, slide.points]); }
    st.applied = true;
    return;
  }
  if (slide.type === 'danse') {
    if (st.applied || !st.result || (slide.pick === 'teams' && !st.duel)) return;
    st.awarded = [];
    // toute l'équipe gagnante marque les points ; en cas d'égalité, chaque équipe en reçoit la moitié
    const w = st.result.winner, pts = Math.round(slide.points / Math.max(1, w.length));
    // volontaires : le danseur gagnant marque les points ; équipes : chaque star de l'équipe gagnante
    if (pts && slide.pick !== 'teams') for (const k of w) { const id = st.picks && st.picks[k] && st.picks[k][0]; const p = id && live.players[id]; if (p) { p.score += pts; st.awarded.push([p.id, pts]); } }
    else if (pts) for (const k of w) for (const p of teamMembers(st.duel.sides[k])) { p.score += pts; st.awarded.push([p.id, pts]); }
    st.applied = true;
    return;
  }
  if (slide.type === 'scene') {
    if (st.applied || !slide.points || !st.teams || !st.winner) return;
    st.awarded = [];
    for (const t of st.winner) for (const m of st.teams[t] || []) { const p = live.players[m.id]; if (p) { p.score += slide.points; st.awarded.push(m.id); } }
    st.applied = true;
    return;
  }
  if (slide.type !== 'qcm' || st.applied) return;
  for (const [pid, a] of Object.entries(st.answers)) {
    if (qcmText(slide)) a.points = textPoints(slide, st, a);
    const p = live.players[pid];
    if (p && a.points) p.score += a.points;
  }
  st.applied = true;
}
function unapplyScores(slide, st) {
  if (slide.type === 'blindtest' || slide.type === 'duel' || slide.type === 'danse' || slide.type === 'cherche' || slide.type === 'arene') {
    if (!st.applied) return;
    for (const [id, pts] of st.awarded || []) { const p = live.players[id]; if (p) p.score = Math.max(0, p.score - pts); }
    st.applied = false; st.awarded = [];
    return;
  }
  if (slide.type === 'scene') {
    if (!st.applied) return;
    for (const id of st.awarded || []) { const p = live.players[id]; if (p) p.score = Math.max(0, p.score - slide.points); }
    st.applied = false; st.awarded = [];
    return;
  }
  if (slide.type !== 'qcm' || !st.applied) return;
  for (const [pid, a] of Object.entries(st.answers)) {
    const p = live.players[pid];
    if (p && a.points) p.score = Math.max(0, p.score - a.points);
  }
  st.applied = false;
}
function classementSteps(slide) {
  // étape 1 : rangs du bas jusqu'au 4e ; puis 3e, 2e, 1er
  const n = Math.min(slide.count, byTeams(slide) ? teamNames().length : Object.keys(live.players).length);
  if (!slide.progressive || n === 0) return 0;
  if (n <= 3) return Math.max(1, n);
  return 4;
}

// ---------------------------------------------------------------- transitions
function clearTimer(slideId) {
  const t = timers.get(slideId);
  if (t) { clearTimeout(t); timers.delete(slideId); }
}
function armTimer(slide, st) {
  clearTimer(slide.id);
  if (!st.endsAt) return;
  const ms = Math.max(0, st.endsAt - Date.now());
  timers.set(slide.id, setTimeout(() => {
    timers.delete(slide.id);
    const s = pres.slides.find((x) => x.id === slide.id);
    const cur = s && live.states[s.id];
    if (!cur || cur.phase !== 'open') return;
    if (s.type === 'qcm' || s.type === 'blindtest' || s.type === 'cherche' || s.type === 'arene' || s.type === 'danse') setPhase(s, 'reveal');
    else setPhase(s, 'closed');
    changed();
  }, ms + 250));
}
function setPhase(slide, phase) {
  const st = stateOf(slide);
  if (phase === st.phase) return;
  const from = st.phase;
  if (slide.type === 'blindtest') {
    // la musique de fond se tait pendant que le groupe joue, puis revient à la réponse
    if (phase === 'open' && slide.cutMusic && live.music.playing) { live.music.playing = false; st.musicWas = true; }
    if (phase !== 'open' && st.musicWas) { live.music.playing = true; st.musicWas = false; }
    if (st.phase === 'open') st.leftMs = st.endsAt ? Math.max(0, st.endsAt - Date.now()) : null;
  }
  if (phase === 'open') {
    st.openedAt = Date.now();
    const secs = slide.time || 0;
    st.endsAt = secs > 0 ? Date.now() + secs * 1000 : null;
    armTimer(slide, st);
    st.hintsGiven = 0;
    if (slide.type === 'arene') { st.goAt = Date.now() + ARENA_COUNT; st.endsAt = st.goAt + slide.time * 1000; armTimer(slide, st); }
    st.phase = phase; armHints(slide, st);
  } else {
    clearTimer(slide.id);
    clearHints(slide.id);
    st.endsAt = null;
  }
  if (slide.type === 'arene') arenaPhase(slide, st, phase);
  if (slide.type === 'danse') dancePhase(slide, st, phase, from);
  if (phase === 'reveal') applyScores(slide, st);
  if (slide.type === 'final' && (phase === 'black' || phase === 'curtain')) live.music.playing = false; // noir et silence, puis la chanson de la soirée dansante
  st.phase = phase;
}
function resetSlideState(slide) {
  if (slide.type === 'equipes' && live.teams && live.teams.slideId === slide.id) live.teams = null;
  const st = live.states[slide.id];
  if (st) unapplyScores(slide, st);
  if (st && st.musicWas) live.music.playing = true;
  clearTimer(slide.id);
  delete live.states[slide.id];
  stateOf(slide);
}
// compte à rebours de l'entracte
const timerTotal = (slide) => (slide.type === 'duel' ? slide.time * 1000 : Math.round(slide.minutes * 60000));
function timerLeft(st) { const t = st.timer; if (!t) return null; return t.running ? Math.max(0, t.endsAt - Date.now()) : t.remaining; }
function startTimer(slide, st) { const total = timerTotal(slide); st.timer = { running: true, endsAt: Date.now() + total, remaining: total }; }
function goto(i) {
  if (!pres.slides.length) return;
  const leaving = live.states[(curSlide() || {}).id];
  if (leaving && leaving.musicWas) { live.music.playing = true; leaving.musicWas = false; } // blind test quitté en plein jeu
  live.index = Math.max(0, Math.min(pres.slides.length - 1, i));
  live.overlay.board = false;
  live.overlay.qr = false; // le code QR plein écran s'efface quand on change de slide
  const st = stateOf(curSlide());
  const cs = curSlide();
  if (cs && cs.type === 'entracte' && cs.autostart && !st.timer) startTimer(cs, st);
  // musique de fond demandée par la slide
  if (cs && cs.music && cs.music.mode === 'play') live.music = { playing: true, src: cs.music.src || '' };
  if (cs && cs.music && cs.music.mode === 'stop') live.music.playing = false;
  nsp.to('screens').emit('media', { cmd: 'stopall' });
}
function next() {
  const slide = curSlide();
  if (!slide) return;
  const st = stateOf(slide);
  live.overlay.qr = false; // → efface le code QR et continue (ouvrir le quiz, slide suivante…)
  if (live.overlay.board) { live.overlay.board = false; return; }
  switch (slide.type) {
    case 'qcm':
      if (st.phase === 'intro') return setPhase(slide, 'open');
      if (st.phase === 'open') return setPhase(slide, 'reveal');
      break;
    case 'vote':
      if (st.phase === 'intro') {
        if (slide.oneByOne && st.step < slide.nominees.length) { st.step++; return; } // le nommé suivant entre en scène
        return setPhase(slide, 'open');
      }
      if (st.phase === 'open') return setPhase(slide, 'closed');
      if (st.phase === 'closed') return setPhase(slide, 'reveal');
      break;
    case 'nuage':
      if (st.phase === 'intro') return setPhase(slide, 'open');
      if (st.phase === 'open') return setPhase(slide, 'closed');
      break;
    case 'cherche':
    case 'arene':
      if (st.phase === 'intro') return setPhase(slide, 'open');
      if (st.phase === 'open') return setPhase(slide, 'reveal');
      break;
    case 'prix':
      // catégorie → chaque lauréat → tous les lauréats → (vote → clos → enveloppe)
      if (st.phase === 'intro') {
        if (st.step < prixSteps(slide)) { st.step++; return; }
        if (prixVote(slide)) return setPhase(slide, 'open');
        break;
      }
      if (st.phase === 'open') return setPhase(slide, 'closed');
      if (st.phase === 'closed') return setPhase(slide, 'reveal');
      break;
    case 'scene':
      if (st.phase === 'intro') {
        if (slide.draw) { doDraw(slide, st); return setPhase(slide, 'draw'); }
        return setPhase(slide, 'activity');
      }
      if (st.phase === 'draw') return setPhase(slide, 'activity');
      if (st.phase === 'activity') return setPhase(slide, slide.winnerMode === 'vote' ? 'open' : 'judge');
      if (st.phase === 'judge') return; // la régie choisit l'équipe gagnante
      if (st.phase === 'open') return setPhase(slide, 'closed');
      if (st.phase === 'closed') {
        const w = winnersOf(voteCounts(slide, st));
        if (!w.length) return setPhase(slide, 'judge'); // aucun vote : la régie tranche
        st.winner = w;
        return setPhase(slide, 'reveal');
      }
      break;
    case 'final': {
      if (st.phase === 'intro' || !st.podium) { const f = finalPodium(slide); st.podium = f.list; st.podiumBy = f.by; }
      const n = st.podium.length;
      let k = FINAL_ORDER.indexOf(st.phase);
      if (k >= FINAL_ORDER.length - 1) break; // après le rideau : slide suivante s'il y en a une
      let ph = FINAL_ORDER[k + 1];
      if (!n && ['p3', 'p2', 'drum', 'p1', 'stage'].includes(ph)) ph = 'black';
      else if (ph === 'p3' && n < 3) ph = n < 2 ? 'drum' : 'p2';
      return setPhase(slide, ph);
    }
    case 'duel':
      if (st.phase === 'intro') {
        duelEnsureTeams();
        duelDrawTeams(slide, st);
        if (!st.duel) return;
        return setPhase(slide, 'teams');
      }
      if (st.phase === 'teams') { duelDrawPlayers(slide, st); return setPhase(slide, 'players'); }
      if (st.phase === 'players') return setPhase(slide, 'activity');
      if (st.phase === 'activity') {
        if (slide.time > 0 && !st.timer) { startTimer(slide, st); return; } // 1er appui : le chrono démarre
        if (st.timer && st.timer.running) { st.timer.remaining = timerLeft(st); st.timer.running = false; st.timer.endsAt = null; }
        return setPhase(slide, 'judge');
      }
      if (st.phase === 'judge') return; // la régie désigne l'équipe gagnante
      break;
    case 'danse':
      if (slide.pick !== 'teams' && st.phase === 'intro') {
        if (!danceCastReady(slide, st)) return;
        danceLockCast(slide, st);
        return setPhase(slide, 'face');
      }
      if (st.phase === 'intro') {
        duelEnsureTeams();
        danceDraw(slide, st);
        if (!st.duel) return;
        return setPhase(slide, 'teams');
      }
      if (st.phase === 'teams') return setPhase(slide, 'choose');
      if (st.phase === 'choose') { danceLock(slide, st); return setPhase(slide, 'face'); }
      if (st.phase === 'face') return setPhase(slide, slide.video ? 'video' : 'open');
      if (st.phase === 'video') return setPhase(slide, 'open');
      if (st.phase === 'open') return setPhase(slide, 'reveal');
      break;
    case 'blindtest':
      if (st.phase === 'intro') { doDrawOne(slide, st); return setPhase(slide, 'draw'); }
      if (st.phase === 'draw') return setPhase(slide, 'open');
      if (st.phase === 'open') return setPhase(slide, 'reveal');
      break;
    case 'classement':
      if (st.step < classementSteps(slide)) { st.step++; return; }
      break;
    case 'equipes':
      if (st.phase === 'intro') { formTeams(slide); return setPhase(slide, 'draw'); }
      break;
  }
  if (live.index < pres.slides.length - 1) goto(live.index + 1);
}
function prev() {
  const slide = curSlide();
  live.overlay.qr = false;
  if (live.overlay.board) { live.overlay.board = false; return; }
  if (slide && (slide.type === 'classement' || ((slide.type === 'prix' || slide.type === 'vote') && stateOf(slide).phase === 'intro'))) {
    const st = stateOf(slide);
    if (st.step > 0) { st.step--; return; }
  }
  if (live.index > 0) goto(live.index - 1);
}

// ---------------------------------------------------------------- vues envoyées aux écrans
function publicSlide(slide, st) {
  if (!slide) return null;
  const s = JSON.parse(JSON.stringify(slide));
  delete s.notes;
  delete s.photowall; // le lien du photobooth contient son code : seulement pour l'écran de projection et la régie
  if (s.type === 'qcm') {
    const reveal = st && st.phase === 'reveal';
    s.answers = s.answers.map((a) => (reveal ? a : { text: a.text }));
    delete s.alternatives;
    if (!reveal) delete s.answer; // la réponse écrite attendue n'arrive qu'à la révélation
    delete s.hints; // les indices arrivent un par un (v.hints)
  }
  if (s.type === 'blindtest') { delete s.answer; delete s.alternatives; } // la réponse n'arrive qu'à la révélation (v.solution)
  if (s.type === 'cherche') delete s.spots; // les zones n'arrivent qu'à la révélation (v.spots)
  return s;
}
function commonView() {
  const slide = curSlide();
  const st = stateOf(slide);
  const connected = connectedPids();
  const v = {
    t: Date.now(),
    title: pres.title,
    index: live.index,
    total: pres.slides.length,
    slide: publicSlide(slide, st),
    phase: st ? st.phase : 'show',
    step: st ? st.step : 0,
    endsAt: st ? st.endsAt : null,
    openedAt: st ? st.openedAt : null,
    joinUrl: joinUrl(),
    theme: THEME.normalize(meta.theme),
    eventDate: meta.date,
    overlay: live.overlay,
    sfx: { on: pres.settings.sfx, volume: pres.settings.sfxVolume, files: pres.settings.sfxFiles },
    ambiance: pres.settings.ambiance,
    music: { playing: live.music.playing && !!(live.music.src || pres.settings.musicSrc), src: live.music.src || pres.settings.musicSrc || '', volume: pres.settings.musicVolume },
    players: Object.keys(live.players).length,
    connected: connected.size,
  };
  if (!slide) return v;
  if (slide.type === 'qcm') {
    const qcms = pres.slides.filter((s) => s.type === 'qcm');
    v.qn = { n: qcms.indexOf(slide) + 1, of: qcms.length };
    // indices déjà donnés (les suivants restent sur le serveur)
    const nh = hintsShown(slide, st);
    v.hintsTotal = hintsOf(slide).length;
    if (nh) v.hints = hintsOf(slide).slice(0, nh);
    if (v.hintsTotal) v.hintNextAt = hintNextAt(slide, st);
    v.answered = Object.keys(st.answers).length;
    if (st.phase === 'reveal' && qcmText(slide)) {
      const hidden = new Set(st.hidden || []);
      const all = Object.values(st.answers);
      v.results = { text: true, answer: slide.answer, n: all.length, nOk: all.filter((a) => textOk(st, a)).length, top: textGroups(st).filter((g) => !hidden.has(g.key)).slice(0, 8).map((g) => ({ w: g.w, n: g.n, ok: g.ok })) };
    } else if (st.phase === 'reveal') v.results = { counts: qcmCounts(slide, st), correct: slide.answers.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0) };
  }
  if (slide.type === 'scene') {
    v.answered = Object.keys(st.votes).length;
    if (st.teams) v.teams = st.teams.map((t) => t.map((m) => ({ name: m.name, avatar: m.avatar })));
    v.drawAt = st.drawAt || null; v.drawMs = st.drawMs || 0; v.drawReused = st.reused || 0;
    if (st.phase === 'draw') v.pool = [...connectedPids()].map((id) => live.players[id]).filter(Boolean).slice(0, 80).map((p) => p.name);
    if (st.phase === 'reveal') v.winner = st.winner || [];
    if (st.phase === 'reveal' && slide.winnerMode === 'vote') v.results = { counts: voteCounts(slide, st), winners: st.winner || [] };
  }
  if (slide.type === 'final') {
    const pod = st.podium;
    const min = finalMinPlace(st.phase);
    v.finalBy = pod ? st.podiumBy : finalPodium(slide).by;
    v.teamScoring = teamScoreMode();
    if (pod) {
      v.podiumN = pod.length;
      v.podium = pod.map((t, k) => (k + 1 >= min ? { i: t.i, name: t.name, avatar: t.avatar, size: t.size, score: t.score, members: t.members.map((m) => ({ name: m.name, avatar: m.avatar })) } : null));
    }
  }
  if (slide.type === 'danse') {
    v.teamsReady = duelReady();
    v.teamsFormed = !!teamsOn();
    v.castReady = slide.pick !== 'teams' && danceCastReady(slide, st);
    v.danceN = danceN(slide, st);
    if (slide.pick !== 'teams' && st.phase === 'intro') { const vol = danceVolIds(st); v.volN = vol.length; v.volAv = vol.slice(-30).map((id) => live.players[id].avatar || '★'); }
    const side = (ti) => { const t = teamInfo(ti); return { i: ti, name: t ? t.name : '?', avatar: t ? t.avatar : '' }; };
    const ph = st.phase;
    if (slide.pick !== 'teams' && ph !== 'intro') v.sides = danceSoloSides(slide, st);
    if (slide.pick === 'teams' && st.duel) {
      v.sides = st.duel.sides.map(side);
      v.drawAt = st.duel.at; v.drawMs = st.duel.ms;
      if (ph === 'teams') { const full = teamNames().map((_, i) => i).filter((i) => teamMembers(i).length); v.pool = (full.length >= 2 ? full : teamNames().map((_, i) => i)).map(side); }
      if (ph === 'choose') v.choose = [0, 1].map((k) => { const t = danceTally(st, k); return { top: t.slice(0, 6).map((x) => ({ name: x.name, avatar: x.avatar, n: x.n })), voters: danceVoters(st, k), size: t.length }; });
    }
    if (st.picks && ['face', 'video', 'open', 'reveal'].includes(ph)) {
      v.dancers = danceDancers(slide, st);
      v.picksAt = st.picksAt; v.picksMs = st.picksMs;
      if (ph === 'face' && st.duel && slide.pick === 'teams') v.picksPool = st.duel.sides.map((ti) => teamMembers(ti).slice(0, 30).map((p) => p.name));
    }
    if (st.videoAt && ['video', 'open', 'reveal'].includes(ph)) v.videoAt = st.videoAt;
    if (ph === 'open' || ph === 'reveal') { v.votes = danceCounts(st); v.voters = danceEligible(slide, st); v.cheers = st.cheers || v.votes.map(() => 0); v.total = slide.time * 1000; }
    if (ph === 'reveal') v.result = st.result;
  }
  if (slide.type === 'duel') {
    v.teamsReady = duelReady();
    v.teamsFormed = !!teamsOn();
    const side = (ti) => { const t = teamInfo(ti); return { i: ti, name: t ? t.name : '?', avatar: t ? t.avatar : '' }; };
    if (st.duel) {
      v.sides = st.duel.sides.map(side);
      v.drawAt = st.duel.at; v.drawMs = st.duel.ms;
      if (st.phase === 'teams') { const full = teamNames().map((_, i) => i).filter((i) => teamMembers(i).length); v.pool = (full.length >= 2 ? full : teamNames().map((_, i) => i)).map(side); }
    }
    if (st.duel && st.picks && st.phase !== 'teams') {
      v.picks = st.picks.map((ids) => ids.map((id) => live.players[id]).filter(Boolean).map((p) => ({ name: p.name, avatar: p.avatar })));
      v.picksAt = st.picksAt; v.picksMs = st.picksMs;
      if (st.phase === 'players') v.picksPool = st.duel.sides.map((ti) => teamMembers(ti).slice(0, 40).map((p) => p.name));
    }
    if (slide.time > 0) {
      const total = timerTotal(slide);
      const t = st.timer || { running: false, endsAt: null, remaining: total };
      v.timer = { running: t.running, endsAt: t.endsAt, remaining: t.remaining, total, started: !!st.timer };
    }
    if (st.phase === 'reveal') v.winner = st.winner || [];
  }
  if (slide.type === 'blindtest') {
    if (st.performer && st.performer.team != null) { const t = teamInfo(st.performer.team); if (t) { st.performer.name = t.name; st.performer.avatar = t.avatar; } }
    v.performer = st.performer ? { name: st.performer.name, avatar: st.performer.avatar, team: st.performer.team != null } : null;
    v.drawAt = st.drawAt || null; v.drawMs = st.drawMs || 0; v.drawManual = !!st.manual;
    if (st.phase === 'draw') v.pool = teamsOn() ? teamNames().map((n) => n.name) : [...connectedPids()].map((id) => live.players[id]).filter(Boolean).slice(0, 80).map((p) => p.name);
    const g = Object.values(st.guesses || {});
    v.answered = g.reduce((n, x) => n + x.length, 0);
    v.guessers = g.length;
    if (st.phase === 'open' || st.phase === 'reveal') v.words = wordList(st, titleKey);
    if (st.phase === 'reveal') {
      v.solution = slide.answer || '';
      const ft = st.found && st.found.team != null ? teamInfo(st.found.team) : null;
      v.found = st.found ? { name: ft ? ft.name : st.found.name, avatar: ft ? ft.avatar : st.found.avatar, by: ft ? st.found.name : '', ms: st.found.ms, performer: !!st.performer && !isPerformer(st, st.found.pid) } : null;
    }
  }
  if (slide.type === 'prix') {
    v.steps = prixSteps(slide);
    v.answered = Object.keys(st.votes).length;
    if (st.phase === 'reveal') { const counts = voteCounts(slide, st); v.results = { counts, winners: winnersOf(counts) }; }
  }
  if (slide.type === 'vote') {
    v.steps = slide.oneByOne ? slide.nominees.length : 0;
    v.answered = Object.keys(st.votes).length;
    if (st.phase === 'reveal' || slide.live) {
      const counts = voteCounts(slide, st);
      v.results = { counts, winners: st.phase === 'reveal' ? winnersOf(counts) : [] };
    }
  }
  if (slide.type === 'nuage') {
    v.answered = Object.keys(st.words).length;
    if (st.phase !== 'intro') v.words = wordList(st);
  }
  if (slide.type === 'cherche') {
    v.spotsN = slide.spots.length;
    const board = huntBoard(st);
    v.answered = board.length;
    const any = new Set();
    for (const l of Object.values(st.finds || {})) for (const f of l) any.add(f.i);
    v.foundAny = any.size;
    v.finds = board.reduce((t, b) => t + b.n, 0);
    v.hunters = board.slice(0, 5).map(({ name, avatar, n }) => ({ name, avatar, n }));
    v.feed = (st.feed || []).slice(-5).map((e) => { const p = live.players[e.pid]; return p ? { k: e.k, name: p.name, avatar: p.avatar, n: e.n } : null; }).filter(Boolean);
    if (st.phase === 'reveal') v.spots = huntSpotsView(slide, st);
  }
  if (slide.type === 'arene') {
    v.arenaMode = teamsOn() ? 'teams' : 'solo';
    v.goAt = st.goAt || null;
    if (st.phase === 'reveal') v.arenaResults = st.result || null;
  }
  if (slide.type === 'entracte') {
    const total = timerTotal(slide);
    const t = st.timer || { running: false, endsAt: null, remaining: total };
    v.timer = { running: t.running, endsAt: t.endsAt, remaining: t.remaining, total, started: !!st.timer };
  }
  if (slide.type === 'equipes') {
    v.stars = Object.keys(live.players).length;
    const T = teamsOn();
    if (st.phase !== 'intro' && T && T.slideId === slide.id) {
      v.squads = squadsView(false);
      v.drawAt = T.at; v.drawMs = T.ms; v.teamStep = T.step;
    } else v.squads = slide.teamNames.map(splitTeamName).map((n) => ({ name: n.name, avatar: n.avatar, members: [] }));
  }
  if (slide.type === 'rejoindre') {
    v.roster = Object.values(live.players).sort((a, b) => b.joinedAt - a.joinedAt).slice(0, 80).map((p) => ({ name: p.name, avatar: p.avatar, on: connected.has(p.id) }));
  }
  if (slide.type === 'classement' || live.overlay.board) {
    const count = slide.type === 'classement' ? slide.count : 10;
    v.board = byTeams(slide)
      ? teamRanking().slice(0, count).map((t) => ({ name: t.name, avatar: t.avatar, score: t.score, rank: t.rank, size: t.size }))
      : ranking().slice(0, count).map((p) => ({ name: p.name, avatar: p.avatar, score: p.score, rank: p._rank }));
    if (byTeams(slide)) { v.boardTeams = true; v.teamScoring = teamScoreMode(); v.teamNote = teamNote(); }
    if (slide.type === 'classement') v.steps = classementSteps(slide);
  }
  return v;
}
function adminExtras(view) {
  const slide = curSlide();
  const st = stateOf(slide);
  const connected = connectedPids();
  const x = {
    players: ranking().map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score, rank: p._rank, on: connected.has(p.id) })),
    net: { online: ONLINE, storage: !ON_RAILWAY || !!STORAGE, lan: net.lan ? `http://${net.lan}:${net.port}` : null, local: `http://localhost:${net.port}`, tunnel: net.tunnel, tunnelStatus: net.tunnelStatus, tunnelError: net.tunnelError, joinMode: meta.joinMode, customUrl: meta.customUrl, root: rootUrl('auto'), base: BASE },
    done: Object.fromEntries(Object.entries(live.states).map(([id, s]) => [id, s.phase])),
    squadsAll: squadsView(true),
  };
  if (x.squadsAll) for (const p of x.players) p.team = teamOfPid(p.id);
  if (slide && slide.type === 'qcm') x.live = qcmText(slide) ? { text: true, groups: textGroups(st).slice(0, 100), hidden: st.hidden || [] } : { counts: qcmCounts(slide, st), correct: slide.answers.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0) };
  if (slide && (slide.type === 'vote' || slide.type === 'prix' || slide.type === 'scene')) { const c = voteCounts(slide, st); x.live = { counts: c, winners: winnersOf(c) }; }
  if (slide && slide.type === 'nuage') { x.allWords = wordList({ ...st, hidden: [] }); x.hidden = st.hidden; }
  if (slide && slide.type === 'cherche') {
    const misses = Object.values(st.misses || {}).reduce((t, n) => t + n, 0);
    x.hunt = { spots: huntSpotsView(slide, st).map(({ film, what, n, first }) => ({ film, what, n, first })), board: huntBoard(st).slice(0, 12).map(({ name, avatar, n }) => ({ name, avatar, n })), misses };
  }
  if (hasWall(slide)) x.wall = wallView(slide);
  if (slide && slide.type === 'final') {
    const f = st.podium ? { list: st.podium, by: st.podiumBy } : finalPodium(slide);
    x.final = { frozen: !!st.podium, by: f.by, list: f.list.map((t) => ({ name: t.name, avatar: t.avatar, score: t.score, size: t.size })) };
  }
  if (slide && slide.type === 'danse') {
    const conn = connectedPids();
    const hist = duelHistory(slide);
    x.danse = {
      ready: duelReady(),
      formed: !!teamsOn(),
      fresh: teamNames().map((_, i) => i).filter((i) => teamMembers(i).length && !hist.teams.has(i)).length,
      reusedTeams: st.duel ? st.duel.reused : 0,
      tallies: st.duel ? [0, 1].map((k) => danceTally(st, k)) : null,
      voters: st.duel ? [0, 1].map((k) => danceVoters(st, k)) : null,
      forced: st.forced || [null, null],
      picks: st.picks ? st.picks.map((ids) => ids.map((id) => live.players[id]).filter(Boolean).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, on: conn.has(p.id) }))) : null,
      votes: danceCounts(st), eligible: st.picks ? danceEligible(slide, st) : 0, cheers: st.cheers || danceCounts(st).map(() => 0),
      n: danceN(slide, st),
      volunteers: slide.pick === 'teams' ? [] : danceVolIds(st).map((id) => { const p = live.players[id], t = teamInfo(teamOfPid(id)); return { id, name: p.name, avatar: p.avatar, on: conn.has(id), team: t ? (t.avatar ? t.avatar + ' ' : '') + t.name : '' }; }),
      volNo: Object.values(st.vol || {}).filter((x) => !x).length,
      cast: (slide.pick === 'teams' ? [null, null] : danceCast(slide, st)).map((c) => (c ? { id: c.id || null, name: (c.id && live.players[c.id] ? live.players[c.id].name : c.name), avatar: (c.id && live.players[c.id] ? live.players[c.id].avatar : c.avatar || '💃'), on: !!(c.id && conn.has(c.id)) } : null)),
    };
  }
  if (slide && slide.type === 'duel') {
    const conn = connectedPids();
    const hist = duelHistory(slide);
    x.duel = {
      ready: duelReady(),
      formed: !!teamsOn(),
      full: teamNames().filter((_, i) => teamMembers(i).length).length,
      reusedTeams: st.duel ? st.duel.reused : 0,
      reusedPlayers: st.picksReused || 0,
      fresh: teamNames().map((_, i) => i).filter((i) => teamMembers(i).length && !hist.teams.has(i)).length,
      picks: st.picks ? st.picks.map((ids) => ids.map((id) => live.players[id]).filter(Boolean).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, on: conn.has(p.id) }))) : null,
    };
  }
  if (slide && slide.type === 'blindtest') {
    const who = (id) => live.players[id] || {};
    x.bt = {
      performer: st.performer ? { id: st.performer.id || null, team: st.performer.team ?? null, name: st.performer.name, avatar: st.performer.avatar } : null,
      reused: st.reused || '',
      found: st.found ? { pid: st.found.pid, name: st.found.name, text: st.found.text, by: st.found.by } : null,
      log: (st.log || []).slice(-40).reverse().map((e) => ({ pid: e.pid, name: who(e.pid).name || '?', avatar: who(e.pid).avatar || '', text: e.text, key: titleKey(e.text), ok: e.ok })),
    };
    x.hidden = st.hidden;
  }
  if (slide) x.notes = slide.notes;
  return Object.assign({}, view, x);
}
function personalView(pid, view, rankMap) {
  const p = live.players[pid];
  if (!p) return { registered: false };
  const slide = curSlide();
  const st = stateOf(slide);
  const me = { registered: true, id: p.id, name: p.name, avatar: p.avatar, score: p.score, rank: rankMap.get(pid), of: rankMap.size };
  const ti = teamOfPid(pid);
  if (ti !== null) {
    me.squad = teamInfo(ti);
    if (slide && slide.type === 'equipes') me.mates = teamMembers(ti).filter((m) => m.id !== pid).map((m) => (m.avatar ? m.avatar + ' ' : '') + m.name);
    if ((live.overlay.board || (slide && slide.type === 'classement')) && byTeams(slide)) { const tr = teamRanking(); const mine = tr.find((t) => t.name === me.squad.name); if (mine) me.teamRank = { rank: mine.rank, of: tr.length, score: mine.score }; }
  }
  if (slide && slide.type === 'qcm') {
    const a = st.answers[pid];
    if (qcmText(slide)) {
      me.choice = null;
      me.text = a ? a.text : null;
      if (st.phase === 'reveal') me.result = a ? { correct: textOk(st, a), points: textPoints(slide, st, a) } : { correct: false, points: 0, missed: true };
    } else {
      me.choice = a ? a.choice : null;
      if (st.phase === 'reveal') {
        me.result = a ? { correct: !!slide.answers[a.choice]?.correct, points: a.points } : { correct: false, points: 0, missed: true };
      }
    }
  }
  if (slide && (slide.type === 'vote' || slide.type === 'prix' || slide.type === 'scene')) me.vote = st.votes[pid] ?? null;
  if (slide && slide.type === 'scene') {
    me.team = teamOf(st, pid);
    if (st.phase === 'reveal') me.won = me.team != null && (st.winner || []).includes(me.team);
  }
  if (slide && slide.type === 'nuage') me.words = st.words[pid] || [];
  if (slide && slide.type === 'cherche') {
    const sp = (i) => slide.spots[i];
    const list = ((st.finds && st.finds[pid]) || []).filter((f) => sp(f.i));
    me.hunt = {
      found: list.map((f) => ({ i: f.i, x: sp(f.i).x, y: sp(f.i).y, r: sp(f.i).r, film: sp(f.i).film, what: sp(f.i).what, first: f.first, pts: huntPts(slide, f) })),
      lost: ((st.wrong && st.wrong[pid]) || []).filter((i) => sp(i)).map((i) => ({ i, x: sp(i).x, y: sp(i).y, r: sp(i).r })),
      points: list.reduce((t, f) => t + huntPts(slide, f), 0),
      lockUntil: (st.lock && st.lock[pid]) || 0,
      ask: st.phase === 'open' && st.ask && st.ask[pid] ? st.ask[pid].choices : null,
      askAll: !!(st.phase === 'open' && st.ask && st.ask[pid] && st.ask[pid].all),
    };
    if (st.phase === 'reveal') {
      me.hunt.all = slide.spots.map((p) => ({ x: p.x, y: p.y, r: p.r, film: p.film, what: p.what }));
      const board = huntBoard(st);
      const k = board.findIndex((b) => b.id === pid);
      me.hunt.pos = k >= 0 ? k + 1 : null; me.hunt.of = board.length;
    }
  }
  if (slide && slide.type === 'arene') {
    me.arena = { team: ti };
    if (st.phase === 'reveal') {
      const pts = (st.banked && st.banked[pid]) || 0;
      me.arena.pts = pts; me.arena.gain = Math.round((arenaShares(st)[pid] || 0) * slide.points);
      const r = st.result || {};
      if (r.teams && ti !== null) { const k = r.teams.findIndex((t) => t.i === ti); if (k >= 0) { me.arena.teamPos = k + 1; me.arena.teamOf = r.teams.length; me.arena.teamPts = r.teams[k].pts; } }
      const all = Object.values(st.banked || {}).sort((a, b) => b - a);
      me.arena.pos = pts > 0 ? all.indexOf(pts) + 1 : null; me.arena.of = all.length;
    }
  }
  if (slide && slide.type === 'final' && st.podium) {
    const min = finalMinPlace(st.phase);
    const k = st.podium.findIndex((t) => t.members.some((m) => m.id === pid));
    me.finalPlace = k >= 0 && k + 1 >= min ? k + 1 : null;
    me.finalWinner = k === 0 && min === 1;
  }
  if (slide && slide.type === 'danse') {
    const side = st.duel && slide.pick === 'teams' ? st.duel.sides.indexOf(teamOfPid(pid)) : -1;
    const d = { side: side >= 0 ? side : null, dancer: null };
    if (slide.pick !== 'teams') d.volunteer = st.vol && pid in st.vol ? !!st.vol[pid] : null;
    if (st.picks && !['teams', 'choose'].includes(st.phase)) { const k = st.picks.findIndex((ids) => ids.includes(pid)); d.dancer = k >= 0 ? k : null; }
    if (st.phase === 'choose' && side >= 0) {
      d.mates = danceTally(st, side).map((x) => ({ id: x.id, name: x.name, avatar: x.avatar, n: x.n }));
      d.pick = (st.choose || {})[pid] || null;
      const f = st.forced && st.forced[side] && live.players[st.forced[side]];
      d.forced = f ? f.name : null;
    }
    if (st.phase === 'open' || st.phase === 'reveal') { d.canVote = danceCanVote(slide, st, pid); d.vote = st.votes && st.votes[pid] != null ? st.votes[pid] : null; }
    if (st.phase === 'reveal' && st.result && slide.pick !== 'teams') {
      d.won = d.dancer != null && st.result.winner.includes(d.dancer);
      d.gain = d.won ? Math.round(slide.points / Math.max(1, st.result.winner.length)) : 0;
    } else if (st.phase === 'reveal' && st.result) {
      d.won = side >= 0 && st.result.winner.includes(side);
      d.gain = d.won ? (st.result.winner.length > 1 ? Math.round(slide.points / 2) : slide.points) : 0;
    }
    me.danse = d;
  }
  if (slide && slide.type === 'duel' && st.duel) {
    const side = st.duel.sides.indexOf(teamOfPid(pid));
    me.duelSide = side >= 0 ? side : null;
    me.onStage = !!(st.picks && st.phase !== 'teams' && st.picks.some((ids) => ids.includes(pid)));
    if (st.phase === 'reveal') me.won = side >= 0 && (st.winner || []).includes(side);
  }
  if (slide && slide.type === 'blindtest') {
    me.performer = isPerformer(st, pid);
    if (me.performer && slide.showSecret && (st.phase === 'draw' || st.phase === 'open')) me.secret = slide.answer || '';
    me.guesses = ((st.guesses && st.guesses[pid]) || []).slice(-6).map((g) => g.text);
    if (st.phase === 'reveal') {
      me.won = !!(st.found && st.found.pid === pid);
      me.teamWon = !!(st.found && st.found.team != null && teamOfPid(pid) === st.found.team);
    }
  }
  return me;
}

function mediaList() {
  const set = new Set();
  if (pres.settings.musicSrc) set.add(pres.settings.musicSrc);
  for (const f of Object.values(pres.settings.sfxFiles || {})) set.add(f);
  for (const s of pres.slides) {
    if (s.media && s.media.src) set.add(s.media.src);
    if (s.image) set.add(s.image);
    if (s.background) set.add(s.background);
    if (s.nominees) for (const n of s.nominees) if (n.image) set.add(n.image);
    if (s.laureates) for (const l of s.laureates) if (l.image) set.add(l.image);
    if (s.music && s.music.src) set.add(s.music.src);
    if (s.video && s.video.src) set.add(s.video.src); // blind test, battle de danse
    // (les médias d'une activité sur scène passent par s.media, déjà pris en compte)
  }
  return [...set];
}
function screenView(view, canDrive) {
  const out = Object.assign({}, view, { online: ONLINE, mediaList: ONLINE ? mediaList() : [] });
  const slide = curSlide();
  // le lien du photobooth (avec son code) ne part que vers l'écran ouvert depuis la régie
  if (hasWall(slide)) { if (canDrive) out.wall = wallView(slide); else out.photowallLocked = true; }
  return out;
}

let pendingBroadcast = null;
function broadcast() {
  pendingBroadcast = null;
  arenaSync();
  const view = commonView();
  const screens = nsp.adapter.rooms.get('screens');
  if (screens && screens.size) {
    for (const sid of screens) {
      const sock = nsp.sockets.get(sid);
      if (sock) sock.emit('state', screenView(view, sock.data.canDrive));
    }
  }
  const players = nsp.adapter.rooms.get('players');
  if (players && players.size) {
    const rankMap = new Map(ranking().map((p) => [p.id, p._rank]));
    for (const sid of players) {
      const sock = nsp.sockets.get(sid);
      if (!sock) continue;
      sock.emit('state', view);
      sock.emit('me', personalView(sock.data.pid, view, rankMap));
    }
  }
  const admins = nsp.adapter.rooms.get('admins');
  if (admins && admins.size) nsp.to('admins').emit('state', adminExtras(view));
}
function changed(immediate = true) {
  saveLive();
  if (immediate) { clearTimeout(pendingBroadcast); broadcast(); return; }
  if (!pendingBroadcast) pendingBroadcast = setTimeout(broadcast, 200);
}

function adminList() {
  const list = [];
  for (const [, s] of nsp.sockets) if (s.data.role === 'admin') list.push({ id: s.id, name: s.data.adminName || '', slideId: s.data.editing || null, tab: s.data.tab || '' });
  return list;
}
function sendAdmins() { nsp.to('admins').emit('admins', adminList()); }

nsp.on('connection', (sock) => {
  sock.data.role = null;
  sock.data.pinTries = 0;

  sock.on('hello', (msg, ack) => {
    msg = msg || {};
    const reply = typeof ack === 'function' ? ack : () => {};
    const role = msg.role;
    learnPublicUrl(sock);
    if (role === 'admin') {
      const local = isLocalSocket(sock);
      const ip = clientIp(sock.handshake.headers, sock.handshake.address);
      let token = null, owner = false;
      if (checkEventToken(slug, meta, msg.token)) { token = msg.token; owner = checkOwnerToken(msg.token); }
      else if (local) { token = ownerToken(); owner = true; }
      else if (msg.password) {
        const wait = lockedFor(ip);
        if (wait) return reply({ ok: false, error: `Trop d’essais : réessayez dans ${Math.ceil(wait / 1000)} secondes` });
        const pw = String(msg.password).trim();
        if (ownerCheck(pw)) { token = ownerToken(); owner = true; }
        else if (meta.passHash && verifyPw(pw, meta.passHash)) token = eventToken(slug, meta);
        else {
          noteFailure(ip);
          return setTimeout(() => reply({ ok: false, error: ONLINE ? 'Mot de passe incorrect' : 'Code incorrect' }), 600);
        }
        failures.delete(ip);
      } else return reply({ ok: false, error: '' });
      if (local) owner = true;
      sock.data.role = 'admin';
      sock.data.owner = owner;
      sock.data.adminName = cleanName(msg.name) || (local ? 'Ordinateur principal' : '');
      sock.join('admins');
      reply({ ok: true, local, token, owner, online: ONLINE, pin: local && !ONLINE ? config.pin : undefined, version: APP_VERSION, event: eventInfo() });
      sock.emit('presentation', { pres, by: null });
      sock.emit('state', adminExtras(commonView()));
      sendAdmins();
      return;
    }
    if (role === 'screen') {
      sock.data.role = 'screen';
      sock.join('screens');
      const canDrive = isLocalSocket(sock) || checkEventToken(slug, meta, msg.token);
      sock.data.canDrive = canDrive;
      reply({ ok: true, canDrive });
      sock.emit('state', screenView(commonView(), canDrive));
      return;
    }
    // participant
    sock.data.role = 'player';
    const pid = /^[a-zA-Z0-9_-]{8,40}$/.test(msg.pid || '') ? msg.pid : null;
    sock.data.pid = pid;
    sock.join('players');
    if (pid) sock.join('p:' + pid);
    reply({ ok: true });
    const view = commonView();
    sock.emit('state', view);
    const rankMap = new Map(ranking().map((p) => [p.id, p._rank]));
    sock.emit('me', personalView(pid, view, rankMap));
    if (pid && live.players[pid]) changed(false);
  });

  // ------------------------------------------------ participants
  sock.on('join', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (sock.data.role !== 'player' || !sock.data.pid) return reply({ ok: false, error: 'Rechargez la page' });
    const name = cleanName(msg && msg.name);
    if (name.length < 2) return reply({ ok: false, error: 'Choisissez un nom d’au moins 2 caractères' });
    const avatar = msg && (AVATARS.includes(msg.avatar) || ALL_AVATARS.has(msg.avatar)) ? msg.avatar : AVATARS[0];
    const pid = sock.data.pid;
    const existing = live.players[pid];
    // même nom qu'un compte sans téléphone connecté : on propose de le reprendre (sauf « je suis quelqu'un d'autre »)
    if (!existing && !(msg && msg.fresh)) {
      const old = reclaimable(name, pid);
      if (old) {
        const t = teamOfPid(old.id);
        return reply({ ok: false, reclaim: { name: old.name, avatar: old.avatar, score: old.score, team: t !== null ? teamInfo(t) : null } });
      }
    }
    if (existing) { existing.name = uniqueName(name, pid); existing.avatar = avatar; }
    else {
      if (Object.keys(live.players).length >= 400) return reply({ ok: false, error: 'La salle est complète' });
      live.players[pid] = { id: pid, name: uniqueName(name, pid), avatar, score: 0, joinedAt: Date.now() };
    }
    assignLate(pid);
    reply({ ok: true });
    changed();
  });

  // reprendre son compte : ce téléphone prend l'identifiant de l'ancien compte (points, équipe, réponses)
  sock.on('reclaim', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (sock.data.role !== 'player' || !sock.data.pid) return reply({ ok: false, error: 'Rechargez la page' });
    if (live.players[sock.data.pid]) return reply({ ok: false, error: 'Ce téléphone a déjà un compte' });
    const old = reclaimable(msg && msg.name, sock.data.pid);
    if (!old) return reply({ ok: false, error: 'Ce compte est de nouveau utilisé sur un autre téléphone. Choisissez un autre nom, ou demandez à la régie.' });
    sock.leave('p:' + sock.data.pid);
    sock.data.pid = old.id;
    sock.join('p:' + old.id);
    old.backAt = Date.now();
    assignLate(old.id);
    reply({ ok: true, pid: old.id, name: old.name, avatar: old.avatar });
    changed();
  });

  sock.on('answer', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    msg = msg || {};
    const pid = sock.data.pid;
    const p = pid && live.players[pid];
    const slide = curSlide();
    if (!p || !slide) return reply({ ok: false, error: 'Non inscrit' });
    const st = stateOf(slide);
    if (msg.slideId !== slide.id) return reply({ ok: false, error: 'Question terminée' });
    if (slide.type === 'blindtest') return blindGuess(slide, st, p, msg, reply);
    if (st.phase !== 'open') return reply({ ok: false, error: 'Les réponses sont fermées' });

    if (slide.type === 'qcm') {
      if (st.answers[pid]) return reply({ ok: false, error: 'Réponse déjà enregistrée' });
      const ms = Date.now() - (st.openedAt || Date.now());
      if (qcmText(slide)) {
        const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!text) return reply({ ok: false, error: 'Écrivez votre réponse' });
        st.answers[pid] = { text, ok: titleMatches(slide, text), ms, points: 0 };
      } else {
        const choice = Number(msg.choice);
        if (!Number.isInteger(choice) || choice < 0 || choice >= slide.answers.length) return reply({ ok: false });
        const correct = !!slide.answers[choice].correct;
        const limit = (slide.time || 20) * 1000;
        const points = correct && slide.points ? Math.round(slide.points * (1 - Math.min(1, ms / limit) / 2)) : 0;
        st.answers[pid] = { choice, ms, points };
      }
      reply({ ok: true });
      // Tout le monde a répondu ? On révèle automatiquement.
      const conn = connectedPids();
      const all = conn.size > 0 && [...conn].every((id) => st.answers[id]);
      if (all) {
        setTimeout(() => {
          const s2 = curSlide();
          if (s2 && s2.id === slide.id && stateOf(s2).phase === 'open') { setPhase(s2, 'reveal'); changed(); }
        }, 1200);
      }
      return changed(false);
    }
    if (slide.type === 'vote' || slide.type === 'prix' || slide.type === 'scene') {
      const choice = Number(msg.choice);
      if (!Number.isInteger(choice) || choice < 0 || choice >= voteOptions(slide).length) return reply({ ok: false });
      st.votes[pid] = choice;
      reply({ ok: true });
      return changed(false);
    }
    if (slide.type === 'nuage') {
      const w = str(msg.word, 60).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!w) return reply({ ok: false, error: 'Mot vide' });
      const list = st.words[pid] || (st.words[pid] = []);
      if (list.length >= slide.maxWords) return reply({ ok: false, error: 'Vous avez déjà envoyé tous vos mots' });
      if (list.some((x) => x.toLowerCase() === w.toLowerCase())) return reply({ ok: false, error: 'Mot déjà envoyé' });
      list.push(w);
      reply({ ok: true });
      return changed(false);
    }
    reply({ ok: false });
  });

  // chasse aux références : un toucher sur l'image (x, y en % de l'image), ou le choix du film
  // battle de danse : désigner le danseur de son équipe, voter (une voix, modifiable), encourager (pour le spectacle)
  sock.on('dance', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    msg = msg || {};
    const pid = sock.data.pid;
    const p = pid && live.players[pid];
    const slide = curSlide();
    if (!p || !slide || slide.type !== 'danse' || msg.slideId !== slide.id) return reply({ ok: false, error: 'La battle est terminée' });
    const st = stateOf(slide);
    if (msg.volunteer !== undefined) { // « Voulez-vous danser ? » : oui ou non, modifiable jusqu'à la présentation des danseurs
      if (slide.pick === 'teams' || st.phase !== 'intro') return reply({ ok: false, error: 'Les danseurs sont déjà choisis' });
      st.vol = st.vol || {};
      st.vol[pid] = !!msg.volunteer;
      changed(false);
      return reply({ ok: true, volunteer: !!msg.volunteer });
    }
    if (msg.pick !== undefined) {
      if (st.phase !== 'choose' || !st.duel) return reply({ ok: false, error: 'Le choix du danseur est terminé' });
      const ti = teamOfPid(pid);
      if (!st.duel.sides.includes(ti)) return reply({ ok: false, error: 'Votre équipe n’est pas en scène' });
      const pick = String(msg.pick || '');
      if (!live.players[pick] || teamOfPid(pick) !== ti) return reply({ ok: false, error: 'Choisissez quelqu’un de votre équipe' });
      st.choose = st.choose || {};
      st.choose[pid] = pick;
      changed(false);
      return reply({ ok: true, pick });
    }
    if (st.phase !== 'open' || !st.picks) return reply({ ok: false, error: st.phase === 'reveal' ? 'Les votes sont clos' : 'Les votes ne sont pas encore ouverts' });
    const side = Math.floor(Number(msg.side));
    if (!(side >= 0 && side < st.picks.length)) return reply({ ok: false, error: 'Ce danseur n’existe pas' });
    const now = Date.now();
    if (msg.vote) {
      if (!danceCanVote(slide, st, pid)) return reply({ ok: false, error: danceIsDancer(st, pid) ? 'Vous dansez : pas de vote pour vous !' : 'Votre équipe est en scène : encouragez-la !' });
      st.votes = st.votes || {};
      if (st.votes[pid] !== side) { st.votes[pid] = side; danceFx(slide, side, 'vote', p.avatar); changed(false); }
      return reply({ ok: true, vote: side });
    }
    // encouragement : des cœurs à l'écran, sans effet sur le résultat (au plus ~6 par seconde et par téléphone)
    if (danceIsDancer(st, pid)) return reply({ ok: false });
    st.cheerAt = st.cheerAt || {};
    if (now - (st.cheerAt[pid] || 0) < 150) return reply({ ok: false, wait: true });
    st.cheerAt[pid] = now;
    if (!st.cheers || st.cheers.length !== st.picks.length) st.cheers = new Array(st.picks.length).fill(0);
    st.cheers[side]++;
    danceFx(slide, side, 'cheer');
    if (now - (st.cheerBc || 0) > 1000) { st.cheerBc = now; changed(false); }
    return reply({ ok: true });
  });
  sock.on('hunt', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    msg = msg || {};
    const pid = sock.data.pid;
    const p = pid && live.players[pid];
    const slide = curSlide();
    if (!p || !slide || slide.type !== 'cherche' || msg.slideId !== slide.id) return reply({ ok: false, error: 'La chasse est terminée' });
    const st = stateOf(slide);
    if (st.phase !== 'open') return reply({ ok: false, error: st.phase === 'intro' ? 'Attendez le départ !' : 'La chasse est terminée' });
    const now = Date.now();
    st.ask = st.ask || {}; st.qs = st.qs || {}; st.wrong = st.wrong || {}; st.lock = st.lock || {};
    const found = (f) => {
      const sp = slide.spots[f.i];
      changed(false);
      return reply({ ok: true, found: true, i: f.i, x: sp.x, y: sp.y, r: sp.r, film: sp.film, what: sp.what, first: f.first, points: huntPts(slide, f) });
    };
    if (msg.pick !== undefined && msg.pick !== null) {
      const q = st.ask[pid];
      if (!q) return reply({ ok: false, error: 'Touchez d’abord une référence sur l’image' });
      delete st.ask[pid];
      if (Number(msg.pick) === q.correct) {
        const f = huntFind(slide, st, pid, q.i);
        return f ? found(f) : reply({ ok: true, already: true });
      }
      const w = st.wrong[pid] || (st.wrong[pid] = []);
      if (!w.includes(q.i)) w.push(q.i);
      const sp = slide.spots[q.i];
      changed(false);
      return reply({ ok: true, found: false, lost: true, i: q.i, x: sp.x, y: sp.y, r: sp.r });
    }
    if (msg.cancel) { delete st.ask[pid]; return reply({ ok: true }); }
    if ((st.lock[pid] || 0) > now) return reply({ ok: false, wait: st.lock[pid] - now });
    const x = Number(msg.x), y = Number(msg.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < -2 || x > 102 || y < -2 || y > 102) return reply({ ok: false });
    const mine = new Set(((st.finds && st.finds[pid]) || []).map((f) => f.i));
    const lost = new Set(st.wrong[pid] || []);
    let hit = -1, best = Infinity, already = false, gone = false;
    slide.spots.forEach((sp, i) => {
      const d = Math.hypot(x - sp.x, (y - sp.y) * slide.ratio) / sp.r;
      if (d > 1) return;
      if (mine.has(i)) { already = true; return; }
      if (lost.has(i)) { gone = true; return; }
      if (d < best) { best = d; hit = i; }
    });
    if (hit < 0) {
      if (already) return reply({ ok: true, already: true });
      if (gone) return reply({ ok: true, gone: true });
      st.lock[pid] = now + HUNT_MISS_LOCK;
      st.misses = st.misses || {};
      st.misses[pid] = (st.misses[pid] || 0) + 1;
      return reply({ ok: true, miss: true, wait: HUNT_MISS_LOCK });
    }
    if (slide.askFilm && slide.spots[hit].film) {
      // toujours les mêmes 4 films pour cette personne et cette zone : retoucher la zone n'apprend rien
      const qs = st.qs[pid] || (st.qs[pid] = {});
      const q = qs[hit] || (qs[hit] = huntChoices(slide, hit));
      st.ask[pid] = q;
      return reply({ ok: true, ask: true, choices: q.choices, all: !!q.all });
    }
    const f = huntFind(slide, st, pid, hit);
    return f ? found(f) : reply({ ok: true, already: true });
  });

  // jeu d'arène : le joystick (x, y entre -1 et 1) et les actions
  sock.on('pad', (m) => {
    if (sock.data.role !== 'player' || !arena || !m) return;
    const pid = sock.data.pid;
    const slide = curSlide();
    if (!pid || !live.players[pid] || !slide || slide.id !== arena.slideId || m.s !== arena.slideId) return;
    let x = Number(m.x), y = Number(m.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const d = Math.hypot(x, y);
    if (d > 1) { x /= d; y /= d; }
    const e = arena.ents.get(pid) || arenaAdd(pid);
    if (!e) return;
    e.ix = x; e.iy = y; e.last = Date.now();
  });
  sock.on('act', (m, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (sock.data.role !== 'player' || !sock.data.pid || !live.players[sock.data.pid]) return reply({ ok: false });
    reply(arenaAct(sock.data.pid, m && m.k));
  });

  // ------------------------------------------------ régie : qui est là, sur quelle slide
  sock.on('here', (msg) => {
    if (sock.data.role !== 'admin' || !msg) return;
    if (typeof msg.name === 'string' && cleanName(msg.name)) sock.data.adminName = cleanName(msg.name);
    sock.data.editing = typeof msg.slideId === 'string' ? msg.slideId.slice(0, 30) : null;
    sock.data.tab = msg.tab === 'live' ? 'live' : 'prep';
    sendAdmins();
  });

  // ------------------------------------------------ régie (et écran autorisé à piloter)
  sock.on('admin', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const isAdmin = sock.data.role === 'admin';
    const driver = isAdmin || (sock.data.role === 'screen' && sock.data.canDrive);
    if (!driver) return reply({ ok: false, error: 'Non autorisé' });
    msg = msg || {};
    const slide = curSlide();
    const DRIVE = ['next', 'prev', 'goto', 'media', 'overlay', 'phase', 'addTime', 'resetSlide', 'sceneDraw', 'sceneWinner', 'duelWinner', 'timer', 'music', 'replayIntro', 'danceRedraw', 'danceSet', 'danceBack', 'danceVideo', 'danceCast', 'danceCount', 'danceDrawVol'];
    if (!isAdmin && !DRIVE.includes(msg.cmd)) return reply({ ok: false, error: 'Non autorisé' });
    switch (msg.cmd) {
      case 'next': {
        const st0 = slide && stateOf(slide);
        if (slide && slide.type === 'danse' && slide.pick !== 'teams' && st0.phase === 'intro' && !danceCastReady(slide, st0) && !live.overlay.board) return reply({ ok: false, error: 'Choisissez d’abord les danseurs (panneau « Battle de danse »).' });
        if (slide && (slide.type === 'duel' || (slide.type === 'danse' && slide.pick === 'teams')) && st0.phase === 'intro' && !duelReady() && !live.overlay.board) return reply({ ok: false, error: 'Il faut au moins deux équipes (slide « Formation des équipes »).' });
        next(); break;
      }
      case 'prev': prev(); break;
      case 'goto': goto(Number(msg.index) || 0); break;
      case 'phase':
        if (slide && ['intro', 'open', 'closed', 'reveal'].includes(msg.phase)) {
          if (slide.type === 'qcm' && msg.phase === 'closed') setPhase(slide, 'reveal');
          else if (slide.type !== 'nuage' || msg.phase !== 'reveal') setPhase(slide, msg.phase);
        }
        break;
      case 'hint': { // donner l'indice suivant tout de suite
        const st = stateOf(slide);
        if (slide && slide.type === 'qcm' && st.phase === 'open') {
          st.hintsGiven = Math.min(hintsOf(slide).length, hintsShown(slide, st) + 1);
          armHints(slide, st);
        }
        break;
      }
      case 'addTime': {
        const st = stateOf(slide);
        if (st && st.phase === 'open') {
          st.endsAt = (st.endsAt || Date.now()) + num(msg.seconds, -60, 120, 10) * 1000;
          if (st.endsAt < Date.now() + 1000) st.endsAt = Date.now() + 1000;
          armTimer(slide, st);
        }
        break;
      }
      case 'resetSlide': if (slide) resetSlideState(slide); break;
      case 'music': { // musique de fond : lancer / couper / basculer
        const src = live.music.src || pres.settings.musicSrc;
        if (!src && msg.action !== 'stop') return reply({ ok: false, error: 'Choisissez d’abord une musique de fond (Préparer → Sons, musique et animations)' });
        if (msg.action === 'play') live.music.playing = true;
        else if (msg.action === 'stop') live.music.playing = false;
        else live.music.playing = !live.music.playing;
        break;
      }
      case 'timer': // pause / reprise / ±1 min / recommencer le compte à rebours de l'entracte ou le chrono d'un duel
        if (slide && (slide.type === 'entracte' || (slide.type === 'duel' && slide.time > 0 && stateOf(slide).phase === 'activity'))) {
          const st = stateOf(slide);
          const total = timerTotal(slide);
          if (!st.timer) st.timer = { running: false, endsAt: null, remaining: total };
          const t = st.timer;
          if (msg.action === 'toggle') {
            const left = timerLeft(st);
            if (t.running && left > 0) { t.remaining = left; t.running = false; t.endsAt = null; }
            else { t.remaining = left > 0 ? left : total; t.endsAt = Date.now() + t.remaining; t.running = true; } // fini : on relance depuis le début
          } else if (msg.action === 'shift') {
            const d = num(msg.seconds, -3600, 3600, 60) * 1000;
            if (t.running) t.endsAt = Math.max(Date.now(), t.endsAt + d); else t.remaining = Math.max(0, t.remaining + d);
          } else if (msg.action === 'reset') { if (slide.type === 'duel') st.timer = null; else startTimer(slide, st); }
        }
        break;
      case 'sceneDraw': // refaire le tirage au sort
        if (slide && slide.type === 'scene') { const st = stateOf(slide); unapplyScores(slide, st); doDraw(slide, st); st.votes = {}; setPhase(slide, 'draw'); }
        break;
      case 'sceneWinner': // la régie désigne l'équipe gagnante (0, 1 ou égalité)
        if (slide && slide.type === 'scene') {
          const st = stateOf(slide);
          unapplyScores(slide, st);
          st.winner = msg.team === 'tie' ? [0, 1] : [Number(msg.team) === 1 ? 1 : 0];
          st.phase = 'judge';
          setPhase(slide, 'reveal');
        }
        break;
      case 'btDraw': // blind test : refaire le tirage, ou choisir soi-même le groupe qui joue
        if (slide && slide.type === 'blindtest') {
          const st = stateOf(slide);
          if (!['intro', 'draw'].includes(st.phase)) break;
          if (msg.team != null && teamsOn()) {
            const i = Number(msg.team);
            if (!teamInfo(i)) return reply({ ok: false, error: 'Cette équipe n’existe plus' });
            setTeamPerformer(st, i);
            st.manual = true; st.reused = ''; st.drawAt = Date.now(); st.drawMs = 1600;
          } else if (msg.pid) {
            const p = live.players[msg.pid];
            if (!p) return reply({ ok: false, error: 'Ce participant n’existe plus' });
            st.performer = { id: p.id, name: p.name, avatar: p.avatar };
            st.manual = true; st.reused = ''; st.drawAt = Date.now(); st.drawMs = 1600;
          } else doDrawOne(slide, st);
          st.phase = 'intro';
          setPhase(slide, 'draw');
        }
        break;
      case 'duelRedraw': { // duel : refaire le tirage des équipes ou des stars qui montent sur scène
        if (!slide || slide.type !== 'duel') break;
        const st = stateOf(slide);
        if (!duelReady()) return reply({ ok: false, error: 'Il faut au moins deux équipes' });
        duelEnsureTeams();
        unapplyScores(slide, st);
        if (msg.what === 'players' && st.duel) {
          duelDrawPlayers(slide, st, new Set((st.picks || []).flat()));
          st.phase = 'teams'; setPhase(slide, 'players');
        } else {
          duelDrawTeams(slide, st, st.duel ? st.duel.sides : null);
          st.phase = 'intro'; setPhase(slide, 'teams');
        }
        break;
      }
      case 'danceRedraw': // battle de danse : tirer au sort deux autres équipes
        if (slide && slide.type === 'danse' && slide.pick === 'teams') {
          const st = stateOf(slide);
          if (!['teams', 'choose', 'face'].includes(st.phase)) break;
          danceDraw(slide, st, st.duel ? st.duel.sides : null);
          if (st.phase !== 'teams') setPhase(slide, 'teams');
        }
        break;
      case 'danceSet': { // battle de danse : la régie choisit elle-même le danseur d'une équipe (pid vide : rendre la main aux votes)
        if (!slide || slide.type !== 'danse' || slide.pick !== 'teams') break;
        const st = stateOf(slide);
        const k = Number(msg.side) === 1 ? 1 : 0;
        if (!st.duel) break;
        const pid = msg.pid ? String(msg.pid) : null;
        if (pid && teamOfPid(pid) !== st.duel.sides[k]) return reply({ ok: false, error: 'Cette star n’est pas dans l’équipe' });
        if (st.phase === 'choose') { st.forced = st.forced || [null, null]; st.forced[k] = pid; }
        else if (st.phase === 'face' && pid && st.picks) { st.picks[k] = [pid]; st.picksAt = Date.now(); st.picksMs = 1400; }
        break;
      }
      case 'danceBack': // battle de danse : revenir au choix des danseurs
        if (slide && slide.type === 'danse' && stateOf(slide).phase === 'face') setPhase(slide, slide.pick === 'teams' ? 'choose' : 'intro');
        break;
      case 'danceCast': { // battle de danse, volontaires : la régie désigne le danseur 1 ou 2 (une star inscrite ou un simple nom)
        if (!slide || slide.type !== 'danse' || slide.pick === 'teams') break;
        const st = stateOf(slide);
        if (!['intro', 'face'].includes(st.phase)) return reply({ ok: false, error: 'On ne change plus les danseurs une fois la vidéo lancée' });
        const cast = danceCast(slide, st);
        const k = Math.max(0, Math.min(cast.length - 1, Math.floor(Number(msg.k)) || 0));
        if (msg.pid) {
          const p = live.players[String(msg.pid)];
          if (!p) return reply({ ok: false, error: 'Cette star n’existe plus' });
          if (cast.some((c, j) => j !== k && c && c.id === p.id)) return reply({ ok: false, error: `${p.name} est déjà parmi les danseurs` });
          st.cast[k] = { id: p.id, name: p.name, avatar: p.avatar };
        } else if (msg.name && str(msg.name, 40).trim()) st.cast[k] = { id: null, name: str(msg.name, 40).trim(), avatar: '💃' };
        else st.cast[k] = null;
        if (st.phase === 'face') {
          if (!danceCastReady(slide, st)) { setPhase(slide, 'intro'); break; }
          danceLockCast(slide, st);
        }
        break;
      }
      case 'danceDrawVol': { // battle de danse : tirer au sort parmi les volontaires pour les places vides
        if (!slide || slide.type !== 'danse' || slide.pick === 'teams') break;
        const st = stateOf(slide);
        if (!['intro', 'face'].includes(st.phase)) break;
        const n = danceDrawVol(slide, st);
        if (!n) return reply({ ok: false, error: danceCast(slide, st).every(Boolean) ? 'Toutes les places sont déjà prises' : 'Plus de volontaire disponible' });
        if (st.phase === 'face' && danceCastReady(slide, st)) danceLockCast(slide, st);
        break;
      }
      case 'danceCount': { // battle de danse, volontaires : un danseur de plus ou de moins (de 2 à 8)
        if (!slide || slide.type !== 'danse' || slide.pick === 'teams') break;
        const st = stateOf(slide);
        if (!['intro', 'face'].includes(st.phase)) return reply({ ok: false, error: 'On ne change plus les danseurs une fois la vidéo lancée' });
        st.castN = Math.max(2, Math.min(8, Math.floor(Number(msg.n)) || 2));
        danceCast(slide, st);
        if (st.phase === 'face') { if (!danceCastReady(slide, st)) setPhase(slide, 'intro'); else danceLockCast(slide, st); }
        break;
      }
      case 'danceVideo': // battle de danse : relancer la vidéo depuis le début
        if (slide && slide.type === 'danse' && ['video', 'open', 'reveal'].includes(stateOf(slide).phase)) stateOf(slide).videoAt = Date.now();
        break;
      case 'duelWinner': // duel : la régie désigne l'équipe gagnante (0, 1 ou égalité)
        if (slide && slide.type === 'duel') {
          const st = stateOf(slide);
          if (!st.duel || !['players', 'activity', 'judge', 'reveal'].includes(st.phase)) break;
          unapplyScores(slide, st);
          if (st.timer && st.timer.running) { st.timer.remaining = timerLeft(st); st.timer.running = false; st.timer.endsAt = null; }
          st.winner = msg.side === 'tie' ? [0, 1] : [Number(msg.side) === 1 ? 1 : 0];
          st.phase = 'judge';
          setPhase(slide, 'reveal');
        }
        break;
      case 'duelUndo': // duel : annuler le vainqueur (les points sont retirés)
        if (slide && slide.type === 'duel') {
          const st = stateOf(slide);
          if (st.phase !== 'reveal') break;
          unapplyScores(slide, st);
          st.winner = null;
          setPhase(slide, 'judge');
        }
        break;
      case 'teamsDraw': // refaire le tirage des équipes
        if (slide && slide.type === 'equipes') { formTeams(slide); const st = stateOf(slide); st.phase = 'intro'; setPhase(slide, 'draw'); }
        break;
      case 'teamMove': { // déplacer une star dans une autre équipe
        const T = teamsOn();
        const i = Number(msg.team);
        if (!T || !live.players[msg.pid] || !Number.isInteger(i) || i < 0 || i >= T.names.length) return reply({ ok: false, error: 'Déplacement impossible' });
        if (T.of[msg.pid] !== i) { T.of[msg.pid] = i; T.seq[msg.pid] = T.next++; }
        break;
      }
      case 'btValidate': { // blind test : la régie valide une proposition que la comparaison automatique a refusée
        if (!slide || slide.type !== 'blindtest') break;
        const st = stateOf(slide);
        const p = live.players[msg.pid];
        if (!p || !['open', 'reveal'].includes(st.phase)) break;
        if (isPerformer(st, p.id)) return reply({ ok: false, error: 'C’est l’équipe qui joue' });
        unapplyScores(slide, st);
        const mine = (st.guesses && st.guesses[p.id]) || [];
        const g = mine.find((x) => x.text === msg.text) || mine[mine.length - 1];
        const t = g ? g.t : Date.now();
        if (g) { g.ok = true; for (const e of st.log || []) if (e.pid === p.id && e.text === g.text) e.ok = true; }
        st.found = { pid: p.id, name: p.name, avatar: p.avatar, team: teamOfPid(p.id), ms: Math.max(0, t - (st.openedAt || t)), text: g ? g.text : '', by: 'regie' };
        if (st.phase === 'open') setPhase(slide, 'reveal'); else applyScores(slide, st);
        break;
      }
      case 'btUndo': { // blind test : ce n'était pas la bonne réponse, on rouvre les propositions
        if (!slide || slide.type !== 'blindtest') break;
        const st = stateOf(slide);
        if (st.phase !== 'reveal' || !st.found) break;
        unapplyScores(slide, st);
        const f = st.found;
        const mine = (st.guesses && st.guesses[f.pid]) || [];
        for (const g of mine) if (g.text === f.text) g.ok = false;
        for (const e of st.log || []) if (e.pid === f.pid && e.text === f.text) e.ok = false;
        if (f.text) { const w = st.words[f.pid] || (st.words[f.pid] = []); if (!w.some((x) => x.toLowerCase() === f.text.toLowerCase())) w.push(f.text.slice(0, 40)); }
        st.found = null;
        if (slide.cutMusic && live.music.playing) { live.music.playing = false; st.musicWas = true; }
        st.phase = 'open';
        st.endsAt = slide.time > 0 ? Date.now() + Math.max(10000, st.leftMs || 0) : null;
        armTimer(slide, st);
        break;
      }
      case 'media':
        if (['play', 'pause', 'toggle', 'restart'].includes(msg.action)) nsp.to('screens').emit('media', { cmd: msg.action, slideId: slide && slide.id });
        return reply({ ok: true });
      case 'wall:peek': // la régie regarde où en est le photobooth (aperçu de l'éditeur)
        return reply({ ok: true, count: photos.length, photos: wallView().photos.slice(-6) });
      case 'replayIntro':
        if (slide && slide.intro) nsp.to('screens').emit('intro', { slideId: slide.id });
        return reply({ ok: true });
      case 'overlay':
        if (['qr', 'black', 'board'].includes(msg.key)) live.overlay[msg.key] = msg.value === undefined ? !live.overlay[msg.key] : !!msg.value;
        break;
      case 'savePresentation': // import d'un fichier : remplace tout (son thème aussi, s'il en a un)
        if (msg.presentation && msg.presentation.theme && typeof msg.presentation.theme === 'object') setTheme(msg.presentation.theme);
        return presOp(sock, reply, () => { pres = normalizePresentation(msg.presentation); });
      case 'slide:update':
        return presOp(sock, reply, () => {
          const i = pres.slides.findIndex((s) => s.id === (msg.slide && msg.slide.id));
          if (i < 0) return 'Cette slide a été supprimée entre-temps';
          pres.slides[i] = normalizeSlide(msg.slide);
        }, msg.slide && msg.slide.id);
      case 'slide:insert':
        return presOp(sock, reply, () => {
          const s = normalizeSlide(msg.slide);
          while (pres.slides.some((x) => x.id === s.id)) s.id = newId();
          const at = Math.max(0, Math.min(pres.slides.length, Number(msg.index) || 0));
          pres.slides.splice(at, 0, s);
        });
      case 'slide:delete':
        return presOp(sock, reply, () => {
          if (pres.slides.length <= 1) return 'Il faut garder au moins une slide';
          const i = pres.slides.findIndex((s) => s.id === msg.id);
          if (i >= 0) pres.slides.splice(i, 1);
        });
      case 'slide:move':
        return presOp(sock, reply, () => {
          const from = pres.slides.findIndex((s) => s.id === msg.id);
          if (from < 0) return 'Cette slide a été supprimée entre-temps';
          const [s] = pres.slides.splice(from, 1);
          const to = Math.max(0, Math.min(pres.slides.length, Number(msg.index) || 0));
          pres.slides.splice(to, 0, s);
        });
      case 'pres:title':
        return presOp(sock, reply, () => { pres.title = str(msg.title, 120) || 'Ma cérémonie'; });
      case 'pres:settings':
        return presOp(sock, reply, () => { pres.settings = normSettings(Object.assign({}, pres.settings, msg.settings)); });
      case 'qcmJudge': { // quiz à réponse écrite : compter une réponse juste ou fausse à la main (null = verdict automatique)
        if (!qcmText(slide) || typeof msg.key !== 'string') break;
        const st = stateOf(slide);
        const was = st.applied;
        if (was) unapplyScores(slide, st);
        st.judged = st.judged || {};
        if (typeof msg.ok === 'boolean') st.judged[msg.key] = msg.ok; else delete st.judged[msg.key];
        if (was) applyScores(slide, st);
        break;
      }
      case 'hideWord': {
        const st = stateOf(slide);
        if (st && typeof msg.word === 'string') {
          const k = slide.type === 'blindtest' ? titleKey(msg.word) : slide.type === 'qcm' ? answerKey(msg.word) : msg.word.toLowerCase();
          if (msg.hidden === false) st.hidden = st.hidden.filter((x) => x !== k);
          else if (!st.hidden.includes(k)) st.hidden.push(k);
        }
        break;
      }
      case 'kick':
        if (live.players[msg.pid]) {
          delete live.players[msg.pid];
          for (const st of Object.values(live.states)) { delete st.answers[msg.pid]; delete st.votes[msg.pid]; delete st.words[msg.pid]; if (st.guesses) delete st.guesses[msg.pid]; if (st.finds) delete st.finds[msg.pid]; }
          if (live.teams) { delete live.teams.of[msg.pid]; delete live.teams.seq[msg.pid]; }
        }
        break;
      case 'merge': // rattacher un compte créé par erreur à l'ancien compte de la même personne
        if (!mergePlayers(String(msg.from || ''), String(msg.into || ''))) return reply({ ok: false, error: 'Comptes introuvables' });
        break;
      case 'adjustScore':
        if (live.players[msg.pid]) live.players[msg.pid].score = Math.max(0, live.players[msg.pid].score + num(msg.delta, -100000, 100000, 0));
        break;
      case 'resetAll':
        for (const id of timers.keys()) clearTimer(id);
        live.states = {};
        if (msg.keepPlayers) for (const p of Object.values(live.players)) p.score = 0;
        else { live.players = {}; live.teams = null; }
        live.index = 0;
        live.overlay = { qr: false, black: false, board: false };
        live.music = { playing: false, src: '' };
        stateOf(curSlide());
        nsp.to('players').emit('reset', { keepPlayers: !!msg.keepPlayers });
        break;
      case 'joinMode':
        if (['auto', 'lan', 'custom'].includes(msg.mode)) { meta.joinMode = msg.mode; meta.customUrl = str(msg.customUrl, 300); saveMeta(); }
        break;
      case 'event:theme': // apparence : modèle, couleurs, polices, décor (appliqué tout de suite partout)
        setTheme(msg.theme);
        nsp.to('admins').emit('event', eventInfo());
        break;
      case 'event:settings': { // date, accueil, mot de passe du diaporama
        if (msg.date !== undefined) meta.date = str(msg.date, 40).trim();
        if (msg.hidden !== undefined) meta.hidden = bool(msg.hidden);
        if (msg.password !== undefined) {
          const pw = str(msg.password, 80).trim();
          if (pw && pw.length < 4) return reply({ ok: false, error: 'Au moins 4 caractères' });
          if (!pw && !sock.data.owner) return reply({ ok: false, error: 'Seul le mot de passe principal permet de retirer le mot de passe du diaporama' });
          meta.passHash = pw ? hashPw(pw) : '';
          // les autres appareils de la régie gardent leur accès jusqu'à leur prochaine connexion ; on renvoie un jeton neuf à celui-ci
          saveMeta();
          nsp.to('admins').emit('event', eventInfo());
          return reply({ ok: true, token: sock.data.owner ? undefined : eventToken(slug, meta) });
        }
        saveMeta();
        nsp.to('admins').emit('event', eventInfo());
        break;
      }
      default:
        return reply({ ok: false, error: 'Commande inconnue' });
    }
    reply({ ok: true });
    changed();
  });

  // l'écran informe la régie de la lecture des médias (lecture, position)
  sock.on('mediaState', (m) => {
    if (sock.data.role !== 'screen' || !m || typeof m !== 'object') return;
    nsp.to('admins').emit('mediaState', { slideId: str(m.slideId, 30), playing: !!m.playing, time: Number(m.time) || 0, duration: Number(m.duration) || 0 });
  });

  sock.on('disconnect', () => {
    if (sock.data.role === 'player' && sock.data.pid && live.players[sock.data.pid]) changed(false);
    if (sock.data.role === 'admin') sendAdmins();
  });
});

// blind test : une proposition de titre envoyée par un téléphone
function blindGuess(slide, st, p, msg, reply) {
  if (st.phase === 'reveal' && st.found) return reply({ ok: false, error: `Trop tard : ${st.found.name} a trouvé !` });
  if (st.phase !== 'open') return reply({ ok: false, error: 'Les propositions sont fermées' });
  if (isPerformer(st, p.id)) return reply({ ok: false, error: 'C’est votre équipe qui joue : à vous de faire deviner !' });
  const text = str(msg.word, 120).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) return reply({ ok: false, error: 'Tapez un titre de film' });
  const guesses = st.guesses || (st.guesses = {});
  const mine = guesses[p.id] || (guesses[p.id] = []);
  const now = Date.now();
  if (mine.length && now - mine[mine.length - 1].t < 2000) return reply({ ok: false, error: 'Doucement : une proposition toutes les 2 secondes.' });
  if (mine.length >= 40) return reply({ ok: false, error: 'Vous avez fait assez de propositions !' });
  const ok = titleMatches(slide, text);
  mine.push({ t: now, text, ok });
  const log = st.log || (st.log = []);
  log.push({ pid: p.id, text, ok, t: now });
  if (log.length > 400) log.shift();
  if (ok) {
    st.found = { pid: p.id, name: p.name, avatar: p.avatar, team: teamOfPid(p.id), ms: now - (st.openedAt || now), text, by: 'auto' };
    setPhase(slide, 'reveal');
    reply({ ok: true, correct: true });
    return changed();
  }
  const words = st.words[p.id] || (st.words[p.id] = []);
  if (!words.some((w) => titleKey(w) === titleKey(text))) words.push(text.slice(0, 40));
  reply({ ok: true, correct: false });
  changed(false);
}

// Modification de la présentation par un membre de la régie : appliquée, enregistrée, puis envoyée à toute la régie.
function presOp(sock, reply, fn, slideId) {
  const before = curSlide();
  const err = fn();
  if (err) return reply({ ok: false, error: err });
  pres = normalizePresentation(pres);
  pruneStates();
  if (before) {
    const idx = pres.slides.findIndex((s) => s.id === before.id);
    if (idx >= 0) live.index = idx;
  }
  if (live.index >= pres.slides.length) live.index = pres.slides.length - 1;
  stateOf(curSlide());
  savePres();
  if (meta.title !== pres.title) { meta.title = pres.title; saveMeta(); }
  nsp.to('admins').emit('presentation', { pres, by: sock.id, byName: sock.data.adminName || '', slideId: slideId || null });
  reply({ ok: true });
  changed();
}

// Reprise après redémarrage : une question restée ouverte se referme proprement.
for (const s of pres.slides) {
  const st = live.states[s.id];
  if (st && st.phase === 'open') {
    if (st.endsAt && st.endsAt > Date.now()) { armTimer(s, st); armHints(s, st); }
    else if (st.endsAt) setPhase(s, s.type === 'qcm' ? 'reveal' : 'closed');
  }
}
if (live.index >= pres.slides.length) live.index = 0;


// ---------------------------------------------------------------- informations du diaporama
function eventInfo() {
  return { slug, base: BASE, title: pres.title, date: meta.date, hidden: !!meta.hidden, hasPassword: !!meta.passHash, theme: THEME.normalize(meta.theme) };
}
function setTheme(t) {
  meta.theme = THEME.diff(t);
  TEAM_NAMES = THEME.teamNames(meta.theme);
  AVATARS = THEME.avatars(meta.theme);
  saveMeta();
  const th = THEME.normalize(meta.theme);
  nsp.emit('theme', th);
  pbBroadcast('theme', th);
}

// ---------------------------------------------------------------- photobooth (un par diaporama)
// La cabine (iPad) envoie ses photos ici ; elles s'affichent sur le mur de photos (slides « Entracte » et « Titre »).
// Les noms des photos sont impossibles à deviner ; la liste n'est donnée qu'avec le mot de passe du diaporama.
const PB_FILE_RE = /^(\d{13})-([a-f0-9]{16})\.jpg$/;
let photos = []; // { id, ts }, du plus ancien au plus récent
try {
  photos = fs.readdirSync(PHOTO_DIR).map((f) => f.match(PB_FILE_RE)).filter(Boolean)
    .map((m) => ({ id: `${m[1]}-${m[2]}`, ts: Number(m[1]) })).sort((a, b) => a.ts - b.ts);
} catch {}
const pbPub = (p, i) => ({ id: p.id, ts: p.ts, n: i + 1, url: `${BASE}/p/${p.id}.jpg` });
const pbClients = new Set();
function pbBroadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of pbClients) res.write(msg);
}
const pbPing = setInterval(() => { for (const res of pbClients) res.write(': ping\n\n'); }, 20000);
if (pbPing.unref) pbPing.unref();
// mur de photos : seulement pour l'écran de projection ouvert depuis la régie, et pour la régie
const hasWall = (slide) => !!slide && (slide.type === 'entracte' || slide.type === 'titre') && !!slide.photowall;
function wallView() {
  return { status: 'ok', error: '', photos: photos.slice(-3000).map((p) => ({ id: p.id, ts: p.ts, url: `${BASE}/p/${p.id}.jpg` })) };
}
function wallChanged() { if (hasWall(curSlide())) changed(false); }

// ---------------------------------------------------------------- adresse à rejoindre
function joinUrl() {
  if (meta.joinMode === 'custom' && meta.customUrl) return meta.customUrl;
  return rootUrl(meta.joinMode) + BASE;
}

// ---------------------------------------------------------------- HTTP propre au diaporama
function isAdminReq(req, url) {
  const tok = req.headers['x-admin-token'] || (url && url.searchParams.get('token'));
  return isLocalReq(req) || checkEventToken(slug, meta, tok);
}
// photobooth : le jeton du diaporama (ou de la régie) dans l'en-tête x-code ou dans l'adresse
function pbOk(req, url) {
  const tok = req.headers['x-code'] || (url && url.searchParams.get('code'));
  return isLocalReq(req) || checkEventToken(slug, meta, tok);
}
const PAGES = { '': 'index.html', '/regie': 'regie.html', '/ecran': 'ecran.html', '/cabine': 'pb/cabine.html', '/photos': 'pb/photos.html', '/mur': 'pb/mur.html' };
async function handle(req, res, url, sub) {
  const json = (code, obj) => send(res, code, JSON.stringify(obj), MIME['.json']);
  if (req.method === 'PUT' && sub === '/api/upload') {
    if (!isAdminReq(req, url)) return send(res, 403, 'Mot de passe de la régie requis');
    const { base, ext } = slugFile(url.searchParams.get('name') || 'fichier');
    if (!UPLOAD_EXT.has(ext)) return send(res, 415, 'Format non pris en charge : ' + ext);
    const finalName = `${base}-${newId().slice(0, 6)}${ext}`;
    const tmp = path.join(MEDIA, '.' + finalName + '.part');
    const out = fs.createWriteStream(tmp);
    let size = 0;
    const LIMIT = 2 * 1024 * 1024 * 1024;
    req.on('data', (c) => { size += c.length; if (size > LIMIT) { req.destroy(); out.destroy(); fs.unlink(tmp, () => {}); } });
    req.pipe(out);
    out.on('finish', async () => {
      try {
        await fsp.rename(tmp, path.join(MEDIA, finalName));
        json(200, { src: BASE + '/media/' + finalName, kind: guessKind(finalName), size });
      } catch (e) { send(res, 500, 'Erreur d’enregistrement'); }
    });
    out.on('error', () => send(res, 500, 'Erreur d’enregistrement'));
    return;
  }
  if (req.method === 'GET' && sub === '/api/media') {
    if (!isAdminReq(req, url)) return send(res, 403, 'Mot de passe de la régie requis');
    const files = (await fsp.readdir(MEDIA)).filter((f) => !f.startsWith('.') && UPLOAD_EXT.has(path.extname(f).toLowerCase()));
    const list = await Promise.all(files.map(async (f) => { const s = await fsp.stat(path.join(MEDIA, f)); return { src: BASE + '/media/' + f, name: f, kind: guessKind(f), size: s.size, mtime: s.mtimeMs }; }));
    list.sort((a, b) => b.mtime - a.mtime);
    return json(200, list);
  }
  if (req.method === 'GET' && sub === '/api/export') {
    if (!isAdminReq(req, url)) return send(res, 403, 'Mot de passe de la régie requis');
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Content-Disposition': `attachment; filename="diaporama-${slug}.json"` });
    return res.end(JSON.stringify(Object.assign({}, pres, { theme: THEME.diff(meta.theme) }), null, 2));
  }
  // ---- photobooth
  if (sub === '/api/pb/config') return json(200, { title: pres.title, date: meta.date, theme: THEME.normalize(meta.theme), base: BASE });
  if (sub === '/api/pb/check') {
    if (pbOk(req, url)) return json(200, { ok: true, count: photos.length });
    // un mot de passe (celui du diaporama ou le mot de passe principal) donne un jeton
    let pw = String(req.headers['x-password'] || '');
    try { pw = decodeURIComponent(pw).trim(); } catch { pw = pw.trim(); }
    const ip = clientIp(req.headers, req.socket.remoteAddress);
    if (pw) {
      const wait = lockedFor(ip);
      if (wait) return json(429, { error: 'wait', wait });
      if (ownerCheck(pw)) { failures.delete(ip); return json(200, { ok: true, count: photos.length, token: ownerToken() }); }
      if (meta.passHash && verifyPw(pw, meta.passHash)) { failures.delete(ip); return json(200, { ok: true, count: photos.length, token: eventToken(slug, meta) }); }
      noteFailure(ip);
      await new Promise((r) => setTimeout(r, 500));
    }
    return json(401, { error: 'code' });
  }
  if (sub.startsWith('/api/pb/')) {
    if (!pbOk(req, url)) return json(401, { error: 'code' });
    if (req.method === 'GET' && sub === '/api/pb/photos') return json(200, { photos: photos.map(pbPub) });
    if (req.method === 'GET' && sub === '/api/pb/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      res.write(`event: hello\ndata: ${JSON.stringify({ count: photos.length })}\n\n`);
      pbClients.add(res);
      req.on('close', () => pbClients.delete(res));
      return;
    }
    if (req.method === 'POST' && sub === '/api/pb/upload') {
      let buf;
      try { buf = await readBody(req, 25 * 1024 * 1024); } catch { return json(413, { error: 'size' }); }
      if (!buf || buf.length < 2000 || buf[0] !== 0xff || buf[1] !== 0xd8) return json(400, { error: 'jpeg' });
      // l'iPad envoie un identifiant unique : un renvoi après coupure ne crée pas de doublon
      const uid = String(req.headers['x-upload-id'] || '').toLowerCase();
      const key = /^[a-f0-9]{16}$/.test(uid) ? uid : crypto.randomBytes(8).toString('hex');
      const existing = photos.findIndex((p) => p.id.endsWith(`-${key}`));
      if (existing >= 0) return json(200, { photo: pbPub(photos[existing], existing), duplicate: true });
      const ts = Date.now();
      const p = { id: `${ts}-${key}`, ts };
      try { await fsp.writeFile(path.join(PHOTO_DIR, `${p.id}.jpg`), buf); } catch (e) { console.error('[photobooth] écriture impossible', e); return json(500, { error: 'write' }); }
      photos.push(p);
      const out = pbPub(p, photos.length - 1);
      pbBroadcast('photo', out);
      wallChanged();
      return json(200, { photo: out });
    }
    const del = /^\/api\/pb\/photos\/(\d{13}-[a-f0-9]{16})$/.exec(sub);
    if (req.method === 'DELETE' && del) {
      const i = photos.findIndex((p) => p.id === del[1]);
      if (i < 0) return json(404, { error: 'absent' });
      const [p] = photos.splice(i, 1);
      await fsp.unlink(path.join(PHOTO_DIR, `${p.id}.jpg`)).catch(() => {});
      pbBroadcast('remove', { id: p.id });
      wallChanged();
      return json(200, { ok: true });
    }
    if (req.method === 'GET' && sub === '/api/pb/zip') {
      const archiver = require('archiver');
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="photobooth-${slug}.zip"` });
      const zip = archiver('zip', { store: true });
      zip.on('error', (err) => { console.error('[photobooth] zip', err); res.destroy(err); });
      zip.pipe(res);
      photos.forEach((p, i) => {
        const hm = new Date(p.ts).toLocaleTimeString('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
        zip.file(path.join(PHOTO_DIR, `${p.id}.jpg`), { name: `photobooth-${String(i + 1).padStart(3, '0')}-${hm}.jpg` });
      });
      zip.finalize();
      return;
    }
    return json(404, { error: 'absent' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Méthode non autorisée');
  if (sub === '/manifest.webmanifest') {
    const th = THEME.normalize(meta.theme);
    return send(res, 200, JSON.stringify({ name: 'Photobooth — ' + pres.title, short_name: 'Photobooth', start_url: BASE + '/cabine', scope: BASE + '/',
      display: 'fullscreen', orientation: 'any', background_color: th.colors.fond, theme_color: th.colors.fond,
      icons: [{ src: '/pb/icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/pb/icon-512.png', sizes: '512x512', type: 'image/png' }] }), 'application/manifest+json; charset=utf-8');
  }
  if (Object.prototype.hasOwnProperty.call(PAGES, sub)) return servePage(req, res, PAGES[sub], eventInfo());
  if (sub.startsWith('/media/')) {
    const f = safeJoin(MEDIA, sub.slice(7));
    return f ? serveFile(req, res, f, { cache: true }) : send(res, 404, 'Introuvable');
  }
  const ph = /^\/p\/(\d{13}-[a-f0-9]{16}\.jpg)$/.exec(sub);
  if (ph) return serveFile(req, res, path.join(PHOTO_DIR, ph[1]), { cache: true });
  return notFound(res);
}

// ---------------------------------------------------------------- vie du diaporama
function flush() { if (disposed) return; saveLive.flush(); savePres.flush(); saveMeta.flush(); try { writeJSONSync(LIVE_FILE, live); } catch {} }
function dispose() {
  flush();
  disposed = true;
  saveLive.cancel(); savePres.cancel(); saveMeta.cancel();
  for (const id of [...timers.keys()]) clearTimer(id);
  for (const id of [...hintTimers.keys()]) clearHints(id);
  if (arenaLoop) { clearInterval(arenaLoop); arenaLoop = null; }
  clearInterval(pbPing);
  for (const res of pbClients) { try { res.end(); } catch {} }
  nsp.disconnectSockets(true);
  nsp.removeAllListeners();
  io._nsps.delete(BASE);
}
// résumé pour l'accueil
function summary() {
  const th = THEME.normalize(meta.theme);
  return { slug, title: pres.title, date: meta.date, created: meta.created, hidden: !!meta.hidden, locked: !!meta.passHash,
    preset: th.preset, accent: th.colors.accent, fond: th.colors.fond, rideau: th.colors.rideau, texte: th.colors.texte, font: th.fonts.titre, rideauStyle: th.rideau, icon: THEME.PRESETS[th.preset].icon,
    slides: pres.slides.length, players: Object.keys(live.players).length, photos: photos.length };
}
return { slug, meta, http: handle, changed, flushMeta: () => saveMeta.flush(), flush, dispose, summary, setTheme, get pres() { return pres; }, setPassword(pw) { meta.passHash = pw ? hashPw(pw) : ''; saveMeta(); } };
}


// ---------------------------------------------------------------- diaporamas
// Une adresse courte, en minuscules : /anniversaire-lea. Les mots réservés aux fichiers de l'application sont exclus.
const RESERVED = new Set(['assets', 'fonts', 'sons', 'vendor', 'api', 'socket.io', 'aide', 'media', 'p', 'pb', 'nouveau', 'admin', 'accueil',
  'regie', 'ecran', 'cabine', 'photos', 'mur', 'favicon.ico', 'robots.txt', 'index.html', 'outils', 'data', 'demo', 'corbeille']);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const validSlug = (s) => typeof s === 'string' && SLUG_RE.test(s) && !s.includes('--') && !RESERVED.has(s);
function slugify(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '-').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '') || 'soiree';
}
function freeSlug(base) {
  let s = slugify(base);
  if (s.length < 3) s = (s + '-soiree').replace(/^-/, '');
  if (RESERVED.has(s)) s += '-1';
  if (!events.has(s) && !fs.existsSync(path.join(EVENTS_DIR, s))) return s;
  for (let i = 2; i < 1000; i++) { const c = (s.slice(0, 36) + '-' + i); if (!events.has(c) && !fs.existsSync(path.join(EVENTS_DIR, c))) return c; }
  return s.slice(0, 30) + '-' + newId().slice(0, 5);
}
function normalizeMeta(m, slug) {
  m = m && typeof m === 'object' ? m : {};
  return {
    slug, title: str(m.title, 120), date: str(m.date, 40).trim(), created: Number(m.created) || Date.now(),
    theme: THEME.diff(m.theme), passHash: typeof m.passHash === 'string' ? m.passHash : '', hidden: bool(m.hidden),
    joinMode: ['auto', 'lan', 'custom'].includes(m.joinMode) ? m.joinMode : 'auto', customUrl: str(m.customUrl, 300),
  };
}
const events = new Map();
function openEvent(slug) {
  const ev = makeEvent(slug);
  events.set(slug, ev);
  return ev;
}
// nouveau diaporama : vierge, l'exemple (cinéma) ou la copie d'un autre (slides, thème et médias, sans participants ni photos)
function createEvent({ title, date, theme, password, hidden, from, slug: wanted }) {
  const slug = wanted && validSlug(wanted) && !events.has(wanted) && !fs.existsSync(path.join(EVENTS_DIR, wanted)) ? wanted : freeSlug(title);
  const dir = path.join(EVENTS_DIR, slug);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  let presentation = null;
  if (from === 'exemple') {
    presentation = readJSON(path.join(DEMO, 'presentation.json'), null);
    try { for (const f of fs.readdirSync(path.join(DEMO, 'media'))) fs.copyFileSync(path.join(DEMO, 'media', f), path.join(dir, 'media', f)); } catch {}
  } else if (typeof from === 'string' && from.startsWith('copie:') && events.has(from.slice(6))) {
    const src = events.get(from.slice(6));
    src.flush();
    presentation = JSON.parse(JSON.stringify(src.pres));
    try { for (const f of fs.readdirSync(path.join(EVENTS_DIR, src.slug, 'media'))) if (!f.startsWith('.')) fs.copyFileSync(path.join(EVENTS_DIR, src.slug, 'media', f), path.join(dir, 'media', f)); } catch {}
    if (!theme) theme = src.meta.theme;
  }
  const t = str(title, 120).trim() || 'Ma soirée';
  if (!presentation) presentation = { title: t, slides: [
    { type: 'titre', title: t, subtitle: date ? str(date, 40) : '' },
    { type: 'rejoindre', title: 'Rejoignez la soirée', subtitle: 'Scannez le code avec votre téléphone' },
  ] };
  presentation.title = t;
  // l'exemple sans thème de cinéma : ses slides prennent le décor du thème (pas les projecteurs ni le compte à rebours de film)
  if (from === 'exemple' && THEME.normalize(theme || { preset: 'cinema' }).preset !== 'cinema') for (const sl of presentation.slides || []) { sl.anim = ''; sl.intro = ''; }
  // l'exemple prend le titre de la nouvelle soirée sur sa première slide
  if (from === 'exemple' && presentation.slides && presentation.slides[0]) { presentation.slides[0].title = t; presentation.slides[0].subtitle = str(date, 40) || presentation.slides[0].subtitle; }
  writeJSONSync(path.join(dir, 'presentation.json'), presentation);
  writeJSONSync(path.join(dir, 'meta.json'), { title: t, date: str(date, 40).trim(), created: Date.now(), theme: THEME.diff(theme || { preset: 'cinema' }),
    passHash: password ? hashPw(String(password).trim()) : '', hidden: bool(hidden) });
  return openEvent(slug);
}
function deleteEvent(slug) {
  const ev = events.get(slug);
  if (!ev) return false;
  ev.dispose();
  events.delete(slug);
  // à la corbeille (vidée après 30 jours), pas effacé tout de suite
  fs.mkdirSync(TRASH_DIR, { recursive: true });
  try { fs.renameSync(path.join(EVENTS_DIR, slug), path.join(TRASH_DIR, slug + '-' + Date.now())); } catch (e) { console.error(e); }
  return true;
}
function purgeTrash() {
  try {
    for (const f of fs.readdirSync(TRASH_DIR)) {
      const m = /-(\d{13})$/.exec(f);
      if (m && Date.now() - Number(m[1]) > 30 * 864e5) fs.rmSync(path.join(TRASH_DIR, f), { recursive: true, force: true });
    }
  } catch {}
}
// ancienne version (une seule cérémonie, data/presentation.json et media/) : elle devient le premier diaporama
function migrateOld() {
  const oldPres = path.join(DATA, 'presentation.json');
  if (!fs.existsSync(oldPres)) return;
  const p = readJSON(oldPres, null) || {};
  const slug = freeSlug(p.title || 'ma-ceremonie');
  const dir = path.join(EVENTS_DIR, slug);
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  const oldMedia = STORAGE ? path.join(STORAGE, 'media') : path.join(ROOT, 'media');
  try { fs.renameSync(oldMedia, path.join(dir, 'media')); } catch { fs.mkdirSync(path.join(dir, 'media'), { recursive: true }); }
  fs.renameSync(oldPres, path.join(dir, 'presentation.json'));
  try { fs.renameSync(path.join(DATA, 'direct.json'), path.join(dir, 'direct.json')); } catch {}
  writeJSONSync(path.join(dir, 'meta.json'), { title: str(p.title, 120), created: Date.now(), theme: { preset: 'cinema' }, passHash: '', hidden: false,
    joinMode: config.joinMode || 'auto', customUrl: config.customUrl || '' });
  console.log(`  Ancienne cérémonie reprise comme diaporama « ${p.title || slug} » : /${slug}`);
}
function loadEvents() {
  migrateOld();
  purgeTrash();
  for (const slug of fs.readdirSync(EVENTS_DIR).sort()) {
    if (!validSlug(slug) || !fs.existsSync(path.join(EVENTS_DIR, slug, 'meta.json'))) continue;
    try { openEvent(slug); } catch (e) { console.error(`Diaporama ${slug} illisible :`, e); }
  }
}
const changedAll = () => { for (const e of events.values()) e.changed(); };
const ALL_AVATARS = new Set(Object.values(THEME.PRESETS).flatMap((p) => p.avatars));

// ---------------------------------------------------------------- pages
// Les pages d'un diaporama reçoivent son adresse et son thème dès le chargement (pas de flash de couleurs).
const pageCache = new Map();
async function readPage(file) {
  if (!pageCache.has(file) || !ONLINE) pageCache.set(file, await fsp.readFile(path.join(PUBLIC, file), 'utf8'));
  return pageCache.get(file);
}
const jsonScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
async function servePage(req, res, file, info) {
  let html;
  try { html = await readPage(file); } catch { return notFound(res); }
  const th = info && info.theme ? info.theme : THEME.normalize({ preset: 'cinema' });
  const inject = `<style id="tr-theme">${THEME.css(th)}</style>\n<script>window.TR_BASE=${jsonScript(info ? info.base : '')};window.TR_EVENT=${jsonScript(info || null)};window.TR_ONLINE=${ONLINE};</script>\n`;
  html = html.replace('</head>', inject + '</head>').replace(/<html lang="fr"[^>]*>/, `<html lang="fr" class="${THEME.classes(th).join(' ')}">`);
  if (info && info.title) html = html.replace(/<title>([^<]*)<\/title>/, (m, t) => `<title>${escHtml(info.title)} · ${t}</title>`);
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : html);
}
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function notFound(res) {
  res.writeHead(404, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Introuvable</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0a08;color:#f4ecda;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:24px}a{color:#d4af5a}</style></head>
<body><main><h1>Cette page n’existe pas</h1><p>Vérifiez l’adresse de la soirée, ou <a href="/">revenez à l’accueil</a>.</p></main></body></html>`);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('size')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJsonBody(req) {
  try { return JSON.parse((await readBody(req, 1e6)).toString('utf8') || '{}'); } catch { return null; }
}

// ---------------------------------------------------------------- accueil et gestion des diaporamas
function isOwnerReq(req, url) {
  const tok = req.headers['x-owner-token'] || (url && url.searchParams.get('token'));
  return isLocalReq(req) || checkOwnerToken(tok);
}
async function siteApi(req, res, url, pathname) {
  const json = (code, obj) => send(res, code, JSON.stringify(obj), MIME['.json']);
  const owner = isOwnerReq(req, url);
  if (pathname === '/api/site' && req.method === 'GET') {
    return json(200, { online: ONLINE, version: APP_VERSION, local: isLocalReq(req), owner, envPassword: !!ENV_PASSWORD, ownerSet: !!(ENV_PASSWORD || config.ownerHash),
      storage: !ON_RAILWAY || !!STORAGE, presets: THEME.PRESET_KEYS });
  }
  if (pathname === '/api/site/login' && req.method === 'POST') {
    const b = await readJsonBody(req);
    const ip = clientIp(req.headers, req.socket.remoteAddress);
    const wait = lockedFor(ip);
    if (wait) return json(429, { error: `Trop d’essais : réessayez dans ${Math.ceil(wait / 1000)} secondes` });
    if (!b || !ownerCheck(b.password)) { noteFailure(ip); await new Promise((r) => setTimeout(r, 600)); return json(403, { error: 'Mot de passe incorrect' }); }
    failures.delete(ip);
    return json(200, { ok: true, token: ownerToken() });
  }
  if (pathname === '/api/site/password' && req.method === 'POST') {
    if (!owner) return json(403, { error: 'Mot de passe principal requis' });
    if (ENV_PASSWORD) return json(409, { error: 'Le mot de passe principal est fixé par l’hébergeur (variable ADMIN_PASSWORD) : changez-le là-bas.' });
    const b = await readJsonBody(req);
    const pw = str(b && b.password, 80).trim();
    if (pw.length < 6) return json(400, { error: 'Au moins 6 caractères' });
    config.ownerHash = hashPw(pw);
    delete config.onlinePassword;
    saveConfig();
    return json(200, { ok: true, token: ownerToken() });
  }
  if (pathname === '/api/adresse' && req.method === 'GET') {
    const want = str(url.searchParams.get('a'), 40).trim().toLowerCase();
    const t = url.searchParams.get('titre');
    if (want) return json(200, { slug: want, ok: validSlug(want) && !events.has(want) && !fs.existsSync(path.join(EVENTS_DIR, want)) });
    return json(200, { slug: freeSlug(t || ''), ok: true });
  }
  if (pathname === '/api/diaporamas' && req.method === 'GET') {
    const list = [...events.values()].map((e) => e.summary()).filter((e) => owner || !e.hidden).sort((a, b) => b.created - a.created);
    return json(200, { owner, list });
  }
  if (pathname === '/api/diaporamas' && req.method === 'POST') {
    if (!owner) return json(403, { error: 'Mot de passe principal requis' });
    const b = await readJsonBody(req);
    if (!b) return json(400, { error: 'Requête illisible' });
    const title = str(b.title, 120).trim();
    if (!title) return json(400, { error: 'Donnez un titre à la soirée' });
    const pw = str(b.password, 80).trim();
    if (pw && pw.length < 4) return json(400, { error: 'Mot de passe : au moins 4 caractères' });
    let from = str(b.from, 60);
    if (!(from === 'vierge' || from === 'exemple' || (from.startsWith('copie:') && events.has(from.slice(6))))) from = 'vierge';
    const wanted = str(b.slug, 40).trim().toLowerCase();
    if (wanted && !validSlug(wanted)) return json(400, { error: 'Adresse : 3 à 40 lettres minuscules, chiffres ou tirets (sans accents ni espaces)' });
    if (wanted && (events.has(wanted) || fs.existsSync(path.join(EVENTS_DIR, wanted)))) return json(409, { error: 'Cette adresse est déjà prise' });
    const ev = createEvent({ title, date: b.date, theme: b.theme, password: pw, hidden: b.hidden, from, slug: wanted });
    return json(200, { ok: true, slug: ev.slug, summary: ev.summary() });
  }
  const m = /^\/api\/diaporamas\/([a-z0-9-]+)$/.exec(pathname);
  if (m && events.has(m[1])) {
    if (!owner) return json(403, { error: 'Mot de passe principal requis' });
    const ev = events.get(m[1]);
    if (req.method === 'DELETE') { deleteEvent(m[1]); return json(200, { ok: true }); }
    if (req.method === 'PATCH') {
      const b = await readJsonBody(req);
      if (!b) return json(400, { error: 'Requête illisible' });
      if (b.password !== undefined) { const pw = str(b.password, 80).trim(); if (pw && pw.length < 4) return json(400, { error: 'Mot de passe : au moins 4 caractères' }); ev.setPassword(pw); }
      if (b.hidden !== undefined) { ev.meta.hidden = bool(b.hidden); ev.changed(); }
      ev.flushMeta();
      return json(200, { ok: true, summary: ev.summary() });
    }
  }
  return json(404, { error: 'Introuvable' });
}

const STATIC_DIRS = /^\/(assets|fonts|sons|vendor|pb)\//;
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Adresse invalide'); }
    if (pathname.length > 1 && pathname.endsWith('/')) pathname = pathname.slice(0, -1);
    learnPublicHost(req.headers);

    if (pathname === '/api/ping') return send(res, 200, 'tapis-rouge');
    if (pathname.startsWith('/api/')) return siteApi(req, res, url, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const seg = pathname.split('/')[1];
      if (events.has(seg)) return events.get(seg).http(req, res, url, pathname.slice(seg.length + 1));
      return send(res, 405, 'Méthode non autorisée');
    }
    if (pathname === '/') return servePage(req, res, 'accueil.html', null);
    if (pathname === '/aide') return servePage(req, res, 'aide.html', null);
    // anciennes adresses (une seule cérémonie) : vers l'accueil, qui liste les soirées
    if (pathname === '/regie' || pathname === '/ecran' || pathname === '/cabine' || pathname === '/admin') { res.writeHead(302, { Location: '/' }); return res.end(); }
    if (STATIC_DIRS.test(pathname)) {
      const f = safeJoin(PUBLIC, pathname.slice(1));
      if (!f) return notFound(res);
      return serveFile(req, res, f, { cache: /^\/(fonts|vendor|sons)\//.test(pathname) });
    }
    if (pathname === '/favicon.ico') return serveFile(req, res, path.join(PUBLIC, 'assets', 'icone.svg'), { cache: true });
    // /<adresse>/… : la page ou le fichier d'un diaporama (une majuscule tapée sur un téléphone est corrigée)
    const seg = pathname.split('/')[1];
    const low = seg.toLowerCase();
    if (events.has(low)) {
      if (seg !== low) { res.writeHead(302, { Location: '/' + low + pathname.slice(seg.length + 1) + url.search }); return res.end(); }
      return events.get(low).http(req, res, url, pathname.slice(seg.length + 1));
    }
    return notFound(res);
  } catch (e) {
    console.error(e);
    try { send(res, 500, 'Erreur interne'); } catch {}
  }
});

// ---------------------------------------------------------------- Socket.io
const io = new Server(server, { maxHttpBufferSize: 2e6, pingInterval: 10000, pingTimeout: 8000, cors: { origin: false } });

function isLocalSocket(sock) {
  const h = sock.handshake.headers;
  return !ONLINE && isLoopback(sock.handshake.address) && !h['cf-connecting-ip'] && !h['x-forwarded-for'] && !h['cf-ray'];
}
function learnPublicUrl(sock) { learnPublicHost(sock.handshake.headers); }

loadEvents();

// ---------------------------------------------------------------- tunnel Internet (Cloudflare, sans compte)
let tunnelProc = null;
let tunnelRetry = 0;
async function startTunnel() {
  if (NO_TUNNEL || !config.internet) { net.tunnelStatus = 'off'; return; }
  const exe = path.join(TOOLS, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  process.env.CLOUDFLARED_BIN = exe;
  const cf = require('cloudflared');
  try {
    if (!fs.existsSync(exe)) {
      net.tunnelStatus = 'installing'; changedAll();
      console.log('  … Téléchargement de l’outil d’accès Internet (une seule fois, ~40 Mo)…');
      const tmp = exe + '.download';
      try { fs.unlinkSync(tmp); } catch {}
      await cf.install(tmp);
      fs.renameSync(tmp, exe);
      if (process.platform !== 'win32') fs.chmodSync(exe, 0o755);
    }
  } catch (e) {
    net.tunnelStatus = 'error';
    net.tunnelError = 'Téléchargement impossible (pas d’Internet ?) : ' + e.message;
    console.log('  ✗ Accès Internet indisponible : ' + e.message);
    changedAll();
    return scheduleTunnelRetry();
  }
  net.tunnelStatus = 'starting'; net.tunnelError = ''; changedAll();
  let t;
  try {
    t = cf.Tunnel.quick(`http://localhost:${net.port}`, { '--no-autoupdate': true });
  } catch (e) {
    net.tunnelStatus = 'error'; net.tunnelError = e.message; changedAll();
    return scheduleTunnelRetry();
  }
  tunnelProc = t;
  let urlSeen = null;
  const markOn = () => {
    if (!urlSeen || tunnelProc !== t || net.tunnelStatus === 'on') return;
    net.tunnel = urlSeen;
    net.tunnelStatus = 'on';
    tunnelRetry = 0;
    console.log('\n  ✓ Accès Internet actif : ' + urlSeen + '\n    (les téléphones peuvent rejoindre depuis la 4G/5G ou n’importe quel Wi-Fi)\n');
    changedAll();
  };
  // On vérifie nous-mêmes que l'adresse répond (le message « connecté » de l'outil peut varier selon sa version).
  const probe = (tries) => {
    if (tunnelProc !== t || net.tunnelStatus === 'on' || !urlSeen) return;
    const r = https.get(urlSeen + '/api/ping', { timeout: 6000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { if (res.statusCode === 200 && body === 'tapis-rouge') markOn(); else if (tries > 0) setTimeout(() => probe(tries - 1), 3000); });
    });
    r.on('timeout', () => r.destroy());
    r.on('error', () => { if (tries > 0) setTimeout(() => probe(tries - 1), 3000); });
  };
  t.on('url', (u) => {
    if (/\/\/api\./.test(u) || urlSeen) return;
    urlSeen = u;
    setTimeout(() => probe(40), 4000);
  });
  t.on('connected', () => setTimeout(markOn, 1500));
  t.on('error', (e) => { net.tunnelError = String(e && e.message || e); });
  t.on('exit', (code) => {
    if (tunnelProc !== t) return;
    tunnelProc = null;
    net.tunnel = null;
    net.tunnelStatus = 'error';
    if (!net.tunnelError) net.tunnelError = 'Le tunnel s’est arrêté (code ' + code + ')';
    changedAll();
    scheduleTunnelRetry();
  });
}
function scheduleTunnelRetry() {
  tunnelRetry++;
  const delay = Math.min(60000, 5000 * tunnelRetry);
  setTimeout(() => { if (!tunnelProc) startTunnel(); }, delay);
}
function stopTunnel() {
  if (tunnelProc) { const t = tunnelProc; tunnelProc = null; try { t.stop(); } catch {} }
}
const flushAll = () => { for (const e of events.values()) e.flush(); };
process.on('SIGINT', () => { stopTunnel(); flushAll(); process.exit(0); });
process.on('SIGTERM', () => { stopTunnel(); flushAll(); process.exit(0); });
process.on('exit', () => { try { stopTunnel(); } catch {} });

// ---------------------------------------------------------------- démarrage
function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}
function listen(port, attempt = 0) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && attempt < 10 && !ENV.PORT && !argVal('port') && !ONLINE) return listen(port + 1, attempt + 1);
    console.error('Impossible de démarrer le serveur :', e.message);
    process.exit(1);
  });
  server.listen(port, '0.0.0.0', () => {
    net.port = port;
    const n = events.size;
    if (ONLINE) {
      console.log(`Tapis Rouge ${APP_VERSION} en ligne (port ${port}), ${n} diaporama${n > 1 ? 's' : ''}.`);
      console.log(`Données enregistrées dans : ${DATA}`);
      if (ON_RAILWAY && !STORAGE) console.log('ATTENTION : aucun volume attaché sur Railway, les soirées et les fichiers seront perdus au prochain redémarrage.');
      if (ENV_PASSWORD) console.log(`Mot de passe principal : celui de la variable ADMIN_PASSWORD (${ENV_PASSWORD.length} caractères).`);
      else if (config.ownerHash) console.log('Mot de passe principal : celui que vous avez choisi sur la page d’accueil.');
      else console.log(`Mot de passe principal (provisoire) : ${config.onlinePassword}   → sur la page d’accueil, « Gérer les soirées », puis « Mot de passe principal » pour choisir le vôtre.`);
      return;
    }
    net.lan = lanAddress();
    const line = '─'.repeat(62);
    console.log(`\n  ${line}\n   TAPIS ROUGE — soirées participatives\n  ${line}`);
    console.log(`   Accueil (cet ordinateur) : http://localhost:${port}`);
    if (net.lan) console.log(`   Téléphones (même Wi-Fi)  : http://${net.lan}:${port}/<adresse de la soirée>`);
    console.log(`   Code principal           : ${config.pin}   (pour ouvrir l’accueil et les régies depuis un autre appareil)`);
    console.log(`  ${line}\n   Laissez cette fenêtre ouverte pendant toute la soirée.\n   Pour arrêter : fermez la fenêtre (ou Ctrl+C).\n  ${line}\n`);
    if (!NO_BROWSER) openBrowser(`http://localhost:${port}/`);
    startTunnel();
  });
}
listen(Number(argVal('port')) || Number(ENV.PORT) || (ONLINE ? 8080 : Number(config.port) || 3000));
