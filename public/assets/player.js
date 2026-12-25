/* Tapis Rouge — application des participants (téléphone) */
(function () {
  'use strict';
  const h = TR.h;
  // emblèmes proposés : ceux du thème de la soirée
  let themeNow = (window.TR_EVENT && window.TR_EVENT.theme) || TR.theme.fromPreset('cinema');
  let AVATARS = TR.theme.avatars(themeNow);
  const $ = (id) => document.getElementById(id);
  // les réglages de ce téléphone ou de cet ordinateur sont propres à chaque soirée (sauf le prénom et le jeton principal)
  const skey = (k) => (k === 'tr-name' || k === 'tr-owner' || !window.TR_BASE ? k : window.TR_BASE + '|' + k);
  const store = {
    get(k) { try { return localStorage.getItem(skey(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(skey(k), v); } catch {} },
  };

  let pid = store.get('tr-pid');
  if (!pid || !/^[a-zA-Z0-9_-]{8,40}$/.test(pid)) {
    const a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    pid = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('tr-pid', pid);
  }
  let avatar = store.get('tr-av');
  if (!AVATARS.includes(avatar)) avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];

  const socket = io(window.TR_BASE || '/', { transports: ['websocket', 'polling'], tryAllTransports: true });
  let view = null, me = null, offset = 0;
  let editing = false;
  let pending = null;          // réponse envoyée, en attente de confirmation
  let bodyKey = null;
  let lastPhaseBySlide = {};
  let suspenseUntil = 0;
  let shownScore = null;

  socket.on('connect', () => {
    $('offline').classList.remove('on');
    socket.emit('hello', { role: 'player', pid });
  });
  socket.on('disconnect', () => $('offline').classList.add('on'));
  socket.on('state', (v) => { view = v; offset = v.t - Date.now(); setTheme(v.theme); render(); });
  socket.on('me', (m) => { me = m; render(); });
  // thème de la soirée changé depuis la régie : couleurs, polices et emblèmes suivent
  function setTheme(th) {
    if (!th || JSON.stringify(th) === JSON.stringify(themeNow)) return;
    themeNow = th;
    TR.theme.apply(th);
    AVATARS = TR.theme.avatars(th);
    themeWords();
    if (!$('s-join').hidden) buildAvatars();
  }
  // l'icône de l'attente : le clap au cinéma, le gâteau pour un anniversaire…
  const themeIcon = () => (TR.theme.PRESETS[TR.theme.normalize(themeNow).preset] || {}).icon || '🎬';
  // quelques mots de l'écran d'inscription suivent le thème (« nom de star » au cinéma, « prénom » ailleurs)
  function themeWords() {
    const w = TR.theme.words(themeNow);
    $('j-name-lbl').textContent = w.nom;
    $('j-go').textContent = w.entrer;
  }
  themeWords();
  socket.on('theme', setTheme);
  socket.on('reset', () => { setTimeout(() => location.reload(), 300); });
  // la régie a rattaché ce téléphone à un autre compte (le sien) : on garde ce nouvel identifiant
  socket.on('adopt', (m) => { if (m && /^[a-zA-Z0-9_-]{8,40}$/.test(m.pid)) { pid = m.pid; store.set('tr-pid', pid); } });

  // ------------------------------------------------------------ écrans
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  }

  function buildAvatars() {
    const box = $('j-avatars');
    box.textContent = '';
    AVATARS.forEach((a) => {
      const b = h('button', { type: 'button', class: 'av' + (a === avatar ? ' sel' : ''), 'aria-pressed': a === avatar ? 'true' : 'false', 'aria-label': 'Emblème ' + a, text: a });
      b.addEventListener('click', () => { avatar = a; store.set('tr-av', a); buildAvatars(); });
      box.appendChild(b);
    });
  }

  $('j-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('j-name').value.trim();
    $('j-error').textContent = '';
    if (name.length < 2) { $('j-error').textContent = 'Choisissez un nom d’au moins 2 caractères.'; return; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    join(name, false, btn);
  });
  function join(name, fresh, btn) {
    socket.emit('join', { name, avatar, fresh }, (r) => {
      if (btn) btn.disabled = false;
      if (r && r.reclaim) return askReclaim(name, r.reclaim);
      if (!r || !r.ok) { $('j-error').textContent = (r && r.error) || 'Impossible d’entrer pour le moment. Réessayez.'; return; }
      store.set('tr-name', name);
      editing = false;
      wakeLock();
      render();
    });
  }
  // « Bon retour ! » : ce nom correspond à un compte dont le téléphone n'est plus connecté
  function askReclaim(name, acc) {
    const form = $('j-form');
    const old = document.getElementById('j-reclaim');
    if (old) old.remove();
    const yes = h('button', { type: 'button', class: 'btn-gold', text: 'Oui, reprendre mon compte' });
    const no = h('button', { type: 'button', class: 'btn-link', text: 'Non, je suis quelqu’un d’autre' });
    const err = h('p', { class: 'error', role: 'alert' });
    const card = h('div', { id: 'j-reclaim', class: 'reclaim' },
      h('p', { class: 'rc-hello', text: `Bon retour, ${acc.name} !` }),
      h('p', { class: 'rc-txt', text: 'Un compte à ce nom vous attend, avec vos points et votre équipe :' }),
      h('div', { class: 'rc-acc' },
        h('span', { class: 'rc-av', text: acc.avatar }),
        h('div', null, h('b', { text: acc.name }), acc.team ? h('small', { class: 'sq-' + (acc.team.i % 12), text: (acc.team.avatar ? acc.team.avatar + ' ' : '') + acc.team.name }) : null),
        h('span', { class: 'rc-pts', text: Number(acc.score || 0).toLocaleString('fr-CH') + ' pts' })),
      yes, no, err);
    form.hidden = true;
    form.after(card);
    const close = () => { card.remove(); form.hidden = false; };
    yes.addEventListener('click', () => {
      yes.disabled = true;
      socket.emit('reclaim', { name: acc.name }, (r) => {
        yes.disabled = false;
        if (!r || !r.ok) { err.textContent = (r && r.error) || 'Impossible pour le moment. Réessayez.'; return; }
        pid = r.pid; store.set('tr-pid', pid); store.set('tr-name', r.name); avatar = r.avatar; store.set('tr-av', r.avatar);
        close(); editing = false; wakeLock(); vibrate([30, 60, 30]); render();
      });
    });
    no.addEventListener('click', () => { close(); join(name, true, null); });
  }

  function render() {
    if (!view || !me) return show('s-loading');
    if (!me.registered || editing) {
      show('s-join');
      $('j-title').textContent = view.title || 'la soirée';
      if (!$('j-name').value) $('j-name').value = (me.registered ? me.name : store.get('tr-name')) || '';
      if (!$('j-avatars').childElementCount) buildAvatars();
      return;
    }
    show('s-main');
    $('m-av').textContent = me.avatar;
    $('m-name').textContent = me.name;
    const tm = $('m-team');
    tm.hidden = !me.squad;
    if (me.squad) { tm.textContent = (me.squad.avatar ? me.squad.avatar + ' ' : '') + me.squad.name; tm.className = 'sq-' + (me.squad.i % 12); }
    animateScore(me.score);
    renderBody();
    syncHints();
  }

  $('m-name').closest('.who').addEventListener('click', () => { editing = true; $('j-name').value = me ? me.name : ''; avatar = me ? me.avatar : avatar; buildAvatars(); render(); });

  function animateScore(target) {
    const el = $('m-score');
    if (shownScore === null) { shownScore = target; el.textContent = target.toLocaleString('fr-CH'); return; }
    if (target === shownScore) return;
    const from = shownScore, t0 = performance.now();
    shownScore = target;
    el.parentElement.classList.add('bump');
    setTimeout(() => el.parentElement.classList.remove('bump'), 900);
    (function step(t) {
      const k = Math.min(1, (t - t0) / 900);
      el.textContent = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3))).toLocaleString('fr-CH');
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  const ordinal = (n) => (n === 1 ? '1er' : n + 'e');

  // ------------------------------------------------------------ contenu selon la slide
  let comp = null; // chasse aux références et jeu d'arène : construits une fois, puis mis à jour (zoom, joystick…)
  // ---------------------------------------------------------------- affiches en grand
  // toucher une affiche (nommés d'un vote, lauréat d'un prix) l'ouvre en plein écran : glisser pour passer à la suivante,
  // pincer ou toucher deux fois pour zoomer, ✕ / toucher à côté / bouton « retour » du téléphone pour fermer
  let zoomBox = null;
  function openZoom(items, start, slideId) {
    closeZoom(true);
    if (!items.length) return;
    let i = Math.max(0, Math.min(items.length - 1, start || 0));
    const img = h('img', { class: 'zm-img', alt: '', draggable: 'false' });
    const cap = h('div', { class: 'zm-cap' });
    const count = h('span', { class: 'zm-count' });
    const many = items.length > 1;
    const prev = h('button', { type: 'button', class: 'zm-nav prev', 'aria-label': 'Affiche précédente', text: '‹' });
    const next = h('button', { type: 'button', class: 'zm-nav next', 'aria-label': 'Affiche suivante', text: '›' });
    const close = h('button', { type: 'button', class: 'zm-close', 'aria-label': 'Fermer', text: '✕' });
    const stage = h('div', { class: 'zm-stage' }, img);
    const hint = h('p', { class: 'zm-hint', text: many ? 'Glissez pour voir les autres · touchez deux fois pour zoomer' : 'Touchez deux fois ou pincez pour zoomer' });
    const box = h('div', { class: 'zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Affiche en grand' },
      stage, close, many ? prev : null, many ? next : null, h('div', { class: 'zm-foot' }, cap, many ? count : null, hint));
    let sc = 1, tx = 0, ty = 0;
    function apply(anim) {
      const mx = Math.max(0, (sc - 1) * img.clientWidth / 2), my = Math.max(0, (sc - 1) * img.clientHeight / 2);
      tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
      img.style.transition = anim ? 'transform .25s ease-out' : 'none';
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${sc})`;
      box.classList.toggle('zoomed', sc > 1.01);
    }
    const reset = (anim) => { sc = 1; tx = ty = 0; apply(anim); };
    function show(k, dir) {
      i = (k + items.length) % items.length;
      const it = items[i];
      reset(false);
      img.src = it.src;
      if (dir) { img.classList.remove('in-l', 'in-r'); void img.offsetWidth; img.classList.add(dir > 0 ? 'in-r' : 'in-l'); }
      cap.textContent = '';
      cap.append(...[h('b', { text: it.name || '' }), it.film ? h('small', { text: it.film }) : null].filter(Boolean));
      count.textContent = `${i + 1} / ${items.length}`;
    }
    function zoomAt(x, y) {
      if (sc > 1.01) { reset(true); return; }
      const r = stage.getBoundingClientRect();
      sc = 2.5; tx = -(x - (r.left + r.width / 2)) * (sc - 1); ty = -(y - (r.top + r.height / 2)) * (sc - 1);
      apply(true);
    }
    // gestes (doigts)
    let t0 = null, pinch = null, lastTap = 0, moved = false;
    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length >= 2) {
        const [a, b] = e.touches;
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, sc };
        t0 = null;
      } else if (e.touches.length === 1 && !pinch) {
        t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, tx, ty, t: Date.now() };
        moved = false;
      }
    }, { passive: true });
    stage.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (pinch && e.touches.length >= 2) {
        const [a, b] = e.touches;
        sc = Math.max(1, Math.min(4, pinch.sc * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d));
        apply(false);
        return;
      }
      if (!t0 || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - t0.x, dy = e.touches[0].clientY - t0.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
      if (sc > 1.01) { tx = t0.tx + dx; ty = t0.ty + dy; apply(false); }
      else if (many) { img.style.transition = 'none'; img.style.transform = `translateX(${dx}px)`; } // l'affiche suit le doigt
    }, { passive: false });
    stage.addEventListener('touchend', (e) => {
      if (pinch) { if (e.touches.length === 0) { pinch = null; if (sc < 1.05) reset(true); } return; }
      if (!t0) return;
      const ch = e.changedTouches[0], dx = ch.clientX - t0.x, dy = ch.clientY - t0.y, quick = Date.now() - t0.t < 300;
      t0 = null;
      if (sc <= 1.01 && many && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { show(i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); return; }
      if (sc <= 1.01) reset(true);
      if (moved || !quick) return;
      const now = Date.now();
      if (now - lastTap < 320) { lastTap = 0; zoomAt(ch.clientX, ch.clientY); return; }
      lastTap = now;
      // un toucher à côté de l'image ferme (sauf si on attendait un double toucher sur l'image)
      if (e.target !== img && sc <= 1.01) setTimeout(() => { if (lastTap === now) closeZoom(); }, 330);
    });
    // souris et clavier (ordinateur)
    img.addEventListener('dblclick', (e) => zoomAt(e.clientX, e.clientY));
    stage.addEventListener('click', (e) => { if (e.target === stage && !('ontouchstart' in window)) closeZoom(); });
    close.addEventListener('click', () => closeZoom());
    prev.addEventListener('click', () => show(i - 1, -1));
    next.addEventListener('click', () => show(i + 1, 1));
    const key = (e) => { if (e.key === 'Escape') closeZoom(); else if (e.key === 'ArrowRight' && many) show(i + 1, 1); else if (e.key === 'ArrowLeft' && many) show(i - 1, -1); };
    document.addEventListener('keydown', key);
    document.body.appendChild(box);
    document.body.classList.add('zoom-on');
    zoomBox = { el: box, slideId, key };
    try { history.pushState({ trZoom: 1 }, ''); zoomBox.pushed = true; } catch {}
    show(i, 0);
    close.focus({ preventScroll: true });
  }
  function closeZoom(silent) {
    if (!zoomBox) return;
    const z = zoomBox;
    zoomBox = null;
    document.removeEventListener('keydown', z.key);
    z.el.classList.add('out');
    setTimeout(() => z.el.remove(), 180);
    document.body.classList.remove('zoom-on');
    if (z.pushed && !silent && history.state && history.state.trZoom) history.back();
  }
  window.addEventListener('popstate', () => { if (zoomBox) { zoomBox.pushed = false; closeZoom(true); } });
  // une vignette qui ouvre la visionneuse (sans voter)
  function zoomThumb(el, items, k, slideId) {
    el.classList.add('zoomable');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Voir l’affiche en grand');
    el.appendChild(h('i', { class: 'zm-badge', 'aria-hidden': 'true' }));
    el.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); openZoom(items, k, slideId); });
    return el;
  }

  function renderBody() {
    const v = view, s = v.slide;
    if (!s) return;
    if (zoomBox && zoomBox.slideId !== s.id) closeZoom(); // la slide a changé : on referme l'affiche
    const live = s.type === 'cherche' || s.type === 'arene' || s.type === 'danse';
    document.body.classList.toggle('fixed-h', live && s.type !== 'danse' && v.phase !== 'intro' && !(v.overlay && v.overlay.board));
    if (live && !(v.overlay && v.overlay.board)) {
      const ck = JSON.stringify([s.id, v.index, s.type === 'danse' ? '' : v.phase, JSON.stringify(s), me.squad && me.squad.i, v.phase === 'reveal' && s.type !== 'danse' ? [me.hunt, me.arena] : null]);
      if (comp && comp.key === ck) { $('m-body').className = 'body t-' + s.type + ' p-' + v.phase; if (comp.update) comp.update(v, me); return; }
      if (comp && comp.destroy) { try { comp.destroy(); } catch {} }
      const body = $('m-body');
      body.textContent = '';
      body.className = 'body t-' + s.type + ' p-' + v.phase;
      lastPhaseBySlide[s.id] = v.phase;
      const c = s.type === 'danse' ? buildDance(v, s) : s.type === 'cherche' ? (v.phase === 'reveal' ? buildHuntReveal(v, s) : buildHunt(v, s)) : buildArena(v, s);
      comp = Object.assign({ key: ck }, c);
      body.appendChild(c.el);
      if (comp.update) comp.update(v, me);
      bodyKey = null;
      return;
    }
    if (comp) { if (comp.destroy) { try { comp.destroy(); } catch {} } comp = null; }
    const prevPhase = lastPhaseBySlide[s.id];
    if ((s.type === 'vote' || s.type === 'prix') && v.phase === 'reveal' && prevPhase && prevPhase !== 'reveal') suspenseUntil = Date.now() + 5600;
    lastPhaseBySlide[s.id] = v.phase;
    if (pending && (pending.slideId !== s.id || v.phase !== 'open')) pending = null;

    const suspense = (s.type === 'vote' || s.type === 'prix') && v.phase === 'reveal' && Date.now() < suspenseUntil;
    // tirage au sort en cours : on attend la fin de l'animation de l'écran avant d'annoncer les équipes
    const drawEnd = (s.type === 'scene' || s.type === 'blindtest' || s.type === 'equipes') && v.phase === 'draw' && v.drawAt ? v.drawAt + v.drawMs
      : s.type === 'duel' && v.phase === 'teams' && v.drawAt ? v.drawAt + v.drawMs
      : s.type === 'duel' && v.phase === 'players' && v.picksAt ? v.picksAt + v.picksMs : 0;
    const drawing = !!drawEnd && Date.now() + offset < drawEnd;
    const key = JSON.stringify([s.id, v.index, v.phase, v.step, v.steps, me.choice, me.text, me.vote, me.words, me.result, me.rank, pending, suspense, drawing, v.drawAt, v.teams, v.winner, me.team, me.won, v.overlay && v.overlay.board, JSON.stringify(s),
      v.performer, v.found, v.solution, me.performer, me.secret, me.guesses, me.squad, me.mates, me.teamWon, me.teamRank, v.boardTeams, v.sides, v.picks, v.picksAt, v.teamsReady, me.duelSide, me.onStage, v.podium, me.finalPlace, me.finalWinner]);
    const body = $('m-body');
    if (key === bodyKey) return;
    bodyKey = key;
    const hadFocus = document.activeElement && document.activeElement.id === 'w-input';
    body.textContent = '';
    body.className = 'body t-' + s.type + ' p-' + v.phase;
    const content = build(v, s, suspense, drawing);
    body.appendChild(content);
    syncHints();
    if (suspense) setTimeout(() => { bodyKey = null; renderBody(); }, suspenseUntil - Date.now() + 50);
    if (drawing) setTimeout(() => { bodyKey = null; renderBody(); }, drawEnd - (Date.now() + offset) + 80);
    if (hadFocus && $('w-input')) $('w-input').focus();
  }

  function waiting(big, small, icon) {
    return h('div', { class: 'waiting' },
      h('div', { class: 'spot-icon' }, h('span', { text: icon || themeIcon() })),
      h('h2', { class: 'w-big', text: big }),
      small ? h('p', { class: 'w-small', text: small }) : null);
  }

  function build(v, s, suspense, drawing) {
    switch (s.type) {
      case 'qcm': return buildQcm(v, s);
      case 'vote': return buildVote(v, s, suspense);
      case 'prix': return buildPrix(v, s, suspense);
      case 'scene': return buildScene(v, s, drawing);
      case 'duel': return buildDuel(v, s, drawing);
      case 'final': return buildFinal(v, s);
      case 'entracte': return h('div', { class: 'entracte' },
        h('p', { class: 'v-cat gold-text', text: s.title || 'Entracte' }),
        h('div', { class: 'ent-count', id: 'ent-count' }),
        h('p', { class: 'ent-status', id: 'ent-status' }),
        s.text ? h('p', { class: 'l-text', text: s.text }) : null,
        h('p', { class: 'muted', text: 'Gardez cette page ouverte : la suite de la soirée s’affichera ici.' }));
      case 'nuage': return buildNuage(v, s);
      case 'blindtest': return buildBlindtest(v, s, drawing);
      case 'equipes': return buildEquipes(v, s, drawing);
      case 'classement': {
        if (v.steps && v.step < v.steps) return waiting('Regardez l’écran', 'Le classement se dévoile…', '🏆');
        return v.boardTeams && me.teamRank ? teamRankCard() : rankCard();
      }
      case 'rejoindre': return waiting('Vous êtes dans la salle !', 'Gardez cette page ouverte : la soirée va commencer.', me.avatar);
      case 'video': return waiting('Regardez l’écran', s.title || 'Place au film.', '🎞️');
      case 'audio': return waiting('Ouvrez grand vos oreilles', s.title || '', '🎧');
      default: return waiting('Regardez l’écran', s.title || '', themeIcon());
    }
  }

  function rankCard() {
    if (!me.rank) return waiting('Regardez l’écran', '', '🏆');
    return h('div', { class: 'rank-card' },
      h('p', { class: 'rk-lead', text: 'Votre place' }),
      h('div', { class: 'rk-num' }, h('span', { class: 'gold-text', text: String(me.rank) }), h('sup', { text: me.rank === 1 ? 'er' : 'e' })),
      h('p', { class: 'rk-of', text: `sur ${me.of} participant${me.of > 1 ? 's' : ''}` }),
      h('p', { class: 'rk-pts', text: me.score.toLocaleString('fr-CH') + ' points' }));
  }

  function teamRankCard() {
    const t = me.teamRank;
    return h('div', { class: 'rank-card sq-card sq-' + (me.squad.i % 12) },
      h('p', { class: 'rk-lead', text: 'Votre équipe' }),
      h('p', { class: 'sq-name', text: (me.squad.avatar ? me.squad.avatar + ' ' : '') + me.squad.name }),
      h('div', { class: 'rk-num' }, h('span', { class: 'gold-text', text: String(t.rank) }), h('sup', { text: t.rank === 1 ? 're' : 'e' })),
      h('p', { class: 'rk-of', text: `sur ${t.of} équipes · ${t.score.toLocaleString('fr-CH')} points` }),
      h('p', { class: 'muted', text: `Vous : ${me.rank}${me.rank === 1 ? 'er' : 'e'} sur ${me.of}, ${me.score.toLocaleString('fr-CH')} points` }));
  }

  // formation des équipes
  function buildEquipes(v, s, drawing) {
    if (v.phase === 'intro') return waiting(s.title || 'Formation des équipes', 'Le tirage au sort va vous placer dans une équipe. Regardez l’écran !', '🎲');
    if (drawing) return waiting('Tirage au sort…', 'Regardez l’écran : votre nom va apparaître dans une équipe.', '🎲');
    if (!me.squad) return waiting('Regardez l’écran', 'Les équipes sont faites.', themeIcon());
    vibrate([60, 50, 160]);
    const mates = me.mates || [];
    return h('div', { class: 'sq-card sq-' + (me.squad.i % 12) },
      h('p', { class: 'dr-lead', text: 'Votre équipe' }),
      me.squad.avatar ? h('div', { class: 'sq-emoji', text: me.squad.avatar }) : null,
      h('h2', { class: 'sq-name', text: me.squad.name }),
      mates.length ? h('p', { class: 'muted', text: 'avec' }) : null,
      mates.length ? h('ul', { class: 'sq-mates' }, mates.map((m) => h('li', { text: m }))) : h('p', { class: 'muted', text: 'Vos coéquipiers arrivent…' }),
      h('p', { class: 'muted', text: 'Retrouvez-vous ! Les points de chacun comptent pour l’équipe.' }));
  }

  function qHeader(v, s) {
    return h('div', { class: 'q-head' },
      v.qn ? h('p', { class: 'qn', text: `Question ${v.qn.n} sur ${v.qn.of}` }) : null,
      h('p', { class: 'qtext', text: s.question || '' }),
      v.phase === 'open' ? h('div', { id: 'p-hints', class: 'p-hints' }) : null);
  }
  // les indices arrivent sans redessiner la question (une réponse en cours de frappe reste intacte)
  let hintSeen = { id: null, n: 0 };
  function syncHints() {
    const box = document.getElementById('p-hints');
    if (!box || !view || !view.slide) return;
    const hs = view.phase === 'open' && Array.isArray(view.hints) ? view.hints : [];
    if (box.dataset.n === String(hs.length)) return;
    if (hintSeen.id !== view.slide.id) hintSeen = { id: view.slide.id, n: 0 };
    box.dataset.n = String(hs.length);
    box.textContent = '';
    hs.forEach((t, i) => box.appendChild(h('p', { class: 'p-hint' + (i >= hintSeen.n ? ' new' : '') },
      h('b', { text: (hs.length > 1 ? 'Indice ' + (i + 1) : 'Indice') + ' : ' }), h('span', { text: t }))));
    if (hs.length > hintSeen.n) { vibrate(40); hintSeen.n = hs.length; }
  }

  function buildQcm(v, s) {
    if (s.mode === 'text') return buildQcmText(v, s);
    const wrap = h('div', { class: 'qcm' });
    if (v.phase === 'intro') {
      wrap.append(qHeader(v, s), h('div', { class: 'ready' }, h('span'), h('p', { text: s.media && s.media.kind !== 'image' ? 'Regardez et écoutez bien… les réponses arrivent.' : 'Préparez-vous, les réponses arrivent…' })));
      return wrap;
    }
    const choice = me.choice != null ? me.choice : pending ? pending.choice : null;
    if (v.phase === 'open') {
      if (choice == null) {
        const grid = h('div', { class: 'answers n' + s.answers.length });
        s.answers.forEach((a, i) => {
          const b = h('button', { type: 'button', class: 'ans c-' + i, style: `--i:${i}` }, h('span', { class: 'shp', html: TR.shape(i) }), h('span', { class: 'atxt', text: a.text || TR.SHAPE_NAMES[i] }));
          b.addEventListener('click', () => answer(s, i));
          grid.appendChild(b);
        });
        wrap.append(qHeader(v, s), grid);
      } else {
        wrap.append(h('div', { class: 'sent' },
          h('div', { class: 'sent-tile c-' + choice, html: TR.shape(choice) }),
          h('h2', { text: 'Réponse enregistrée' }),
          h('p', { class: 'sent-txt', text: s.answers[choice] ? s.answers[choice].text : '' }),
          h('p', { class: 'muted', text: 'Le verdict s’affichera ici et sur l’écran.' })));
      }
      return wrap;
    }
    // révélation
    const r = me.result || { missed: true, correct: false, points: 0 };
    const goodIdx = s.answers.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0);
    const goodTxt = goodIdx.map((i) => s.answers[i].text).join(' ou ');
    let cls, title, line;
    if (r.correct) { cls = 'ok'; title = 'Bravo !'; line = r.points ? '+' + r.points.toLocaleString('fr-CH') + ' points' : 'Bonne réponse'; vibrate([60, 50, 90]); }
    else if (r.missed) { cls = 'late'; title = 'Trop tard !'; line = 'La bonne réponse : ' + goodTxt; vibrate(160); }
    else { cls = 'ko'; title = 'Pas cette fois'; line = 'La bonne réponse : ' + goodTxt; vibrate(160); }
    wrap.append(h('div', { class: 'verdict ' + cls },
      h('div', { class: 'v-icon', html: r.correct ? '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' }),
      h('h2', { text: title }),
      h('p', { class: 'v-line', text: line }),
      me.rank ? h('p', { class: 'v-rank', text: `Vous êtes ${ordinal(me.rank)} sur ${me.of}` }) : null));
    return wrap;
  }

  // question à réponse écrite
  function buildQcmText(v, s) {
    const wrap = h('div', { class: 'qcm qt' });
    if (v.phase === 'intro') {
      wrap.append(qHeader(v, s), h('div', { class: 'ready' }, h('span'), h('p', { text: 'Préparez-vous : cette fois, vous écrirez la réponse.' })));
      return wrap;
    }
    const sent = me.text != null ? me.text : pending && pending.slideId === s.id ? pending.text : null;
    if (v.phase === 'open') {
      if (sent == null) {
        const input = h('input', { id: 'w-input', maxlength: '80', placeholder: 'Votre réponse', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Votre réponse' });
        const btn = h('button', { type: 'submit', class: 'btn-gold', text: 'Envoyer' });
        const form = h('form', { class: 'w-form' }, input, btn);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const t = input.value.trim();
          if (!t || pending) return;
          pending = { slideId: s.id, text: t };
          renderBody();
          if (navigator.vibrate) navigator.vibrate(25);
          socket.emit('answer', { slideId: s.id, text: t }, (r) => {
            if (!r || !r.ok) { pending = null; toast((r && r.error) || 'Réponse non envoyée'); }
            renderBody();
          });
        });
        wrap.append(qHeader(v, s), form, h('p', { class: 'muted', text: 'Une seule réponse. Majuscules, accents et petites fautes de frappe sont acceptés.' }));
      } else {
        wrap.append(h('div', { class: 'sent' },
          h('div', { class: 'sent-tile qt-sent', html: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>' }),
          h('h2', { text: 'Réponse envoyée' }),
          h('p', { class: 'sent-txt', text: '« ' + sent + ' »' }),
          h('p', { class: 'muted', text: 'Le verdict s’affichera ici et sur l’écran.' })));
      }
      return wrap;
    }
    const r = me.result || { missed: true, correct: false, points: 0 };
    const good = s.answer || '';
    let cls, title, line;
    if (r.correct) { cls = 'ok'; title = 'Bravo !'; line = r.points ? '+' + r.points.toLocaleString('fr-CH') + ' points' : 'Bonne réponse'; vibrate([60, 50, 90]); }
    else if (r.missed) { cls = 'late'; title = 'Trop tard !'; line = 'La bonne réponse : ' + good; vibrate(160); }
    else { cls = 'ko'; title = 'Pas cette fois'; line = 'La bonne réponse : ' + good; vibrate(160); }
    wrap.append(h('div', { class: 'verdict ' + cls },
      h('div', { class: 'v-icon', html: r.correct ? '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' }),
      h('h2', { text: title }),
      h('p', { class: 'v-line', text: line }),
      me.text ? h('p', { class: 'muted', text: 'Vous avez écrit : « ' + me.text + ' »' }) : null,
      me.rank ? h('p', { class: 'v-rank', text: `Vous êtes ${ordinal(me.rank)} sur ${me.of}` }) : null));
    return wrap;
  }

  function answer(s, i) {
    if (pending) return;
    pending = { slideId: s.id, choice: i };
    renderBody();
    if (navigator.vibrate) navigator.vibrate(25);
    socket.emit('answer', { slideId: s.id, choice: i }, (r) => {
      if (!r || !r.ok) { pending = null; toast((r && r.error) || 'Réponse non enregistrée'); }
      renderBody();
    });
  }

  function buildVote(v, s, suspense, o = {}) {
    const options = o.options || s.nominees;
    const wrap = h('div', { class: 'vote' }, h('p', { class: 'v-cat gold-text', text: s.title || 'Prix du public' }));
    if (v.phase === 'reveal') {
      if (suspense) { wrap.append(waiting('L’enveloppe s’ouvre…', 'Les yeux sur l’écran !', '✉️')); return wrap; }
      const w = (v.results && v.results.winners) || [];
      const names = w.map((i) => options[i] && options[i].name).filter(Boolean);
      const films = w.map((i) => options[i] && TR.film(options[i].film)).filter(Boolean);
      wrap.append(h('div', { class: 'winner' },
        h('p', { class: 'w-lead', text: (o.lead || 'Le prix est attribué à') + (names.length > 1 ? ' (ex æquo)' : '') }),
        h('h2', { class: 'w-name', text: names.join(' & ') || 'Personne… aucun vote !' }),
        films.length ? h('p', { class: 'w-film', text: films.join(' & ') }) : null,
        me.vote != null ? h('p', { class: 'muted', text: w.includes(me.vote) ? 'Vous aviez vu juste !' : 'Vous aviez voté pour ' + (options[me.vote] ? options[me.vote].name : '…') }) : null));
      return wrap;
    }
    // nommés annoncés un par un : le téléphone suit l'écran
    const shown = !o.options && s.type === 'vote' && s.oneByOne !== false && v.phase === 'intro' ? Math.min(options.length, v.step || 0) : options.length;
    if (!shown) { wrap.append(waiting(s.question || 'Les nommés sont…', 'Regardez l’écran : les nommés arrivent !', '✉️')); return wrap; }
    const q = o.question !== undefined ? o.question : s.question;
    if (q) wrap.append(h('p', { class: 'v-q', text: q }));
    const open = v.phase === 'open';
    const list = h('div', { class: 'noms' });
    const pics = options.slice(0, shown).map((n, i) => ({ i, src: n.image, name: n.name, film: n.film ? TR.film(n.film) : '' })).filter((x) => x.src);
    options.slice(0, shown).forEach((n, i) => {
      const sel = me.vote === i;
      const b = h('button', { type: 'button', class: 'nom' + (sel ? ' sel' : '') + (!open ? ' locked' : ''), 'aria-pressed': sel ? 'true' : 'false' },
        n.image ? zoomThumb(h('span', { class: 'n-img', style: 'background-image:url(' + JSON.stringify(n.image) + ')' }), pics, pics.findIndex((x) => x.i === i), s.id) : h('span', { class: 'n-ini', text: TR.initial(n.name) }),
        h('span', { class: 'n-name' }, n.name || '…', n.film ? h('small', { class: 'n-film', text: TR.film(n.film) }) : null),
        h('span', { class: 'n-check', html: '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' }));
      if (open) b.addEventListener('click', () => {
        if (navigator.vibrate) navigator.vibrate(25);
        socket.emit('answer', { slideId: s.id, choice: i }, (r) => { if (!r || !r.ok) toast((r && r.error) || 'Vote non enregistré'); });
        me.vote = i; bodyKey = null; renderBody();
      });
      list.appendChild(b);
    });
    wrap.append(list);
    if (pics.length) wrap.append(h('p', { class: 'v-zoom-note', text: pics.length > 1 ? '🔍 Touchez une affiche pour la voir en grand' : '🔍 Touchez l’affiche pour la voir en grand' }));
    const note = v.phase === 'intro' ? (o.introNote || 'Le vote va s’ouvrir dans un instant…') : open ? (me.vote != null ? 'Vote enregistré. Vous pouvez changer d’avis jusqu’à la clôture.' : 'Touchez un nom pour voter.') : 'Les votes sont clos. Suspense…';
    wrap.append(h('p', { class: 'v-note' + (open && me.vote != null ? ' done' : ''), text: note }));
    return wrap;
  }

  function buildPrix(v, s, suspense) {
    const n = s.laureates.length;
    const step = v.step || 0;
    const voting = s.vote && n >= 2;
    if (v.phase === 'intro' && step === 0) return waiting(s.title || 'Remise de prix', 'Regardez l’écran : place aux lauréats !', '🏆');
    if (v.phase === 'intro' && step <= n) {
      const l = s.laureates[step - 1] || {};
      return h('div', { class: 'laureate' },
        h('p', { class: 'v-cat gold-text', text: s.title || '' }),
        l.image ? zoomThumb(h('div', { class: 'l-photo', style: 'background-image:url(' + JSON.stringify(l.image) + ')' }), [{ src: l.image, name: l.name, film: l.film ? TR.film(l.film) : '' }], 0, s.id) : h('div', { class: 'spot-icon' }, h('span', { text: '🏆' })),
        h('h2', { class: 'l-name', text: l.name || '…' }),
        l.film ? h('p', { class: 'l-film', text: TR.film(l.film) }) : null,
        l.text ? h('p', { class: 'l-text', text: l.text }) : null,
        n > 1 ? h('p', { class: 'muted', text: `Lauréat ${step} sur ${n}` }) : null);
    }
    return buildVote(v, s, suspense, {
      options: s.laureates,
      question: v.phase === 'intro' ? (s.subtitle || (n > 1 ? 'Les lauréats' : 'Le lauréat')) : 'Votez pour votre lauréat préféré',
      introNote: voting ? 'Le vote du public va s’ouvrir dans un instant…' : 'Bravo aux lauréats !',
      lead: s.title || 'Le prix est attribué à',
    });
  }

  function teamBlock(i, name, members, mine) {
    return h('div', { class: 'team t' + i + (mine ? ' mine' : '') },
      h('div', { class: 'team-head', text: name }),
      h('div', { class: 'team-list', text: (members || []).map((m) => m.name).join(', ') || '—' }));
  }
  function mates(list) {
    const others = (list || []).filter((m) => m.name !== me.name).map((m) => m.name);
    if (!others.length) return 'Vous êtes seul·e dans cette équipe.';
    return 'Avec ' + (others.length > 12 ? others.slice(0, 12).join(', ') + ` et ${others.length - 12} autres` : others.join(', '));
  }
  function buildScene(v, s, drawing) {
    const names = s.teams;
    const t = v.teams;
    const mine = me.team;
    if (v.phase === 'intro') return waiting(s.title || 'Activité sur scène', 'Regardez l’écran : place à la scène !', '🎭');
    if (v.phase === 'draw') {
      if (drawing) return waiting('Tirage au sort…', 'Qui va monter sur scène ?', '🎲');
      if (mine != null) {
        vibrate([80, 60, 80, 60, 160]);
        return h('div', { class: 'drawn t' + mine },
          h('p', { class: 'dr-lead', text: 'Vous êtes dans l’équipe' }),
          h('h2', { class: 'dr-team', text: names[mine] }),
          s.perTeam > 0 ? h('p', { class: 'dr-go', text: 'Montez sur scène !' }) : null,
          h('p', { class: 'muted', text: mates(t && t[mine]) }));
      }
      return h('div', { class: 'scene-teams' },
        h('p', { class: 'v-cat gold-text', text: s.perTeam > 0 ? 'Pas tiré au sort cette fois' : 'Les équipes' }),
        s.perTeam > 0 ? h('p', { class: 'v-q', text: 'Encouragez les équipes !' }) : null,
        teamBlock(0, names[0], t && t[0]), teamBlock(1, names[1], t && t[1]));
    }
    if (v.phase === 'activity') {
      return h('div', { class: 'scene-act' },
        h('p', { class: 'v-cat gold-text', text: s.title || 'Activité sur scène' }),
        s.text ? h('p', { class: 'l-text', text: s.text }) : null,
        mine != null ? h('div', { class: 'my-team t' + mine, text: 'Votre équipe : ' + names[mine] }) : null,
        t ? h('div', { class: 'scene-teams' }, teamBlock(0, names[0], t[0], mine === 0), teamBlock(1, names[1], t[1], mine === 1)) : null);
    }
    if (v.phase === 'judge') return waiting('Le jury délibère…', 'Et la victoire revient à…', '⚖️');
    if (v.phase === 'open' || v.phase === 'closed') {
      const open = v.phase === 'open';
      const wrap = h('div', { class: 'scene-vote' }, h('p', { class: 'v-cat gold-text', text: s.title || 'Activité sur scène' }), h('p', { class: 'v-q', text: 'Quelle équipe a gagné ?' }));
      [0, 1].forEach((i) => {
        const sel = me.vote === i;
        const b = h('button', { type: 'button', class: 'team-vote t' + i + (sel ? ' sel' : ''), disabled: open ? null : '', 'aria-pressed': sel ? 'true' : 'false' },
          h('span', { class: 'tv-name', text: names[i] }), h('span', { class: 'tv-list', text: ((t && t[i]) || []).map((m) => m.name).join(', ') }),
          h('span', { class: 'n-check', html: '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' }));
        if (open) b.addEventListener('click', () => {
          if (navigator.vibrate) navigator.vibrate(25);
          socket.emit('answer', { slideId: s.id, choice: i }, (r) => { if (!r || !r.ok) toast((r && r.error) || 'Vote non enregistré'); });
          me.vote = i; bodyKey = null; renderBody();
        });
        wrap.appendChild(b);
      });
      wrap.appendChild(h('p', { class: 'v-note' + (open && me.vote != null ? ' done' : ''), text: open ? (me.vote != null ? 'Vote enregistré. Vous pouvez changer d’avis jusqu’à la clôture.' : 'Touchez une équipe pour voter.') : 'Les votes sont clos. Suspense…' }));
      return wrap;
    }
    // victoire
    const w = v.winner || [];
    const tie = w.length > 1;
    if (me.won) vibrate([60, 50, 60, 50, 200]);
    return h('div', { class: 'winner' },
      h('p', { class: 'w-lead', text: tie ? 'Égalité parfaite' : 'Victoire de' }),
      h('h2', { class: 'w-name', text: tie ? names.join(' & ') : names[w[0] || 0] }),
      me.won ? h('p', { class: 'dr-go', text: 'Bravo, votre équipe a gagné !' + (s.points ? ` +${s.points.toLocaleString('fr-CH')} points` : '') }) : mine != null ? h('p', { class: 'muted', text: 'Ce sera pour la prochaine fois !' }) : null);
  }

  // grand final
  function buildFinal(v, s) {
    const pod = v.podium || [];
    const stars = v.finalBy === 'stars';
    const lbl = (t) => (t ? (t.avatar ? t.avatar + ' ' : '') + t.name : '');
    const ord = (n) => (n === 1 ? '1re' : n + 'e');
    const place = me.finalPlace;
    const mine = stars ? 'Vous terminez' : 'Votre équipe termine';
    switch (v.phase) {
      case 'intro': return waiting(s.title || (stars ? 'Le palmarès' : 'L’Oscar de la meilleure équipe'), 'Le podium de la soirée arrive. Regardez l’écran !', '🏆');
      case 'p3': case 'p2': {
        if (place) {
          vibrate([60, 40, 120]);
          return h('div', { class: 'drawn' }, h('p', { class: 'dr-lead', text: stars ? 'Vous êtes sur le podium !' : 'Votre équipe est sur le podium !' }),
            h('h2', { class: 'dr-team', text: ord(place) + ' place' }), h('p', { class: 'dr-go', text: lbl(pod[place - 1]) }));
        }
        return h('div', { class: 'scene-teams' }, h('p', { class: 'v-cat gold-text', text: 'Le podium' }),
          ...[3, 2].map((k) => (pod[k - 1] ? h('p', { class: 'v-q', text: ord(k) + ' : ' + lbl(pod[k - 1]) }) : null)),
          h('p', { class: 'muted', text: 'Qui sera premier ? Regardez l’écran !' }));
      }
      case 'drum': return waiting('Roulement de tambour…', stars ? 'Et la grande gagnante de la soirée est…' : 'Et l’Oscar de la meilleure équipe revient à…', '🥁');
      case 'p1':
        if (me.finalWinner) vibrate([80, 60, 80, 60, 300]);
        return h('div', { class: 'winner' },
          h('p', { class: 'w-lead', text: me.finalWinner ? 'Victoire !' : 'L’Oscar revient à' }),
          h('h2', { class: 'w-name', text: lbl(pod[0]) }),
          me.finalWinner ? h('p', { class: 'dr-go', text: stars ? 'Bravo, vous avez gagné !' : 'Bravo, votre équipe a gagné !' }) : place ? h('p', { class: 'muted', text: `${mine} ${ord(place)}.` }) : null);
      case 'stage':
        if (me.finalWinner) {
          vibrate([80, 60, 80, 60, 300]);
          return h('div', { class: 'drawn' }, h('p', { class: 'dr-lead', text: 'Bravo !' }), h('h2', { class: 'dr-team', text: 'Montez sur scène !' }),
            h('p', { class: 'dr-go', text: 'Venez chercher votre récompense' + (s.prize ? ' : ' + s.prize : '') + '.' }));
        }
        return waiting('Applaudissez ' + lbl(pod[0]) + ' !', s.prize ? 'Récompense : ' + s.prize : 'Les gagnants montent sur scène.', '👏');
      case 'black':
        return waiting('Chut…', 'Les lumières s’éteignent…', '🌙');
      case 'curtain':
        return h('div', { class: 'sent fin-dance' }, h('div', { class: 'fin-emoji', text: '💃🕺' }),
          h('h2', { text: s.curtainText || 'Place à la danse !' }),
          h('p', { class: 'sent-txt', text: 'Merci d’avoir joué !' }),
          place ? h('p', { class: 'muted', text: `${mine} ${ord(place)}.` }) : null);
      default: return waiting(s.title || 'Le palmarès', '', '🏆');
    }
  }

  // duel d'équipes
  const teamLabel = (x) => (x ? (x.avatar ? x.avatar + ' ' : '') + x.name : '?');
  function duelBlock(v, i, mine, showPicks) {
    const x = v.sides[i];
    const picks = (v.picks && v.picks[i]) || [];
    return h('div', { class: 'team sq-' + (x.i % 12) + (mine ? ' mine' : '') },
      h('div', { class: 'team-head', text: teamLabel(x) }),
      showPicks ? h('div', { class: 'team-list', text: picks.length ? 'Sur scène : ' + picks.map((m) => m.name).join(', ') : '—' }) : null);
  }
  const duelCount = () => h('div', { class: 'ent-count duel-count', id: 'duel-count' });
  function buildDuel(v, s, drawing) {
    const name = s.title || 'Duel sur scène';
    const sides = v.sides || [];
    const mine = me.duelSide;
    if (v.phase === 'intro' || sides.length < 2) return waiting(name, 'Deux équipes vont s’affronter sur scène. Regardez l’écran !', '⚔️');
    const versus = () => h('div', { class: 'duel-versus' }, duelBlock(v, 0, mine === 0, v.phase !== 'teams'), h('p', { class: 'duel-vs', text: 'contre' }), duelBlock(v, 1, mine === 1, v.phase !== 'teams'));
    if (v.phase === 'teams') {
      if (drawing) return waiting('Tirage au sort…', 'Quelles équipes vont s’affronter ?', '🎲');
      if (mine != null) {
        vibrate([80, 60, 160]);
        return h('div', { class: 'drawn sq-' + (sides[mine].i % 12) },
          h('p', { class: 'dr-lead', text: 'Votre équipe est tirée au sort !' }),
          h('h2', { class: 'dr-team', text: teamLabel(sides[mine]) }),
          h('p', { class: 'dr-go', text: 'contre ' + teamLabel(sides[1 - mine]) }),
          h('p', { class: 'muted', text: s.perTeam > 1 ? `${s.perTeam} stars de votre équipe vont être tirées au sort pour monter sur scène.` : 'Une star de votre équipe va être tirée au sort pour monter sur scène.' }));
      }
      return h('div', { class: 'scene-teams' }, h('p', { class: 'v-cat gold-text', text: name }), h('p', { class: 'v-q', text: 'Le duel :' }), versus());
    }
    if (v.phase === 'players') {
      if (drawing) return waiting('Tirage au sort…', 'Qui va monter sur scène ?', '🎲');
      if (me.onStage) {
        vibrate([80, 60, 80, 60, 160]);
        const mates = ((v.picks && v.picks[mine]) || []).filter((m) => m.name !== me.name).map((m) => m.name);
        return h('div', { class: 'drawn sq-' + (sides[mine].i % 12) },
          h('p', { class: 'dr-lead', text: 'Tirage au sort' }),
          h('h2', { class: 'dr-team', text: 'C’est vous !' }),
          h('p', { class: 'dr-go', text: 'Montez sur scène pour représenter ' + teamLabel(sides[mine]) + '.' }),
          mates.length ? h('p', { class: 'muted', text: 'Avec ' + mates.join(', ') }) : null);
      }
      return h('div', { class: 'scene-teams' },
        h('p', { class: 'v-cat gold-text', text: name }),
        h('p', { class: 'v-q', text: mine != null ? 'Encouragez votre équipe !' : 'Sur scène :' }),
        versus());
    }
    if (v.phase === 'activity') {
      const wrap = me.onStage
        ? h('div', { class: 'drawn sq-' + (sides[mine].i % 12) + ' duel-me' },
          h('h2', { class: 'dr-team', text: 'À vous de jouer !' }),
          s.text ? h('p', { class: 'l-text', text: s.text }) : null)
        : h('div', { class: 'scene-act' },
          h('p', { class: 'v-cat gold-text', text: name }),
          s.text ? h('p', { class: 'l-text', text: s.text }) : null,
          versus());
      if (v.timer) wrap.append(duelCount(), h('p', { class: 'ent-status', id: 'duel-status' }));
      return wrap;
    }
    if (v.phase === 'judge') return waiting('Le jury délibère…', 'Et la victoire revient à…', '⚖️');
    // victoire
    const w = v.winner || [];
    const tie = w.length > 1;
    if (me.won) vibrate([60, 50, 60, 50, 200]);
    return h('div', { class: 'winner' },
      h('p', { class: 'w-lead', text: tie ? 'Égalité parfaite' : 'Victoire de' }),
      h('h2', { class: 'w-name', text: tie ? teamLabel(sides[0]) + ' & ' + teamLabel(sides[1]) : teamLabel(sides[w[0] || 0]) }),
      me.won ? h('p', { class: 'dr-go', text: (tie ? 'Égalité : votre équipe marque aussi des points !' : 'Bravo, votre équipe a gagné !') + (s.points ? ` +${s.points.toLocaleString('fr-CH')} points pour chaque star de l’équipe` : '') }) : mine != null ? h('p', { class: 'muted', text: 'Ce sera pour la prochaine fois !' }) : null);
  }

  // battle de danse : choisir le danseur de son équipe, puis voter (et encourager) pendant la battle
  function buildDance(v, s) {
    const name = s.title || 'Battle de danse';
    const el = h('div', { class: 'dance' });
    let sig = null, wake = null, localVote, localPick, localVol, lastTap = 0, openBuilt = null;
    const D = () => (me && me.danse) || {};
    const sideOf = (k) => (v.sides || [])[k];
    const sq = (k) => (sideOf(k) ? ' sq-' + (sideOf(k).i % 12) : '');
    const dancer = (k) => (v.dancers || [])[k];
    function later(at) { clearTimeout(wake); const ms = at - (Date.now() + offset); if (ms > 0) wake = setTimeout(() => { sig = null; upd(); }, ms + 80); }
    // petit emoji qui s'envole sous le doigt
    function pop(x, y, ch) {
      const e = h('span', { class: 'da-pop', text: ch });
      e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 90) + 'px');
      document.body.appendChild(e);
      setTimeout(() => e.remove(), 1000);
    }
    const CHEERS = ['❤️', '🔥', '👏', '✨', '💃', '🕺', '🎉'];
    function versus() {
      const idx = (v.sides || [0, 1]).map((_, k) => k);
      return h('div', { class: 'duel-versus' + (idx.length > 2 ? ' many' : '') },
        idx.map((k) => h('div', { class: 'team' + sq(k) + (D().side === k ? ' mine' : '') },
          h('div', { class: 'team-head', text: teamLabel(sideOf(k)) }),
          dancer(k) ? h('div', { class: 'team-list', text: (dancer(k).avatar ? dancer(k).avatar + ' ' : '') + dancer(k).name }) : null))
          .reduce((acc, x, i) => (i ? acc.concat([h('p', { class: 'duel-vs', text: 'contre' }), x]) : [x]), []));
    }
    // une étape (sauf la battle) : reconstruite seulement quand ce qu'elle montre change
    function page() {
      const d = D(), ph = v.phase, now = Date.now() + offset;
      const solo = s.pick !== 'teams';
      const nw = ['Deux', 'Deux', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit'][Math.max(2, Math.min(8, v.danceN || 2))];
      if (ph === 'intro' && solo) {
        const vol = localVol !== undefined ? localVol : d.volunteer;
        const answer = (yes) => {
          localVol = yes; sig = null; upd(); vibrate(yes ? [40, 40, 80] : 20);
          socket.emit('dance', { slideId: s.id, volunteer: yes }, (r) => { if (!r || !r.ok) { toast((r && r.error) || 'Réponse non enregistrée'); localVol = undefined; sig = null; upd(); } });
        };
        const btn = (txt, cls, yes) => { const b = h('button', { type: 'button', class: cls, text: txt }); b.addEventListener('click', () => answer(yes)); return b; };
        if (vol === true) return h('div', { class: 'da-ask on' },
          h('div', { class: 'spot-icon' }, h('span', { text: '🙋' })),
          h('h2', { class: 'da-q', text: 'Vous êtes volontaire !' }),
          h('p', { class: 'muted', text: `La régie choisit les ${nw.toLowerCase()} danseurs… Regardez l’écran : si c’est vous, votre téléphone vous préviendra.` }),
          btn('Finalement, non merci', 'da-ask-no ghost', false));
        if (vol === false) return h('div', { class: 'da-ask' },
          h('div', { class: 'spot-icon' }, h('span', { text: '📱' })),
          h('h2', { class: 'da-q', text: 'Pas de souci !' }),
          h('p', { class: 'muted', text: 'Vous voterez pour votre danseur préféré pendant la battle.' }),
          btn('Finalement, je veux danser 🙋', 'da-ask-no ghost', true));
        return h('div', { class: 'da-ask' },
          h('div', { class: 'spot-icon' }, h('span', { text: '💃' })),
          h('p', { class: 'v-cat gold-text', text: name }),
          h('h2', { class: 'da-q', text: 'Voulez-vous monter sur scène pour danser ?' }),
          btn('🙋 Oui, je veux danser !', 'da-ask-yes', true),
          btn('Non merci, je vote', 'da-ask-no', false),
          h('p', { class: 'muted', text: `${nw} danseurs seront choisis parmi les volontaires. Toute la salle votera ensuite pour son préféré.` }));
      }
      if (ph === 'intro' || !v.sides) return waiting(name, solo ? `${nw} volontaires vont danser sur scène, et c’est vous qui votez ! Regardez l’écran.` : 'Deux équipes vont être tirées au sort pour une battle de danse. Regardez l’écran !', '💃');
      if (ph === 'teams') {
        if (v.drawAt && now < v.drawAt + v.drawMs) { later(v.drawAt + v.drawMs); return waiting('Tirage au sort…', 'Quelles équipes vont danser ?', '🎲'); }
        if (d.side != null) {
          vibrate([80, 60, 160]);
          return h('div', { class: 'drawn' + sq(d.side) },
            h('p', { class: 'dr-lead', text: 'Votre équipe est tirée au sort !' }),
            h('h2', { class: 'dr-team', text: teamLabel(sideOf(d.side)) }),
            h('p', { class: 'dr-go', text: 'contre ' + teamLabel(sideOf(1 - d.side)) }),
            h('p', { class: 'muted', text: 'Dans un instant, choisissez ensemble qui monte sur scène pour danser.' }));
        }
        return h('div', { class: 'scene-teams' }, h('p', { class: 'v-cat gold-text', text: name }), h('p', { class: 'v-q', text: 'La battle :' }), versus());
      }
      if (ph === 'choose') {
        if (d.side == null) return waiting('Qui va danser ?', `${teamLabel(sideOf(0))} et ${teamLabel(sideOf(1))} choisissent leur danseur…`, '🙋');
        const pick = localPick !== undefined ? localPick : d.pick;
        const list = h('div', { class: 'da-mates' }, (d.mates || []).map((m) => {
          const b = h('button', { type: 'button', class: 'da-mate' + (pick === m.id ? ' on' : '') },
            h('i', { text: m.avatar || '★' }), h('span', { text: m.name + (m.name === me.name ? ' (vous)' : '') }), h('b', { text: m.n ? String(m.n) : '' }));
          b.addEventListener('click', () => {
            localPick = m.id; sig = null; upd();
            vibrate(20);
            socket.emit('dance', { slideId: s.id, pick: m.id }, (r) => { if (!r || !r.ok) { toast((r && r.error) || 'Choix non enregistré'); localPick = undefined; sig = null; upd(); } });
          });
          return b;
        }));
        return h('div', { class: 'da-choose' + sq(d.side) },
          h('p', { class: 'dr-lead', text: 'Votre équipe est en scène !' }),
          h('h2', { class: 'da-q', text: 'Qui envoyez-vous danser ?' }),
          d.forced ? h('p', { class: 'da-forced', text: `La régie a choisi : ${d.forced}` }) : null,
          list,
          h('p', { class: 'muted', text: 'Le plus désigné par l’équipe montera sur scène. Vous pouvez changer d’avis jusqu’à la validation.' }));
      }
      if (ph === 'face') {
        if (v.picksAt && now < v.picksAt + v.picksMs) { later(v.picksAt + v.picksMs); return waiting('Roulement de tambour…', 'Qui va danser ?', '🥁'); }
        if (d.dancer != null) {
          vibrate([80, 60, 80, 60, 200]);
          return h('div', { class: 'drawn' + sq(d.dancer) },
            h('p', { class: 'dr-lead', text: 'Battle de danse' }),
            h('h2', { class: 'dr-team', text: 'C’est vous ! 💃' }),
            h('p', { class: 'dr-go', text: 'Montez sur scène pour danser pour ' + teamLabel(sideOf(d.dancer)) + ' !' }),
            h('p', { class: 'muted', text: 'Face à vous : ' + (v.dancers || []).filter((_, k) => k !== d.dancer).map((x) => (x ? x.name : '?')).join(', ') }));
        }
        return h('div', { class: 'scene-teams' }, h('p', { class: 'v-cat gold-text', text: name }), h('p', { class: 'v-q', text: d.side != null ? 'Encouragez votre danseur !' : 'Sur scène :' }), versus());
      }
      if (ph === 'video') {
        return d.dancer != null ? waiting('Mémorisez la chorégraphie !', 'Regardez l’écran : c’est à vous juste après.', '🎬')
          : waiting('Regardez bien la chorégraphie', 'Le vote s’ouvre dès que la battle commence.', '🎬');
      }
      if (ph === 'reveal') {
        const r = v.result || { winner: [], votes: [0, 0] };
        const tie = r.winner.length > 1;
        if (d.won) vibrate([60, 50, 60, 50, 200]);
        const voted = d.vote;
        return h('div', { class: 'winner' },
          h('p', { class: 'w-lead', text: tie ? 'Égalité parfaite !' : 'La salle a choisi' }),
          h('h2', { class: 'w-name', text: tie ? r.winner.map((k) => (dancer(k) || {}).name || '?').join(' & ') : teamLabel(dancer(r.winner[0])) }),
          h('p', { class: 'muted', text: r.votes.length > 2 ? r.votes.map((n, k) => `${(dancer(k) || {}).name || '?'} : ${n}`).join(' · ') : `${r.votes[0]} voix contre ${r.votes[1]}` }),
          voted != null ? h('p', { class: 'da-myvote', text: (r.winner.includes(voted) ? '✓ ' : '') + 'Vous aviez voté pour ' + ((dancer(voted) || {}).name || '?') }) : null,
          solo ? (d.won ? h('p', { class: 'dr-go', text: (tie ? 'Égalité : vous marquez aussi des points !' : 'Bravo, la salle vous a choisi !') + (d.gain ? ` +${d.gain.toLocaleString('fr-CH')} points` : '') }) : d.dancer != null ? h('p', { class: 'muted', text: 'Merci pour le spectacle ! Ce sera pour la prochaine fois.' }) : null)
          : d.won ? h('p', { class: 'dr-go', text: (tie ? 'Égalité : votre équipe marque aussi des points !' : 'Bravo, votre équipe a gagné !') + (d.gain ? ` +${d.gain.toLocaleString('fr-CH')} points pour chaque star de l’équipe` : '') }) : d.side != null ? h('p', { class: 'muted', text: 'Ce sera pour la prochaine fois !' }) : null);
      }
      return null;
    }
    // la battle : deux grandes cartes, toucher = voter puis encourager
    let cardsEl = [], timeEl = null, hintEl = null;
    function buildOpen() {
      const d = D();
      if (d.dancer != null) {
        vibrate([100, 60, 200]);
        timeEl = h('p', { class: 'da-time' });
        return h('div', { class: 'da-open me-dancer' + sq(d.dancer) }, timeEl, h('div', { class: 'drawn' + sq(d.dancer) },
          h('h2', { class: 'dr-team', text: 'Dansez ! 💃' }),
          h('p', { class: 'dr-go', text: 'Toute la salle vote en ce moment…' })));
      }
      const can = !!d.canVote;
      const all = (v.dancers || [0, 1]).map((_, k) => k);
      const ks = can || d.side == null ? all : [d.side];
      timeEl = h('p', { class: 'da-time' });
      hintEl = h('p', { class: 'da-hint' });
      cardsEl = [null, null];
      const box = h('div', { class: 'da-cards n' + ks.length });
      for (const k of ks) {
        const x = dancer(k) || {};
        const tag = h('span', { class: 'da-tag', text: '✓ Votre vote' });
        const b = h('button', { type: 'button', class: 'da-big' + sq(k) }, h('i', { text: x.avatar || '★' }), h('b', { text: x.name || '?' }), h('small', { text: teamLabel(sideOf(k)) }), tag);
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(k, e, can); });
        cardsEl[k] = b;
        box.appendChild(b);
      }
      return h('div', { class: 'da-open' }, timeEl,
        h('p', { class: 'da-q', text: can ? 'Votre danseur préféré ?' : 'Encouragez ' + ((dancer(d.side) || {}).name || 'votre danseur') + ' !' }),
        box, hintEl);
    }
    function tap(k, e, can) {
      const now = Date.now();
      pop(e.clientX, e.clientY, CHEERS[(Math.random() * CHEERS.length) | 0]);
      const cur = localVote !== undefined ? localVote : D().vote;
      if (can && cur !== k) {
        localVote = k; marks(); vibrate(25);
        socket.emit('dance', { slideId: s.id, vote: true, side: k }, (r) => { if (!r || !r.ok) { toast((r && r.error) || 'Vote non enregistré'); localVote = undefined; marks(); } });
        return;
      }
      if (now - lastTap < 150) return;
      lastTap = now;
      vibrate(10);
      socket.emit('dance', { slideId: s.id, side: k });
    }
    function marks() {
      const d = D();
      const cur = localVote !== undefined ? localVote : d.vote;
      cardsEl.forEach((b, k) => { if (b) b.classList.toggle('on', cur === k); });
      if (hintEl) hintEl.textContent = d.dancer != null ? '' : !d.canVote ? 'Votre équipe est en scène : c’est le reste de la salle qui vote. Touchez autant que vous voulez pour l’encourager ! 🔥'
        : cur == null ? 'Touchez votre favori pour voter.' : 'Touchez encore pour l’encourager ! Vous pouvez changer d’avis jusqu’à la fin.';
    }
    function clock() {
      if (!timeEl || !v.endsAt) return;
      const left = Math.max(0, v.endsAt - (Date.now() + offset));
      const sec = Math.ceil(left / 1000);
      timeEl.textContent = left > 0 ? '⏱ ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') : 'Coupez !';
      timeEl.classList.toggle('final', left > 0 && left <= 10000);
    }
    const clk = setInterval(clock, 250);
    function upd() {
      if (v.phase === 'open') {
        const key = JSON.stringify([D().dancer, D().canVote, D().side, v.dancers]);
        if (openBuilt !== key) { openBuilt = key; el.textContent = ''; el.appendChild(buildOpen()); }
        if (D().vote === localVote) localVote = undefined;
        marks(); clock();
        return;
      }
      openBuilt = null; cardsEl = []; timeEl = null; hintEl = null;
      const d = D();
      if (v.phase === 'choose' && d.pick === localPick) localPick = undefined;
      if (d.volunteer === localVol) localVol = undefined;
      const k = JSON.stringify([v.phase, v.sides, v.drawAt, v.picksAt, v.dancers, v.result, d, localPick, (v.drawAt && Date.now() + offset < v.drawAt + v.drawMs), (v.picksAt && Date.now() + offset < v.picksAt + v.picksMs)]);
      if (k === sig) return;
      sig = k;
      el.textContent = '';
      const n = page();
      if (n) el.appendChild(n);
    }
    return {
      el,
      update(nv) { v = nv; upd(); },
      destroy() { clearTimeout(wake); clearInterval(clk); },
    };
  }

  function buildNuage(v, s) {
    const wrap = h('div', { class: 'nuage' }, h('p', { class: 'qtext', text: s.question || '' }));
    const mine = me.words || [];
    const left = s.maxWords - mine.length;
    if (v.phase === 'intro') { wrap.append(h('div', { class: 'ready' }, h('span'), h('p', { text: 'Préparez vos mots…' }))); return wrap; }
    if (v.phase === 'open' && left > 0) {
      const input = h('input', { id: 'w-input', maxlength: '30', placeholder: 'Votre mot', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'send' });
      const btn = h('button', { type: 'submit', class: 'btn-gold', text: 'Envoyer' });
      const form = h('form', { class: 'w-form' }, input, btn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const w = input.value.trim();
        if (!w) return;
        btn.disabled = true;
        socket.emit('answer', { slideId: s.id, word: w }, (r) => {
          btn.disabled = false;
          if (!r || !r.ok) { toast((r && r.error) || 'Mot non envoyé'); return; }
          input.value = '';
        });
      });
      wrap.append(form, h('p', { class: 'muted', text: left === 1 ? 'Encore 1 mot possible' : `Encore ${left} mots possibles` }));
    } else {
      wrap.append(h('p', { class: 'w-done', text: v.phase === 'open' ? 'Merci ! Vos mots sont à l’écran.' : 'Les envois sont terminés.' }));
    }
    if (mine.length) wrap.append(h('div', { class: 'mine' }, mine.map((w) => h('span', { text: w }))));
    return wrap;
  }

  // ------------------------------------------------------------ blind test sur scène
  function secretCard(title) {
    return h('div', { class: 'bt-secret' },
      h('p', { class: 'bt-secret-lead', text: 'Vous jouez la musique de' }),
      h('h3', { class: 'bt-secret-title', text: title }),
      h('p', { class: 'bt-secret-note', text: 'Chut, c’est secret ! Ne montrez pas votre écran.' }));
  }
  function buildBlindtest(v, s, drawing) {
    const name = s.title || 'Blind test sur scène';
    const p = v.performer;
    if (v.phase === 'intro') return waiting(name, s.text || 'Un groupe va jouer une musique de film. À vous de deviner le titre !', '🎵');
    if (v.phase === 'draw') {
      if (drawing) return waiting('Tirage au sort…', 'Qui va monter sur scène ?', '🎲');
      if (me.performer) {
        vibrate([80, 60, 80, 60, 160]);
        const team = p && p.team;
        return h('div', { class: 'drawn t0' },
          h('p', { class: 'dr-lead', text: team ? 'Votre équipe est tirée au sort !' : 'Tiré au sort !' }),
          h('h2', { class: 'dr-team', text: 'C’est à vous !' }),
          h('p', { class: 'dr-go', text: team ? 'Montez sur scène avec votre équipe et jouez une musique de film.' : 'Montez sur scène et jouez une musique de film.' }),
          me.secret ? secretCard(me.secret) : h('p', { class: 'muted', text: 'La régie vous dit quel film jouer.' }));
      }
      return waiting(p ? (p.team ? 'Sur scène : ' + p.name : p.name + ' monte sur scène') : 'Personne n’a été tiré au sort', 'Préparez-vous : il faudra deviner le titre du film !', (p && p.avatar) || '🎵');
    }
    if (v.phase === 'open') {
      if (me.performer) {
        return h('div', { class: 'drawn t0 bt-playing' },
          h('h2', { class: 'dr-team', text: 'À vous de jouer !' }),
          h('p', { class: 'dr-go', text: 'La salle tape ses propositions. Le premier qui trouve vous fait gagner des points' + (s.playerPoints ? ` (+${s.playerPoints.toLocaleString('fr-CH')})` : '') + '.' }),
          me.secret ? secretCard(me.secret) : null);
      }
      const wrap = h('div', { class: 'nuage bt-guess' },
        h('p', { class: 'v-cat gold-text', text: p ? (p.team ? '♫ Sur scène : ' + p.name : '♫ ' + p.name + ' joue…') : '♫ ' + name }),
        h('p', { class: 'qtext', text: 'Quel est ce film ?' }));
      const input = h('input', { id: 'w-input', maxlength: '60', placeholder: 'Titre du film', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Titre du film' });
      const btn = h('button', { type: 'submit', class: 'btn-gold', text: 'Envoyer' });
      const form = h('form', { class: 'w-form' }, input, btn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const w = input.value.trim();
        if (!w) return;
        btn.disabled = true;
        socket.emit('answer', { slideId: s.id, word: w }, (r) => {
          btn.disabled = false;
          if (!r || !r.ok) { toast((r && r.error) || 'Proposition non envoyée'); return; }
          input.value = '';
          if (!r.correct) { toast('✗ Ce n’est pas ça… Essayez encore !'); try { if (navigator.vibrate) navigator.vibrate(40); } catch {} }
        });
      });
      wrap.append(form, h('p', { class: 'muted', text: 'Pas besoin d’être parfait : majuscules, accents et petites fautes sont acceptés. Plusieurs essais possibles.' }));
      const mine = me.guesses || [];
      if (mine.length) wrap.append(h('div', { class: 'mine bt-tries' }, mine.slice().reverse().map((g) => h('span', { text: '✗ ' + g }))));
      return wrap;
    }
    // réponse
    const f = v.found;
    if (me.won || me.teamWon) vibrate([60, 50, 60, 50, 200]);
    else if (me.performer && f) vibrate([60, 50, 160]);
    const lead = me.won ? 'Bravo, vous avez trouvé !' : me.teamWon ? `Votre équipe a trouvé, grâce à ${f.by} !` : f ? f.name + ' a trouvé' + (f.by ? ', grâce à ' + f.by : '') + ' !' : 'Le temps est écoulé…';
    return h('div', { class: 'winner' },
      h('p', { class: 'w-lead', text: lead }),
      v.solution ? h('p', { class: 'muted', text: f ? 'Le film :' : 'Personne n’a trouvé. C’était :' }) : f ? null : h('p', { class: 'muted', text: 'Personne n’a trouvé.' }),
      v.solution ? h('h2', { class: 'w-name', text: v.solution }) : null,
      (me.won || me.teamWon) && s.points ? h('p', { class: 'dr-go', text: `+${s.points.toLocaleString('fr-CH')} points` + (me.teamWon ? ' pour chaque star de l’équipe' : '') }) : null,
      me.performer && f && f.performer && s.playerPoints ? h('p', { class: 'dr-go', text: `Bien joué ! La salle a trouvé : +${s.playerPoints.toLocaleString('fr-CH')} points` + (p && p.team ? ' pour chaque star de l’équipe' : '') }) : null,
      me.performer && !f ? h('p', { class: 'muted', text: 'Bien essayé ! La salle n’a pas trouvé à temps.' }) : null);
  }

  // ------------------------------------------------------------ chasse aux références
  // L'image (zoom avec deux doigts ou les boutons), un toucher = une proposition ; « Quel film ? » ; les trouvailles entourées.
  function huntView(s, onTap) {
    const ratio = s.ratio || 1;
    const img = h('img', { src: TR.mediaUrl(s.image), alt: '', draggable: 'false' });
    const marks = h('div', { class: 'hu-marks' });
    const pic = h('div', { class: 'hu-pic' }, img, marks);
    const view = h('div', { class: 'hu-view' }, pic);
    let zoom = 1;
    function layout(keep) {
      const vw = view.clientWidth || 340;
      const before = keep ? { x: (view.scrollLeft + keep.x) / pic.offsetWidth, y: (view.scrollTop + keep.y) / pic.offsetHeight } : null;
      const w = Math.round(vw * zoom);
      pic.style.width = w + 'px';
      pic.style.height = Math.round(w * ratio) + 'px';
      if (before) { view.scrollLeft = before.x * pic.offsetWidth - keep.x; view.scrollTop = before.y * pic.offsetHeight - keep.y; }
    }
    function setZoom(z, keep) { zoom = Math.max(1, Math.min(5, z)); layout(keep || { x: view.clientWidth / 2, y: view.clientHeight / 2 }); }
    // pincer pour zoomer (le défilement à un doigt reste celui du navigateur)
    let pinch = null, lastPinch = 0;
    view.addEventListener('gesturestart', (e) => e.preventDefault());
    view.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 2) return;
      const [a, b] = e.touches;
      const r = view.getBoundingClientRect();
      pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom, c: { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top } };
    }, { passive: true });
    view.addEventListener('touchmove', (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom(pinch.z * (d / pinch.d), pinch.c);
    }, { passive: false });
    const endPinch = (e) => { if (pinch && e.touches.length < 2) { pinch = null; lastPinch = Date.now(); } };
    view.addEventListener('touchend', endPinch);
    view.addEventListener('touchcancel', endPinch);
    pic.addEventListener('click', (e) => {
      if (!onTap || Date.now() - lastPinch < 350) return;
      const r = pic.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
      if (x < 0 || x > 100 || y < 0 || y > 100) return;
      onTap(x, y);
    });
    const zin = h('button', { type: 'button', class: 'hu-z', text: '+', 'aria-label': 'Zoomer' });
    const zout = h('button', { type: 'button', class: 'hu-z', text: '−', 'aria-label': 'Dézoomer' });
    zin.addEventListener('click', () => setZoom(zoom * 1.6));
    zout.addEventListener('click', () => setZoom(zoom / 1.6));
    const ro = window.ResizeObserver ? new ResizeObserver(() => layout()) : null;
    if (ro) ro.observe(view); else window.addEventListener('resize', () => layout());
    requestAnimationFrame(() => layout());
    function ring(p, cls, label) {
      const el = h('div', { class: 'hu-ring ' + cls, style: `left:${p.x}%;top:${p.y}%;width:${(2 * p.r).toFixed(2)}%` }, label ? h('span', { text: label }) : null);
      return el;
    }
    function ripple(x, y, cls) {
      const el = h('i', { class: 'hu-rip ' + (cls || ''), style: `left:${x}%;top:${y}%` });
      pic.appendChild(el);
      setTimeout(() => el.remove(), 700);
    }
    return { el: view, zin, zout, marks, ring, ripple, layout };
  }

  function buildHunt(v, s) {
    if (v.phase === 'intro') return { el: waiting(s.title || 'Chasse aux références', 'Une image pleine de clins d’œil au cinéma va apparaître ici. Touchez les références que vous repérez, le plus vite possible !', '🔎') };
    if (!s.image) return { el: waiting('Regardez l’écran', s.title || '', '🔎') };
    const total = v.spotsN || 0;
    const count = h('b', { class: 'hu-n' });
    const pts = h('span', { class: 'hu-pts' });
    const msg = h('div', { class: 'hu-msg', 'aria-live': 'polite' });
    const lock = h('div', { class: 'hu-lock' }, h('span', { text: '⏳' }), h('b'));
    const sheet = h('div', { class: 'hu-sheet' });
    let busy = false, lockUntil = 0, msgT = null;
    const say = (text, cls) => { msg.textContent = text; msg.className = 'hu-msg on ' + (cls || ''); clearTimeout(msgT); msgT = setTimeout(() => { msg.className = 'hu-msg'; }, 2600); };
    function lockFor(ms) {
      lockUntil = Date.now() + ms;
      lock.classList.add('on');
      (function tick() {
        const left = lockUntil - Date.now();
        if (left <= 0) { lock.classList.remove('on'); return; }
        lock.lastChild.textContent = (left / 1000).toFixed(1) + ' s';
        requestAnimationFrame(tick);
      })();
    }
    function ask(choices, all) {
      sheet.textContent = '';
      // 4 films : grands boutons ; 5 à 8 : boutons serrés ; tous les films de l'image : liste alphabétique qui défile
      const mode = all || choices.length > 8 ? 'list' : choices.length > 4 ? 'many' : 'few';
      const box = h('div', { class: 'hu-ask hu-m' + mode }, h('p', { class: 'hu-ask-q', text: 'Bien vu ! De quel film s’agit-il ?' }));
      if (mode === 'list') box.appendChild(h('p', { class: 'hu-ask-sub', text: `${choices.length} films, par ordre alphabétique : faites défiler` }));
      const wrap = mode === 'list' ? h('div', { class: 'hu-scroll' }) : box;
      choices.forEach((c, k) => {
        const b = mode === 'list'
          ? h('button', { type: 'button', class: 'hu-choice hu-li' }, h('span', { text: c }))
          : h('button', { type: 'button', class: 'hu-choice c-' + (k % 6) }, h('span', { class: 'shp', html: TR.shape(k) }), h('span', { text: c }));
        b.addEventListener('click', () => pick(k));
        wrap.appendChild(b);
      });
      if (wrap !== box) box.appendChild(wrap);
      const cancel = h('button', { type: 'button', class: 'hu-cancel', text: 'Je ne sais pas encore' });
      cancel.addEventListener('click', () => { sheet.classList.remove('on'); socket.emit('hunt', { slideId: s.id, cancel: true }); });
      box.appendChild(cancel);
      sheet.appendChild(box);
      sheet.classList.add('on');
    }
    function pick(k) {
      if (busy) return;
      busy = true;
      socket.emit('hunt', { slideId: s.id, pick: k }, (r) => {
        busy = false;
        sheet.classList.remove('on');
        if (!r || !r.ok) { say((r && r.error) || 'Pas de réponse, réessayez', 'ko'); return; }
        result(r);
      });
    }
    function result(r) {
      if (r.found) {
        say(`✓ ${r.film}${r.what ? ' · ' + r.what : ''}  +${r.points}${r.first ? ' (premier !)' : ''}`, 'ok');
        try { if (navigator.vibrate) navigator.vibrate([40, 40, 80]); } catch {}
      } else if (r.lost) { say('✗ Mauvais film : cette référence est perdue pour vous', 'ko'); try { if (navigator.vibrate) navigator.vibrate(160); } catch {} }
      else if (r.ask) ask(r.choices, r.all);
      else if (r.miss) { say('Raté, rien ici ! 2 secondes de pénalité', 'ko'); lockFor(r.wait || 2000); try { if (navigator.vibrate) navigator.vibrate(90); } catch {} }
      else if (r.already) say('Déjà trouvée 😉', '');
      else if (r.gone) say('Celle-ci est perdue (mauvais film)', 'ko');
    }
    const hv = huntView(s, (x, y) => {
      if (busy || Date.now() < lockUntil || sheet.classList.contains('on')) return;
      busy = true;
      hv.ripple(x, y);
      socket.emit('hunt', { slideId: s.id, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }, (r) => {
        busy = false;
        if (!r || !r.ok) {
          if (r && r.wait) { lockFor(r.wait); say('Patience…', ''); } else say((r && r.error) || 'Pas de réponse, réessayez', 'ko');
          return;
        }
        if (r.miss) hv.ripple(x, y, 'miss');
        result(r);
      });
    });
    const top = h('div', { class: 'hu-top' }, h('div', { class: 'hu-score' }, count, h('small', { text: 'trouvées' })), pts, h('div', { class: 'hu-zs' }, hv.zout, hv.zin));
    const el = h('div', { class: 'hunt' }, top, h('div', { class: 'hu-stage' }, hv.el, lock, msg), sheet,
      h('p', { class: 'hu-help', text: 'Touchez une référence sur l’image · zoomez avec deux doigts ou les boutons + / −' }));
    let marksSig = '';
    return {
      el,
      update(v, me) {
        const hu = me.hunt || { found: [], lost: [] };
        count.textContent = `${hu.found.length} / ${v.spotsN != null ? v.spotsN : total}`;
        pts.textContent = hu.points ? `${hu.points.toLocaleString('fr-CH')} pts` : '';
        const sig = JSON.stringify([hu.found.map((f) => f.i), hu.lost.map((f) => f.i)]);
        if (sig !== marksSig) {
          marksSig = sig;
          hv.marks.textContent = '';
          for (const f of hu.found) hv.marks.appendChild(hv.ring(f, 'ok', f.film));
          for (const f of hu.lost) hv.marks.appendChild(hv.ring(f, 'ko', '✗'));
        }
        if (hu.lockUntil && hu.lockUntil > Date.now() + offset && Date.now() >= lockUntil) lockFor(hu.lockUntil - (Date.now() + offset));
        if (hu.ask && !sheet.classList.contains('on') && !busy) ask(hu.ask, hu.askAll);
      },
    };
  }

  function buildHuntReveal(v, s) {
    const hu = me.hunt || { found: [], lost: [], all: [] };
    const all = hu.all || [];
    const mine = new Set(hu.found.map((f) => f.i));
    const n = hu.found.length;
    if (n) vibrate([60, 50, 90]);
    const card = h('div', { class: 'hu-sum' },
      h('p', { class: 'w-lead', text: n ? 'Bien joué, détective !' : 'Pas de trouvaille cette fois…' }),
      h('h2', { class: 'hu-sum-n', text: `${n} / ${all.length}` }),
      h('p', { class: 'muted', text: n > 1 ? 'références trouvées' : 'référence trouvée' }),
      hu.points ? h('p', { class: 'dr-go', text: `+${hu.points.toLocaleString('fr-CH')} points` }) : null,
      hu.pos ? h('p', { class: 'v-rank', text: `Vous êtes ${ordinal(hu.pos)} sur ${hu.of} détectives` }) : null);
    if (!s.image) return { el: h('div', { class: 'hunt-rev' }, card) };
    const hv = huntView(s, null);
    all.forEach((p, i) => hv.marks.appendChild(hv.ring(p, mine.has(i) ? 'ok' : 'all', p.film)));
    const list = h('ol', { class: 'hu-list' }, all.map((p, i) => h('li', { class: mine.has(i) ? 'ok' : '' }, h('i', { text: mine.has(i) ? '✓' : '·' }), h('b', { text: p.film || '?' }), p.what ? h('small', { text: p.what }) : null)));
    return { el: h('div', { class: 'hunt-rev' }, card, h('div', { class: 'hu-top' }, h('span', { class: 'hu-help', text: 'Toutes les références (vertes : les vôtres)' }), h('div', { class: 'hu-zs' }, hv.zout, hv.zin)), h('div', { class: 'hu-stage rev' }, hv.el), list) };
  }

  // ------------------------------------------------------------ jeu d'arène : la manette
  let arenaPad = null;
  socket.on('arenaMe', (d) => { if (arenaPad && d && view && view.slide && d.s === view.slide.id) arenaPad.status(d); });
  function buildArena(v, s) {
    if (v.phase === 'reveal') return { el: arenaResultCard(s) };
    const avatarEl = h('span', { class: 'pad-me', text: me.avatar || '🎬' });
    const carryEl = h('span', { class: 'pad-carry', text: '—' });
    const ptsEl = h('b', { text: '0' });
    const status = h('div', { class: 'pad-status' });
    const knob = h('i', { class: 'pad-knob' });
    const base = h('div', { class: 'pad-base' }, knob);
    const hint = h('p', { class: 'pad-hint', text: 'Posez le pouce ici et glissez pour diriger votre personnage' });
    const zone = h('div', { class: 'pad-zone' }, base, hint);
    const dashRing = h('i', { class: 'pad-cd' });
    const dash = h('button', { type: 'button', class: 'pad-btn pad-dash' }, dashRing, h('span', { class: 'pad-ico', text: '⚡' }), h('b', { text: 'Sprint' }));
    const ping = h('button', { type: 'button', class: 'pad-ping', text: '📍 Où suis-je ?' });
    const stunEl = h('div', { class: 'pad-stun' }, h('span', { text: '💫' }), h('b', { text: 'Boum !' }), h('small', { text: 'Trente-six chandelles… tout ce que vous portiez est tombé' }));
    const countEl = h('div', { class: 'pad-count' });
    const el = h('div', { class: 'pad-wrap' },
      h('div', { class: 'pad-top' }, avatarEl, h('div', { class: 'pad-bag' }, h('small', { text: 'Je porte' }), carryEl), h('div', { class: 'pad-pts' }, ptsEl, h('small', { text: 'pts de la manche' }))),
      status, h('div', { class: 'pad-main' }, zone, h('div', { class: 'pad-btns' }, dash, ping)), stunEl, countEl);
    let px = 0, py = 0, sentX = null, sentY = null, lastSent = 0, sendT = null, touchId = null, origin = null;
    let dashEnd = 0, stunEnd = 0, giftAt = 0, last = null, off = 0, alive = true;
    const R = 62;
    function send(force) {
      const now = Date.now();
      const same = sentX === px && sentY === py;
      if (same && !force && now - lastSent < 900) return;
      if (now - lastSent < 50 && !force) { clearTimeout(sendT); sendT = setTimeout(() => send(), 55 - (now - lastSent)); return; }
      lastSent = now; sentX = px; sentY = py;
      socket.volatile.emit('pad', { s: s.id, x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100 });
    }
    const beat = setInterval(() => { if (!alive) return; if (px || py) send(true); }, 900);
    function moveTo(cx, cy) {
      let dx = cx - origin.x, dy = cy - origin.y;
      const d = Math.hypot(dx, dy);
      if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // petite zone morte au centre, puis la vitesse suit l'écart du pouce
      if (Math.hypot(dx, dy) < 8) { px = 0; py = 0; } else { px = dx / R; py = dy / R; }
      send();
    }
    function release() {
      touchId = null; origin = null;
      px = 0; py = 0;
      knob.style.transform = '';
      base.classList.remove('on');
      zone.classList.remove('active');
      send(true);
    }
    zone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (touchId !== null) return;
      const t = e.changedTouches[0];
      touchId = t.identifier;
      const r = zone.getBoundingClientRect();
      origin = { x: t.clientX, y: t.clientY };
      base.style.left = (t.clientX - r.left) + 'px'; base.style.top = (t.clientY - r.top) + 'px';
      base.classList.add('on'); zone.classList.add('active');
      moveTo(t.clientX, t.clientY);
    }, { passive: false });
    zone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === touchId) moveTo(t.clientX, t.clientY);
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === touchId) release(); };
    zone.addEventListener('touchend', end);
    zone.addEventListener('touchcancel', end);
    // souris (ordinateur)
    zone.addEventListener('mousedown', (e) => {
      const r = zone.getBoundingClientRect();
      origin = { x: e.clientX, y: e.clientY };
      base.style.left = (e.clientX - r.left) + 'px'; base.style.top = (e.clientY - r.top) + 'px';
      base.classList.add('on'); zone.classList.add('active');
      const mm = (ev) => moveTo(ev.clientX, ev.clientY);
      const mu = () => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); release(); };
      window.addEventListener('mousemove', mm); window.addEventListener('mouseup', mu);
    });
    // clavier (flèches ou WASD, espace ou Maj = sprint)
    const keys = new Set();
    function fromKeys() {
      const x = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') || keys.has('q') ? 1 : 0);
      const y = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') || keys.has('z') ? 1 : 0);
      const d = Math.hypot(x, y) || 1;
      px = x / d; py = y / d;
      send(true);
    }
    const kd = (e) => {
      if (!alive) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === ' ' || k === 'Shift') { e.preventDefault(); act('dash'); return; }
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', 'q', 'z'].includes(k)) { e.preventDefault(); if (!keys.has(k)) { keys.add(k); fromKeys(); } }
    };
    const ku = (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (keys.delete(k)) fromKeys(); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    function act(k) {
      socket.emit('act', { k }, (r) => {
        if (r && r.ok && k === 'ping') toast('Regardez l’écran : votre personnage clignote !');
        if (r && !r.ok && r.error) toast(r.error);
      });
    }
    const press = (btn, k) => { btn.addEventListener('touchstart', (e) => { e.preventDefault(); btn.classList.add('down'); act(k); }, { passive: false }); btn.addEventListener('touchend', () => btn.classList.remove('down')); btn.addEventListener('click', (e) => { if (e.detail === 0 || !('ontouchstart' in window)) act(k); }); };
    press(dash, 'dash');
    ping.addEventListener('click', () => act('ping'));
    function cd(ring, btn, endAt, total) {
      const left = Math.max(0, endAt - Date.now());
      ring.style.setProperty('--p', left ? (left / total).toFixed(3) : 0);
      btn.classList.toggle('wait', left > 0);
    }
    function phaseText(d) {
      const ph = d ? d.ph : v.phase === 'intro' ? 'warm' : 'play';
      if (ph === 'warm') return 'Échauffement : bougez pour trouver votre personnage sur l’écran. La partie va commencer…';
      if (ph === 'count') return 'Attention, ça va commencer !';
      if (ph === 'end') return 'Coupez ! C’est dans la boîte.';
      return s.attacks === false ? 'Ramassez et rapportez à votre loge !' : 'Ramassez, rapportez à votre loge… et bousculez les adversaires chargés !';
    }
    status.textContent = phaseText(null);
    (function loop() {
      if (!alive) return;
      cd(dashRing, dash, dashEnd, 5000);
      const stunned = stunEnd > Date.now();
      stunEl.classList.toggle('on', stunned);
      if (last && last.ph === 'count') {
        const k = Math.ceil((last.go - (Date.now() + off)) / 1000);
        const txt = k > 0 ? String(Math.min(3, k)) : 'Action !';
        if (countEl.textContent !== txt) { countEl.textContent = txt; countEl.classList.remove('pop'); void countEl.offsetWidth; countEl.classList.add('pop'); try { if (navigator.vibrate) navigator.vibrate(k > 0 ? 30 : 120); } catch {} }
        countEl.classList.add('on');
      } else if (countEl.classList.contains('on') && countEl.textContent === 'Action !' && last && Date.now() + off - last.go < 1000) {
        // « Action ! » reste un instant
      } else countEl.classList.remove('on');
      requestAnimationFrame(loop);
    })();
    arenaPad = {
      status(d) {
        off = d.t - Date.now();
        const wasStun = stunEnd > Date.now();
        const hit = Math.max(d.stun || 0, d.dz || 0);
        if (hit > 0) { stunEnd = Date.now() + hit; if (!wasStun) { try { if (navigator.vibrate) navigator.vibrate([120, 60, 200]); } catch {} } } else stunEnd = 0;
        dashEnd = Date.now() + d.dash;
        if (d.g && d.g[0] !== giftAt) {
          giftAt = d.g[0];
          toast(`Oups ! 🎁 ${d.g[1] > 1 ? `Vos ${d.g[1]} points sont allés` : 'Votre point est allé'} à ${d.g[2]} : vous êtes passé par leur loge !`);
          try { if (navigator.vibrate) navigator.vibrate([200, 80, 200]); } catch {}
        }
        carryEl.textContent = d.c ? d.c.split('').map((k) => TR.AR_EMOJI[Number(k)] || '').join('') : '—';
        if (last && d.b > last.b) { ptsEl.parentElement.classList.remove('bump'); void ptsEl.offsetWidth; ptsEl.parentElement.classList.add('bump'); try { if (navigator.vibrate) navigator.vibrate(50); } catch {} }
        ptsEl.textContent = d.b;
        avatarEl.style.setProperty('--pc', TR.AR_COLORS[d.col] || '#d4af5a');
        if (!last || last.ph !== d.ph) status.textContent = phaseText(d);
        last = d;
      },
    };
    return {
      el,
      destroy() { alive = false; clearInterval(beat); clearTimeout(sendT); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); arenaPad = null; if (px || py) { px = py = 0; send(true); } },
      update() {},
    };
  }
  function arenaResultCard(s) {
    const a = me.arena || {};
    if (a.pts) vibrate([60, 50, 60, 50, 200]);
    return h('div', { class: 'winner ar-win' },
      h('p', { class: 'w-lead', text: 'C’est dans la boîte !' }),
      h('h2', { class: 'w-name', text: a.pts ? `${a.pts} pt${a.pts > 1 ? 's' : ''} rapporté${a.pts > 1 ? 's' : ''}` : 'Rien rapporté cette fois' }),
      a.gain ? h('p', { class: 'dr-go', text: `+${a.gain.toLocaleString('fr-CH')} points au classement` }) : null,
      a.teamPos ? h('p', { class: 'v-rank', text: `Votre équipe : ${ordinal(a.teamPos)} sur ${a.teamOf} (${a.teamPts} pts)` }) : null,
      a.pos ? h('p', { class: 'muted', text: `Vous êtes ${ordinal(a.pos)} ramasseur sur ${a.of}` }) : null);
  }

  // ------------------------------------------------------------ minuteur
  (function tick() {
    const ec = document.getElementById('ent-count');
    if (ec && view && view.timer && view.slide && view.slide.type === 'entracte') {
      const t = view.timer;
      const left = TR.timerLeft(t, offset);
      const txt = left <= 0 && t.started ? (view.slide.endText || 'La soirée reprend !') : TR.fmtCount(left);
      if (ec.textContent !== txt) { ec.textContent = txt; ec.classList.toggle('ended', left <= 0 && t.started); }
      const st = !t.started ? 'Le compte à rebours va commencer' : !t.running && left > 0 ? 'En pause' : '';
      const se = document.getElementById('ent-status');
      if (se && se.textContent !== st) se.textContent = st;
    }
    const dc = document.getElementById('duel-count');
    if (dc && view && view.timer && view.slide && view.slide.type === 'duel') {
      const t = view.timer;
      const left = TR.timerLeft(t, offset);
      const end = left <= 0 && t.started;
      const txt = end ? 'Temps écoulé !' : TR.fmtCount(left);
      if (dc.textContent !== txt) { dc.textContent = txt; dc.classList.toggle('ended', end); }
      dc.classList.toggle('urgent', !end && t.running && left <= 10000);
      const st = !t.started ? 'Le chrono va démarrer' : !t.running && left > 0 ? 'En pause' : '';
      const se = document.getElementById('duel-status');
      if (se && se.textContent !== st) se.textContent = st;
    }
    const bar = $('m-timebar');
    if (view && view.endsAt && view.phase === 'open' && view.slide) {
      const total = (view.slide.time || 20) * 1000;
      const left = Math.max(0, view.endsAt - (Date.now() + offset));
      bar.classList.add('on');
      bar.firstChild.style.transform = `scaleX(${Math.min(1, left / Math.max(total, left))})`;
      bar.classList.toggle('urgent', left < 5000);
    } else bar.classList.remove('on');
    requestAnimationFrame(tick);
  })();

  // ------------------------------------------------------------ divers
  let toastEl;
  function toast(msg) {
    if (!toastEl) { toastEl = h('div', { class: 'toast' }); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('on'), 2600);
  }
  let lastVib = null;
  function vibrate(p) {
    const k = view && view.slide && view.slide.id + view.phase;
    if (k === lastVib) return;
    lastVib = k;
    try { if (navigator.vibrate) navigator.vibrate(p); } catch {}
  }
  let lock = null;
  async function wakeLock() {
    try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeLock(); });
  document.addEventListener('click', wakeLock, { once: true });
})();
