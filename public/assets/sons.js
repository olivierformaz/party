/* Tapis Rouge — effets sonores
   Enregistrements de vrais instruments (domaine public, CC0 — voir /sons/LICENCES.txt).
   Chaque son peut être remplacé par un fichier de la médiathèque (régie › Sons, musique et animations). */
(function () {
  'use strict';
  const TR = (window.TR = window.TR || {});
  const V = '1.7';
  const FILES = {
    envelope: 'envelope.mp3', // roulement de 0,6 à 5,4 s, puis cymbale et fanfare au moment où le nom apparaît
    victory: 'victory.mp3',
    tada: 'tada.mp3',
    correct: 'correct.mp3',
    pop: 'pop.mp3',
    roll: 'roll.mp3',
    tick: 'tick.mp3',
    whoosh: 'whoosh.mp3',
    chime: 'chime.mp3',
    drumroll: 'drumroll.mp3', // trois fois la même boucle de 4 s : on boucle sur le tiers central
    clap: 'clap.mp3',
    beep: 'beep.mp3',
  };
  const ALIAS = { gong: 'chime' };
  const LABELS = {
    envelope: 'Enveloppe (roulement + fanfare)',
    victory: 'Victoire (fanfare)',
    tada: 'Ta-daa',
    correct: 'Bonne réponse',
    pop: 'Tirage : un nom se pose',
    roll: 'Tirage : roulette',
    tick: 'Chrono : tic-tac',
    whoosh: 'Podium : montée de cymbale',
    chime: 'Fin d’entracte : cloches',
    drumroll: 'Délibération : roulement continu',
    clap: 'Ouverture : clap de cinéma',
    beep: 'Ouverture : bip du compte à rebours',
  };
  TR.sfxOn = false; // activé seulement par l'écran de projection

  let ctx = null, master = null, volume = 0.8;
  const custom = {};       // nom -> /media/... choisi dans la régie
  const buffers = {};      // url -> AudioBuffer
  const loading = {};      // url -> Promise

  function ac() {
    if (!ctx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return null;
      ctx = new A();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  const urlFor = (name) => custom[name] || '/sons/' + FILES[name] + '?v=' + V;
  function decode(data) {
    return new Promise((res, rej) => {
      const p = ctx.decodeAudioData(data, res, rej); // ancienne et nouvelle signature (Safari)
      if (p && p.then) p.then(res, rej);
    });
  }
  // téléchargement anticipé (avant même le clic qui autorise le son) : le décodage se fait ensuite en un instant
  const raw = {};
  function fetchRaw(url) {
    if (!raw[url]) {
      const real = TR.mediaUrl ? TR.mediaUrl(url) : url; // version en ligne : copie préchargée
      raw[url] = fetch(real).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      raw[url].catch(() => { delete raw[url]; });
    }
    return raw[url];
  }
  function load(url) {
    if (buffers[url]) return Promise.resolve(buffers[url]);
    if (!loading[url]) {
      loading[url] = fetchRaw(url)
        .then((b) => decode(b.slice(0)))
        .then((b) => (buffers[url] = b))
        .catch((e) => { delete loading[url]; throw e; });
    }
    return loading[url];
  }
  function preload() { if (!ac()) return; for (const n of Object.keys(FILES)) load(urlFor(n)).catch(() => {}); }

  function start(buf, offset = 0) {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(master);
    s.start(ctx.currentTime + 0.01, offset);
    if (TR.sfx.onPlay) try { TR.sfx.onPlay(buf.duration - offset); } catch (e) { /* rien */ }
    return s;
  }

  function play(name, opts = {}) {
    if (!TR.sfxOn && !opts.force) return;
    name = ALIAS[name] || name;
    if (!FILES[name] || !ac()) return;
    const url = urlFor(name);
    if (buffers[url]) { start(buffers[url]); return; }
    // pas encore chargé : on démarre dès que possible, en gardant la synchronisation avec l'image
    const t0 = performance.now();
    load(url).then((b) => {
      const late = (performance.now() - t0) / 1000;
      if (late < 0.25 || opts.force) start(b); // un essai depuis la régie part toujours du début
      else if (b.duration > late + 1) start(b, late);
    }).catch(() => {});
  }

  // roulement continu pendant la délibération du jury
  let roll = null, rollWanted = false;
  function startRoll(opts = {}) {
    if ((!TR.sfxOn && !opts.force) || !ac()) return;
    rollWanted = true;
    if (roll) return;
    const url = urlFor('drumroll'), isCustom = !!custom.drumroll;
    load(url).then((b) => {
      if (!rollWanted || roll) return;
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = b; s.loop = true;
      if (!isCustom) { s.loopStart = b.duration / 3; s.loopEnd = (2 * b.duration) / 3; }
      const t = ctx.currentTime + 0.01;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.6);
      s.connect(g).connect(master);
      s.start(t);
      roll = { s, g };
      if (TR.sfx.onRoll) try { TR.sfx.onRoll(true); } catch (e) { /* rien */ }
    }).catch(() => {});
  }
  function stopRoll() {
    rollWanted = false;
    if (!roll) return;
    const { s, g } = roll, t = ctx.currentTime;
    roll = null;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value || 1, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    try { s.stop(t + 0.3); } catch (e) { /* déjà arrêté */ }
    if (TR.sfx.onRoll) try { TR.sfx.onRoll(false); } catch (e) { /* rien */ }
  }

  TR.sfx = {
    play,
    startRoll,
    stopRoll,
    setVolume(v) { volume = Math.max(0, Math.min(1, Number(v) || 0)); if (master) master.gain.value = volume; },
    unlock() { ac(); preload(); },
    prefetch() { for (const n of Object.keys(FILES)) fetchRaw(urlFor(n)).catch(() => {}); },
    preload() { preload(); },
    // fichiers personnels choisis dans la régie ({ envelope: '/media/…', … })
    setCustom(map) {
      map = map || {};
      let changed = false;
      for (const n of Object.keys(FILES)) {
        const v = typeof map[n] === 'string' && map[n] ? map[n] : undefined;
        if (custom[n] !== v) { changed = true; if (v) custom[n] = v; else delete custom[n]; }
      }
      if (changed && ctx) preload();
    },
    names: Object.keys(FILES),
    labels: LABELS,
    defaultUrl: (n) => '/sons/' + FILES[n] + '?v=' + V,
    onPlay: null,
    onRoll: null,
  };
})();
