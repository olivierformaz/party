/* Tapis Rouge — régie : préparation des slides et pilotage en direct */
(function () {
  'use strict';
  const h = TR.h;
  const $ = (id) => document.getElementById(id);
  // les réglages de ce téléphone ou de cet ordinateur sont propres à chaque soirée (sauf le prénom et le jeton principal)
  const skey = (k) => (k === 'tr-name' || k === 'tr-owner' || !window.TR_BASE ? k : window.TR_BASE + '|' + k);
  const store = {
    get(k) { try { return localStorage.getItem(skey(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(skey(k), v); } catch {} },
  };
  // la soirée ouverte dans cette régie : son adresse (/mon-anniversaire), son titre, sa date, son thème
  const BASE = window.TR_BASE || '';
  let EVT = window.TR_EVENT || { theme: TR.theme.fromPreset('cinema') };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');
  const ordinal = (n) => (n === 1 ? '1re' : n + 'e');

  const TYPES = {
    titre: { label: 'Titre', icon: '✦', desc: 'Un grand titre doré pour ouvrir la soirée ou annoncer une catégorie, si vous voulez avec le mur de photos du photobooth.' },
    rejoindre: { label: 'Connexion', icon: '⌗', desc: 'Le code QR pour que la salle rejoigne la cérémonie.' },
    equipes: { label: 'Formation des équipes', icon: '⚑', desc: 'Après les inscriptions, un tirage au sort répartit toutes les stars dans des équipes aux noms de cinéma. L’écran montre qui va où, chaque téléphone affiche son équipe.' },
    qcm: { label: 'Quiz', icon: '?', desc: 'Question avec chrono et points : choix multiples (comme Kahoot) ou réponse à écrire sur le téléphone. Image, vidéo ou son en option.' },
    prix: { label: 'Remise de prix', icon: '✪', desc: 'Une catégorie et ses lauréats (photo et quelques mots), présentés un par un. Option : la salle vote pour son lauréat préféré.' },
    vote: { label: 'Vote du public', icon: '✉', desc: 'Les nommés, le vote sur les téléphones, puis l’enveloppe.' },
    scene: { label: 'Activité sur scène', icon: '⚔', desc: 'Tirage au sort de deux équipes, présentation de l’activité (photo, vidéo, texte), puis l’équipe gagnante : choisie par la régie ou votée par la salle.' },
    duel: { label: 'Duel d’équipes', icon: '⚡', desc: 'Deux des équipes formées sont tirées au sort, puis des stars de chacune montent sur scène. Chrono à l’écran, la régie désigne le vainqueur : toute l’équipe gagnante marque les points. Une équipe ou une star tirée pour un duel ne l’est plus ensuite.' },
    danse: { label: 'Battle de danse', icon: '💃', desc: 'Deux volontaires (vous les choisissez dans la régie) reproduisent une chorégraphie : la vidéo passe en plein écran, puis tourne en fond pendant la battle, et toute la salle vote en direct pour son danseur préféré (jauge animée à l’écran). Option : deux équipes tirées au sort qui désignent leur danseur.' },
    blindtest: { label: 'Blind test sur scène', icon: '♫', desc: 'Une équipe tirée au sort joue une musique de film sur scène. Les autres tapent le titre sur leur téléphone : la première équipe qui trouve gagne la manche, et l’équipe qui a joué gagne aussi des points.' },
    nuage: { label: 'Nuage de mots', icon: '☁', desc: 'Chacun envoie quelques mots, le nuage grandit en direct.' },
    cherche: { label: 'Chasse aux références', icon: '🔎', desc: 'Une image pleine de clins d’œil au cinéma. Chacun touche sur son téléphone les références qu’il repère, puis nomme le film. À la fin, toutes les références sont entourées à l’écran avec leur film.' },
    arene: { label: 'Jeu d’arène', icon: '🕹️', desc: 'Un jeu en direct sur l’écran géant : chacun dirige son personnage depuis son téléphone, ramasse pop-corn, bobines et Oscars et les rapporte à la loge de son équipe. Une bousculade fait tout lâcher !' },
    entracte: { label: 'Entracte', icon: '◷', desc: 'Un grand compte à rebours, à l’écran et sur les téléphones, avec un texte et, si vous voulez, une musique ou une vidéo en boucle, ou le mur de photos du photobooth.' },
    video: { label: 'Vidéo', icon: '▶', desc: 'Projeter un extrait vidéo (MP4 conseillé).' },
    audio: { label: 'Son', icon: '♪', desc: 'Faire écouter un extrait sonore (MP3 conseillé).' },
    image: { label: 'Image', icon: '▧', desc: 'Projeter une image, une photo ou une affiche.' },
    classement: { label: 'Classement', icon: '♛', desc: 'Le podium des stars ou des équipes, révélé place par place.' },
    final: { label: 'Grand final', icon: '🏆', desc: 'La slide de fin : le podium des équipes (3e, 2e, roulement de tambour, puis l’équipe gagnante), les gagnants montent sur scène chercher leur récompense, l’écran passe au noir, puis la chanson lance la soirée dansante.' },
  };
  const ORDER = ['titre', 'rejoindre', 'equipes', 'qcm', 'prix', 'vote', 'scene', 'duel', 'danse', 'blindtest', 'nuage', 'cherche', 'arene', 'entracte', 'video', 'audio', 'image', 'classement', 'final'];
  const ACCEPT = {
    image: 'image/*,.jpg,.jpeg,.png,.gif,.webp,.svg',
    video: 'video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov',
    audio: 'audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac',
  };

  function newSlide(type) {
    const o = newSlideBase(type);
    o.music = { mode: 'keep', src: '' };
    return o;
  }
  function newSlideBase(type) {
    const id = rid();
    switch (type) {
      case 'titre': return { id, type, title: 'Nouveau titre', subtitle: '', background: '', photowall: false, notes: '' };
      case 'rejoindre': return { id, type, title: 'Rejoignez la cérémonie', subtitle: '', notes: '' };
      case 'image': return { id, type, title: '', caption: '', image: '', fit: 'contain', notes: '' };
      case 'video': return { id, type, title: '', media: null, notes: '' };
      case 'audio': return { id, type, title: 'Écoutez bien…', media: null, notes: '' };
      case 'qcm': return { id, type, title: '', question: '', mode: 'choices', answers: [{ text: '', correct: true }, { text: '', correct: false }, { text: '', correct: false }, { text: '', correct: false }], answer: '', alternatives: '', hints: ['', '', ''], hintAfter: 10, media: null, time: 20, points: 1000, notes: '' };
      case 'vote': return { id, type, title: 'Prix du public', question: '', nominees: [{ name: '', film: '', image: '' }, { name: '', film: '', image: '' }, { name: '', film: '', image: '' }], oneByOne: true, time: 0, live: false, notes: '' };
      case 'prix': return { id, type, title: '', subtitle: '', laureates: [{ name: '', film: '', text: '', image: '' }], vote: true, time: 0, notes: '' };
      case 'scene': return { id, type, title: '', text: '', media: null, draw: true, perTeam: 2, teams: ['Équipe Rubis', 'Équipe Saphir'], winnerMode: 'regie', time: 0, points: 0, notes: '' };
      case 'duel': return { id, type, title: 'Duel sur scène', text: '', media: null, perTeam: 2, time: 60, points: 1000, notes: '' };
      case 'danse': return { id, type, title: 'Battle de danse', text: '', video: null, loop: true, time: 60, points: 1000, pick: 'regie', count: 2, teamVote: false, notes: '' };
      case 'blindtest': return { id, type, title: 'Blind test sur scène', text: '', answer: '', alternatives: '', showSecret: true, cutMusic: true, time: 90, points: 1000, playerPoints: 500, media: null, musicWhen: 'start', video: null, videoSound: false, notes: '' };
      case 'nuage': return { id, type, question: '', maxWords: 3, time: 0, notes: '' };
      case 'cherche': return { id, type, title: 'Chasse aux références', text: '', image: '', ratio: 1, spots: [], time: 120, points: 200, askFilm: true, choices: 4, firstBonus: true, notes: '' };
      case 'arene': return { id, type, title: 'La Ruée vers l’Oscar', text: '', time: 120, points: 50, attacks: true, notes: '' };
      case 'entracte': return { id, type, title: 'Entracte', text: '', endText: '', minutes: 15, autostart: true, chime: true, media: null, photowall: false, notes: '' };
      case 'classement': return { id, type, title: 'Classement', count: 10, progressive: true, by: 'auto', notes: '' };
      case 'final': return { id, type, title: 'L’Oscar de la meilleure équipe', by: 'equipes', prize: '', songScreen: 'black', curtainText: 'Place à la danse !', media: null, notes: '' };
      case 'equipes': return { id, type, title: 'Formation des équipes', text: '', teamNames: TEAM_POOL.slice(0, 8), scoring: 'equitable', notes: '' };
    }
  }
  // noms d'équipes en lien avec le cinéma (le premier caractère est l'émoji de l'équipe)
  // noms d'équipes proposés : ceux du thème (cinéma, anniversaire…)
  let TEAM_POOL = TR.theme.teamNames(EVT.theme);
  function slideSummary(s) {
    if (s.type === 'equipes') return (s.title || 'Formation des équipes') + ' · ' + s.teamNames.length + ' équipes';
    if (s.type === 'blindtest') return (s.title || 'Blind test') + (s.answer ? ' · ' + s.answer : '');
    if (s.type === 'final') return (s.title || 'Grand final') + (s.media ? ' · ♫ ' + (s.media.name || 'chanson') : '');
    if (s.type === 'cherche') return (s.title || 'Chasse aux références') + ` · ${(s.spots || []).length} référence${(s.spots || []).length > 1 ? 's' : ''}`;
    if (s.type === 'arene') return (s.title || 'Jeu d’arène') + ' · ' + TR.fmtCount(s.time * 1000);
    if (s.type === 'danse') return (s.title || 'Battle de danse') + (s.video ? ' · 🎬 vidéo' : ' · sans vidéo') + ' · ' + TR.fmtCount(s.time * 1000);
    if (s.type === 'duel') return (s.title || 'Duel sur scène') + ` · ${s.perTeam} contre ${s.perTeam}` + (s.time ? ` · ${TR.fmtCount(s.time * 1000)}` : '');
    const t = s.title || s.question || '';
    if (t) return t;
    if (s.type === 'video' || s.type === 'audio') return s.media ? fileName(s.media.src) : 'Aucun fichier';
    if (s.type === 'image') return s.caption || (s.image ? fileName(s.image) : 'Aucune image');
    return 'Sans titre';
  }
  const fileName = (src) => (src || '').split('/').pop();

  // ============================================================ état
  let pres = null;
  let sel = 0;
  let selId = store.get('tr-sel-id');
  let live = null;
  const auth = { local: false, online: false, owner: false, token: store.get('tr-token') || store.get('tr-owner') || '', name: store.get('tr-name') || '' };
  let admins = [];
  let ready = false;
  let editingSettings = false;
  let settingsTimer = null;
  let tab = store.get('tr-tab') || (window.innerWidth < 900 ? 'live' : 'prep');
  const prevPhase = { cherche: 'open', arene: 'open', qcm: 'open', vote: 'intro', nuage: 'open', prix: 'l1', scene: 'activity', duel: 'activity', danse: 'open', blindtest: 'open', equipes: 'draw', final: 'p1' };
  let mediaState = null;

  // ============================================================ connexion
  const socket = io(window.TR_BASE || '/', { transports: ['websocket', 'polling'], tryAllTransports: true });
  function hello(password) {
    socket.emit('hello', { role: 'admin', token: auth.token, password, name: auth.name }, (r) => {
      if (!r || !r.ok) { showPinGate(r && r.error); return; }
      $('pin-gate').hidden = true;
      auth.local = !!r.local;
      auth.online = !!r.online;
      if (r.token) { auth.token = r.token; store.set('tr-token', r.token); }
      auth.owner = !!r.owner;
      if (r.owner && r.token && r.token.startsWith('o.')) store.set('tr-owner', r.token);
      if (r.event) setEvent(r.event);
      if (r.pin) auth.pin = r.pin;
      if (r.version) { $('app-version').textContent = 'v' + r.version; $('app-version').title = 'Version de Tapis Rouge installée'; }
      $('btn-export').href = BASE + '/api/export?token=' + encodeURIComponent(auth.token);
      sayHere();
    });
  }
  socket.on('connect', () => { $('offline').classList.remove('on'); hello(); });
  socket.on('disconnect', () => $('offline').classList.add('on'));
  let liveOffset = 0;
  socket.on('state', (v) => { live = v; liveOffset = (v.t || Date.now()) - Date.now(); renderLive(); renderStatus(); renderListMarkers(); });
  let lastArena = null, arenaSig = '', arenaStatsAt = 0;
  socket.on('arena', (d) => {
    lastArena = d;
    if (tab === 'live') liveStage.arena(d);
    const now = Date.now();
    if (now - arenaStatsAt > 1000 && live && live.slide && live.slide.id === d.s) { arenaStatsAt = now; arenaSig = JSON.stringify([d.ph, d.S, d.M ? d.M.p.length : 0]); renderStats(live); }
  });
  socket.on('danceFx', (d) => { if (tab === 'live') liveStage.danceFx(d); });
  socket.on('mediaState', (m) => { mediaState = m; renderMediaState(); });
  // la soirée : titre, date, mot de passe, thème (modifiés ici ou par un autre membre de la régie)
  function setEvent(info) {
    if (!info) return;
    const before = JSON.stringify(EVT.theme);
    EVT = Object.assign({}, EVT, info);
    TEAM_POOL = TR.theme.teamNames(EVT.theme);
    if (JSON.stringify(EVT.theme) !== before) { TR.theme.apply(EVT.theme); themeChanged(); }
    renderEventPanels();
    if ($('gate-title')) $('gate-title').textContent = '« ' + (EVT.title || 'cette soirée') + ' »';
  }
  // les aperçus sont redessinés avec les nouvelles couleurs, polices et décors
  function themeChanged() {
    try { prevStage.retheme(); liveStage.retheme(); } catch {}
    schedulePreview(0);
    if (live) renderLive(true);
  }
  socket.on('event', setEvent);
  socket.on('theme', (th) => setEvent({ theme: th }));

  function showPinGate(err) {
    $('pin-gate').hidden = false;
    $('pin-error').textContent = err || '';
    if (!$('name-input').value) $('name-input').value = auth.name;
    setTimeout(() => ($('name-input').value ? $('pin-input') : $('name-input')).focus(), 50);
  }
  $('pin-form').addEventListener('submit', (e) => {
    e.preventDefault();
    auth.name = $('name-input').value.trim();
    store.set('tr-name', auth.name);
    hello($('pin-input').value.trim());
  });

  // ------------------------------------------------------------ travail à plusieurs
  // Égalité profonde, sans tenir compte de l'ordre des clés.
  function same(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => same(a[k], b[k]));
  }
  socket.on('presentation', (msg) => {
    const incoming = msg.pres;
    const mine = msg.by === socket.id;
    const prevId = pres && pres.slides[sel] ? pres.slides[sel].id : selId;
    let replacedSel = false;
    let settingsReplaced = false;
    if (pres) {
      const local = new Map(pres.slides.map((x) => [x.id, x]));
      incoming.slides = incoming.slides.map((x) => {
        const l = local.get(x.id);
        if (!l) return x;
        if (pending.has(x.id) || (mine && msg.slideId === x.id) || same(l, x)) return l;
        if (x.id === prevId) replacedSel = true;
        return x;
      });
      if (titleTimer) incoming.title = pres.title;
      // on garde l'objet local tant qu'il n'a pas changé : l'éditeur « Sons et musique » travaille dessus
      if (settingsTimer || (pres.settings && same(pres.settings, incoming.settings))) incoming.settings = pres.settings;
      else settingsReplaced = true;
    }
    pres = incoming;
    let idx = pres.slides.findIndex((x) => x.id === prevId);
    const removed = idx < 0 && ready;
    if (idx < 0) idx = Math.min(sel, pres.slides.length - 1);
    sel = Math.max(0, idx);
    selId = pres.slides[sel].id;
    if (!ready) { ready = true; renderPrep(); sayHere(); return; }
    if (document.activeElement !== $('pres-title')) $('pres-title').value = pres.title || '';
    renderList();
    if (editingSettings === 'sons' && !settingsTimer && (!mine || settingsReplaced)) renderEditor();
    if (removed || replacedSel) {
      renderEditor();
      sayHere();
      if (!mine) toast(removed ? `${msg.byName || 'Quelqu’un'} a supprimé la slide que vous regardiez` : `${msg.byName || 'Quelqu’un'} vient de modifier cette slide`);
    }
    schedulePreview();
  });
  socket.on('admins', (list) => { admins = list || []; renderPresence(); });
  function sayHere() {
    if (!socket.connected) return;
    socket.emit('here', { name: auth.name, slideId: tab === 'prep' && pres && pres.slides[sel] ? pres.slides[sel].id : null, tab });
  }
  const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  function renderPresence() {
    const others = admins.filter((a) => a.id !== socket.id);
    const box = $('st-team');
    box.textContent = '';
    box.hidden = !others.length;
    if (others.length) {
      box.title = 'Aussi dans la régie : ' + others.map((a) => a.name || 'quelqu’un').join(', ');
      for (const a of others.slice(0, 5)) box.appendChild(h('span', { class: 'who-dot', text: initials(a.name), title: (a.name || 'Quelqu’un') + (a.tab === 'live' ? ' (onglet Animer)' : '') }));
      if (others.length > 5) box.appendChild(h('span', { class: 'who-dot more', text: '+' + (others.length - 5) }));
    }
    document.querySelectorAll('#slides .slide-item').forEach((li) => {
      const s = pres && pres.slides[Number(li.dataset.i)];
      const here = s ? others.filter((a) => a.slideId === s.id) : [];
      const tag = li.querySelector('.editors');
      tag.textContent = here.map((a) => initials(a.name)).join(' ');
      tag.title = here.map((a) => a.name || 'quelqu’un').join(', ');
    });
    const warn = $('ed-also');
    if (warn) {
      const s = pres && pres.slides[sel];
      const here = s ? others.filter((a) => a.slideId === s.id) : [];
      warn.textContent = here.length ? `${here.map((a) => a.name || 'Quelqu’un').join(' et ')} ${here.length > 1 ? 'sont' : 'est'} aussi sur cette slide : évitez de modifier le même champ en même temps.` : '';
    }
  }

  function admin(cmd, extra) {
    return new Promise((resolve) => socket.emit('admin', Object.assign({ cmd }, extra || {}), (r) => {
      if (r && !r.ok && r.error) toast(r.error);
      resolve(r);
    }));
  }


  // ============================================================ apparence (thème) et réglages de la soirée
  const T = TR.theme;
  let themeSendT = null;
  // le thème modifié ici s'applique tout de suite (régie, aperçus), puis part vers l'écran et les téléphones
  function setThemeLocal(th) {
    EVT.theme = T.normalize(th);
    TEAM_POOL = T.teamNames(EVT.theme);
    T.apply(EVT.theme);
    themeChanged();
    clearTimeout(themeSendT);
    themeSendT = setTimeout(() => admin('event:theme', { theme: T.diff(EVT.theme) }), 250);
  }
  function renderEventPanels() {
    if (editingSettings === 'theme' && !document.activeElement?.closest?.('#editor input[type=color]')) renderTheme();
    if (editingSettings === 'soiree') renderSoiree();
  }
  function panelHead(icon, title, text) {
    return h('div', { class: 'ed-head' }, h('span', { class: 'ico big', text: icon }), h('div', null, h('h2', { text: title }), h('p', { text })));
  }
  function renderTheme() {
    const ed = $('editor');
    const scroll = ed.scrollTop;
    ed.textContent = '';
    const th = T.normalize(EVT.theme);
    const P = T.fromPreset(th.preset);
    const custom = JSON.stringify(T.diff(th)) !== JSON.stringify({ preset: th.preset });
    ed.append(panelHead('🎨', 'Apparence de la soirée', 'Le thème habille l’écran de projection, les téléphones, la régie et le photobooth. Les changements s’appliquent tout de suite, même pendant la soirée.'));
    const form = h('div', { class: 'ed-form theme-form' });
    // ---- modèles
    const grid = h('div', { class: 'th-grid', role: 'radiogroup', 'aria-label': 'Modèle' });
    for (const k of T.PRESET_KEYS) {
      const p = T.PRESETS[k], v = T.vars({ preset: k });
      const card = h('button', { type: 'button', class: 'th-card' + (k === th.preset ? ' sel' : ''), role: 'radio', 'aria-checked': String(k === th.preset),
        style: `--c-fond:${p.colors.fond};--c-or:${p.colors.accent};--c-rid:${p.colors.rideau};--c-txt:${p.colors.texte}` },
        h('span', { class: 'th-sample' }, h('i', { class: 'th-rid' }), h('b', { style: 'font-family:' + v['--f-titre'], text: 'Aa' }), h('em', { style: 'font-family:' + v['--f-voix'], text: p.icon })),
        h('span', { class: 'th-name', text: p.label }), h('small', { text: p.desc }));
      card.addEventListener('click', async () => {
        if (k === th.preset && !custom) return;
        if (custom && !(await confirmBox('Changer de modèle ?', 'Vos couleurs, polices et décors personnalisés seront remplacés par ceux du modèle « ' + p.label + ' ».', 'Changer'))) return;
        setThemeLocal({ preset: k });
        renderTheme();
      });
      grid.appendChild(card);
    }
    form.appendChild(field('Modèle', grid, 'Un point de départ : couleurs, polices, décor, noms d’équipes et emblèmes des téléphones. Vous pouvez ensuite tout retoucher.'));
    // ---- couleurs
    const colorRow = (key, label, help) => {
      const inp = h('input', { type: 'color', value: th.colors[key], 'aria-label': label });
      const reset = h('button', { type: 'button', class: 'btn small ghost th-reset', text: '↺', title: 'Couleur du modèle', hidden: th.colors[key] === P.colors[key] ? '' : null });
      inp.addEventListener('input', () => { const t = T.diff(EVT.theme); t.colors = Object.assign({}, t.colors, { [key]: inp.value }); setThemeLocal(t); reset.hidden = false; });
      inp.addEventListener('change', () => renderTheme());
      reset.addEventListener('click', () => { const t = T.diff(EVT.theme); if (t.colors) delete t.colors[key]; setThemeLocal(t); renderTheme(); });
      return h('div', { class: 'th-color' }, inp, h('span', null, h('b', { text: label }), h('small', { text: help })), reset);
    };
    form.appendChild(h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Couleurs' }), h('div', { class: 'th-colors' },
      colorRow('accent', 'Couleur principale', 'Titres, boutons, chrono'),
      colorRow('rideau', 'Rideau et accents', 'Rideau, lueur du bas'),
      colorRow('fond', 'Fond', 'Reste sombre, pour la lisibilité'),
      colorRow('texte', 'Texte', 'Reste clair'))));
    // ---- polices
    const fontSel = (role, label, sample) => {
      const sel = h('select', null, T.fontsFor(role).map((k) => h('option', { value: k, text: T.FONTS[k].label })));
      sel.value = th.fonts[role];
      const demo = h('p', { class: 'th-font-demo', style: 'font-family:' + T.FONTS[th.fonts[role]].css + (role === 'voix' ? ';font-style:italic' : ''), text: sample });
      sel.addEventListener('change', () => { const t = T.diff(EVT.theme); t.fonts = Object.assign({}, t.fonts, { [role]: sel.value }); setThemeLocal(t); renderTheme(); });
      return field(label, h('div', null, sel, demo));
    };
    form.append(h('div', { class: 'f-grid3' },
      fontSel('titre', 'Police des titres', EVT.title || 'Le grand soir'),
      fontSel('voix', 'Phrases en italique', 'Que la fête commence !'),
      fontSel('texte', 'Texte courant', 'Rejoignez la soirée avec votre téléphone')));
    // ---- décor
    const choice = (key, options, label, help) => {
      const sel = h('select', null, Object.entries(options).map(([v, l]) => h('option', { value: v, text: l })));
      sel.value = th[key];
      sel.addEventListener('change', () => { const t = T.diff(EVT.theme); t[key] = sel.value; setThemeLocal(t); renderTheme(); });
      return field(label, sel, help);
    };
    form.append(h('div', { class: 'f-grid3' },
      choice('rideau', T.RIDEAUX, 'Rideau', 'Il s’ouvre sur chaque slide de titre.'),
      choice('cadre', T.CADRES, 'Cadre de l’écran'),
      choice('motif', T.MOTIFS, 'Décor animé', 'Sur les slides Titre, Connexion et Entracte (une slide peut choisir le sien).')));
    form.append(choice('cabine', T.CABINES, 'Cadres du photobooth', th.cabine === 'cinema' ? 'Pellicule, affiche, clap, drive-in… : les cadres de cinéma.' : 'Confettis, ballons, étoiles, flocons ou pétales selon le thème, avec ses couleurs.'));
    if (custom) {
      const back = h('button', { type: 'button', class: 'btn ghost', text: '↺ Revenir au modèle « ' + T.PRESETS[th.preset].label + ' »' });
      back.addEventListener('click', () => { setThemeLocal({ preset: th.preset }); renderTheme(); });
      form.appendChild(h('div', { class: 'ctrl-row left' }, back));
    }
    ed.appendChild(form);
    ed.scrollTop = scroll;
    schedulePreview(0);
  }

  function renderSoiree() {
    const ed = $('editor');
    ed.textContent = '';
    ed.append(panelHead('⚙', 'La soirée', 'Son adresse, sa date et son mot de passe.'));
    const form = h('div', { class: 'ed-form' });
    const root = (live && live.net && live.net.root) || location.origin;
    const links = [
      ['Téléphones des participants', root + BASE, 'L’adresse du code QR. Les participants n’ont besoin d’aucun mot de passe.'],
      ['Régie (préparer et animer)', location.origin + BASE + '/regie', 'Avec le mot de passe de la soirée ou le mot de passe principal.'],
      ['Écran de projection', location.origin + BASE + '/ecran', 'Ouvrez-le depuis la régie (bouton « Ouvrir l’écran de projection ») pour qu’il reçoive les photos du photobooth.'],
      ['Photobooth (iPad)', location.origin + BASE + '/cabine', 'La cabine photo, avec le mot de passe de la soirée. Les photos s’affichent sur le mur de photos (slides Entracte et Titre).'],
      ['Photos du photobooth', location.origin + BASE + '/photos', 'Toutes les photos : les supprimer, les réimprimer, les télécharger en une fois.'],
    ];
    const box = h('div', { class: 'links' });
    for (const [label, url, help] of links) {
      const copy = h('button', { type: 'button', class: 'btn small ghost', text: 'Copier' });
      copy.addEventListener('click', () => { navigator.clipboard && navigator.clipboard.writeText(url).then(() => toast('Adresse copiée')).catch(() => toast(url)); });
      box.appendChild(h('div', { class: 'link-row' }, h('div', null, h('b', { text: label }), h('a', { href: url, target: '_blank', rel: 'noopener', text: url.replace(/^https?:\/\//, '') }), h('small', { text: help })), copy));
    }
    form.appendChild(field('Adresses', box));
    const date = h('input', { maxlength: 40, placeholder: 'ex. 18 décembre 2026' });
    date.value = EVT.date || '';
    let dateT;
    date.addEventListener('input', () => { clearTimeout(dateT); dateT = setTimeout(() => admin('event:settings', { date: date.value }), 500); });
    form.appendChild(field('Date', date, 'Écrite sur les cadres du photobooth.'));
    // mot de passe
    const pw = h('input', { type: 'password', maxlength: 80, autocomplete: 'new-password', placeholder: EVT.hasPassword ? 'Nouveau mot de passe' : 'Choisissez un mot de passe' });
    const save = h('button', { type: 'button', class: 'btn gold small', text: EVT.hasPassword ? 'Changer' : 'Définir' });
    save.addEventListener('click', async () => {
      const v = pw.value.trim();
      if (v.length < 4) { toast('Au moins 4 caractères'); return; }
      const r = await admin('event:settings', { password: v });
      if (r && r.ok) { if (r.token) { auth.token = r.token; store.set('tr-token', r.token); } pw.value = ''; toast('Mot de passe enregistré. Donnez-le à ceux qui préparent ou animent avec vous.'); }
    });
    const row = h('div', { class: 'ctrl-row left' }, pw, save);
    if (EVT.hasPassword && auth.owner) {
      const rm = h('button', { type: 'button', class: 'btn small ghost danger-txt', text: 'Retirer' });
      rm.addEventListener('click', async () => {
        if (!(await confirmBox('Retirer le mot de passe ?', 'Seul le mot de passe principal ouvrira alors cette soirée.', 'Retirer', true))) return;
        const r = await admin('event:settings', { password: '' });
        if (r && r.ok) toast('Mot de passe retiré');
      });
      row.appendChild(rm);
    }
    form.appendChild(field('Mot de passe de la soirée', row, EVT.hasPassword
      ? 'Défini. Il ouvre la régie, l’écran de projection et le photobooth de cette soirée seulement. Le changer déconnecte les autres appareils à leur prochaine connexion.'
      : 'Aucun pour l’instant : seul le mot de passe principal ouvre cette soirée. Choisissez-en un pour la prêter à quelqu’un.'));
    const hid = h('input', { type: 'checkbox' });
    hid.checked = !EVT.hidden;
    hid.addEventListener('change', () => admin('event:settings', { hidden: !hid.checked }));
    form.appendChild(h('label', { class: 'check' }, hid, h('span', null, h('b', { text: 'Afficher sur la page d’accueil' }), h('small', { text: 'Décochée, la soirée n’apparaît plus sur l’accueil (sauf pour le mot de passe principal) : on la rejoint seulement par son adresse.' }))));
    form.appendChild(h('p', { class: 'small' }, h('a', { href: '/', text: '← Toutes les soirées' })));
    ed.appendChild(form);
  }

  // ============================================================ onglets
  function setTab(t) {
    tab = t;
    store.set('tr-tab', t);
    for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
    $('tab-prep').hidden = t !== 'prep';
    $('tab-live').hidden = t !== 'live';
    if (t === 'prep') schedulePreview(0); else renderLive(true);
    sayHere();
  }
  for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => setTab(b.dataset.tab));

  $('btn-screen').addEventListener('click', () => {
    const w = window.open(BASE + '/ecran', 'tapis-rouge-ecran-' + BASE, 'popup,width=1280,height=720');
    if (!w) location.href = BASE + '/ecran';
  });

  // ============================================================ enregistrement, slide par slide
  const pending = new Map(); // id -> { ver, timer }
  let titleTimer = null;
  let inflight = 0;
  function setSaveState(failed) {
    const busy = pending.size > 0 || !!titleTimer || inflight > 0;
    $('save-state').textContent = failed ? 'Non enregistré !' : busy ? 'Modifications…' : 'Enregistré';
    $('save-state').classList.toggle('busy', busy || !!failed);
  }
  window.__trChanged = (...a) => changed(...a);
  function changed(opts = {}) {
    const s = pres.slides[sel];
    if (s) queueSlide(s.id);
    schedulePreview();
    if (opts.list !== false) updateListItem(sel);
  }
  function queueSlide(id) {
    const p = pending.get(id) || { ver: 0, timer: null };
    p.ver++;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => flushSlide(id), 450);
    pending.set(id, p);
    setSaveState();
  }
  function flushSlide(id) {
    const p = pending.get(id);
    if (!p) return Promise.resolve();
    clearTimeout(p.timer);
    p.timer = null;
    const s = pres.slides.find((x) => x.id === id);
    if (!s) { pending.delete(id); setSaveState(); return Promise.resolve(); }
    const v = p.ver;
    inflight++;
    return new Promise((resolve) => socket.emit('admin', { cmd: 'slide:update', slide: s }, (r) => {
      inflight--;
      const q = pending.get(id);
      if (q && q.ver === v && !q.timer) pending.delete(id);
      if (!r || !r.ok) { pending.delete(id); toast((r && r.error) || 'Enregistrement impossible : la régie est-elle connectée ?'); }
      setSaveState(!r || !r.ok);
      resolve(r);
    }));
  }
  const flushAll = () => Promise.all([...pending.keys()].map(flushSlide));
  function op(cmd, extra) {
    inflight++;
    setSaveState();
    return new Promise((resolve) => socket.emit('admin', Object.assign({ cmd }, extra || {}), (r) => {
      inflight--;
      setSaveState(!r || !r.ok);
      if (r && !r.ok && r.error) toast(r.error);
      resolve(r);
    }));
  }
  function select(i) {
    sel = Math.max(0, Math.min(pres.slides.length - 1, i));
    selId = pres.slides[sel].id;
    store.set('tr-sel-id', selId);
    sayHere();
  }

  // ============================================================ PRÉPARER
  function renderPrep() {
    if (!pres) return;
    const t = $('pres-title');
    if (document.activeElement !== t) t.value = pres.title || '';
    renderList();
    renderEditor();
    schedulePreview(0);
  }
  $('pres-title').addEventListener('input', (e) => {
    pres.title = e.target.value;
    clearTimeout(titleTimer);
    titleTimer = setTimeout(() => { titleTimer = null; op('pres:title', { title: pres.title }); }, 450);
    setSaveState();
    schedulePreview();
  });

  // dupliquer une slide : la copie arrive juste en dessous (mêmes réglages, mêmes médias), prête à être modifiée
  let justAdded = null;
  function duplicateSlide(i) {
    const s = pres.slides[i];
    if (!s) return;
    const c = clone(s);
    c.id = rid();
    pres.slides.splice(i + 1, 0, c);
    editingSettings = false;
    select(i + 1);
    justAdded = c.id;
    setTimeout(() => { if (justAdded === c.id) justAdded = null; }, 1800);
    renderList(); renderEditor(); schedulePreview(0);
    op('slide:insert', { index: i + 1, slide: c });
    toast(`Slide dupliquée : la copie (n° ${i + 2}) est juste en dessous, prête à être modifiée.`);
  }
  function renderList() {
    const ol = $('slides');
    ol.textContent = '';
    pres.slides.forEach((s, i) => {
      const dup = h('button', { type: 'button', class: 'dup', title: 'Dupliquer cette slide (Ctrl+D)', 'aria-label': `Dupliquer la slide ${i + 1}`, text: '⧉' });
      dup.addEventListener('click', (e) => { e.stopPropagation(); duplicateSlide(i); });
      const li = h('li', { class: 'slide-item' + (i === sel && !editingSettings ? ' sel' : '') + (s.id === justAdded ? ' just-added' : ''), draggable: 'true', 'data-i': i },
        h('span', { class: 'num', text: i + 1 }),
        h('span', { class: 'ico ico-' + s.type, text: TYPES[s.type].icon, title: TYPES[s.type].label }),
        h('span', { class: 'txt' }, h('b', { text: TYPES[s.type].label }), h('span', { class: 'sum', text: slideSummary(s) })),
        h('span', { class: 'editors' }),
        h('span', { class: 'mark' }),
        dup);
      li.addEventListener('click', () => { if (i === sel && !editingSettings) return; editingSettings = false; select(i); renderList(); renderEditor(); schedulePreview(0); });
      li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(i)); li.classList.add('dragging'); });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('over'); });
      li.addEventListener('dragleave', () => li.classList.remove('over'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('over');
        const from = Number(e.dataTransfer.getData('text/plain'));
        if (Number.isInteger(from) && from !== i) move(from, i);
      });
      ol.appendChild(li);
    });
    renderListMarkers(true);
    renderPresence();
  }
  let markerSig = null;
  function renderListMarkers(force) {
    if (!pres || !live) return;
    const sig = JSON.stringify([live.index, live.done, pres.slides.length]);
    if (sig === markerSig && !force) return;
    markerSig = sig;
    document.querySelectorAll('#slides .slide-item').forEach((li, i) => {
      const s = pres.slides[i];
      const m = li.querySelector('.mark');
      const isLive = i === live.index;
      const done = s && live.done && ['reveal', 'closed'].includes(live.done[s.id]);
      li.classList.toggle('is-live', isLive);
      m.textContent = isLive ? 'À l’écran' : done ? '✓' : '';
    });
  }
  function updateListItem(i) {
    const li = document.querySelector(`#slides .slide-item[data-i="${i}"] .sum`);
    if (li && pres.slides[i]) li.textContent = slideSummary(pres.slides[i]);
  }
  function move(from, to) {
    const [s] = pres.slides.splice(from, 1);
    pres.slides.splice(to, 0, s);
    select(to);
    renderList(); renderEditor(); schedulePreview(0);
    op('slide:move', { id: s.id, index: to });
  }

  $('btn-settings').addEventListener('click', () => { editingSettings = 'sons'; renderList(); renderEditor(); });
  $('btn-theme').addEventListener('click', () => { editingSettings = 'theme'; renderList(); renderEditor(); });
  $('btn-soiree').addEventListener('click', () => { editingSettings = 'soiree'; renderList(); renderEditor(); });

  // menu « Ajouter »
  const addMenu = $('add-menu');
  ORDER.forEach((type) => {
    const b = h('button', { type: 'button', class: 'add-item' },
      h('span', { class: 'ico ico-' + type, text: TYPES[type].icon }),
      h('span', null, h('b', { text: TYPES[type].label }), h('small', { text: TYPES[type].desc })));
    b.addEventListener('click', () => {
      const s = newSlide(type);
      const at = Math.min(pres.slides.length, sel + 1);
      pres.slides.splice(at, 0, s);
      select(at);
      closeAdd();
      renderList(); renderEditor(); schedulePreview(0);
      op('slide:insert', { index: at, slide: s });
      const first = document.querySelector('#editor input, #editor textarea');
      if (first) first.focus();
    });
    addMenu.appendChild(b);
  });
  function closeAdd() { addMenu.hidden = true; $('btn-add').setAttribute('aria-expanded', 'false'); }
  $('btn-add').addEventListener('click', (e) => {
    e.stopPropagation();
    addMenu.hidden = !addMenu.hidden;
    $('btn-add').setAttribute('aria-expanded', String(!addMenu.hidden));
  });
  document.addEventListener('click', (e) => { if (!addMenu.hidden && !addMenu.contains(e.target)) closeAdd(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAdd();
    // Ctrl+D (Cmd+D sur Mac) dans « Préparer » : dupliquer la slide choisie
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'd' || e.key === 'D') && tab === 'prep' && !editingSettings && $('modal').hidden) {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      duplicateSlide(sel);
    }
  });

  // import / export
  $('file-import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { toast('Ce fichier n’est pas une présentation Tapis Rouge.'); return; }
    if (!data || !Array.isArray(data.slides)) { toast('Ce fichier n’est pas une présentation Tapis Rouge.'); return; }
    if (!(await confirmBox('Importer cette présentation ?', `« ${data.title || 'Sans titre'} » (${data.slides.length} slides) remplacera la présentation actuelle. Pensez à exporter celle-ci avant si vous voulez la garder.`, 'Importer'))) return;
    op('savePresentation', { presentation: data }).then((r) => { if (r && r.ok) toast('Présentation importée'); });
  });

  // ------------------------------------------------------------ éditeur
  function field(label, input, help, cls) {
    return h('label', { class: 'field' + (cls ? ' ' + cls : '') }, h('span', { class: 'f-label', text: label }), input, help ? h('small', { class: 'f-help', text: help }) : null);
  }
  // le photobooth de la soirée : combien de photos, les dernières (pour l'aperçu), redemandé toutes les 15 s au plus
  let wallInfo = { state: 'idle', at: 0, count: 0, photos: [] };
  function wallPeek(onDone) {
    if (wallInfo.state === 'wait' || Date.now() - wallInfo.at < 15000) return wallInfo;
    wallInfo = Object.assign({}, wallInfo, { state: 'wait' });
    socket.emit('admin', { cmd: 'wall:peek' }, (r) => {
      wallInfo = { state: 'done', at: Date.now(), count: (r && r.count) || 0, photos: (r && r.photos) || [] };
      if (onDone) onDone();
      renderPreview();
    });
    return wallInfo;
  }
  // onglet Animer : « prochain indice dans 6 s »
  function tickHint() {
    const el = document.querySelector('#lv-extra .lv-hint-next');
    if (!el || !live) return;
    const k = (live.hints || []).length, n = live.hintsTotal || 0;
    if (k >= n) { el.textContent = n > 1 ? 'Tous les indices sont affichés' : 'Indice affiché'; return; }
    const left = live.hintNextAt ? Math.max(0, Math.ceil((live.hintNextAt - (Date.now() + liveOffset)) / 1000)) : null;
    const due = live.endsAt && live.hintNextAt && live.hintNextAt >= live.endsAt;
    el.textContent = left == null ? '' : due ? `Indice ${k + 1} : pas avant la fin du chrono` : `Indice ${k + 1} automatiquement dans ${left} s`;
  }
  setInterval(tickHint, 500);
  // indices d'une question : jusqu'à 3, le 1er après « hintAfter » secondes, le 2e après le double…
  function hintsEditor(s, form) {
    if (!Array.isArray(s.hints)) s.hints = [];
    while (s.hints.length < 3) s.hints.push('');
    if (!(s.hintAfter >= 3)) s.hintAfter = 10;
    const ph = ['ex. Il est sorti en 1977', 'ex. Le héros manie un sabre laser', 'ex. « Que la Force soit avec toi »'];
    const note = h('p', { class: 'f-help' });
    const upd = () => {
      const hs = s.hints.map((t, i) => [String(t || '').trim(), i]).filter(([t]) => t);
      note.className = 'f-help';
      if (!hs.length) { note.textContent = 'Facultatif : un petit coup de pouce si la salle sèche. Les indices apparaissent l’un après l’autre, dans un bandeau qui défile en bas de l’écran et sur les téléphones.'; return; }
      const at = hs.map((_, k) => (k + 1) * s.hintAfter);
      const late = at.map((t, k) => (t >= s.time ? k + 1 : 0)).filter(Boolean);
      note.textContent = at.map((t, k) => `indice ${k + 1} à ${t} s`).join(', ').replace(/^i/, 'I') + `, sur un chrono de ${s.time} s. Une réponse donnée plus tard rapporte déjà moins de points (la rapidité compte). Pendant le jeu, l’onglet « Animer » permet aussi de donner l’indice suivant tout de suite.`
        + (late.length ? ` Attention : ${late.length > 1 ? 'les indices ' + late.join(' et ') + ' n’apparaîtront' : 'l’indice ' + late[0] + ' n’apparaîtra'} pas tout seul${late.length > 1 ? 's' : ''}, la question se termine avant.` : '');
      if (late.length) note.className = 'f-help warn-txt';
    };
    form.addEventListener('input', upd);
    form.addEventListener('change', upd);
    upd();
    return h('div', { class: 'field hints-field' },
      h('span', { class: 'f-label', text: 'Indices (facultatif)' }),
      ...[0, 1, 2].map((i) => h('div', { class: 'hint-row' }, h('span', { class: 'hint-n', text: String(i + 1) }), textIn(s.hints, i, { max: 200, placeholder: ph[i] }))),
      h('label', { class: 'hint-after' }, h('span', { text: 'Premier indice après' }), numIn(s, 'hintAfter', { min: 3, max: 300, def: 10 }), h('span', { text: 'secondes (puis le suivant après le même temps)' })),
      note);
  }
  // entracte et titre : le mur de photos du photobooth de la soirée
  function wallField(s, help) {
    if (typeof s.photowall === 'string') s.photowall = !!s.photowall.trim();
    const note = h('p', { class: 'f-help' });
    const cabine = location.origin + BASE + '/cabine';
    const upd = () => {
      if (!s.photowall) { note.textContent = (help || 'Les photos prises sur l’iPad défilent en direct pendant l’entracte, avec dessous « Passez au photobooth ! » et le compte à rebours.') + ' La cabine photo de la soirée : ' + cabine.replace(/^https?:\/\//, '') + ' (avec le mot de passe de la soirée).'; return; }
      const p = wallPeek(upd);
      note.textContent = p.state === 'wait' ? 'Photobooth…' : `${p.count} photo${p.count > 1 ? 's' : ''} pour l’instant. La cabine photo : ${cabine.replace(/^https?:\/\//, '')} (sur l’iPad, avec le mot de passe de la soirée). Seul l’écran de projection ouvert depuis la régie reçoit les photos, jamais les téléphones.`;
    };
    const cb = checkIn(s, 'photowall', 'Afficher le mur de photos du photobooth', '');
    cb.querySelector('input').addEventListener('change', upd);
    upd();
    return h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Mur de photos' }), cb, note);
  }
  function textIn(obj, key, o = {}) {
    const el = o.multiline ? h('textarea', { rows: o.rows || 2, maxlength: o.max || 300, placeholder: o.placeholder || '' }) : h('input', { maxlength: o.max || 300, placeholder: o.placeholder || '' });
    el.value = obj[key] || '';
    el.addEventListener('input', () => { obj[key] = el.value; changed(); });
    return el;
  }
  function numIn(obj, key, o = {}) {
    const el = h('input', { type: 'number', min: o.min, max: o.max, step: o.step || 1, inputmode: 'numeric' });
    el.value = obj[key] ?? '';
    el.addEventListener('input', () => { const n = Number(el.value); if (el.value !== '' && Number.isFinite(n)) { obj[key] = n; changed(); } });
    el.addEventListener('blur', () => { let n = Number(el.value); if (!Number.isFinite(n) || el.value === '') n = o.def ?? o.min ?? 0; n = Math.min(o.max ?? n, Math.max(o.min ?? n, n)); el.value = n; if (obj[key] !== n) { obj[key] = n; changed(); } });
    return el;
  }
  function selectIn(obj, key, options, cast = (x) => x) {
    const el = h('select', null, options.map(([v, l]) => h('option', { value: v, text: l })));
    el.value = String(obj[key]);
    el.addEventListener('change', () => { obj[key] = cast(el.value); changed(); renderEditorSoon(); });
    return el;
  }
  function checkIn(obj, key, label, help) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = !!obj[key];
    cb.addEventListener('change', () => { obj[key] = cb.checked; changed(); });
    return h('label', { class: 'check' }, cb, h('span', null, h('b', { text: label }), help ? h('small', { text: help }) : null));
  }
  function teamNamesEditor(s) {
    const list = h('div', { class: 'tn-list' });
    const draw = () => {
      list.textContent = '';
      s.teamNames.forEach((t, i) => {
        const inp = h('input', { maxlength: '48', 'aria-label': 'Équipe ' + (i + 1) });
        inp.value = t;
        inp.addEventListener('input', () => { s.teamNames[i] = inp.value; changed(); });
        list.appendChild(h('div', { class: 'tn-row sq-' + (i % 12) }, h('i', { class: 'tn-dot', text: String(i + 1) }), inp));
      });
    };
    draw();
    const count = h('input', { type: 'number', min: 2, max: 16, step: 1, inputmode: 'numeric' });
    count.value = s.teamNames.length;
    const unused = () => TEAM_POOL.filter((n) => !s.teamNames.includes(n));
    const setCount = () => {
      let n = Math.round(Number(count.value));
      if (!Number.isFinite(n)) return;
      n = Math.max(2, Math.min(16, n));
      while (s.teamNames.length < n) s.teamNames.push(unused()[0] || 'Équipe ' + (s.teamNames.length + 1));
      if (s.teamNames.length > n) s.teamNames.length = n;
      count.value = n;
      changed(); draw();
    };
    count.addEventListener('change', setCount);
    const other = h('button', { type: 'button', class: 'btn small', text: 'Proposer d’autres noms' });
    other.addEventListener('click', () => {
      const pool = unused().concat(s.teamNames.filter((n) => TEAM_POOL.includes(n)));
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      s.teamNames = s.teamNames.map((n, i) => pool[i] || n);
      changed(); draw();
    });
    return [
      field('Nombre d’équipes', count, 'De 2 à 16. Pour une quarantaine de personnes, 8 équipes font des équipes de 5.'),
      h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Noms des équipes' }), list, h('div', { class: 'row-actions' }, other),
        h('small', { class: 'f-help', text: 'Commencez le nom par un émoji : il devient le symbole de l’équipe. Vous pouvez renommer une équipe même après le tirage.' })),
    ];
  }
  let reTimer;
  function renderEditorSoon() { clearTimeout(reTimer); reTimer = setTimeout(renderEditor, 30); }

  function parseTime(v) {
    v = String(v || '').trim().replace(',', '.');
    if (!v) return null;
    if (v.includes(':')) { const [m, s] = v.split(':'); const n = Number(m) * 60 + Number(s); return Number.isFinite(n) ? Math.max(0, n) : null; }
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, n) : null;
  }
  const showTime = (n) => (n == null ? '' : n >= 60 ? Math.floor(n / 60) + ':' + String(Math.round((n % 60) * 10) / 10).padStart(2, '0') : String(n));

  function upload(file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', BASE + '/api/upload?name=' + encodeURIComponent(file.name));
      xhr.setRequestHeader('x-admin-token', auth.token);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onload = () => { if (xhr.status === 200) { try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(e); } } else reject(new Error(xhr.responseText || 'Erreur ' + xhr.status)); };
      xhr.onerror = () => reject(new Error('Connexion interrompue'));
      xhr.send(file);
    });
  }
  async function mediaLibrary() {
    const r = await fetch(BASE + '/api/media', { headers: { 'x-admin-token': auth.token } });
    if (!r.ok) throw new Error('Médiathèque indisponible');
    return r.json();
  }

  /* Sélecteur de fichier. obj[key] vaut soit une chaîne (asString), soit {src, kind, start, end, autoplay}. */
  function picker(obj, key, o) {
    const kinds = o.kinds;
    const changed = o.onChange || window.__trChanged;
    const box = h('div', { class: 'picker' + (o.compact ? ' compact' : '') });
    function cur() { const v = obj[key]; if (!v) return null; return typeof v === 'string' ? { src: v, kind: 'image' } : v; }
    function set(src, kind) {
      if (!src) obj[key] = o.asString ? '' : null;
      else if (o.asString) obj[key] = src;
      else {
        const prev = cur() || {};
        obj[key] = { src, kind, start: null, end: null, autoplay: prev.autoplay ?? (o.defaultAutoplay ?? false), loop: prev.loop ?? (o.defaultLoop ?? false) };
      }
      changed();
      draw();
    }
    function draw() {
      box.textContent = '';
      const c = cur();
      if (c) {
        let thumb;
        if (c.kind === 'image') thumb = h('img', { src: c.src, alt: '' });
        else if (c.kind === 'video') { thumb = h('video', { src: c.src + '#t=0.5', muted: '', preload: 'metadata' }); thumb.muted = true; }
        else thumb = h('span', { class: 'aud', text: '♪' });
        const actions = h('div', { class: 'pk-actions' });
        const repl = h('button', { type: 'button', class: 'btn small', text: 'Remplacer' });
        const rm = h('button', { type: 'button', class: 'btn small ghost', text: 'Retirer' });
        repl.addEventListener('click', () => input.click());
        rm.addEventListener('click', () => set(null));
        actions.append(repl, rm);
        box.append(h('div', { class: 'pk-file' }, h('div', { class: 'pk-thumb' }, thumb), h('div', { class: 'pk-meta' }, h('b', { text: fileName(c.src) }), o.compact ? null : actions)));
        if (o.compact) box.append(actions);
        if (!o.asString && (c.kind === 'video' || c.kind === 'audio')) {
          const st = h('input', { placeholder: 'début', value: showTime(c.start), inputmode: 'decimal' });
          const en = h('input', { placeholder: 'fin', value: showTime(c.end), inputmode: 'decimal' });
          st.addEventListener('change', () => { c.start = parseTime(st.value); st.value = showTime(c.start); changed(); });
          en.addEventListener('change', () => { c.end = parseTime(en.value); en.value = showTime(c.end); changed(); });
          const ap = h('input', { type: 'checkbox' });
          ap.checked = !!c.autoplay;
          if (o.noAutoplay) c.autoplay = true;
          ap.addEventListener('change', () => { c.autoplay = ap.checked; changed(); });
          let lp = null;
          if (o.loop) {
            const cb = h('input', { type: 'checkbox' });
            cb.checked = !!c.loop;
            cb.addEventListener('change', () => { c.loop = cb.checked; changed(); });
            lp = h('label', { class: 'check inline' }, cb, h('span', null, h('b', { text: 'En boucle' })));
          }
          box.append(h('div', { class: 'pk-timing' },
            h('label', null, h('span', { text: 'Début' }), st), h('label', null, h('span', { text: 'Fin' }), en),
            o.noAutoplay ? null : h('label', { class: 'check inline' }, ap, h('span', null, h('b', { text: 'Lecture automatique' }))), lp),
            h('small', { class: 'f-help', text: 'Début et fin en secondes ou en minutes:secondes (ex. 1:25). Laissez vide pour tout le fichier.' }));
        }
      } else {
        const choose = h('button', { type: 'button', class: 'btn small gold', text: 'Choisir un fichier' });
        const lib = h('button', { type: 'button', class: 'btn small', text: 'Médiathèque' });
        choose.addEventListener('click', () => input.click());
        lib.addEventListener('click', () => openLib());
        box.append(h('div', { class: 'pk-drop' }, h('span', { text: o.compact ? '' : 'Glissez un fichier ici ou' }), choose, lib));
      }
      box.append(prog, input);
    }
    const input = h('input', { type: 'file', accept: kinds.map((k) => ACCEPT[k]).join(','), hidden: '' });
    const prog = h('div', { class: 'pk-prog', hidden: '' }, h('i'), h('span'));
    input.addEventListener('change', () => { if (input.files[0]) send(input.files[0]); input.value = ''; });
    async function send(file) {
      prog.hidden = false;
      const bar = prog.querySelector('i'), lbl = prog.querySelector('span');
      lbl.textContent = 'Envoi de ' + file.name + '…';
      try {
        const r = await upload(file, (p) => { bar.style.transform = `scaleX(${p})`; lbl.textContent = `Envoi… ${Math.round(p * 100)} %`; });
        if (!kinds.includes(r.kind)) { toast('Ce type de fichier ne convient pas ici.'); prog.hidden = true; return; }
        prog.hidden = true;
        set(r.src, r.kind);
        if (r.src.endsWith('.mov')) toast('Fichier .mov : s’il ne s’affiche pas, convertissez-le en MP4 (voir le mode d’emploi).');
      } catch (e) {
        prog.hidden = true;
        toast('Envoi impossible : ' + e.message);
      }
    }
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('over'); });
    box.addEventListener('dragleave', () => box.classList.remove('over'));
    box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) send(f); });
    async function openLib() {
      let list;
      try { list = (await mediaLibrary()).filter((m) => kinds.includes(m.kind)); } catch (e) { toast(e.message); return; }
      const pop = h('div', { class: 'lib-pop' });
      if (!list.length) pop.appendChild(h('p', { class: 'small', text: 'Aucun fichier de ce type pour l’instant.' }));
      for (const m of list) {
        const b = h('button', { type: 'button', class: 'lib-item' },
          m.kind === 'image' ? h('img', { src: m.src, alt: '' }) : h('span', { class: 'aud', text: m.kind === 'video' ? '▶' : '♪' }),
          h('span', { text: m.name }), h('small', { text: (m.size / 1048576).toFixed(1) + ' Mo' }));
        b.addEventListener('click', () => { pop.remove(); set(m.src, m.kind); });
        pop.appendChild(b);
      }
      const close = h('button', { type: 'button', class: 'btn small ghost', text: 'Fermer' });
      close.addEventListener('click', () => pop.remove());
      pop.appendChild(close);
      box.appendChild(pop);
    }
    draw();
    return box;
  }

  // chasse aux références : cliquer sur l'image pour ajouter une zone, la faire glisser pour la déplacer
  function huntEditor(s) {
    if (!Array.isArray(s.spots)) s.spots = [];
    const wrap = h('div', { class: 'field hunt-ed' }, h('span', { class: 'f-label', text: 'Références cachées dans l’image' }));
    if (!s.image) { wrap.append(h('p', { class: 'f-help', text: 'Ajoutez d’abord l’image ci-dessus : vous pourrez ensuite cliquer sur chaque référence pour l’entourer.' })); return wrap; }
    let selI = s.spots.length ? s.spots.length - 1 : -1;
    const img = h('img', { src: s.image, alt: '', draggable: 'false' });
    const layer = h('div', { class: 'he-spots' });
    const pic = h('div', { class: 'he-pic' }, img, layer);
    const list = h('ol', { class: 'he-list' });
    const note = h('p', { class: 'f-help' });
    img.addEventListener('load', () => {
      const r = Math.round((img.naturalHeight / img.naturalWidth) * 10000) / 10000;
      if (r && Math.abs(r - (s.ratio || 1)) > 0.0005) { s.ratio = r; changed(); }
      if (Math.min(img.naturalWidth, img.naturalHeight) < 900) { note.textContent = `Image de ${img.naturalWidth} × ${img.naturalHeight} pixels : elle sera un peu floue sur l’écran du cinéma. Une version d’au moins 1000 pixels de côté serait plus nette.`; note.className = 'f-help warn-txt'; }
    });
    const pct = (e) => { const r = pic.getBoundingClientRect(); return { x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) }; };
    const round = (v) => Math.round(v * 100) / 100;
    function drawSpots() {
      layer.textContent = '';
      s.spots.forEach((p, i) => {
        const c = h('div', { class: 'he-spot' + (i === selI ? ' sel' : '') + (p.film ? '' : ' nofilm'), style: `left:${p.x}%;top:${p.y}%;width:${(2 * p.r).toFixed(2)}%`, title: p.film || 'Sans titre' }, h('b', { text: i + 1 }));
        c.addEventListener('pointerdown', (e) => {
          e.preventDefault(); e.stopPropagation();
          selI = i; drawSpots(); drawList(false);
          const start = pct(e), x0 = p.x, y0 = p.y;
          let moved = false;
          const mv = (ev) => { const q = pct(ev); p.x = round(Math.max(0, Math.min(100, x0 + q.x - start.x))); p.y = round(Math.max(0, Math.min(100, y0 + q.y - start.y))); moved = true; const el = layer.children[i]; if (el) { el.style.left = p.x + '%'; el.style.top = p.y + '%'; } };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (moved) changed(); const inp = list.querySelector(`li[data-i="${i}"] input`); if (inp && !moved) inp.focus(); };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        });
        layer.appendChild(c);
      });
    }
    function drawList(focusNew) {
      list.textContent = '';
      s.spots.forEach((p, i) => {
        const film = h('input', { maxlength: 80, placeholder: 'Film (ex. Harry Potter)', value: p.film || '' });
        const what = h('input', { maxlength: 80, placeholder: 'Détail (ex. le Vif d’or)', value: p.what || '' });
        film.addEventListener('input', () => { p.film = film.value; changed(); const el = layer.children[i]; if (el) { el.classList.toggle('nofilm', !p.film.trim()); el.title = p.film || 'Sans titre'; } warn(); });
        what.addEventListener('input', () => { p.what = what.value; changed(); });
        const size = h('input', { type: 'range', min: 1.5, max: 15, step: 0.5, value: p.r, title: 'Taille de la zone' });
        size.addEventListener('input', () => { p.r = Number(size.value); const el = layer.children[i]; if (el) el.style.width = (2 * p.r).toFixed(2) + '%'; });
        size.addEventListener('change', () => changed());
        const del = h('button', { type: 'button', class: 'btn small ghost danger-txt', text: '✕', title: 'Supprimer cette référence' });
        del.addEventListener('click', () => { s.spots.splice(i, 1); if (selI >= s.spots.length) selI = s.spots.length - 1; changed(); drawSpots(); drawList(false); warn(); });
        const li = h('li', { class: i === selI ? 'sel' : '', 'data-i': i }, h('span', { class: 'he-n', text: i + 1 }), h('div', { class: 'he-txt' }, film, what), h('label', { class: 'he-size' }, h('small', { text: 'Taille' }), size), del);
        li.addEventListener('focusin', () => { if (selI !== i) { selI = i; list.querySelectorAll('li').forEach((x) => x.classList.toggle('sel', x === li)); drawSpots(); } });
        list.appendChild(li);
        if (focusNew && i === selI) setTimeout(() => film.focus(), 30);
      });
    }
    function warn() {
      const n = s.spots.length, missing = s.spots.filter((p) => !String(p.film || '').trim()).length;
      if (!n) { note.textContent = 'Cliquez sur l’image, sur chaque référence au cinéma : un cercle apparaît (c’est la zone à toucher). Faites-le glisser pour le déplacer et réglez sa taille dans la liste.'; note.className = 'f-help'; return; }
      if (missing && s.askFilm !== false) { note.textContent = `${missing} référence${missing > 1 ? 's' : ''} sans film : indiquez le film de chaque cercle (il sert à la question « Quel film ? » et à la révélation).`; note.className = 'f-help warn-txt'; return; }
      note.textContent = `${n} référence${n > 1 ? 's' : ''}. Les zones doivent être assez grandes pour être touchées sur un téléphone : une taille de 3 à 6 convient à la plupart des objets.`;
      note.className = 'f-help';
    }
    pic.addEventListener('pointerdown', (e) => {
      if (e.target !== pic && e.target !== img && e.target !== layer) return;
      e.preventDefault();
      const q = pct(e);
      const r = s.spots.length ? s.spots[s.spots.length - 1].r : 4;
      if (s.spots.length >= 60) { toast('60 références au maximum'); return; }
      s.spots.push({ x: round(q.x), y: round(q.y), r, film: '', what: '' });
      selI = s.spots.length - 1;
      changed(); drawSpots(); drawList(true); warn();
    });
    // copier / coller la liste (une référence par ligne)
    const fmt = (v) => String(v).replace('.', ',');
    const toText = () => s.spots.map((p) => [fmt(p.x), fmt(p.y), fmt(p.r), p.film || '', p.what || ''].join(' ; ')).join('\n');
    const ta = h('textarea', { rows: 8, spellcheck: 'false', class: 'he-ta', 'aria-label': 'Liste des références', placeholder: '17,1 ; 19,7 ; 6 ; Harry Potter ; le Vif d’or' });
    const apply = h('button', { type: 'button', class: 'btn small', text: 'Remplacer les références par cette liste' });
    const copy = h('button', { type: 'button', class: 'btn small ghost', text: 'Copier la liste' });
    const io = h('details', { class: 'he-io' }, h('summary', { text: 'Copier ou coller la liste des références' }),
      h('p', { class: 'f-help', text: 'Une référence par ligne : position horizontale (%) ; position verticale (%) ; taille ; film ; détail. Pratique pour reprendre les références d’une autre chasse, ou après avoir remplacé l’image par une version plus grande du même dessin.' }),
      ta, h('div', { class: 'row-actions' }, apply, copy));
    io.addEventListener('toggle', () => { if (io.open) ta.value = toText(); });
    copy.addEventListener('click', async () => { ta.value = toText(); try { await navigator.clipboard.writeText(ta.value); toast('Liste copiée'); } catch (e) { ta.select(); toast('Sélectionnez le texte et copiez-le'); } });
    apply.addEventListener('click', async () => {
      const num = (v) => Number(String(v || '').trim().replace(',', '.'));
      const out = [];
      let bad = 0;
      ta.value.split(/\r?\n/).forEach((line) => {
        if (!line.trim()) return;
        const c = line.split(/\s*[;\t|]\s*/);
        const x = num(c[0]), y = num(c[1]);
        let r = num(c[2]);
        if (!isFinite(x) || !isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) { bad++; return; }
        if (!isFinite(r) || r <= 0) r = 4;
        out.push({ x: round(x), y: round(y), r: Math.max(1, Math.min(25, round(r))), film: String(c[3] || '').trim().slice(0, 80), what: String(c.slice(4).join(' ; ') || '').trim().slice(0, 80) });
      });
      if (!out.length) { toast('Aucune ligne lisible : 17,1 ; 19,7 ; 6 ; Film ; détail'); return; }
      if (out.length > 60) out.length = 60;
      if (s.spots.length && !(await confirmBox('Remplacer les références ?', `Les ${s.spots.length} référence${s.spots.length > 1 ? 's' : ''} actuelle${s.spots.length > 1 ? 's' : ''} seront remplacée${s.spots.length > 1 ? 's' : ''} par les ${out.length} de la liste.`, 'Remplacer'))) return;
      s.spots = out; selI = out.length - 1;
      changed(); drawSpots(); drawList(false); warn(); ta.value = toText();
      toast(`${out.length} référence${out.length > 1 ? 's' : ''} ajoutée${out.length > 1 ? 's' : ''}` + (bad ? ` (${bad} ligne${bad > 1 ? 's' : ''} ignorée${bad > 1 ? 's' : ''})` : ''));
    });
    drawSpots(); drawList(false); warn();
    wrap.append(h('p', { class: 'f-help', text: 'Cliquez sur l’image pour ajouter une référence. Glissez un cercle pour le déplacer.' }), pic, note, list, io);
    return wrap;
  }

  function answersEditor(s) {
    const wrap = h('div', { class: 'answers-ed' });
    function draw() {
      wrap.textContent = '';
      s.answers.forEach((a, i) => {
        const txt = h('input', { maxlength: 120, placeholder: 'Réponse ' + (i + 1), value: a.text || '' });
        txt.addEventListener('input', () => { a.text = txt.value; changed(); });
        const ok = h('input', { type: 'checkbox' });
        ok.checked = !!a.correct;
        ok.addEventListener('change', () => { a.correct = ok.checked; changed(); warn(); });
        const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Supprimer la réponse ' + (i + 1), text: '×', disabled: s.answers.length <= 2 ? '' : null });
        del.addEventListener('click', () => { s.answers.splice(i, 1); changed(); draw(); });
        wrap.appendChild(h('div', { class: 'ans-row c-' + i },
          h('span', { class: 'ans-shape', html: TR.shape(i), title: TR.SHAPE_NAMES[i] }), txt,
          h('label', { class: 'ok-toggle' }, ok, h('span', { text: 'Bonne réponse' })), del));
      });
      const add = h('button', { type: 'button', class: 'btn small', text: 'Ajouter une réponse', disabled: s.answers.length >= 6 ? '' : null });
      add.addEventListener('click', () => { s.answers.push({ text: '', correct: false }); changed(); draw(); wrap.querySelectorAll('.ans-row input:not([type])')[s.answers.length - 1].focus(); });
      const vf = h('button', { type: 'button', class: 'btn small ghost', text: 'Transformer en Vrai / Faux' });
      vf.addEventListener('click', () => { s.answers = [{ text: 'Vrai', correct: true }, { text: 'Faux', correct: false }]; changed(); draw(); });
      wrap.append(h('div', { class: 'row-actions' }, add, vf), warnEl);
      warn();
    }
    const warnEl = h('p', { class: 'warn' });
    function warn() { warnEl.textContent = s.answers.some((a) => a.correct) ? '' : 'Cochez au moins une bonne réponse.'; }
    draw();
    return wrap;
  }

  function nomineesEditor(s) {
    const wrap = h('div', { class: 'noms-ed' });
    function draw() {
      wrap.textContent = '';
      s.nominees.forEach((n, i) => {
        const name = h('input', { maxlength: 80, placeholder: 'Nommé·e ' + (i + 1), value: n.name || '' });
        name.addEventListener('input', () => { n.name = name.value; changed(); });
        const film = h('input', { class: 'nom-film-in', maxlength: 120, placeholder: 'Film (facultatif)', 'aria-label': 'Titre du film', value: n.film || '' });
        film.addEventListener('input', () => { n.film = film.value; changed(); });
        const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Retirer ce nommé', text: '×', disabled: s.nominees.length <= 2 ? '' : null });
        del.addEventListener('click', () => { s.nominees.splice(i, 1); changed(); draw(); });
        wrap.appendChild(h('div', { class: 'nom-row' }, h('span', { class: 'nom-i', text: i + 1 }), h('div', { class: 'nom-fields' }, name, film), picker(n, 'image', { kinds: ['image'], asString: true, compact: true }), del));
      });
      const add = h('button', { type: 'button', class: 'btn small', text: 'Ajouter un nommé', disabled: s.nominees.length >= 8 ? '' : null });
      add.addEventListener('click', () => { s.nominees.push({ name: '', film: '', image: '' }); changed(); draw(); const ins = wrap.querySelectorAll('.nom-fields > input:first-child'); ins[ins.length - 1].focus(); });
      wrap.appendChild(h('div', { class: 'row-actions' }, add, h('small', { class: 'f-help', text: 'Film et photo facultatifs (photo en portrait conseillée). Le film s’affiche sous le nom, entre guillemets : « Titanic ». Jusqu’à 8 nommés.' })));
    }
    draw();
    return wrap;
  }

  function laureatesEditor(s) {
    const wrap = h('div', { class: 'laur-ed' });
    function draw() {
      wrap.textContent = '';
      s.laureates.forEach((l, i) => {
        const name = h('input', { maxlength: 80, placeholder: 'Nom du lauréat ' + (i + 1), value: l.name || '' });
        name.addEventListener('input', () => { l.name = name.value; changed(); });
        const film = h('input', { class: 'laur-film', maxlength: 120, placeholder: 'Film (facultatif), ex. Titanic', 'aria-label': 'Titre du film', value: l.film || '' });
        film.addEventListener('input', () => { l.film = film.value; changed(); });
        const txt = h('textarea', { rows: 2, maxlength: 400, placeholder: 'Quelques mots : pourquoi ce prix ? (facultatif)' });
        txt.value = l.text || '';
        txt.addEventListener('input', () => { l.text = txt.value; changed(); });
        const del = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Retirer ce lauréat', text: '×', disabled: s.laureates.length <= 1 ? '' : null });
        del.addEventListener('click', () => { s.laureates.splice(i, 1); changed(); draw(); });
        const up = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Monter ce lauréat', text: '↑', disabled: i === 0 ? '' : null });
        up.addEventListener('click', () => { const [x] = s.laureates.splice(i, 1); s.laureates.splice(i - 1, 0, x); changed(); draw(); });
        wrap.appendChild(h('div', { class: 'laur-card' },
          h('div', { class: 'laur-photo' }, picker(l, 'image', { kinds: ['image'], asString: true, compact: true })),
          h('div', { class: 'laur-fields' }, h('div', { class: 'laur-top' }, h('span', { class: 'nom-i', text: i + 1 }), name, up, del), film, txt)));
      });
      const add = h('button', { type: 'button', class: 'btn small', text: 'Ajouter un lauréat', disabled: s.laureates.length >= 8 ? '' : null });
      add.addEventListener('click', () => { s.laureates.push({ name: '', film: '', text: '', image: '' }); changed(); draw(); const ins = wrap.querySelectorAll('.laur-top > input'); ins[ins.length - 1].focus(); });
      wrap.appendChild(h('div', { class: 'row-actions' }, add, h('small', { class: 'f-help', text: 'Jusqu’à 8 lauréats. Photo facultative, en portrait de préférence.' })));
    }
    draw();
    return wrap;
  }

  function musicField(s) {
    if (!s.music) s.music = { mode: 'keep', src: '' };
    const sel = h('select', null, [['keep', 'Ne rien changer'], ['play', 'Lancer la musique de fond'], ['other', 'Lancer une autre musique…'], ['stop', 'Couper la musique']].map(([v, l]) => h('option', { value: v, text: l })));
    sel.value = s.music.mode === 'play' && s.music.src ? 'other' : s.music.mode;
    const pk = picker(s.music, 'src', { kinds: ['audio'], asString: true });
    pk.hidden = sel.value !== 'other';
    sel.addEventListener('change', () => {
      if (sel.value === 'other') { s.music.mode = 'play'; pk.hidden = false; }
      else { s.music.mode = sel.value; s.music.src = ''; pk.hidden = true; }
      changed();
    });
    return h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Musique de fond quand cette slide apparaît' }), sel, pk,
      h('small', { class: 'f-help', text: 'La musique de la cérémonie se choisit dans « Sons, musique et animations ». Elle baisse toute seule pendant les vidéos et les sons des slides.' }));
  }

  // décor animé et ouverture (dessinés par l'écran de projection)
  function decoField(s) {
    const D = TR.DECORS || {}, I = TR.INTROS || {};
    const short = (k) => D[k].label.split(' (')[0].toLowerCase();
    const themeDeco = TR.theme.decoFor(Object.assign({}, s, { anim: '' }), EVT.theme);
    const dsel = h('select', { 'aria-label': 'Décor animé' }, h('option', { value: '', text: themeDeco ? 'Celui du thème (' + D[themeDeco].label.toLowerCase() + ')' : 'Aucun (selon le thème)' }), h('option', { value: 'aucun', text: 'Aucun' }), Object.keys(D).map((k) => h('option', { value: k, text: D[k].label })));
    dsel.value = s.anim || '';
    dsel.addEventListener('change', () => { s.anim = dsel.value; changed(); });
    const all = h('button', { type: 'button', class: 'btn small', text: 'Mettre ce décor sur toutes les slides' });
    all.addEventListener('click', async () => {
      const what = s.anim === 'aucun' ? 'aucun décor animé' : s.anim ? 'le décor « ' + short(s.anim) + ' »' : 'le décor du thème';
      if (!(await confirmBox('Toutes les slides ?', 'Toutes les slides auront ' + what + '. Vous pourrez ensuite le changer slide par slide.', 'Appliquer'))) return;
      let n = 0;
      for (const x of pres.slides) if ((x.anim || '') !== (s.anim || '')) { x.anim = s.anim || ''; queueSlide(x.id); n++; }
      toast(n ? 'Décor appliqué à ' + n + ' slide' + (n > 1 ? 's' : '') + '.' : 'Toutes les slides ont déjà ce décor.');
    });
    const isel = h('select', { 'aria-label': 'Ouverture' }, h('option', { value: '', text: 'Aucune' }), Object.keys(I).map((k) => h('option', { value: k, text: I[k].label })));
    isel.value = s.intro || '';
    const see = h('button', { type: 'button', class: 'btn small', text: '▶ Voir l’ouverture dans l’aperçu' });
    see.hidden = !s.intro;
    isel.addEventListener('change', () => { s.intro = isel.value; see.hidden = !s.intro; changed(); if (s.intro) { renderPreview(); prevStage.playIntro(); } });
    see.addEventListener('click', () => { renderPreview(); prevStage.playIntro(); });
    return h('div', { class: 'grid2' },
      h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Décor animé' }), dsel, h('div', { class: 'row-actions' }, all),
        h('small', { class: 'f-help', text: 'Une petite animation, visible dans l’aperçu. Elle continue sans interruption si la slide suivante a le même décor. Le décor du thème se règle dans « Apparence ».' })),
      h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Ouverture' }), isel, h('div', { class: 'row-actions' }, see),
        h('small', { class: 'f-help', text: 'Jouée une fois quand la slide arrive à l’écran, puis le rideau s’ouvre. Rejouable depuis l’onglet « Animer ».' })));
  }

  function saveSettings() {
    clearTimeout(settingsTimer);
    setSaveState();
    settingsTimer = setTimeout(() => { settingsTimer = null; op('pres:settings', { settings: pres.settings }); }, 400);
  }
  function renderSettings() {
    const ed = $('editor');
    ed.textContent = '';
    const st = pres.settings || (pres.settings = { sfx: true, sfxVolume: 0.8, musicSrc: '', musicVolume: 0.35 });
    const range = (key) => {
      const r = h('input', { type: 'range', min: 0, max: 100, step: 5 });
      r.value = Math.round((st[key] ?? 0.5) * 100);
      r.addEventListener('input', () => { st[key] = Number(r.value) / 100; if (key === 'sfxVolume') TR.sfx.setVolume(st[key]); saveSettings(); });
      return h('label', { class: 'vol wide' }, h('span', { text: 'Volume' }), r);
    };
    const sfxCb = h('input', { type: 'checkbox' });
    sfxCb.checked = !!st.sfx;
    sfxCb.addEventListener('change', () => { st.sfx = sfxCb.checked; saveSettings(); });
    const ambCb = h('input', { type: 'checkbox' });
    ambCb.checked = st.ambiance !== false;
    ambCb.addEventListener('change', () => { st.ambiance = ambCb.checked; saveSettings(); });
    const files = st.sfxFiles || (st.sfxFiles = {});
    TR.sfx.setCustom(files);
    TR.sfx.preload();
    const HINTS = {
      envelope: 'Démarre quand l’enveloppe apparaît ; le nom s’affiche 5,4 secondes plus tard. Un son personnel doit avoir son moment fort à ce moment-là.',
      roll: 'Rejoué très souvent pendant que la roulette tourne : choisissez un son très court (moins de 0,2 s).',
      tick: 'Joué à chacune des 5 dernières secondes du chrono.',
      drumroll: 'Joué en boucle pendant que le jury délibère, jusqu’à l’annonce du vainqueur.',
      chime: 'Joué à la fin du minuteur d’une slide « Entracte » (si l’option est cochée sur la slide).',
    };
    let rollTest = null;
    const testSfx = (n) => {
      TR.sfx.setVolume(st.sfxVolume);
      TR.sfx.setCustom(files);
      if (n === 'drumroll') {
        TR.sfx.stopRoll(); clearTimeout(rollTest);
        TR.sfx.startRoll({ force: true });
        rollTest = setTimeout(() => TR.sfx.stopRoll(), 5000);
      } else TR.sfx.play(n, { force: true });
    };
    const sfxRow = (n) => {
      const row = h('div', { class: 'sfx-row' });
      let open = false;
      const draw = () => {
        row.textContent = '';
        const mine = files[n];
        const play = h('button', { type: 'button', class: 'btn small sfx-play', text: '▶', title: 'Écouter', 'aria-label': 'Écouter : ' + TR.sfx.labels[n] });
        play.addEventListener('click', () => testSfx(n));
        const change = h('button', { type: 'button', class: 'btn small' + (open ? ' gold' : ''), text: open ? 'Fermer' : mine ? 'Changer' : 'Remplacer…' });
        change.addEventListener('click', () => { open = !open; draw(); });
        let reset = null;
        if (mine) {
          reset = h('button', { type: 'button', class: 'btn small ghost', text: 'Son d’origine' });
          reset.addEventListener('click', () => { delete files[n]; open = false; TR.sfx.setCustom(files); saveSettings(); draw(); });
        }
        row.append(play,
          h('div', { class: 'sfx-meta' }, h('b', { text: TR.sfx.labels[n] }), h('small', { class: mine ? 'mine' : '', text: mine ? 'Votre fichier : ' + fileName(mine) : 'Son fourni' })),
          h('div', { class: 'sfx-acts' }, change, reset));
        if (open) {
          const pk = picker(files, n, { kinds: ['audio'], asString: true, onChange: () => {
            if (!files[n]) delete files[n];
            open = false; TR.sfx.setCustom(files); saveSettings(); draw();
          } });
          row.append(h('div', { class: 'sfx-pick' }, pk, HINTS[n] ? h('small', { class: 'f-help', text: HINTS[n] }) : null));
        }
      };
      draw();
      return row;
    };
    const tests = h('div', { class: 'sfx-list' }, TR.sfx.names.map(sfxRow));
    const listen = h('button', { type: 'button', class: 'btn small', text: '▶ Écouter ici' });
    let audio = null;
    listen.addEventListener('click', () => {
      if (audio) { audio.pause(); audio = null; listen.textContent = '▶ Écouter ici'; return; }
      if (!st.musicSrc) { toast('Choisissez d’abord un fichier.'); return; }
      audio = new Audio(st.musicSrc); audio.volume = st.musicVolume; audio.play().catch(() => {}); listen.textContent = '❚❚ Arrêter l’écoute';
    });
    ed.append(
      h('div', { class: 'ed-head' }, h('span', { class: 'ico big', text: '♫' }), h('div', null, h('h2', { text: 'Sons, musique et animations' }), h('p', { text: 'Les sons sont joués par l’écran de projection : reliez-le à la sono.' }))),
      h('div', { class: 'ed-form' },
        h('h3', { class: 'ed-sub', text: 'Effets sonores' }),
        h('label', { class: 'check' }, sfxCb, h('span', null, h('b', { text: 'Effets sonores pendant la cérémonie' }), h('small', { text: 'Enregistrements de vrais instruments (cuivres, timbales, caisse claire, cymbales, glockenspiel, cloches) : roulement et fanfare à l’ouverture de l’enveloppe, « ta-daa » pour les lauréats et le podium, glockenspiel de la bonne réponse, tic-tac des 5 dernières secondes, roulette du tirage au sort.' }))),
        range('sfxVolume'),
        h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Écouter ou remplacer un son' }), tests, h('small', { class: 'f-help', text: '▶ joue le son sur cet ordinateur. « Remplacer… » vous permet de mettre votre propre fichier (MP3, WAV…) à la place du son fourni ; il sera utilisé par l’écran de projection.' })),
        h('h3', { class: 'ed-sub', text: 'Musique de fond' }),
        field('Musique de la cérémonie (MP3)', picker(st, 'musicSrc', { kinds: ['audio'], asString: true, onChange: saveSettings }), 'Jouée en boucle. Lancez-la depuis l’onglet « Animer » (bouton « Musique de fond » ou touche M), ou automatiquement grâce au réglage « Musique de fond » de chaque slide.'),
        range('musicVolume'),
        h('div', { class: 'row-actions' }, listen),
        h('p', { class: 'f-help', text: 'La musique baisse toute seule pendant les vidéos et les extraits sonores des slides, puis remonte. Choisissez une musique libre de droits ou dont vous avez le droit d’usage.' }),
        h('h3', { class: 'ed-sub', text: 'Animations de l’écran' }),
        h('label', { class: 'check' }, ambCb, h('span', null, h('b', { text: 'Animations d’ambiance' }),
          h('small', { text: 'Halos de lumière qui bougent sur le fond, poussière dorée, reflet sur les titres, lumière qui court le long du cadre, éclat de lumière entre deux slides, confettis aux victoires. Décochez si l’ordinateur de projection est lent.' })))));
  }

  function renderEditor() {
    const ed = $('editor');
    ed.textContent = '';
    for (const id of ['btn-settings', 'btn-theme', 'btn-soiree']) $(id).classList.toggle('on', editingSettings === { 'btn-settings': 'sons', 'btn-theme': 'theme', 'btn-soiree': 'soiree' }[id]);
    if (editingSettings === 'theme') { renderTheme(); return; }
    if (editingSettings === 'soiree') { renderSoiree(); return; }
    if (editingSettings) { renderSettings(); return; }
    if (!pres || !pres.slides[sel]) return;
    const s = pres.slides[sel];
    const tools = h('div', { class: 'ed-tools' });
    const mk = (label, fn, cls, dis) => { const b = h('button', { type: 'button', class: 'btn small ' + (cls || ''), text: label, disabled: dis ? '' : null }); b.addEventListener('click', fn); tools.appendChild(b); };
    mk('Monter', () => move(sel, sel - 1), 'ghost', sel === 0);
    mk('Descendre', () => move(sel, sel + 1), 'ghost', sel === pres.slides.length - 1);
    mk('⧉ Dupliquer', () => duplicateSlide(sel), 'ghost');
    mk('Supprimer', async () => {
      if (pres.slides.length <= 1) { toast('Il faut garder au moins une slide.'); return; }
      if (!(await confirmBox('Supprimer cette slide ?', `« ${slideSummary(s)} » sera supprimée. Les réponses déjà données sur cette slide seront perdues.`, 'Supprimer', true))) return;
      const id = s.id;
      pending.delete(id);
      pres.slides.splice(sel, 1); select(Math.max(0, sel - 1)); renderList(); renderEditor(); schedulePreview(0);
      op('slide:delete', { id });
    }, 'ghost danger-txt');
    const goLive = h('button', { type: 'button', class: 'btn small gold', text: 'Projeter cette slide' });
    goLive.addEventListener('click', async () => { await flushAll(); admin('goto', { index: sel }); toast('Slide ' + (sel + 1) + ' à l’écran'); });
    tools.appendChild(goLive);

    ed.append(h('p', { class: 'ed-also', id: 'ed-also' }), h('div', { class: 'ed-head' }, h('span', { class: 'ico big ico-' + s.type, text: TYPES[s.type].icon }), h('div', null, h('h2', { text: TYPES[s.type].label }), h('p', { text: TYPES[s.type].desc }))), tools);

    const form = h('div', { class: 'ed-form' });
    switch (s.type) {
      case 'titre':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160, multiline: true, placeholder: 'ex. Prix de la meilleure ambiance' })),
          field('Sous-titre', textIn(s, 'subtitle', { max: 240, multiline: true, placeholder: 'Facultatif' })),
          field('Image de fond (facultative)', picker(s, 'background', { kinds: ['image'], asString: true }), 'Elle sera assombrie pour que le titre reste lisible.'),
          wallField(s, 'Le titre passe en haut de l’écran et les photos prises sur l’iPad défilent en direct dessous.'));
        break;
      case 'rejoindre':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160 })),
          field('Phrase d’accueil', textIn(s, 'subtitle', { max: 240, multiline: true, placeholder: 'Sortez votre téléphone, c’est à vous de jouer.' }), 'Le code QR et l’adresse se mettent à jour tout seuls.'));
        break;
      case 'image':
        form.append(
          field('Image', picker(s, 'image', { kinds: ['image'], asString: true })),
          field('Titre (facultatif)', textIn(s, 'title', { max: 160 })),
          field('Légende (facultative)', textIn(s, 'caption', { max: 240 })),
          field('Cadrage', selectIn(s, 'fit', [['contain', 'Image entière'], ['cover', 'Remplir le cadre (rogne les bords)']])));
        break;
      case 'video':
        form.append(
          field('Fichier vidéo', picker(s, 'media', { kinds: ['video'], defaultAutoplay: true }), 'MP4 (H.264) recommandé : il fonctionne partout.'),
          field('Titre au-dessus de la vidéo (facultatif)', textIn(s, 'title', { max: 160 })));
        break;
      case 'audio':
        form.append(
          field('Extrait sonore', picker(s, 'media', { kinds: ['audio'], defaultAutoplay: true }), 'Le son sort par les haut-parleurs de l’ordinateur qui projette.'),
          field('Texte à l’écran', textIn(s, 'title', { max: 160, placeholder: 'Écoutez bien…' })));
        break;
      case 'qcm': {
        const written = s.mode === 'text';
        form.append(
          field('Question', textIn(s, 'question', { max: 300, multiline: true, rows: 3, placeholder: 'ex. Dans quel film entend-on « Je suis ton père » ?' })),
          field('Type de réponse', selectIn(s, 'mode', [['choices', 'Choix multiples (comme Kahoot)'], ['text', 'Réponse à écrire sur le téléphone']])),
          ...(written
            ? [field('Bonne réponse', textIn(s, 'answer', { max: 120, placeholder: 'ex. L’Empire contre-attaque' })),
              field('Autres réponses acceptées (facultatif)', textIn(s, 'alternatives', { max: 600, multiline: true, rows: 3, placeholder: 'Une par ligne, ex. Star Wars 5' }),
                'Pas besoin d’écrire les variantes de majuscules, d’accents, d’articles (« le », « la »…) ni les petites fautes de frappe : elles sont acceptées. Un nombre doit être exact (1997 ≠ 1998).')]
            : [h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Réponses' }), answersEditor(s))]),
          field('Image, vidéo ou son (facultatif)', picker(s, 'media', { kinds: ['image', 'video', 'audio'], defaultAutoplay: true }), written ? 'Le média s’affiche avec la question.' : 'Le média s’affiche avec la question. Les réponses apparaissent quand vous avancez.'),
          h('div', { class: 'grid2' },
            field('Temps pour répondre (secondes)', numIn(s, 'time', { min: 5, max: 300, def: written ? 30 : 20 })),
            field('Points', selectIn(s, 'points', [['1000', 'Normal (1000)'], ['2000', 'Double (2000)'], ['0', 'Sans points']], Number))),
          hintsEditor(s, form),
          h('p', { class: 'f-help', text: written
            ? 'Chacun tape une seule réponse sur son téléphone. Une bonne réponse rapporte entre 50 % et 100 % des points selon la rapidité. Pendant le jeu, l’onglet « Animer » liste les réponses reçues : touchez-en une pour la compter juste ou fausse (les points sont recalculés), ou masquez-la de l’écran. À la révélation, l’écran montre la bonne réponse et les réponses les plus données.'
            : 'Une bonne réponse rapporte entre 50 % et 100 % des points selon la rapidité. Si tout le monde a répondu, la réponse se révèle aussitôt.' }));
        break;
      }
      case 'vote':
        form.append(
          field('Catégorie', textIn(s, 'title', { max: 160, placeholder: 'ex. Oscar du meilleur costume' })),
          field('Sous-titre (facultatif)', textIn(s, 'question', { max: 240, placeholder: 'Les nommés sont…' })),
          h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Nommés' }), nomineesEditor(s)),
          h('div', { class: 'field' }, checkIn(s, 'oneByOne', 'Faire entrer les nommés un par un', 'Pendant l’annonce, chaque appui sur « Suivant » (ou la flèche) fait apparaître le nommé suivant, à l’écran et sur les téléphones. Quand tous sont là, l’appui suivant ouvre le vote.')),
          h('div', { class: 'grid2' },
            field('Durée du vote (secondes)', numIn(s, 'time', { min: 0, max: 600, def: 0 }), '0 = vous clôturez vous-même.'),
            h('div', { class: 'field' }, checkIn(s, 'live', 'Montrer les résultats en direct', 'Sinon, suspense jusqu’à l’enveloppe.'))));
        break;
      case 'prix':
        form.append(
          field('Catégorie', textIn(s, 'title', { max: 160, placeholder: 'ex. Prix de la meilleure ambiance en salle des maîtres' })),
          field('Sous-titre (facultatif)', textIn(s, 'subtitle', { max: 240, placeholder: 'ex. Pour l’ensemble de son œuvre' })),
          h('div', { class: 'field' }, h('span', { class: 'f-label', text: 'Lauréats' }), laureatesEditor(s)),
          h('div', { class: 'grid2' },
            h('div', { class: 'field' }, checkIn(s, 'vote', 'Vote du public', 'Après la présentation, la salle vote pour son lauréat préféré (dès 2 lauréats), puis l’enveloppe révèle le coup de cœur du public.')),
            field('Durée du vote (secondes)', numIn(s, 'time', { min: 0, max: 600, def: 0 }), '0 = vous clôturez vous-même.')),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : la catégorie s’affiche, puis chaque clic présente un lauréat (photo, nom, film, texte), puis tous les lauréats ensemble, puis le vote s’il est activé.' }));
        break;
      case 'scene': {
        const teamIn = (i) => {
          const el = h('input', { maxlength: 40, value: s.teams[i] || '' });
          el.addEventListener('input', () => { s.teams[i] = el.value; changed(); });
          return el;
        };
        form.append(
          field('Nom de l’activité', textIn(s, 'title', { max: 160, placeholder: 'ex. Le faux doublage' })),
          field('Consignes (facultatif)', textIn(s, 'text', { max: 800, multiline: true, rows: 4, placeholder: 'Ce que les équipes doivent faire, en quelques lignes…' })),
          field('Photo, vidéo ou son (facultatif)', picker(s, 'media', { kinds: ['image', 'video', 'audio'], defaultAutoplay: true }), 'Affiché avec les consignes. Une vidéo avec « Lecture automatique » démarre quand l’activité apparaît.'),
          h('div', { class: 'field' }, checkIn(s, 'draw', 'Tirer au sort deux équipes', 'Parmi les téléphones connectés, avec une animation à l’écran. Chaque personne tirée est prévenue sur son téléphone. Les personnes tirées au jeu précédent ne sont pas reprises, sauf s’il manque du monde.')),
          h('div', { class: 'grid2' },
            field('Personnes par équipe', numIn(s, 'perTeam', { min: 0, max: 30, def: 2 }), '0 = toute la salle, répartie en deux équipes.'),
            h('div', { class: 'field' })),
          h('div', { class: 'grid2' }, field('Équipe 1 (rubis)', teamIn(0)), field('Équipe 2 (saphir)', teamIn(1))),
          h('div', { class: 'grid2' },
            field('Le vainqueur est désigné', selectIn(s, 'winnerMode', [['regie', 'par la régie (boutons)'], ['vote', 'par un vote du public']])),
            field('Points pour chaque gagnant', numIn(s, 'points', { min: 0, max: 5000, step: 100, def: 0 }), '0 = pas de points au classement.')),
          ...(s.winnerMode === 'vote' ? [field('Durée du vote (secondes)', numIn(s, 'time', { min: 0, max: 600, def: 0 }), '0 = vous clôturez vous-même.')] : []),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : le titre, puis le tirage au sort, puis l’activité, puis le vainqueur (boutons dans l’onglet « Animer », ou vote des téléphones), et enfin la victoire à l’écran.' }));
        break;
      }
      case 'duel':
        form.append(
          field('Nom du duel', textIn(s, 'title', { max: 160, placeholder: 'ex. Le mime express' })),
          field('Consignes (facultatif)', textIn(s, 'text', { max: 800, multiline: true, rows: 3, placeholder: 'ex. Faites deviner un maximum de films à votre équipe, sans parler !' }), 'Affichées à l’écran pendant le duel, et sur les téléphones.'),
          field('Musique, vidéo ou photo (facultatif)', picker(s, 'media', { kinds: ['audio', 'video', 'image'], defaultAutoplay: true, noAutoplay: true }), 'La musique démarre dès l’arrivée sur la slide, baisse pendant les tirages au sort, puis tourne en boucle jusqu’à la fin du duel : elle se met en pause avec le chrono et s’arrête en fondu à « Coupez ! » (ou quand vous désignez le vainqueur). Une vidéo démarre quand le duel s’affiche. Début : pour partir d’un moment précis (ex. 1:25).'),
          h('div', { class: 'grid2' },
            field('Stars de chaque équipe sur scène', numIn(s, 'perTeam', { min: 1, max: 10, def: 2 })),
            field('Durée du chrono (secondes)', numIn(s, 'time', { min: 0, max: 900, step: 10, def: 60 }), '0 = pas de chrono.')),
          h('div', { class: 'grid2' },
            field('Points pour l’équipe gagnante', numIn(s, 'points', { min: 0, max: 5000, step: 100, def: 1000 }), 'Chaque star de l’équipe gagnante reçoit ces points (égalité : les deux équipes).'),
            h('div', { class: 'field' })),
          h('p', { class: 'f-help', text: 'Il faut d’abord une slide « Formation des équipes ». Pendant la cérémonie : le titre, puis le tirage des deux équipes, puis le tirage des stars qui montent sur scène, puis le duel avec le chrono (vous le lancez depuis « Animer »), et enfin vous désignez l’équipe gagnante. Une équipe déjà tirée pour un duel ne l’est plus, ni une star déjà montée sur scène pour un duel (sauf s’il n’en reste plus).' }));
        break;
      case 'danse':
        form.append(
          field('Nom de la battle', textIn(s, 'title', { max: 160, placeholder: 'ex. Battle de danse' })),
          field('Texte sous le titre (facultatif)', textIn(s, 'text', { max: 600, multiline: true, rows: 2, placeholder: 'ex. Une chorégraphie culte, deux danseurs, une seule couronne !' })),
          field('Vidéo de la chorégraphie', picker(s, 'video', { kinds: ['video'], noAutoplay: true }), 'Elle passe en plein écran avant le chrono (vous la lancez depuis « Animer »), puis continue en fond pendant la battle. L’écran la télécharge à l’ouverture : elle ne dépend pas du réseau pendant la soirée. Début / Fin : pour ne montrer qu’un extrait.'),
          h('div', { class: 'field' }, checkIn(s, 'loop', 'Vidéo en boucle', 'Pendant la battle, la vidéo recommence quand elle arrive au bout. Sinon, elle s’arrête sur sa dernière image.')),
          h('div', { class: 'grid2' },
            field('Les danseurs', selectIn(s, 'pick', [['regie', 'Des volontaires, que je choisis dans la régie'], ['teams', 'Deux équipes tirées au sort, qui désignent leur danseur']])),
            s.pick === 'teams' ? h('div', { class: 'field' }) : field('Nombre de danseurs', numIn(s, 'count', { min: 2, max: 8, def: 2 }), 'De 2 à 8. Pendant la cérémonie, vous pouvez encore en ajouter ou en retirer. À 2 : face-à-face et jauge ; à partir de 3 : une rangée de danseurs avec une barre de votes chacun.')),
          h('div', { class: 'grid2' },
            field('Durée de la battle (secondes)', numIn(s, 'time', { min: 10, max: 600, step: 10, def: 60 }), 'Le vote se ferme et le résultat s’affiche à la fin du chrono.'),
            s.pick === 'teams'
              ? field('Points pour l’équipe gagnante', numIn(s, 'points', { min: 0, max: 5000, step: 100, def: 1000 }), 'Chaque star de l’équipe gagnante reçoit ces points (égalité : la moitié à chaque équipe).')
              : field('Points pour le danseur gagnant', numIn(s, 'points', { min: 0, max: 5000, step: 100, def: 1000 }), 'Égalité : la moitié à chacun. Un volontaire sans téléphone (inscrit par son nom) ne marque pas de points.')),
          s.pick === 'teams' ? h('div', { class: 'field' }, checkIn(s, 'teamVote', 'Les deux équipes en scène votent aussi', 'Sinon, elles ne peuvent qu’encourager leur danseur (des cœurs à l’écran) : c’est le reste de la salle qui départage. Les danseurs ne votent jamais.')) : null,
          h('p', { class: 'f-help', text: s.pick === 'teams'
            ? 'Il faut des équipes formées (sinon le premier tirage les forme). Pendant la cérémonie : le titre, le tirage des deux équipes, puis chaque équipe désigne son danseur sur les téléphones (vous pouvez trancher depuis « Animer »), les danseurs s’affichent, la vidéo, puis la battle avec le chrono : chacun vote sur son téléphone et peut changer d’avis jusqu’à la fin, la jauge bouge en direct à l’écran. À la fin du chrono, la victoire s’affiche et les points sont donnés.'
            : 'Pendant la cérémonie : le titre s’affiche, et dans l’onglet « Animer » vous choisissez les volontaires (parmi les stars inscrites, ou en tapant un nom). « Présenter les danseurs » les fait apparaître face à face, puis la vidéo, puis la battle avec le chrono : toute la salle (sauf les danseurs) vote sur son téléphone et peut changer d’avis jusqu’à la fin, la jauge bouge en direct à l’écran. À la fin du chrono, la victoire s’affiche et le danseur gagnant marque les points.' }));
        break;
      case 'blindtest':
        form.append(
          field('Nom de la manche', textIn(s, 'title', { max: 160, placeholder: 'ex. Blind test sur scène' })),
          field('Consignes (facultatif)', textIn(s, 'text', { max: 600, multiline: true, rows: 2, placeholder: 'ex. Kazoo, casseroles ou a cappella : tout est permis !' }), 'Affichées sur le titre de la manche.'),
          field('Titre du film à faire deviner', textIn(s, 'answer', { max: 120, placeholder: 'ex. Star Wars' }), 'C’est la bonne réponse. Elle reste cachée jusqu’à la fin de la manche.'),
          field('Autres réponses acceptées (facultatif, une par ligne)', textIn(s, 'alternatives', { max: 800, multiline: true, rows: 2, placeholder: 'ex. La Guerre des étoiles' }), 'Les majuscules, accents, tirets, articles et petites fautes de frappe sont déjà acceptés. Ajoutez ici les autres titres (traduction, titre court…).'),
          h('div', { class: 'field' }, checkIn(s, 'showSecret', 'Montrer le titre au groupe tiré au sort', 'Le titre s’affiche en secret sur le téléphone du groupe qui monte sur scène, pour qu’il sache quoi jouer.')),
          h('div', { class: 'grid2' },
            field('Temps pour deviner (secondes)', numIn(s, 'time', { min: 0, max: 900, step: 10, def: 90 }), '0 = pas de chrono : vous arrêtez vous-même.'),
            h('div', { class: 'field' }, checkIn(s, 'cutMusic', 'Couper la musique quand la salle commence à deviner', 'Pour bien entendre l’équipe : la musique de fond s’arrête, et aussi la musique de la slide si elle joue depuis le début. La musique de fond revient à la réponse.'))),
          h('div', { class: 'grid2' },
            field('Points pour le premier qui trouve', numIn(s, 'points', { min: 0, max: 5000, step: 100, def: 1000 })),
            field('Points pour le groupe qui a joué', numIn(s, 'playerPoints', { min: 0, max: 5000, step: 100, def: 500 }), 'Seulement si quelqu’un trouve dans le temps.')),
          field('Musique de la slide (facultatif)', picker(s, 'media', { kinds: ['audio'], defaultAutoplay: true, noAutoplay: true }), 'Début : le moment de la chanson où l’extrait commence (ex. 1:25). Fin : où il s’arrête (vide = jusqu’au bout).'),
          field('Quand jouer cette musique', selectIn(s, 'musicWhen', [['start', 'Dès que la slide s’affiche'], ['open', 'Quand la salle commence à deviner'], ['reveal', 'Après la réponse, pour comparer']]),
            s.musicWhen === 'open' ? 'Blind test classique : l’extrait démarre au clic « C’est parti » et s’arrête quand quelqu’un trouve.'
              : s.musicWhen === 'reveal' ? 'La vraie musique est jouée juste après la réponse, pour comparer avec la version de la scène.'
                : 'La musique démarre toute seule quand la slide s’affiche. Elle s’arrête quand la salle commence à deviner si la case « Couper la musique » est cochée. Vous pouvez aussi la couper ou la relancer à tout moment depuis « Animer ».'),
          field('Vidéo projetée pendant le chrono (facultatif)', picker(s, 'video', { kinds: ['video', 'image'], loop: true, defaultLoop: true, noAutoplay: true }), 'Pendant le chrono, elle occupe tout l’écran, seule avec le compte à rebours ; elle démarre au clic « C’est parti » avec le chrono et s’arrête à la réponse. Début / Fin : pour ne montrer qu’un extrait.'),
          h('div', { class: 'field' }, checkIn(s, 'videoSound', 'Garder le son de la vidéo', 'Sinon, la vidéo est muette : on entend bien l’équipe qui joue sur scène.')),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : le titre de la manche, puis le tirage au sort du groupe (vous pouvez aussi le choisir), puis la salle devine pendant que le groupe joue. Dès qu’une proposition correspond, la manche s’arrête et l’écran annonce qui a trouvé. Les propositions refusées apparaissent en nuage de mots.' }));
        break;
      case 'entracte':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160, placeholder: 'Entracte' })),
          field('Texte (facultatif)', textIn(s, 'text', { max: 600, multiline: true, rows: 3, placeholder: 'ex. Le buffet est ouvert : popcorn, bulles et petits fours.' })),
          h('div', { class: 'grid2' },
            field('Durée (minutes)', numIn(s, 'minutes', { min: 0.5, max: 240, step: 0.5, def: 15 })),
            h('div', { class: 'field' }, checkIn(s, 'autostart', 'Démarrer automatiquement', 'Le compte à rebours part dès que la slide s’affiche. Sinon, lancez-le depuis « Animer ».'))),
          field('Texte quand le temps est écoulé', textIn(s, 'endText', { max: 160, placeholder: 'La cérémonie reprend !' })),
          h('div', { class: 'field' }, checkIn(s, 'chime', 'Carillon à la fin', 'Un petit carillon retentit sur l’écran de projection quand le compte à rebours arrive à zéro.')),
          field('Vidéo, son ou image (facultatif)', picker(s, 'media', { kinds: ['image', 'video', 'audio'], defaultAutoplay: true, defaultLoop: true, loop: true }), 'Par exemple une musique d’ambiance ou un montage d’extraits de films, en boucle pendant l’entracte.'),
          wallField(s),
          h('p', { class: 'f-help', text: 'Le compte à rebours s’affiche aussi sur les téléphones. Pendant la cérémonie, l’onglet « Animer » permet de le mettre en pause, d’ajouter ou de retirer une minute, ou de le recommencer.' }));
        break;
      case 'final':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160, placeholder: 'L’Oscar de la meilleure équipe' })),
          field('Podium', selectIn(s, 'by', [['equipes', 'Les équipes'], ['stars', 'Les stars (points de chacun)']]), 'Si les équipes n’ont pas été formées, le podium des stars s’affiche.'),
          field('Récompense (facultatif)', textIn(s, 'prize', { max: 200, placeholder: 'ex. Une bouteille de champagne et la gloire éternelle' }), 'Affichée quand les gagnants montent sur scène.'),
          field('Quand la chanson démarre', selectIn(s, 'songScreen', [['black', 'L’écran reste noir'], ['curtain', 'Le rideau rouge tombe avec un texte, puis l’écran repasse au noir']])),
          s.songScreen === 'curtain' ? field('Texte sur le rideau', textIn(s, 'curtainText', { max: 120, placeholder: 'Place à la danse !' }), 'Laissez vide pour un rideau sans texte.') : null,
          field('Chanson qui lance la soirée dansante', picker(s, 'media', { kinds: ['audio'], defaultAutoplay: true, noAutoplay: true }), 'Elle démarre au clic qui suit l’écran noir ; la musique de fond s’arrête dès l’écran noir. Début : pour partir d’un moment précis (ex. 0:45).'),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : le titre, la 3e place, la 2e place, le roulement de tambour, l’équipe gagnante (fanfare et confettis), puis « Montez sur scène ! » avec les noms des gagnants (leurs téléphones vibrent). Au clic suivant, l’écran passe au noir en silence. Au clic d’après, la chanson démarre' + (s.songScreen === 'curtain' ? ' : le rideau rouge tombe, le texte s’affiche, puis l’écran repasse au noir.' : ', l’écran reste noir.') + ' Le classement est figé au premier clic.' }));
        break;
      case 'nuage':
        form.append(
          field('Question', textIn(s, 'question', { max: 240, multiline: true, placeholder: 'ex. En un mot, votre film culte ?' })),
          h('div', { class: 'grid2' },
            field('Mots par personne', numIn(s, 'maxWords', { min: 1, max: 5, def: 3 })),
            field('Durée (secondes)', numIn(s, 'time', { min: 0, max: 600, def: 0 }), '0 = vous clôturez vous-même.')),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie, vous pouvez masquer un mot déplacé depuis l’onglet « Animer ».' }));
        break;
      case 'cherche':
        if (s.choices === undefined) s.choices = 4;
        form.append(
          field('Image', picker(s, 'image', { kinds: ['image'], asString: true, onChange: () => { changed(); renderEditorSoon(); } }), 'Une image fourmillant de références au cinéma (affiches, objets cultes, costumes…). Le plus grand possible : elle remplit l’écran du cinéma.'),
          huntEditor(s),
          field('Titre', textIn(s, 'title', { max: 160, placeholder: 'Chasse aux références' })),
          field('Consigne (facultatif)', textIn(s, 'text', { max: 300, multiline: true, placeholder: 'Repérez les clins d’œil au cinéma cachés dans l’image et touchez-les sur votre téléphone !' })),
          h('div', { class: 'grid2' },
            field('Durée (secondes)', numIn(s, 'time', { min: 0, max: 900, step: 10, def: 120 }), '0 = vous arrêtez vous-même.'),
            field('Points par référence', numIn(s, 'points', { min: 0, max: 5000, step: 50, def: 200 }))),
          h('div', { class: 'field' }, checkIn(s, 'askFilm', 'Demander le film', 'Après avoir touché une référence, le téléphone demande « De quel film s’agit-il ? ». Mauvais film : la référence est perdue pour cette personne. Sans cette option, toucher la bonne zone suffit.')),
          field('Films proposés', selectIn(s, 'choices', [['3', '3 films'], ['4', '4 films'], ['6', '6 films'], ['8', '8 films'], ['0', 'Tous les films de l’image (liste)']], Number),
            'Le bon film et d’autres pris dans l’image (puis des classiques si l’image en a trop peu), mélangés. « Tous les films de l’image » : la liste complète par ordre alphabétique, qui défile sur le téléphone ; le plus difficile, on ne peut pas deviner par élimination. Sert seulement si « Demander le film » est coché.'),
          h('div', { class: 'field' }, checkIn(s, 'firstBonus', 'Bonus pour le premier qui trouve', 'La première personne à trouver une référence gagne 50 % de points en plus.')),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : l’image et les règles s’affichent ; au clic suivant la chasse commence (chrono) et l’image apparaît sur les téléphones, où l’on peut zoomer. Toucher à côté de toute référence donne 2 secondes de pénalité (pas de tapotage au hasard). L’écran montre combien de références la salle a déjà repérées et les meilleurs détectives, sans dire lesquelles. À la fin, toutes les références sont entourées une par une, avec leur film et le nombre de personnes qui les ont trouvées ; les points sont ajoutés au classement.' }));
        break;
      case 'arene':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160, placeholder: 'La Ruée vers l’Oscar' })),
          field('Phrase sous le titre (facultatif)', textIn(s, 'text', { max: 400, multiline: true, placeholder: 'ex. Les studios sont en pagaille : sauvez un maximum de trésors du cinéma !' })),
          h('div', { class: 'grid2' },
            field('Durée de la partie (secondes)', numIn(s, 'time', { min: 30, max: 600, step: 10, def: 120 })),
            field('Points au classement par point rapporté', numIn(s, 'points', { min: 0, max: 1000, step: 10, def: 50 }), `Pop-corn 1 pt, ticket et bobine 2, clap 3, étoile 5, Oscar 10. Avec ${s.points || 0} : un Oscar rapporté vaut ${((s.points || 0) * 10).toLocaleString('fr-CH')} points au classement. 0 = la partie ne compte pas.`)),
          h('div', { class: 'field' }, checkIn(s, 'attacks', 'Bousculades', 'Deux adversaires qui se rentrent dedans (l’un des deux au moins chargé) lâchent tout ce qu’ils portent et sont déboussolés une seconde : les objets tombés sont à qui les ramasse. Ensuite, ils sont protégés quelques secondes. Le sprint sert à filer… ou à percuter. Sans bousculades, la partie est une simple course aux trésors.')),
          h('p', { class: 'f-help', text: 'Pendant la cérémonie : la slide affiche les règles par-dessus le plateau, et tous les téléphones deviennent des manettes ; chacun peut déjà bouger son personnage pour se repérer (bouton « Où suis-je ? »). Au clic suivant : 3, 2, 1… Action ! Les objets apparaissent, on les ramasse en passant dessus (6 au plus), puis on les rapporte à la loge de son équipe pour marquer. Attention : passer chargé dans la loge d’une autre équipe lui offre tout ce qu’on porte. À la fin du temps : « Coupez ! », puis le classement de la partie, et les points sont ajoutés au classement général. Avec les équipes formées, chaque équipe a sa loge (les points sont pondérés selon la taille des équipes) ; sans équipes, chacun joue pour soi avec quatre loges communes. Choisissez une musique entraînante dans « Musique de fond » ci-dessous.' }));
        break;
      case 'equipes':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160, placeholder: 'Formation des équipes' })),
          field('Phrase sous le titre (facultatif)', textIn(s, 'text', { max: 400, placeholder: 'ex. Retrouvez vos coéquipiers à votre table !' }), 'Affichée une fois les équipes formées.'),
          ...teamNamesEditor(s),
          field('Points d’une équipe', selectIn(s, 'scoring', [['equitable', 'Équitable : le total, pondéré selon la taille de l’équipe (conseillé)'], ['total', 'Le total des points de ses stars'], ['moyenne', 'La moyenne des points de ses stars']]),
            s.scoring === 'moyenne'
              ? 'Une équipe de 6 n’est pas avantagée sur une équipe de 5. Chaque bonne réponse fait monter la moyenne de l’équipe (les scores sont donc plus petits).'
              : s.scoring === 'total'
                ? 'La simple somme des points de ses stars. Si les équipes n’ont pas toutes la même taille, les plus nombreuses sont avantagées (plus de téléphones qui répondent) : choisissez plutôt « Équitable ».'
                : 'Chaque bonne réponse d’une star rapporte ses points à son équipe, puis le total est ramené à la taille moyenne des équipes. Exemple avec des équipes de 4 et de 3 (taille moyenne 3,5) : 4 000 pts à quatre et 3 000 pts à trois donnent 3 500 pts chacune. Les jeux d’équipe (blind test, duel) restent équitables aussi. Si toutes les équipes ont la même taille, rien ne change.'),
          h('p', { class: 'f-help', text: 'Placez cette slide après la « Connexion », quand tout le monde est inscrit. Pendant la cérémonie : « Tirer au sort les équipes » répartit toutes les stars inscrites, en équipes de même taille (à une personne près). Une star qui arrive plus tard rejoint automatiquement l’équipe la moins nombreuse. Dans l’onglet « Animer », la liste des participants permet de changer quelqu’un d’équipe.' }));
        break;
      case 'classement':
        form.append(
          field('Titre', textIn(s, 'title', { max: 160 })),
          field('Classer', selectIn(s, 'by', [['auto', 'les équipes (dès qu’elles sont formées)'], ['stars', 'les stars (classement individuel)']]), s.by === 'stars' ? 'Chaque star avec ses propres points.' : 'Les équipes, avec les points de leurs stars (réglage « Points d’une équipe » dans la slide « Formation des équipes »). Tant que les équipes ne sont pas formées, ce sont les stars qui s’affichent. Le bouton « Classement » de l’onglet « Animer » affiche lui aussi les équipes.'),
          h('div', { class: 'grid2' },
            field('Nombre de places affichées', numIn(s, 'count', { min: 3, max: 15, def: 10 })),
            h('div', { class: 'field' }, checkIn(s, 'progressive', 'Révélation place par place', 'Places 4 à 10, puis 3e, 2e et 1re, à chaque clic.'))));
        break;
    }
    form.append(decoField(s));
    form.append(musicField(s));
    form.append(field('Notes pour vous (non projetées)', textIn(s, 'notes', { max: 3000, multiline: true, rows: 3, placeholder: 'Ce que vous voulez dire au micro…' }), 'Visibles dans l’onglet « Animer ».'));
    ed.appendChild(form);
    renderPrevPhases();
    renderPresence();
  }

  // ------------------------------------------------------------ aperçu
  const prevStage = new TR.Stage($('prev-stage'), { preview: true });
  let prevTimer;
  function schedulePreview(ms = 220) { clearTimeout(prevTimer); prevTimer = setTimeout(renderPreview, ms); }
  const PHASES = { danse: [['intro', 'Titre'], ['teams', 'Équipes'], ['choose', 'Choix'], ['face', 'Danseurs'], ['video', 'Vidéo'], ['open', 'Battle'], ['reveal', 'Victoire']], cherche: [['intro', 'Avant'], ['open', 'Chasse'], ['reveal', 'Révélation']], arene: [['intro', 'Échauffement'], ['open', 'Partie'], ['reveal', 'Résultats']], final: [['intro', 'Titre'], ['p3', '3e'], ['p2', '2e'], ['drum', 'Tambour'], ['p1', 'Gagnant'], ['stage', 'Sur scène'], ['black', 'Noir'], ['curtain', 'Chanson']], duel: [['intro', 'Titre'], ['teams', 'Équipes'], ['players', 'Stars'], ['activity', 'Duel'], ['judge', 'Verdict'], ['reveal', 'Victoire']], equipes: [['intro', 'Avant le tirage'], ['draw', 'Équipes formées']], blindtest: [['intro', 'Titre'], ['draw', 'Tirage'], ['open', 'On devine'], ['found', 'Trouvé'], ['nobody', 'Temps écoulé']], scene: [['intro', 'Titre'], ['draw', 'Tirage'], ['activity', 'Activité'], ['judge', 'Duel'], ['reveal', 'Victoire']], prix: [['cat', 'Catégorie'], ['l1', 'Lauréat'], ['all', 'Tous'], ['open', 'Vote'], ['reveal', 'Coup de cœur']], qcm: [['intro', 'Question'], ['open', 'Réponses'], ['reveal', 'Résultat']], vote: [['intro', 'Nommés'], ['open', 'Vote ouvert'], ['reveal', 'Enveloppe']], nuage: [['intro', 'Question'], ['open', 'Nuage']] };
  function renderPrevPhases() {
    const box = $('prev-phases');
    box.textContent = '';
    const s = pres && pres.slides[sel];
    if (!s || !PHASES[s.type]) return;
    for (const [p, l] of (s.type === 'danse' && s.pick !== 'teams' ? PHASES.danse.filter(([x]) => x !== 'teams' && x !== 'choose') : PHASES[s.type])) {
      const b = h('button', { type: 'button', class: 'seg' + (prevPhase[s.type] === p ? ' on' : ''), text: l });
      b.addEventListener('click', () => { prevPhase[s.type] = p; renderPrevPhases(); schedulePreview(0); });
      box.appendChild(b);
    }
  }
  const SAMPLE_NAMES = [['Les Popcorns', '🍿'], ['Le Parrain', '🎩'], ['Amélie', '🌹'], ['Indiana', '🦸'], ['Mme Doubtfire', '🎭'], ['Zorro', '🕶️'], ['Rocky', '🦁'], ['E.T.', '👽'], ['Mary P.', '☂'], ['Forrest', '🏃']];
  function previewView() {
    const s = clone(pres.slides[sel]);
    let phase = PHASES[s.type] ? prevPhase[s.type] : 'show';
    const nPlayers = live ? (Array.isArray(live.players) ? live.players.length : live.players || 0) : 0;
    const v = { t: Date.now(), title: pres.title, index: sel, total: pres.slides.length, slide: s, phase, step: 99, steps: 4, endsAt: null, overlay: {},
      joinUrl: (live && live.joinUrl) || location.origin, players: nPlayers, connected: live ? live.connected : 0 };
    if (s.type === 'qcm') {
      const qcms = pres.slides.filter((x) => x.type === 'qcm');
      v.qn = { n: qcms.findIndex((x) => x.id === s.id) + 1, of: qcms.length };
      // aperçu « question ouverte » : tous les indices, tels qu'ils apparaîtront
      if (phase === 'open') { const hs = (s.hints || []).filter((x) => x && x.trim()); if (hs.length) { v.hints = hs; v.hintsTotal = hs.length; } }
      if (phase === 'reveal' && s.mode === 'text') {
        const good = s.answer || 'La bonne réponse';
        const typo = good.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        v.results = { text: true, answer: good, n: 31, nOk: 22, top: [{ w: good, n: 18, ok: true }, { w: typo === good ? good + ' !' : typo, n: 4, ok: true }, { w: 'Une autre réponse', n: 6, ok: false }, { w: 'Aucune idée', n: 3, ok: false }] };
        v.answered = 31;
      } else if (phase === 'reveal') {
        const correct = s.answers.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0);
        v.results = { counts: s.answers.map((a, i) => (a.correct ? 14 : [6, 3, 4, 2, 1, 2][i])), correct };
        v.answered = v.results.counts.reduce((a, b) => a + b, 0);
      }
    }
    if (s.type === 'vote' && phase === 'reveal') v.results = { counts: s.nominees.map((n, i) => (i === 0 ? 12 : 8 - i)), winners: [0] };
    if (s.type === 'entracte') { const total = Math.round(s.minutes * 60000); v.timer = { running: false, endsAt: null, remaining: total, total, started: true }; }
    if (s.type === 'scene') {
      const real = live && Array.isArray(live.players) ? live.players.filter((p) => p.on) : [];
      const pool = (real.length >= 2 ? real.map((p) => ({ name: p.name, avatar: p.avatar })) : SAMPLE_NAMES.map(([name, avatar]) => ({ name, avatar })));
      const k = s.perTeam > 0 ? Math.min(s.perTeam, Math.floor(pool.length / 2)) || 1 : Math.ceil(pool.length / 2);
      v.teams = [pool.filter((x, i) => i % 2 === 0).slice(0, k), pool.filter((x, i) => i % 2 === 1).slice(0, k)];
      v.drawAt = 1; v.drawMs = 0;
      if (phase === 'reveal') { v.winner = [0]; if (s.winnerMode === 'vote') v.results = { counts: [9, 5], winners: [0] }; }
    }
    if (s.type === 'prix') {
      const n = s.laureates.length;
      v.steps = n + (n > 1 ? 1 : 0);
      const map = { cat: ['intro', 0], l1: ['intro', 1], all: ['intro', v.steps], open: ['open', v.steps], reveal: ['reveal', v.steps] };
      [v.phase, v.step] = map[phase] || ['intro', 1];
      if (v.phase === 'reveal') v.results = { counts: s.laureates.map((l, i) => (i === 0 ? 12 : 8 - i)), winners: [0] };
    }
    if (s.type === 'final') {
      const stars = s.by === 'stars' || !(live && Array.isArray(live.squadsAll) && live.squadsAll.length >= 3);
      const real = live && live.final && live.final.list && live.final.list.length ? live.final.list : null;
      const sample = (real && (real.length >= 3 || !stars) ? real : (stars ? SAMPLE_NAMES.slice(0, 3).map(([name, avatar], k) => ({ name, avatar, score: [8450, 7300, 6900][k], size: 1 })) : TEAM_POOL.slice(0, 3).map((t, k) => Object.assign(TR.splitTeamName(t), { score: [7850, 7120, 6480][k], size: 5 }))));
      v.finalBy = real ? live.final.by : stars ? 'stars' : 'equipes';
      const min = { p3: 3, p2: 2, drum: 2, p1: 1, stage: 1, curtain: 1 }[phase] || 4;
      v.podiumN = sample.length;
      v.podium = sample.map((t, k) => (k + 1 >= min ? Object.assign({ i: v.finalBy === 'stars' ? null : k, members: SAMPLE_NAMES.slice(3, 8).map(([name, avatar]) => ({ name, avatar })) }, t) : null));
    }
    if (s.type === 'danse') {
      const sq = live && Array.isArray(live.squadsAll) && live.squadsAll.length >= 2 ? live.squadsAll : null;
      const names = sq ? sq.map((q, i) => ({ i, name: q.name, avatar: q.avatar })) : TEAM_POOL.slice(0, 8).map((t, i) => Object.assign({ i }, TR.splitTeamName(t)));
      const people = (k) => (sq && sq[k].members.length ? sq[k].members.map((m) => ({ name: m.name, avatar: m.avatar })) : SAMPLE_NAMES.filter((_, j) => j % 2 === k % 2).map(([name, avatar]) => ({ name, avatar })));
      v.teamsReady = true;
      const ph2 = s.pick !== 'teams' && (phase === 'teams' || phase === 'choose') ? 'face' : phase;
      if (ph2 !== phase) { phase = ph2; v.phase = ph2; }
      if (phase !== 'intro') { v.sides = [names[0], names[1]]; v.drawAt = 1; v.drawMs = 0; }
      if (phase === 'choose') v.choose = [0, 1].map((k) => ({ top: people(k).slice(0, 4).map((x, j) => Object.assign({ n: [4, 2, 1, 0][j] }, x)), voters: 7, size: 9 }));
      const nd = s.pick === 'teams' ? 2 : Math.max(2, Math.min(8, s.count || 2));
      v.danceN = nd;
      if (phase === 'intro' && s.pick !== 'teams') { v.volN = 5; v.volAv = SAMPLE_NAMES.slice(0, 5).map((x) => x[1]); }
      if (s.pick !== 'teams' && phase !== 'intro') v.sides = Array.from({ length: nd }, (_, k) => ({ i: k, name: 'Volontaire', avatar: '🙋', solo: true }));
      if (['face', 'video', 'open', 'reveal'].includes(phase)) { v.dancers = s.pick === 'teams' ? [0, 1].map((k) => people(k)[0]) : SAMPLE_NAMES.slice(0, nd).map(([name, avatar]) => ({ name, avatar })); v.picksAt = 1; v.picksMs = 0; }
      if (['video', 'open', 'reveal'].includes(phase) && s.video) v.videoAt = Date.now() - 4000;
      const sv = [14, 9, 6, 11, 4, 7, 3, 5].slice(0, nd);
      if (phase === 'open') { v.endsAt = Date.now() + Math.round(s.time * 620); v.votes = sv; v.voters = 60; v.cheers = sv.map((x) => x * 3); }
      if (phase === 'reveal') { v.votes = sv; v.result = { votes: sv, winner: [0] }; }
    }
    if (s.type === 'duel') {
      const sq = live && Array.isArray(live.squadsAll) && live.squadsAll.length >= 2 ? live.squadsAll : null;
      const names = sq ? sq.map((q, i) => ({ i, name: q.name, avatar: q.avatar })) : TEAM_POOL.slice(0, 8).map((t, i) => Object.assign({ i }, TR.splitTeamName(t)));
      const people = (k) => (sq && sq[k].members.length ? sq[k].members.map((m) => ({ name: m.name, avatar: m.avatar })) : SAMPLE_NAMES.filter((_, j) => j % 2 === k % 2).map(([name, avatar]) => ({ name, avatar })));
      v.teamsReady = true;
      if (phase !== 'intro') { v.sides = [names[0], names[1]]; v.drawAt = 1; v.drawMs = 0; }
      if (phase !== 'intro' && phase !== 'teams') { v.picks = [0, 1].map((k) => people(k).slice(0, s.perTeam)); v.picksAt = 1; v.picksMs = 0; }
      if (s.time > 0) { const total = s.time * 1000; v.timer = { running: false, endsAt: null, remaining: Math.round(total * 0.62), total, started: phase === 'activity' }; }
      if (phase === 'reveal') v.winner = [0];
    }
    if (s.type === 'blindtest') {
      const real = live && Array.isArray(live.players) ? live.players.filter((p) => p.on) : [];
      const pool = real.length >= 2 ? real : SAMPLE_NAMES.map(([name, avatar]) => ({ name, avatar }));
      v.performer = { name: pool[0].name, avatar: pool[0].avatar };
      v.drawAt = 1; v.drawMs = 0;
      if (phase === 'open') { v.words = [['Titanic', 3], ['Le Parrain', 2], ['Rocky', 2], ['Indiana Jones', 1], ['Jurassic Park', 1], ['Mission impossible', 1], ['Pirates des Caraïbes', 1]].map(([w, n]) => ({ w, n })); v.answered = 11; }
      if (phase === 'found' || phase === 'nobody') {
        v.phase = 'reveal';
        v.solution = s.answer || 'Titre du film';
        v.found = phase === 'found' ? { name: pool[1].name, avatar: pool[1].avatar, ms: 23000, performer: true } : null;
      }
    }
    if (s.type === 'equipes') {
      const real = live && Array.isArray(live.players) ? live.players : [];
      const sample = ['Sophie', 'Marc', 'Léa', 'Thomas', 'Camille', 'Nicolas', 'Julie', 'David', 'Laura', 'Pierre', 'Sarah', 'Julien', 'Claire', 'Antoine', 'Émilie', 'Vincent', 'Chloé', 'Mathieu', 'Anne', 'Olivier', 'Manon', 'Lucas', 'Nathalie', 'Hugo', 'Céline', 'Yann', 'Elodie', 'Patrick', 'Aline', 'Romain', 'Sandrine', 'Fabien', 'Mélanie', 'Cédric', 'Valérie', 'Joël', 'Isabelle', 'Raphaël', 'Noémie', 'Damien'];
      const pool = real.length >= 2 ? real.map((p) => ({ name: p.name, avatar: p.avatar })) : sample.map((name, i) => ({ name, avatar: SAMPLE_NAMES[i % SAMPLE_NAMES.length][1] }));
      const names = s.teamNames.map(TR.splitTeamName);
      v.stars = pool.length;
      v.squads = names.map((n, i) => ({ name: n.name, avatar: n.avatar, members: phase === 'draw' ? pool.filter((x, k) => k % names.length === i).map((m, k) => Object.assign({ k }, m)) : [] }));
      v.drawAt = 1; v.drawMs = 0;
    }
    if (s.type === 'classement' && s.by !== 'stars' && live && Array.isArray(live.squadsAll) && live.squadsAll.length) {
      const sq = live && Array.isArray(live.squadsAll) ? live.squadsAll : null;
      const names = sq ? sq.map((q) => ({ name: q.name, avatar: q.avatar })) : TEAM_POOL.slice(0, 8).map(TR.splitTeamName);
      v.boardTeams = true;
      v.board = names.map((n, i) => ({ name: n.name, avatar: n.avatar, score: 6400 - i * 520, rank: i + 1 })).slice(0, s.count || 10);
    }
    if (s.type === 'cherche') {
      const sp = s.spots || [];
      v.spotsN = sp.length;
      const sample = SAMPLE_NAMES.slice(0, 5).map(([name, avatar], i) => ({ name, avatar, n: Math.max(1, Math.round(sp.length * (0.7 - i * 0.12))) }));
      if (phase !== 'intro') { v.hunters = sample; v.foundAny = Math.round(sp.length * 0.75); v.feed = sample.slice(0, 3).map((x, i) => ({ k: i + 1, name: x.name, avatar: x.avatar, n: x.n })); }
      if (phase === 'reveal') v.spots = sp.map((p, i) => Object.assign({}, p, { n: (i * 5 + 3) % 11 }));
    }
    if (s.type === 'arene') {
      const sq = live && Array.isArray(live.squadsAll) && live.squadsAll.length >= 2 ? live.squadsAll : null;
      v.arenaMode = 'teams';
      v.arenaTeams = sq ? sq.map((q) => ({ name: q.name, avatar: q.avatar })) : TEAM_POOL.slice(0, 8).map(TR.splitTeamName);
    }
    if (s.type === 'nuage' && phase === 'open') v.words = [['Titanic', 6], ['Amélie', 4], ['Le Parrain', 3], ['Intouchables', 3], ['Star Wars', 2], ['Grease', 2], ['Matrix', 1], ['Jaws', 1], ['Shrek', 1], ['Casablanca', 1], ['Retour vers le futur', 2]].map(([w, n]) => ({ w, n }));
    if (s.type === 'classement' && !v.boardTeams) {
      const real = live && live.players && Array.isArray(live.players) ? live.players : [];
      v.board = (real.length ? real.map((p) => ({ name: p.name, avatar: p.avatar, score: p.score, rank: p.rank })) : SAMPLE_NAMES.map(([name, avatar], i) => ({ name, avatar, score: 9800 - i * 870, rank: i + 1 }))).slice(0, s.count || 10);
    }
    if ((s.type === 'entracte' || s.type === 'titre') && s.photowall) {
      const p = wallPeek();
      v.wall = { status: 'ok', photos: p.photos || [] };
    }
    if (s.type === 'rejoindre') {
      const real = live && Array.isArray(live.players) ? live.players : [];
      v.roster = real.length ? real.map((p) => ({ name: p.name, avatar: p.avatar, on: p.on })) : SAMPLE_NAMES.slice(0, 7).map(([name, avatar]) => ({ name, avatar, on: true }));
      v.players = real.length || 7;
    }
    return v;
  }
  function renderPreview() {
    if (!pres || tab !== 'prep' || !pres.slides[sel]) return;
    prevStage.set(previewView());
  }

  // ============================================================ ANIMER
  const liveStage = new TR.Stage($('live-stage'), { preview: true, live: true });
  let extraSig = null, statsSig = null, planSig = null, playersSig = null, joinSig = null;

  function stageView(v) {
    const o = Object.assign({}, v);
    o.players = typeof v.players === 'number' ? v.players : (v.players || []).length;
    return o;
  }

  function primary(v) {
    const s = v.slide;
    const last = v.index >= v.total - 1;
    const nextLbl = last ? 'Fin du déroulé' : 'Slide suivante';
    if (v.overlay && v.overlay.board) return ['Masquer le classement', false];
    switch (s.type) {
      case 'qcm':
        if (v.phase === 'intro') return ['Afficher les réponses', false];
        if (v.phase === 'open') return ['Révéler la bonne réponse', false];
        break;
      case 'vote':
        if (v.phase === 'intro') {
          const n = s.nominees.length, k = v.step || 0;
          if (s.oneByOne !== false && k === 0) return ['Faire entrer le 1er nommé', false];
          if (s.oneByOne !== false && k < n) return [`Faire entrer le nommé suivant (${k + 1} sur ${n})`, false];
          return ['Ouvrir le vote', false];
        }
        if (v.phase === 'open') return ['Clore le vote', false];
        if (v.phase === 'closed') return ['Ouvrir l’enveloppe', false];
        break;
      case 'prix': {
        const n = s.laureates.length;
        const voting = s.vote && n >= 2;
        if (v.phase === 'intro') {
          const k = v.step || 0;
          if (k === 0) return [n > 1 ? 'Présenter le 1er lauréat' : 'Présenter le lauréat', false];
          if (k < n) return [`Présenter le lauréat suivant (${k + 1} sur ${n})`, false];
          if (k === n && n > 1) return ['Afficher tous les lauréats', false];
          if (voting) return ['Ouvrir le vote du public', false];
          break;
        }
        if (v.phase === 'open') return ['Clore le vote', false];
        if (v.phase === 'closed') return ['Ouvrir l’enveloppe', false];
        break;
      }
      case 'scene':
        if (v.phase === 'intro') return [s.draw ? 'Tirer au sort les équipes' : 'Présenter l’activité', false];
        if (v.phase === 'draw') return ['Présenter l’activité', false];
        if (v.phase === 'activity') return [s.winnerMode === 'vote' ? 'Ouvrir le vote du public' : 'Désigner le vainqueur', false];
        if (v.phase === 'judge') return ['Choisissez l’équipe gagnante ci-dessous', true];
        if (v.phase === 'open') return ['Clore le vote', false];
        if (v.phase === 'closed') return ['Révéler l’équipe gagnante', false];
        break;
      case 'final': {
        const n = v.podiumN != null ? v.podiumN : (v.final && v.final.list ? v.final.list.length : 3);
        const by = v.finalBy === 'stars' ? 'la star' : 'l’équipe';
        if (v.phase === 'intro') return [n >= 3 ? 'Révéler la 3e place' : n === 2 ? 'Révéler la 2e place' : n === 1 ? 'Roulement de tambour…' : 'Passer l’écran au noir', false];
        if (v.phase === 'p3') return ['Révéler la 2e place', false];
        if (v.phase === 'p2') return ['Roulement de tambour…', false];
        if (v.phase === 'drum') return ['Révéler ' + by + ' gagnante', false];
        if (v.phase === 'p1') return ['Appeler les gagnants sur scène', false];
        if (v.phase === 'stage') return ['Passer l’écran au noir', false];
        if (v.phase === 'black') return ['▶ Lancer la chanson', false];
        if (v.phase === 'curtain') return [live.index >= pres.slides.length - 1 ? 'Fin de la cérémonie' : 'Slide suivante', live.index >= pres.slides.length - 1];
        break;
      }
      case 'duel':
        if (v.phase === 'intro') return !v.teamsReady ? ['Il faut au moins deux équipes', true] : v.teamsFormed === false ? ['Former les équipes, puis tirer au sort les deux équipes', false] : ['Tirer au sort les deux équipes', false];
        if (v.phase === 'teams') return [`Tirer au sort ${s.perTeam > 1 ? s.perTeam + ' stars' : 'une star'} par équipe`, false];
        if (v.phase === 'players') return [s.time > 0 ? 'Afficher le duel et le chrono' : 'Afficher le duel', false];
        if (v.phase === 'activity') return v.timer && !v.timer.started ? ['▶ Lancer le chrono', false] : ['Désigner le vainqueur', false];
        if (v.phase === 'judge') return ['Choisissez l’équipe gagnante ci-dessous', true];
        break;
      case 'danse':
        if (v.phase === 'intro' && s.pick !== 'teams') return v.castReady ? ['Présenter les danseurs', false] : ['Choisissez les danseurs ci-dessous', true];
        if (v.phase === 'intro') return !v.teamsReady ? ['Il faut au moins deux équipes', true] : v.teamsFormed === false ? ['Former les équipes, puis tirer au sort les deux équipes', false] : ['Tirer au sort les deux équipes', false];
        if (v.phase === 'teams') return ['Les équipes choisissent leur danseur', false];
        if (v.phase === 'choose') return ['Valider les danseurs', false];
        if (v.phase === 'face') return [s.video ? '▶ Lancer la vidéo de la chorégraphie' : '▶ Lancer la battle (chrono et votes)', false];
        if (v.phase === 'video') return ['▶ Lancer la battle (chrono et votes)', false];
        if (v.phase === 'open') return ['Arrêter et afficher le vainqueur', false];
        break;
      case 'equipes':
        if (v.phase === 'intro') return [v.stars ? `Tirer au sort les équipes (${v.stars} stars)` : 'Personne n’est inscrit pour l’instant', !v.stars];
        break;
      case 'blindtest':
        if (v.phase === 'intro') return [v.squadsAll ? 'Tirer au sort l’équipe qui joue' : 'Tirer au sort le groupe qui joue', false];
        if (v.phase === 'draw') return [v.performer ? 'C’est parti : la salle devine' : 'Ouvrir les propositions', false];
        if (v.phase === 'open') return ['Arrêter et révéler la réponse', false];
        break;
      case 'nuage':
        if (v.phase === 'intro') return ['Ouvrir les envois', false];
        if (v.phase === 'open') return ['Clore les envois', false];
        break;
      case 'cherche':
        if (v.phase === 'intro') return ['Lancer la chasse', false];
        if (v.phase === 'open') return ['Arrêter et révéler les références', false];
        break;
      case 'arene':
        if (v.phase === 'intro') return ['Lancer la partie (3, 2, 1… Action !)', false];
        if (v.phase === 'open') return ['Arrêter la partie', false];
        break;
      case 'classement': {
        const n = (v.board || []).length;
        if (v.steps && v.step < v.steps) {
          if (n > 3) return [[`Afficher les places 4 à ${n}`, 'Révéler la 3e place', 'Révéler la 2e place', 'Révéler la 1re place'][v.step], false];
          const place = n - v.step;
          return [place === 1 ? 'Révéler la 1re place' : `Révéler la ${place}e place`, false];
        }
      }
    }
    return [nextLbl, last];
  }

  const PHASE_TXT = { intro: 'Question affichée', open: 'Réponses ouvertes', closed: 'Clos', reveal: 'Résultat révélé', show: '' };
  const PHASE_BY_TYPE = { danse: { intro: 'Titre', teams: 'Équipes tirées', choose: 'Choix des danseurs', face: 'Danseurs sur scène', video: 'Vidéo de la chorégraphie', open: 'Battle et votes en cours', reveal: 'Victoire affichée' }, final: { intro: 'Titre', p3: '3e place', p2: '2e place', drum: 'Roulement de tambour', p1: 'Gagnants révélés', stage: 'Gagnants sur scène', black: 'Écran noir', curtain: 'Chanson lancée' }, duel: { intro: 'Titre', teams: 'Équipes tirées', players: 'Stars tirées', activity: 'Duel en cours', judge: 'Choix du vainqueur', reveal: 'Victoire affichée' }, equipes: { intro: 'Avant le tirage', draw: 'Équipes formées' }, blindtest: { intro: 'Titre', draw: 'Tiré au sort', open: 'La salle devine', reveal: 'Réponse révélée' }, scene: { intro: 'Titre', draw: 'Tirage au sort', activity: 'Activité en cours', judge: 'Choix du vainqueur', open: 'Vote ouvert', closed: 'Vote clos', reveal: 'Victoire affichée' }, prix: { intro: 'Présentation des lauréats', open: 'Vote ouvert', closed: 'Vote clos', reveal: 'Coup de cœur révélé' }, vote: { intro: 'Nommés affichés', open: 'Vote ouvert', closed: 'Vote clos', reveal: 'Enveloppe ouverte' }, nuage: { open: 'Envois ouverts', closed: 'Envois clos' }, cherche: { intro: 'Avant la chasse', open: 'Chasse en cours', reveal: 'Références révélées' }, arene: { intro: 'Échauffement', open: 'Partie en cours', reveal: 'Résultats' } };
  const phaseText = (s, p) => (PHASE_BY_TYPE[s.type] && PHASE_BY_TYPE[s.type][p]) || PHASE_TXT[p] || '';
  function renderLive(force) {
    if (!live || !live.slide) return;
    const v = live;
    const s = v.slide;
    if (tab === 'live' || force) liveStage.set(stageView(v));
    const full = pres && pres.slides[v.index];
    $('lv-now').textContent = '';
    const ph = s.type === 'vote' && v.phase === 'intro' && s.oneByOne !== false && (v.step || 0) < s.nominees.length
      ? ((v.step || 0) ? `${v.step} nommé${v.step > 1 ? 's' : ''} sur ${s.nominees.length}` : 'Catégorie annoncée') : phaseText(s, v.phase);
    $('lv-now').append(h('b', { text: `${v.index + 1} / ${v.total}` }), h('span', { class: 'ico ico-' + s.type, text: TYPES[s.type].icon }), h('span', { text: TYPES[s.type].label + (ph ? ' · ' + ph : '') }));
    const [lbl, dis] = primary(v);
    $('lv-next').textContent = lbl;
    $('lv-next').disabled = dis;
    $('lv-prev').disabled = v.index === 0 && !((s.type === 'classement' || s.type === 'prix' || s.type === 'vote') && v.step > 0) && !(v.overlay && v.overlay.board);
    for (const b of document.querySelectorAll('[data-ov]')) b.classList.toggle('on', !!(v.overlay && v.overlay[b.dataset.ov]));
    if (v.music) {
      $('lv-music').classList.toggle('on', !!v.music.playing);
      $('lv-music').textContent = v.music.playing ? '♫ Musique de fond : en cours' : '♫ Musique de fond';
      if (document.activeElement !== $('lv-music-vol')) $('lv-music-vol').value = Math.round(v.music.volume * 100);
    }

    // boutons contextuels
    const hasMedia = (s.type === 'video' || s.type === 'audio' || ((s.type === 'qcm' || s.type === 'entracte' || (s.type === 'scene' && v.phase === 'activity') || (s.type === 'duel' && v.phase === 'activity') || (s.type === 'final' && v.phase === 'curtain') || s.type === 'blindtest') && s.media && s.media.kind !== 'image')) && s.media;
    const isDuel = s.type === 'duel';
    const tm = (s.type === 'entracte' || (isDuel && v.phase === 'activity')) && v.timer;
    const tmLeft = tm ? TR.timerLeft(tm, liveOffset) : 0;
    const timerState = tm ? (tm.running ? (tmLeft > 0 ? 'run' : 'end') : tm.started ? (tm.remaining > 0 ? 'pause' : 'end') : 'idle') : null;
    // à la fin du compte à rebours, les boutons changent (« Relancer ») sans attendre de nouvelles du serveur
    clearTimeout(renderLive._end);
    if (tm && tm.running && tmLeft > 0) renderLive._end = setTimeout(() => renderLive(), tmLeft + 150);
    const timed = v.phase === 'open' && !!v.endsAt;
    const resettable = (['qcm', 'vote', 'nuage', 'scene', 'duel', 'danse', 'blindtest', 'final', 'cherche', 'arene'].includes(s.type) && v.phase !== 'intro') || (s.type === 'prix' && (v.phase !== 'intro' || v.step > 0));
    const sceneDraw = s.type === 'scene' && s.draw && ['draw', 'activity'].includes(v.phase);
    const sceneJudge = s.type === 'scene' && ['judge', 'closed', 'reveal'].includes(v.phase);
    const btFound = s.type === 'blindtest' && v.phase === 'reveal' && v.bt && v.bt.found ? v.bt.found.name : null;
    const duelSides = isDuel && v.sides ? v.sides.map((x) => (x.avatar ? x.avatar + ' ' : '') + x.name) : null;
    const hintInfo = s.type === 'qcm' && v.phase === 'open' && v.hintsTotal ? [(v.hints || []).length, v.hintsTotal] : null;
    const sig = JSON.stringify([s.id, v.phase, !!hasMedia, timed, resettable, sceneDraw, sceneJudge, s.teams, timerState, s.intro || '', btFound, duelSides, hintInfo]);
    if (sig !== extraSig) {
      extraSig = sig;
      const row = $('lv-extra');
      row.textContent = '';
      const add = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn ' + (cls || ''), text: label }); b.addEventListener('click', fn); row.appendChild(b); };
      if (hasMedia) {
        add('▶ Lecture', () => admin('media', { action: 'play' }));
        add('❚❚ Pause', () => admin('media', { action: 'pause' }));
        add('⟲ Rejouer', () => admin('media', { action: 'restart' }));
      }
      if (s.intro) add('⟲ Rejouer l’ouverture', () => admin('replayIntro'));
      if (timed) add('+10 s au chrono', () => admin('addTime', { seconds: 10 }));
      if (hintInfo) {
        const [k, n] = hintInfo;
        if (k < n) add(n > 1 ? `💡 Donner l’indice ${k + 1} maintenant` : '💡 Donner l’indice maintenant', () => admin('hint'), 'gold');
        row.appendChild(h('span', { class: 'lv-hint-next small muted' }));
        tickHint();
      }
      if (timerState && isDuel) {
        add(timerState === 'run' ? '❚❚ Pause du chrono' : timerState === 'pause' ? '▶ Reprendre le chrono' : timerState === 'end' ? '▶ Relancer le chrono' : '▶ Lancer le chrono', () => admin('timer', { action: 'toggle' }), timerState === 'run' ? '' : 'gold');
        add('+10 s', () => admin('timer', { action: 'shift', seconds: 10 }));
        add('−10 s', () => admin('timer', { action: 'shift', seconds: -10 }));
        if (timerState !== 'idle') add('Remettre le chrono au départ', () => admin('timer', { action: 'reset' }), 'ghost');
      } else if (timerState) {
        add(timerState === 'run' ? '❚❚ Pause du compte à rebours' : timerState === 'pause' ? '▶ Reprendre le compte à rebours' : '▶ Démarrer le compte à rebours', () => admin('timer', { action: 'toggle' }), timerState === 'run' ? '' : 'gold');
        add('+1 min', () => admin('timer', { action: 'shift', seconds: 60 }));
        add('−1 min', () => admin('timer', { action: 'shift', seconds: -60 }));
        if (timerState !== 'idle') add('Recommencer le compte à rebours', () => admin('timer', { action: 'reset' }), 'ghost');
      }
      if (duelSides && (v.phase === 'activity' || v.phase === 'judge')) {
        add('Victoire : ' + duelSides[0], () => admin('duelWinner', { side: 0 }), 'gold');
        add('Victoire : ' + duelSides[1], () => admin('duelWinner', { side: 1 }), 'gold');
        add('Égalité', () => admin('duelWinner', { side: 'tie' }));
      }
      if (duelSides && v.phase === 'reveal') add('Changer le vainqueur', async () => {
        if (await confirmBox('Changer le vainqueur ?', 'Les points de ce duel sont retirés, puis vous désignez de nouveau l’équipe gagnante.', 'Changer le vainqueur')) admin('duelUndo');
      }, 'ghost');
      if (duelSides && ['players', 'activity'].includes(v.phase)) add('Refaire le tirage des stars', async () => {
        if (await confirmBox('Refaire le tirage des stars ?', 'D’autres stars de ces deux équipes seront tirées au sort pour monter sur scène.', 'Refaire le tirage')) admin('duelRedraw', { what: 'players' });
      }, 'ghost');
      if (duelSides && ['teams', 'players', 'activity'].includes(v.phase)) add('Refaire le tirage des équipes', async () => {
        if (await confirmBox('Refaire le tirage des équipes ?', 'Deux autres équipes seront tirées au sort (de préférence parmi celles qui n’ont pas encore joué de duel).', 'Refaire le tirage')) admin('duelRedraw', { what: 'teams' });
      }, 'ghost');
      if (s.type === 'danse' && ['video', 'open', 'reveal'].includes(v.phase) && s.video) add('⟲ Relancer la vidéo', () => admin('danceVideo'));
      if (s.type === 'danse' && s.pick === 'teams' && v.phase === 'face') add('Changer les danseurs', () => admin('danceBack'), 'ghost');
      if (s.type === 'danse' && s.pick === 'teams' && ['teams', 'choose', 'face'].includes(v.phase)) add('Refaire le tirage des équipes', async () => {
        if (await confirmBox('Refaire le tirage des équipes ?', 'Deux autres équipes seront tirées au sort (de préférence parmi celles qui n’ont pas encore dansé).', 'Refaire le tirage')) admin('danceRedraw');
      }, 'ghost');
      if (sceneJudge) {
        add('Victoire : ' + s.teams[0], () => admin('sceneWinner', { team: 0 }), 'gold');
        add('Victoire : ' + s.teams[1], () => admin('sceneWinner', { team: 1 }), 'gold');
        add('Égalité', () => admin('sceneWinner', { team: 'tie' }));
      }
      if (s.type === 'blindtest' && v.phase === 'draw') add('Refaire le tirage au sort', async () => {
        if (await confirmBox('Refaire le tirage ?', v.squadsAll ? 'Une autre équipe sera tirée au sort.' : 'Un autre groupe sera tiré au sort parmi les téléphones connectés.', 'Refaire le tirage')) admin('btDraw');
      }, 'ghost');
      if (s.type === 'equipes' && v.phase === 'draw') add('Refaire le tirage des équipes', async () => {
        if (await confirmBox('Refaire le tirage des équipes ?', 'Toutes les stars inscrites seront de nouveau réparties au hasard. Les points déjà gagnés restent à chacun.', 'Refaire le tirage')) admin('teamsDraw');
      }, 'ghost');
      if (btFound) add('Annuler : ce n’était pas la bonne réponse', async () => {
        if (await confirmBox('Annuler cette réponse ?', `La proposition de « ${btFound} » est refusée, ses points sont retirés et la salle peut de nouveau proposer des titres.`, 'Annuler et rouvrir', true)) admin('btUndo');
      }, 'ghost');
      if (sceneDraw) add('Refaire le tirage au sort', async () => {
        if (await confirmBox('Refaire le tirage ?', 'De nouvelles équipes seront tirées au sort parmi les téléphones connectés.', 'Refaire le tirage')) admin('sceneDraw');
      }, 'ghost');
      if (resettable) add(s.type === 'scene' ? 'Recommencer cette activité' : s.type === 'duel' ? 'Recommencer ce duel' : s.type === 'danse' ? 'Recommencer cette battle' : s.type === 'final' ? 'Recommencer le grand final' : s.type === 'blindtest' ? 'Recommencer cette manche' : s.type === 'prix' ? 'Recommencer cette remise de prix' : s.type === 'cherche' ? 'Recommencer cette chasse' : s.type === 'arene' ? 'Recommencer cette partie' : 'Recommencer cette ' + (s.type === 'vote' ? 'élection' : s.type === 'nuage' ? 'collecte' : 'question'), async () => {
        if (await confirmBox('Recommencer ?', 'Les réponses déjà données sur cette slide seront effacées (et les points retirés).', 'Recommencer', true)) admin('resetSlide');
      }, 'ghost');
      row.hidden = !row.childElementCount;
    }
    renderMediaState();
    renderStats(v);
    $('lv-notes').textContent = v.notes || (full && full.notes) || 'Aucune note pour cette slide.';
    $('lv-notes').classList.toggle('empty', !(v.notes || (full && full.notes)));
    renderPlan(v);
    renderPlayers(v);
    renderJoin(v);
  }

  function renderMediaState() {
    const el = $('lv-media');
    const s = live && live.slide;
    if (!s || !mediaState || mediaState.slideId !== s.id) { el.textContent = ''; return; }
    el.textContent = (mediaState.playing ? '▶ Lecture ' : '❚❚ En pause ') + TR.fmtTime(mediaState.time) + (mediaState.duration ? ' / ' + TR.fmtTime(mediaState.duration) : '');
  }

  function bars(rows, total) {
    return h('div', { class: 'bars' }, rows.map((r) => h('div', { class: 'bar-row' + (r.ok ? ' ok' : '') + (r.cls ? ' ' + r.cls : '') },
      h('span', { class: 'bl', text: r.label }), h('span', { class: 'bt' }, h('i', { style: `transform:scaleX(${total ? r.n / total : 0})` })), h('b', { text: r.n }))));
  }
  function renderStats(v) {
    const s = v.slide;
    const card = $('lv-stats-card');
    const box = $('lv-stats');
    let sig = JSON.stringify([s.id, v.phase, v.hunt, s.type === 'arene' && arenaSig, v.live, v.allWords, v.hidden, v.answered, v.connected, v.teams, v.drawReused, v.bt, s.type === 'blindtest' && pres && pres.slides.find((x) => x.id === s.id), s.type === 'blindtest' && Array.isArray(v.players) ? v.players.map((p) => [p.id, p.name, p.on]) : 0, (s.type === 'equipes' || s.type === 'blindtest') && v.squadsAll, v.duel, v.danse, s.type === 'danse' && Array.isArray(v.players) ? v.players.map((p) => [p.id, p.on]) : 0, v.sides, v.final, v.wall && [v.wall.status, v.wall.error, v.wall.photos.length], v.phase]);
    if (sig === statsSig) return;
    statsSig = sig;
    box.textContent = '';
    card.hidden = !['qcm', 'vote', 'nuage', 'scene', 'duel', 'danse', 'blindtest', 'equipes', 'final', 'cherche', 'arene'].includes(s.type) && !(s.type === 'prix' && s.vote && s.laureates.length >= 2) && !v.wall;
    if (v.wall) {
      $('lv-stats-title').textContent = 'Mur de photos';
      const w = v.wall, n = w.photos.length;
      const txt = w.status === 'wait' ? 'Connexion au photobooth…'
        : w.status === 'ok' ? (n ? `${n} photo${n > 1 ? 's' : ''} du photobooth défilent à l’écran ; chaque nouvelle photo passe devant.` : 'Aucune photo pour l’instant : l’écran affiche « Silence, on tourne… ».')
        : (w.error === 'code' ? 'Le photobooth refuse le code : recollez la ligne de sa page /admin dans la slide.' : 'Le photobooth ne répond pas') + (n ? ` ; les ${n} photos déjà reçues continuent de défiler.` : '.');
      box.append(h('p', { class: 'small' + (w.status === 'err' ? ' warn-txt' : ''), text: txt }));
      return;
    }
    if (s.type === 'cherche') {
      $('lv-stats-title').textContent = 'Chasse aux références';
      const hu = v.hunt || { spots: [], board: [], misses: 0 };
      const found = hu.spots.filter((x) => x.n).length;
      box.append(h('p', { class: 'small', text: v.phase === 'intro' ? `${hu.spots.length} références cachées. La chasse commence au clic « Lancer la chasse ».` : `${found} référence${found > 1 ? 's' : ''} sur ${hu.spots.length} déjà trouvée${found > 1 ? 's' : ''} · ${hu.board.length} détective${hu.board.length > 1 ? 's' : ''} · ${hu.misses} toucher${hu.misses > 1 ? 's' : ''} à côté` }));
      if (hu.board.length) box.append(bars(hu.board.slice(0, 8).map((p) => ({ label: p.avatar + ' ' + p.name, n: p.n })), Math.max(...hu.board.map((p) => p.n))));
      if (v.phase !== 'intro' && hu.spots.length) box.append(h('p', { class: 'small', text: 'Par référence (combien l’ont trouvée) :' }), bars(hu.spots.map((p) => ({ label: (p.film || '?') + (p.what ? ' · ' + p.what : ''), n: p.n, ok: p.n > 0 })), Math.max(1, ...hu.spots.map((p) => p.n))));
      return;
    }
    if (s.type === 'arene') {
      $('lv-stats-title').textContent = 'Jeu d’arène';
      const f = lastArena && lastArena.s === s.id ? lastArena : null;
      if (v.phase === 'reveal' && v.arenaResults) {
        const r = v.arenaResults;
        if (r.teams && r.teams.length) box.append(bars(r.teams.map((t) => ({ label: (t.avatar ? t.avatar + ' ' : '') + t.name, n: t.pts })), Math.max(1, ...r.teams.map((t) => t.pts))));
        if (r.top && r.top.length) box.append(h('p', { class: 'small', text: 'Meilleurs ramasseurs : ' + r.top.map((p) => `${p.avatar} ${p.name} (${p.pts})`).join(', ') }));
        box.append(h('p', { class: 'small', text: `Les points de la partie sont ajoutés au classement (${s.points} par point rapporté).` }));
        return;
      }
      if (!f) { box.append(h('p', { class: 'small', text: 'Le jeu démarre dès que la slide est à l’écran : les téléphones deviennent des manettes.' })); return; }
      const n = f.M ? f.M.p.length : 0;
      box.append(h('p', { class: 'small', text: (f.ph === 'warm' ? 'Échauffement' : f.ph === 'count' ? 'Départ imminent' : f.ph === 'play' ? 'Partie en cours' : 'Partie terminée') + ` · ${n} personnage${n > 1 ? 's' : ''} sur le plateau · ${f.I.length} objet${f.I.length > 1 ? 's' : ''} à ramasser` }));
      if (f.M && f.M.teams) box.append(bars(f.S.map(([i, pts]) => ({ label: (f.M.b[i] ? f.M.b[i][4] + ' ' + f.M.b[i][3] : 'Équipe ' + (i + 1)), n: pts })).sort((a, b) => b.n - a.n), Math.max(1, ...f.S.map((x) => x[1]))));
      else if (f.S.length) { const names = new Map((f.M ? f.M.p : []).map((p) => [p[0], p[2] + ' ' + p[1]])); box.append(bars(f.S.map(([k, pts]) => ({ label: names.get(k) || '?', n: pts })), Math.max(1, ...f.S.map((x) => x[1])))); }
      return;
    }
    if (s.type === 'equipes') {
      $('lv-stats-title').textContent = 'Équipes';
      const sq = v.squadsAll;
      if (!sq || v.phase === 'intro') {
        const n = Array.isArray(v.players) ? v.players.length : 0;
        box.append(h('p', { class: 'small', text: `${n} star${n > 1 ? 's' : ''} inscrite${n > 1 ? 's' : ''}. Le tirage répartit tout le monde, même les téléphones en veille.` + (n ? ` Environ ${Math.floor(n / s.teamNames.length)} à ${Math.ceil(n / s.teamNames.length)} par équipe.` : '') }));
        if (sq) box.append(h('p', { class: 'small warn-txt', text: 'Des équipes existent déjà : un nouveau tirage les remplacera.' }));
        return;
      }
      box.append(h('p', { class: 'small', text: 'Pour changer quelqu’un d’équipe, utilisez le menu à côté de son nom dans la liste des participants.' }));
      const sizes = sq.map((q) => q.members.length).filter((n) => n > 0);
      if (sizes.length && Math.max(...sizes) !== Math.min(...sizes)) {
        if (s.scoring === 'total') box.append(h('p', { class: 'small warn-txt', text: `Les équipes ont de ${Math.min(...sizes)} à ${Math.max(...sizes)} stars : avec le simple total, les plus nombreuses sont avantagées. Pour l’éviter, choisissez « Équitable » dans « Points d’une équipe » (onglet Préparer).` }));
        else box.append(h('p', { class: 'small', text: `Les équipes ont de ${Math.min(...sizes)} à ${Math.max(...sizes)} stars : leurs points sont ${s.scoring === 'moyenne' ? 'des moyennes' : 'pondérés selon leur taille'}, aucune n’est avantagée.` }));
      }
      const ul = h('ul', { class: 'sq-list' });
      sq.forEach((q, i) => ul.appendChild(h('li', { class: 'sq-' + (i % 12) },
        h('b', { text: (q.avatar ? q.avatar + ' ' : '') + q.name + ` (${q.members.length})` }),
        h('span', { text: q.members.map((m) => m.name).join(', ') || '—' }))));
      box.append(ul);
      return;
    }
    if (s.type === 'final') {
      $('lv-stats-title').textContent = 'Podium';
      const f = v.final || { list: [] };
      if (!f.list.length) { box.append(h('p', { class: 'small warn-txt', text: 'Personne n’a encore marqué de points : le podium sera vide.' })); return; }
      box.append(h('p', { class: 'small', text: (f.frozen ? 'Classement figé au premier clic' : 'Classement actuel (il sera figé au premier clic)') + (f.by === 'stars' ? ', par stars.' : ', par équipes.') + ' Visible ici seulement.' }));
      f.list.forEach((t, k) => box.append(h('p', { class: 'team-line' }, h('b', { text: `${k + 1}. ${(t.avatar ? t.avatar + ' ' : '') + t.name}` }), ` — ${t.score.toLocaleString('fr-CH')} pts` + (f.by === 'stars' ? '' : ` (${t.size} star${t.size > 1 ? 's' : ''})`))));
      return;
    }
    if (s.type === 'danse' && s.pick !== 'teams') {
      $('lv-stats-title').textContent = 'Battle de danse';
      const d = v.danse || {};
      const full = pres && pres.slides.find((x) => x.id === s.id);
      if (full && !full.video) box.append(h('p', { class: 'small warn-txt', text: 'Pas de vidéo dans cette slide : la battle commencera sans chorégraphie à l’écran.' }));
      const cast = d.cast || [null, null];
      if (['intro', 'face'].includes(v.phase)) {
        const list = (Array.isArray(v.players) ? v.players : []).slice().sort((a, b) => (b.on - a.on) || a.name.localeCompare(b.name, 'fr'));
        // les volontaires (« oui » sur leur téléphone)
        const vols = d.volunteers || [];
        const inCast = new Set(cast.filter(Boolean).map((c) => c.id));
        const free = cast.findIndex((c) => !c);
        const nAll = Array.isArray(v.players) ? v.players.length : 0;
        box.append(h('p', { class: 'team-line' }, h('b', { text: `🙋 ${vols.length} volontaire${vols.length > 1 ? 's' : ''}` }),
          ` · ${d.volNo || 0} non merci · ${Math.max(0, nAll - vols.length - (d.volNo || 0))} sans réponse`));
        if (vols.length) {
          const vl = h('div', { class: 'da-rg-list' });
          vols.forEach((p) => {
            const chosen = inCast.has(p.id);
            const b = h('button', { type: 'button', class: 'btn small' + (chosen ? ' gold' : ''), text: chosen ? '✓ Danse' : 'Choisir' });
            b.disabled = chosen || (free < 0);
            b.addEventListener('click', () => admin('danceCast', { k: free, pid: p.id }));
            vl.append(h('div', { class: 'da-rg-row' + (p.on ? '' : ' off') }, h('span', { text: (p.avatar ? p.avatar + ' ' : '') + p.name + (p.on ? '' : ' (hors ligne)') }), h('b', { text: p.team || '' }), b));
          });
          box.append(vl);
          if (free >= 0) { const dr = h('button', { type: 'button', class: 'btn small', text: '🎲 Tirer au sort parmi les volontaires' }); dr.addEventListener('click', () => admin('danceDrawVol')); box.append(h('div', { class: 'da-rg-more' }, dr)); }
        } else box.append(h('p', { class: 'small muted', text: 'Les téléphones demandent « Voulez-vous danser ? ». Les volontaires apparaîtront ici.' }));
        box.append(h('p', { class: 'small', text: v.phase === 'intro' ? `Les ${cast.length} danseurs (des volontaires ou n’importe quelle star), puis « Présenter les danseurs » :` : 'Les danseurs sont à l’écran. Vous pouvez encore en changer.' }));
        const volIds = new Set(vols.map((p) => p.id));
        cast.forEach((_, k) => {
          const c = cast[k];
          const opt = (p) => h('option', { value: p.id, text: (p.avatar ? p.avatar + ' ' : '') + p.name + (p.on ? '' : ' (hors ligne)') });
          const sel = h('select', { 'aria-label': `Danseur ${k + 1}` }, h('option', { value: '', text: '— choisir une star —' }),
            vols.length ? h('optgroup', { label: '🙋 Volontaires' }, list.filter((p) => volIds.has(p.id)).map(opt)) : null,
            h('optgroup', { label: vols.length ? 'Les autres stars' : 'Les stars' }, list.filter((p) => !volIds.has(p.id)).map(opt)));
          if (c && c.id) sel.value = c.id;
          sel.addEventListener('change', () => admin('danceCast', { k, pid: sel.value || null }));
          const nm = h('input', { type: 'text', maxlength: '40', placeholder: 'ou taper un nom', value: c && !c.id ? c.name : '' });
          nm.addEventListener('change', () => admin('danceCast', { k, name: nm.value.trim() }));
          box.append(h('div', { class: 'da-rg-cast' }, h('b', { text: `Danseur ${k + 1}` }), sel, nm,
            h('span', { class: 'small' + (c ? '' : ' muted'), text: c ? (c.avatar ? c.avatar + ' ' : '') + c.name + (c.id ? (c.on ? '' : ' · hors ligne') : ' · sans téléphone, pas de points') : 'pas encore choisi' })));
        });
        const more = h('div', { class: 'da-rg-more' });
        if (cast.length < 8) { const b = h('button', { type: 'button', class: 'btn small', text: '+ Un danseur de plus' }); b.addEventListener('click', () => admin('danceCount', { n: cast.length + 1 })); more.append(b); }
        if (cast.length > 2) { const b = h('button', { type: 'button', class: 'btn small ghost', text: '− Retirer le dernier' }); b.addEventListener('click', () => admin('danceCount', { n: cast.length - 1 })); more.append(b); }
        box.append(more);
      } else box.append(...cast.map((_, k) => h('p', { class: 'team-line' }, h('b', { text: `Danseur ${k + 1} : ` }), cast[k] ? (cast[k].avatar ? cast[k].avatar + ' ' : '') + cast[k].name : '—')));
      if (['open', 'reveal'].includes(v.phase)) {
        const vt = d.votes || cast.map(() => 0), tot = vt.reduce((a, b) => a + b, 0);
        box.append(bars(vt.map((_, k) => ({ label: (cast[k] || {}).name || `Danseur ${k + 1}`, n: vt[k], cls: v.sides && v.sides[k] ? 'sq-' + (v.sides[k].i % 12) : '' })), Math.max(1, tot)));
        box.append(h('p', { class: 'small', text: `${tot} vote${tot > 1 ? 's' : ''} sur ${d.eligible} votant${d.eligible > 1 ? 's' : ''} possible${d.eligible > 1 ? 's' : ''} · ${(d.cheers || []).reduce((a, b) => a + b, 0)} encouragements` }));
      }
      return;
    }
    if (s.type === 'danse') {
      $('lv-stats-title').textContent = 'Battle de danse';
      const d = v.danse || {};
      if (!d.ready) { box.append(h('p', { class: 'small warn-txt', text: 'Il faut au moins deux équipes : vérifiez la slide « Formation des équipes ».' })); return; }
      if (d.formed === false) { box.append(h('p', { class: 'small warn-txt', text: 'Les équipes ne sont pas encore formées : le premier tirage les formera d’abord avec les stars connectées (réglages de la slide « Formation des équipes »).' })); return; }
      if (!v.sides) { box.append(h('p', { class: 'small', text: `${d.fresh} équipe${d.fresh > 1 ? 's' : ''} n’${d.fresh > 1 ? 'ont' : 'a'} encore jamais dansé.` })); return; }
      const full = pres && pres.slides.find((x) => x.id === s.id);
      if (full && !full.video) box.append(h('p', { class: 'small warn-txt', text: 'Pas de vidéo dans cette slide : la battle commencera sans chorégraphie à l’écran.' }));
      v.sides.forEach((x, k) => {
        const head = h('p', { class: 'team-line duel-line sq-' + (x.i % 12) }, h('b', { text: (x.avatar ? x.avatar + ' ' : '') + x.name }));
        box.append(head);
        if (v.phase === 'choose' && d.tallies) {
          const forced = d.forced && d.forced[k];
          head.append(` · ${d.voters ? d.voters[k] : 0} / ${d.tallies[k].length} ont choisi` + (forced ? ' · choisi par la régie' : ''));
          const list = h('div', { class: 'da-rg-list' });
          d.tallies[k].forEach((m) => {
            const b = h('button', { type: 'button', class: 'btn small' + (forced === m.id ? ' gold' : ' ghost'), text: forced === m.id ? '✓ Choisi' : 'Choisir' });
            b.addEventListener('click', () => admin('danceSet', { side: k, pid: forced === m.id ? '' : m.id }));
            list.append(h('div', { class: 'da-rg-row' + (m.on ? '' : ' off') }, h('span', { text: (m.avatar ? m.avatar + ' ' : '') + m.name + (m.on ? '' : ' (hors ligne)') }), h('b', { text: m.n ? m.n + ' voix' : '' }), b));
          });
          if (!d.tallies[k].length) list.append(h('p', { class: 'small warn-txt', text: 'Personne dans cette équipe.' }));
          box.append(list);
        } else if (d.picks) {
          const p = d.picks[k] && d.picks[k][0];
          head.append(' · danse : ' + (p ? (p.avatar ? p.avatar + ' ' : '') + p.name + (p.on ? '' : ' (hors ligne)') : 'personne'));
        }
      });
      if (v.phase === 'choose') box.append(h('p', { class: 'small', text: 'Le plus désigné par son équipe dansera (au hasard en cas d’égalité, et un membre connecté tiré au sort si personne n’a choisi). « Choisir » : vous tranchez vous-même.' }));
      if (['open', 'reveal'].includes(v.phase)) {
        const vt = d.votes || [0, 0], tot = vt[0] + vt[1];
        box.append(bars(v.sides.map((x, k) => ({ label: ((d.picks && d.picks[k] && d.picks[k][0]) || {}).name || x.name, n: vt[k], cls: 'sq-' + (x.i % 12) })), Math.max(1, tot)));
        box.append(h('p', { class: 'small', text: `${tot} vote${tot > 1 ? 's' : ''} sur ${d.eligible} votant${d.eligible > 1 ? 's' : ''} possible${d.eligible > 1 ? 's' : ''} · ${(d.cheers || [0, 0])[0] + (d.cheers || [0, 0])[1]} encouragements` + (full && full.teamVote ? '' : ' · les deux équipes en scène encouragent sans voter') }));
      }
      if (d.reusedTeams) box.append(h('p', { class: 'small warn-txt', text: 'Il ne restait plus assez d’équipes qui n’avaient pas encore dansé : une ou deux ont été reprises.' }));
      return;
    }
    if (s.type === 'duel') {
      $('lv-stats-title').textContent = 'Duel';
      const d = v.duel || {};
      if (!d.ready) { box.append(h('p', { class: 'small warn-txt', text: 'Il faut au moins deux équipes : vérifiez la slide « Formation des équipes ».' })); return; }
      if (d.formed === false) { box.append(h('p', { class: 'small warn-txt', text: 'Les équipes ne sont pas encore formées : le premier tirage les formera d’abord avec les stars connectées (réglages de la slide « Formation des équipes »), puis tirera au sort les deux équipes du duel.' })); return; }
      if (!v.sides && d.full < 2) box.append(h('p', { class: 'small warn-txt', text: 'Moins de deux équipes ont des stars connectées : une équipe vide pourra être tirée (pratique pour une répétition).' }));
      if (!v.sides) { box.append(h('p', { class: 'small', text: `${d.fresh} équipe${d.fresh > 1 ? 's' : ''} n’${d.fresh > 1 ? 'ont' : 'a'} encore jamais joué de duel.` + (d.fresh < 2 ? ' Des équipes qui ont déjà joué seront reprises.' : '') })); return; }
      v.sides.forEach((x, k) => {
        const picks = d.picks && d.picks[k];
        box.append(h('p', { class: 'team-line duel-line sq-' + (x.i % 12) }, h('b', { text: (x.avatar ? x.avatar + ' ' : '') + x.name + ' : ' }),
          picks ? (picks.map((p) => p.name + (p.on ? '' : ' (hors ligne)')).join(', ') || 'personne') : 'stars pas encore tirées'));
      });
      if (d.reusedTeams) box.append(h('p', { class: 'small warn-txt', text: d.reusedTeams > 1 ? 'Toutes les équipes avaient déjà joué un duel : deux équipes ont été reprises.' : 'Il ne restait plus assez d’équipes neuves : une équipe qui avait déjà joué un duel a été reprise.' }));
      if (d.reusedPlayers) box.append(h('p', { class: 'small warn-txt', text: `Il ne restait plus assez de stars neuves : ${d.reusedPlayers} star${d.reusedPlayers > 1 ? 's' : ''} déjà montée${d.reusedPlayers > 1 ? 's' : ''} sur scène pour un duel ${d.reusedPlayers > 1 ? 'ont' : 'a'} été reprise${d.reusedPlayers > 1 ? 's' : ''}.` }));
      return;
    }
    if (s.type === 'blindtest') {
      $('lv-stats-title').textContent = 'Blind test';
      const bt = v.bt || {};
      const full = pres && pres.slides.find((x) => x.id === s.id);
      const answer = full && full.answer;
      box.append(answer
        ? h('p', { class: 'team-line' }, h('b', { text: 'Réponse : ' }), answer, full.alternatives ? h('span', { class: 'small', text: ' (ou ' + full.alternatives.split(/\n|;/).map((x) => x.trim()).filter(Boolean).join(', ') + ')' }) : null)
        : h('p', { class: 'small warn-txt', text: 'Aucun titre saisi dans la slide : rien ne sera reconnu automatiquement. Validez la bonne proposition à la main ci-dessous.' }));
      box.append(h('p', { class: 'team-line' }, h('b', { text: 'Sur scène : ' }), bt.performer ? (bt.performer.avatar ? bt.performer.avatar + ' ' : '') + bt.performer.name : v.phase === 'intro' ? 'pas encore tiré au sort' : 'personne'));
      if (bt.reused) box.append(h('p', { class: 'small warn-txt', text: bt.reused === 'last' ? `Tout le monde a déjà joué : ${v.squadsAll ? 'cette équipe vient d’être tirée' : 'ce groupe vient d’être tiré'} au jeu précédent.` : `Tou${v.squadsAll ? 'tes les équipes ont' : 's les groupes ont'} déjà joué un blind test : on recommence un tour.` }));
      // choisir soi-même l'équipe (ou le groupe) qui joue
      if ((v.phase === 'intro' || v.phase === 'draw') && v.squadsAll) {
        const pick = h('select', { 'aria-label': 'Équipe qui joue' }, h('option', { value: '', text: 'Choisir l’équipe qui joue…' }), v.squadsAll.map((q, i) => h('option', { value: String(i), text: (q.avatar ? q.avatar + ' ' : '') + q.name })));
        const go = h('button', { type: 'button', class: 'btn small', text: 'Faire jouer cette équipe' });
        go.addEventListener('click', () => { if (pick.value !== '') admin('btDraw', { team: Number(pick.value) }); });
        box.append(h('div', { class: 'bt-pick' }, pick, go));
      } else if (v.phase === 'intro' || v.phase === 'draw') {
        const list = (Array.isArray(v.players) ? v.players : []).filter((p) => p.on);
        if (list.length) {
          const pick = h('select', { 'aria-label': 'Groupe qui joue' }, h('option', { value: '', text: 'Choisir le groupe qui joue…' }), list.map((p) => h('option', { value: p.id, text: (p.avatar ? p.avatar + ' ' : '') + p.name })));
          const go = h('button', { type: 'button', class: 'btn small', text: 'Faire jouer ce groupe' });
          go.addEventListener('click', () => { if (pick.value) admin('btDraw', { pid: pick.value }); });
          box.append(h('div', { class: 'bt-pick' }, pick, go));
        }
      }
      if (bt.found) box.append(h('p', { class: 'team-line bt-found' }, h('b', { text: '✓ Trouvé par ' + bt.found.name + (v.squadsAll && bt.found.team != null && v.squadsAll[bt.found.team] ? ' (' + v.squadsAll[bt.found.team].name + ')' : '') }), bt.found.text ? ' : « ' + bt.found.text + ' »' : '', bt.found.by === 'regie' ? h('span', { class: 'small', text: ' (validé par la régie)' }) : null));
      const log = bt.log || [];
      if (v.phase === 'open' || v.phase === 'reveal') {
        box.append(h('p', { class: 'small', text: log.length ? 'Propositions (les plus récentes en haut). « Valider » si une bonne réponse a été refusée ; touchez le texte pour le masquer du nuage.' : 'Aucune proposition pour l’instant.' }));
        const hidden = new Set(v.hidden || []);
        const ul = h('ul', { class: 'bt-log' });
        for (const g of log) {
          const k = g.key || g.text.toLowerCase();
          const txt = h('button', { type: 'button', class: 'chip' + (hidden.has(k) ? ' hidden-w' : ''), text: g.text, title: hidden.has(k) ? 'Réafficher dans le nuage' : 'Masquer du nuage' });
          if (!g.ok) txt.addEventListener('click', () => admin('hideWord', { word: g.text, hidden: !hidden.has(k) }));
          const li = h('li', { class: g.ok ? 'ok' : '' }, h('span', { class: 'bt-log-who', text: (g.avatar ? g.avatar + ' ' : '') + g.name }), txt);
          if (g.ok) li.append(h('b', { class: 'bt-ok', text: '✓' }));
          else if (!(bt.found && bt.found.pid === g.pid)) {
            const val = h('button', { type: 'button', class: 'btn small gold', text: 'Valider' });
            val.addEventListener('click', async () => {
              if (await confirmBox('Valider cette proposition ?', `« ${g.text} » de ${g.name} est accepté comme bonne réponse` + (bt.found ? ` à la place de celle de ${bt.found.name}.` : '. La manche s’arrête et les points sont attribués.'), 'Valider')) admin('btValidate', { pid: g.pid, text: g.text });
            });
            li.append(val);
          }
          ul.appendChild(li);
        }
        if (log.length) box.append(ul);
      }
    } else if (s.type === 'scene') {
      $('lv-stats-title').textContent = 'Équipes';
      const t = v.teams;
      if (!t) box.append(h('p', { class: 'small', text: s.draw ? 'Le tirage au sort n’a pas encore eu lieu.' : 'Pas de tirage au sort : les équipes se forment sur scène.' }));
      else [0, 1].forEach((i) => box.append(h('p', { class: 'team-line' }, h('b', { text: s.teams[i] + ' : ' }), (t[i] || []).map((m) => m.name).join(', ') || '—')));
      if (t && v.drawReused) box.append(h('p', { class: 'small warn-txt', text: `Pas assez de monde : ${v.drawReused} personne${v.drawReused > 1 ? 's' : ''} déjà tirée${v.drawReused > 1 ? 's' : ''} au jeu précédent ${v.drawReused > 1 ? 'ont' : 'a'} été reprise${v.drawReused > 1 ? 's' : ''}.` }));
      if (s.winnerMode === 'vote' && v.live && v.phase !== 'intro' && v.phase !== 'draw') {
        const total = v.live.counts.reduce((a, b) => a + b, 0);
        box.append(h('p', { class: 'small', text: `${total} vote${total > 1 ? 's' : ''} (secret jusqu’à la révélation).` }),
          bars(s.teams.map((n, i) => ({ label: n, n: v.live.counts[i], ok: v.live.winners.includes(i), cls: 'c-' + i })), total));
      }
    } else if (s.type === 'qcm' && v.live && v.live.text) {
      $('lv-stats-title').textContent = 'Réponses en direct';
      const groups = v.live.groups || [];
      const hidden = new Set(v.live.hidden || []);
      const nOk = groups.filter((g) => g.ok).reduce((a, g) => a + g.n, 0);
      const good = ((pres && pres.slides.find((x) => x.id === s.id)) || s).answer || '—';
      box.append(h('p', { class: 'small', text: `${v.answered || 0} réponse${(v.answered || 0) > 1 ? 's' : ''} sur ${v.connected} connecté${v.connected > 1 ? 's' : ''}, dont ${nOk} juste${nOk > 1 ? 's' : ''}. Bonne réponse : « ${good} ». Visible ici seulement.` }));
      if (!groups.length) box.append(h('p', { class: 'small', text: v.phase === 'intro' ? 'Les réponses ne sont pas encore ouvertes.' : 'Aucune réponse pour l’instant.' }));
      else box.append(h('p', { class: 'small', text: 'Touchez une réponse pour la compter juste ✓ ou fausse ✗ (les points sont recalculés). « Masquer » la retire de l’écran à la révélation.' }));
      const list = h('div', { class: 'qt-list' });
      for (const g of groups) {
        const verdict = h('button', { type: 'button', class: 'qt-row-v ' + (g.ok ? 'ok' : 'ko'), title: g.ok ? 'Compter cette réponse fausse' : 'Compter cette réponse juste' },
          h('b', { text: g.ok ? '✓' : '✗' }), h('span', { text: g.w }), h('small', { text: '×' + g.n + (g.judged ? ' · corrigé' : '') }));
        verdict.addEventListener('click', () => { const want = !g.ok; admin('qcmJudge', { key: g.key, ok: want === g.auto ? null : want }); });
        const hide = h('button', { type: 'button', class: 'qt-row-h', text: hidden.has(g.key) ? 'Réafficher' : 'Masquer' });
        hide.addEventListener('click', () => admin('hideWord', { word: g.w, hidden: !hidden.has(g.key) }));
        list.appendChild(h('div', { class: 'qt-row' + (hidden.has(g.key) ? ' is-hidden' : '') }, verdict, hide));
      }
      box.appendChild(list);
    } else if (s.type === 'qcm' && v.live) {
      $('lv-stats-title').textContent = 'Réponses en direct';
      const total = v.live.counts.reduce((a, b) => a + b, 0);
      box.append(h('p', { class: 'small', text: `${v.answered || 0} réponse${(v.answered || 0) > 1 ? 's' : ''} sur ${v.connected} connecté${v.connected > 1 ? 's' : ''}. Visible ici seulement.` }),
        bars(s.answers.map((a, i) => ({ label: (v.live.correct.includes(i) ? '✓ ' : '') + (a.text || TR.SHAPE_NAMES[i]), n: v.live.counts[i], ok: v.live.correct.includes(i), cls: 'c-' + i })), total));
    } else if ((s.type === 'vote' || s.type === 'prix') && v.live) {
      $('lv-stats-title').textContent = 'Votes en direct (secret)';
      const total = v.live.counts.reduce((a, b) => a + b, 0);
      const opts = s.type === 'prix' ? s.laureates : s.nominees;
      box.append(h('p', { class: 'small', text: s.type === 'prix' && v.phase === 'intro' ? 'Le vote s’ouvrira après la présentation des lauréats.' : `${total} vote${total > 1 ? 's' : ''}. Les résultats restent cachés jusqu’à l’enveloppe.` }),
        bars(opts.map((n, i) => ({ label: (n.name || '…') + (n.film ? ' · ' + TR.film(n.film) : ''), n: v.live.counts[i], ok: v.live.winners.includes(i) })), total));
    } else if (s.type === 'nuage') {
      $('lv-stats-title').textContent = 'Mots reçus';
      const words = v.allWords || [];
      const hidden = new Set(v.hidden || []);
      if (!words.length) box.append(h('p', { class: 'small', text: v.phase === 'intro' ? 'Les envois ne sont pas encore ouverts.' : 'Aucun mot pour l’instant.' }));
      else box.append(h('p', { class: 'small', text: 'Touchez un mot pour le masquer de l’écran (ou le réafficher).' }));
      const chips = h('div', { class: 'chips' });
      for (const w of words) {
        const k = w.w.toLowerCase();
        const b = h('button', { type: 'button', class: 'chip' + (hidden.has(k) ? ' hidden-w' : '') }, w.w, h('small', { text: ' ' + w.n }));
        b.addEventListener('click', () => admin('hideWord', { word: w.w, hidden: !hidden.has(k) }));
        chips.appendChild(b);
      }
      box.appendChild(chips);
    }
  }

  function renderPlan(v) {
    if (!pres) return;
    const sig = JSON.stringify([v.index, v.done, pres.slides.map((s) => [s.id, s.type, slideSummary(s)])]);
    if (sig === planSig) return;
    planSig = sig;
    const ol = $('lv-plan');
    ol.textContent = '';
    pres.slides.forEach((s, i) => {
      const done = v.done && ['reveal', 'closed'].includes(v.done[s.id]);
      const b = h('button', { type: 'button', class: 'plan-item' + (i === v.index ? ' cur' : '') + (done ? ' done' : '') },
        h('span', { class: 'num', text: i + 1 }), h('span', { class: 'ico ico-' + s.type, text: TYPES[s.type].icon }), h('span', { class: 'sum', text: slideSummary(s) }), h('span', { class: 'mk', text: i === v.index ? '●' : done ? '✓' : '' }));
      b.addEventListener('click', () => admin('goto', { index: i }));
      ol.appendChild(h('li', null, b));
    });
    const cur = ol.querySelector('.cur');
    if (cur && tab === 'live') cur.scrollIntoView({ block: 'nearest' });
  }

  function renderPlayers(v) {
    const list = Array.isArray(v.players) ? v.players : [];
    const sq = Array.isArray(v.squadsAll) ? v.squadsAll : null;
    const sig = JSON.stringify([list, sq && sq.map((q) => q.avatar + q.name)]);
    if (sig === playersSig) return;
    playersSig = sig;
    const on = list.filter((p) => p.on).length;
    $('lv-pcount').textContent = `${on} connecté${on > 1 ? 's' : ''} · ${list.length} inscrit${list.length > 1 ? 's' : ''}`;
    const ol = $('lv-players');
    ol.textContent = '';
    if (!list.length) ol.appendChild(h('li', { class: 'small empty', text: 'Personne pour l’instant. Affichez la slide « Connexion » ou le code QR.' }));
    const offline = list.filter((p) => !p.on);
    for (const p of list) {
      const kick = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Retirer ' + p.name, text: '×' });
      kick.addEventListener('click', async () => { if (await confirmBox('Retirer ce participant ?', `« ${p.name} » sera retiré du jeu avec ses points. Il pourra se réinscrire.`, 'Retirer', true)) admin('kick', { pid: p.id }); });
      let team = null;
      if (sq) {
        team = h('select', { class: 'p-team' + (p.team != null ? ' sq-' + (p.team % 12) : ''), 'aria-label': 'Équipe de ' + p.name, title: 'Changer d’équipe' },
          sq.map((q, i) => h('option', { value: String(i), text: (q.avatar ? q.avatar + ' ' : '') + q.name })));
        team.value = p.team != null ? String(p.team) : '';
        team.addEventListener('change', () => admin('teamMove', { pid: p.id, team: Number(team.value) }));
      }
      // un prof revenu sous un autre nom (ou « quelqu'un d'autre » par erreur) : on rattache ce téléphone à son ancien compte
      let link = null;
      if (p.on && offline.length) {
        link = h('button', { type: 'button', class: 'icon-btn p-link', 'aria-label': 'Rattacher ' + p.name + ' à un ancien compte', title: 'Rattacher à un ancien compte (déconnecté)', text: '⇄' });
        link.addEventListener('click', () => {
          const pick = h('select', { class: 'p-link-pick', 'aria-label': 'Ancien compte de ' + p.name },
            h('option', { value: '', text: 'Rattacher à…' }),
            offline.map((o) => h('option', { value: o.id, text: `${o.avatar} ${o.name} · ${o.score.toLocaleString('fr-CH')} pts` })));
          link.replaceWith(pick);
          pick.focus();
          pick.addEventListener('blur', () => { if (!pick.value) { playersSig = null; renderPlayers(live); } });
          pick.addEventListener('change', async () => {
            const o = offline.find((x) => x.id === pick.value);
            if (!o) return;
            if (await confirmBox('Rattacher ce téléphone ?', `Le téléphone de « ${p.name} » reprend le compte de « ${o.name} » : il retrouve ses points (${o.score.toLocaleString('fr-CH')} pts) et son équipe, et les ${p.score.toLocaleString('fr-CH')} pts gagnés entre-temps s’y ajoutent. Le compte « ${p.name} » disparaît.`, 'Rattacher')) admin('merge', { from: p.id, into: o.id });
            else { playersSig = null; renderPlayers(live); }
          });
        });
      }
      ol.appendChild(h('li', { class: (p.on ? '' : 'off') + (sq ? ' with-team' : '') }, h('span', { class: 'r', text: p.rank }), h('span', { class: 'a', text: p.avatar }), h('span', { class: 'n', text: p.name }), team, h('span', { class: 's', text: p.score.toLocaleString('fr-CH') }), link, kick));
    }
  }

  function renderJoin(v) {
    const n = v.net || {};
    const sig = JSON.stringify([v.joinUrl, n, auth.pin, auth.local]);
    if (sig === joinSig) return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#lv-join')) return;
    joinSig = sig;
    const box = $('lv-join');
    box.textContent = '';
    const st = n.online ? (n.storage ? ['ok', 'Application en ligne : adresse fixe, les téléphones rejoignent depuis n’importe quel réseau.'] : ['bad', 'Aucun volume Railway : les slides et les fichiers seront perdus au prochain redémarrage (voir le guide de mise en ligne).']) : { on: ['ok', 'Accès Internet actif : les téléphones peuvent utiliser la 4G/5G ou n’importe quel Wi-Fi.'], installing: ['wait', 'Téléchargement de l’outil d’accès Internet (une seule fois)…'], starting: ['wait', 'Ouverture de l’accès Internet…'], error: ['bad', 'Accès Internet indisponible' + (n.tunnelError ? ' (' + n.tunnelError + ')' : '') + '. Les téléphones doivent être sur le même Wi-Fi que cet ordinateur.'], off: ['bad', 'Accès Internet désactivé : les téléphones doivent être sur le même Wi-Fi que cet ordinateur.'] }[n.tunnelStatus || 'off'];
    const copy = h('button', { type: 'button', class: 'btn small', text: 'Copier' });
    copy.addEventListener('click', () => { navigator.clipboard && navigator.clipboard.writeText(v.joinUrl).then(() => toast('Adresse copiée'), () => toast(v.joinUrl)); });
    const mode = h('select', null, [['auto', 'Automatique (Internet si disponible)'], ['lan', 'Wi-Fi local uniquement'], ['custom', 'Adresse personnalisée']].map(([a, b]) => h('option', { value: a, text: b })));
    mode.value = n.joinMode || 'auto';
    const custom = h('input', { placeholder: 'https://…', value: n.customUrl || '', hidden: mode.value === 'custom' ? null : '' });
    mode.addEventListener('change', () => { custom.hidden = mode.value !== 'custom'; if (mode.value !== 'custom') { admin('joinMode', { mode: mode.value }); mode.blur(); } else custom.focus(); });
    custom.addEventListener('change', () => { admin('joinMode', { mode: 'custom', customUrl: custom.value.trim() }); custom.blur(); });
    box.append(
      h('div', { class: 'join-row' }, h('div', { class: 'join-qr', html: TR.qrSvg(v.joinUrl) }), h('div', { class: 'join-url' }, h('b', { text: v.joinUrl }), copy)),
      h('p', { class: 'net ' + st[0], text: st[1] }));
    if (!n.online) box.append(h('label', { class: 'field' }, h('span', { class: 'f-label', text: 'Adresse affichée sur l’écran' }), mode, custom));
    if (n.online) box.append(h('p', { class: 'small', text: `Régie : ${v.joinUrl.replace(/\/$/, '')}/regie (avec le mot de passe). Écran de projection : ${v.joinUrl.replace(/\/$/, '')}/ecran` }));
    else if (auth.local && auth.pin) box.append(h('p', { class: 'small', text: `Pour piloter depuis votre téléphone : ouvrez ${v.joinUrl.replace(/\/$/, '')}/regie et tapez le code ${auth.pin}.` }));
  }

  function renderStatus() {
    if (!live) return;
    const list = Array.isArray(live.players) ? live.players : [];
    $('st-players').textContent = `${live.connected} connecté${live.connected > 1 ? 's' : ''}` + (list.length > live.connected ? ` / ${list.length}` : '');
    const n = live.net || {};
    const net = $('st-net');
    $('warn-storage').hidden = !(n.online && !n.storage);
    if (n.online) { net.textContent = n.storage ? 'En ligne ✓' : 'Sans volume !'; net.className = 'pill ' + (n.storage ? 'ok' : 'bad'); }
    else if (n.joinMode === 'lan') { net.textContent = 'Wi-Fi local'; net.className = 'pill'; }
    else if (n.tunnelStatus === 'on') { net.textContent = 'Internet ✓'; net.className = 'pill ok'; }
    else if (n.tunnelStatus === 'error' || n.tunnelStatus === 'off') { net.textContent = 'Wi-Fi local seulement'; net.className = 'pill bad'; }
    else { net.textContent = 'Internet…'; net.className = 'pill'; }
    net.title = live.joinUrl;
  }

  $('lv-next').addEventListener('click', () => admin('next'));
  $('lv-music').addEventListener('click', () => admin('music', { action: 'toggle' }));
  $('lv-music-vol').addEventListener('change', (e) => { if (!pres) return; pres.settings = Object.assign({}, pres.settings, { musicVolume: Number(e.target.value) / 100 }); op('pres:settings', { settings: pres.settings }); });
  $('lv-prev').addEventListener('click', () => admin('prev'));
  for (const b of document.querySelectorAll('[data-ov]')) b.addEventListener('click', () => admin('overlay', { key: b.dataset.ov }));
  $('lv-reset-scores').addEventListener('click', async () => {
    if (await confirmBox('Remettre les scores à zéro ?', 'Les participants restent inscrits, mais toutes les réponses et tous les points sont effacés. La présentation revient à la première slide.', 'Remettre à zéro', true)) admin('resetAll', { keepPlayers: true });
  });
  $('lv-reset-all').addEventListener('click', async () => {
    if (await confirmBox('Tout effacer ?', 'Participants, réponses et points seront effacés. Les téléphones devront se réinscrire. Idéal après une répétition.', 'Tout effacer', true)) admin('resetAll', { keepPlayers: false });
  });

  document.addEventListener('keydown', (e) => {
    if (tab !== 'live' || !$('modal').hidden || !$('pin-gate').hidden) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    let ok = true;
    if (['ArrowRight', 'PageDown', ' '].includes(k)) admin('next');
    else if (['ArrowLeft', 'PageUp'].includes(k)) admin('prev');
    else if (k === 'p' || k === 'P') admin('media', { action: 'toggle' });
    else if (k === 'm' || k === 'M') admin('music', { action: 'toggle' });
    else if (k === 'r' || k === 'R') admin('media', { action: 'restart' });
    else if (k === 'q' || k === 'Q') admin('overlay', { key: 'qr' });
    else if (k === 'l' || k === 'L') admin('overlay', { key: 'board' });
    else if (k === 'b' || k === 'B' || k === '.') admin('overlay', { key: 'black' });
    else if (k === '+') admin('addTime', { seconds: 10 });
    else if (k === 'i' || k === 'I') admin('hint');
    else ok = false;
    if (ok) e.preventDefault();
  });

  // ============================================================ divers
  function confirmBox(title, text, okLabel, danger) {
    return new Promise((resolve) => {
      $('modal-title').textContent = title;
      $('modal-text').textContent = text;
      const ok = $('modal-ok'), cancel = $('modal-cancel');
      ok.textContent = okLabel || 'Confirmer';
      ok.className = 'btn ' + (danger ? 'danger' : 'gold');
      $('modal').hidden = false;
      ok.focus();
      const done = (r) => { $('modal').hidden = true; ok.onclick = cancel.onclick = null; document.removeEventListener('keydown', esc); resolve(r); };
      const esc = (e) => { if (e.key === 'Escape') done(false); };
      document.addEventListener('keydown', esc);
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
    });
  }
  let toastT;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('on'), 3200);
  }

  setTab(tab);
})();
