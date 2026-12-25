/* Tapis Rouge — moteur de rendu des slides (écran de projection + aperçus de la régie) */
(function () {
  'use strict';
  const TR = (window.TR = window.TR || {});
  const W = 1920, H = 1080;

  // ------------------------------------------------------------ petits outils
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v; // uniquement pour du contenu généré ici (SVG)
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      e.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return e;
  }
  TR.h = h;
  // médias préchargés par l'écran de projection (version en ligne) : adresse locale « blob: » si disponible
  TR.mediaCache = TR.mediaCache || {};
  TR.mediaUrl = (src) => (src && TR.mediaCache[src]) || src;
  const cssUrl = (src) => 'url(' + JSON.stringify(TR.mediaUrl(src)) + ')';

  const SHAPES = [
    '<path d="M50 5 L61.8 37.8 L96.5 38.6 L69 59.7 L78.9 93 L50 73.3 L21.1 93 L31 59.7 L3.5 38.6 L38.2 37.8 Z"/>',
    '<path d="M50 4 L95 50 L50 96 L5 50 Z"/>',
    '<circle cx="50" cy="50" r="44"/>',
    '<path d="M50 7 L95 90 L5 90 Z"/>',
    '<path d="M11 11 H89 V89 H11 Z"/>',
    '<path d="M27 7 H73 L96 50 L73 93 H27 L4 50 Z"/>',
  ];
  TR.SHAPE_NAMES = ['Étoile', 'Losange', 'Cercle', 'Triangle', 'Carré', 'Hexagone'];
  TR.shape = (i) => `<svg class="shape" viewBox="0 0 100 100" aria-hidden="true">${SHAPES[i % 6]}</svg>`;

  TR.qrSvg = function (text) {
    if (!window.qrcode || !text) return '';
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  };
  // initiale significative : « La cafétéria » → C, « Le labo de chimie » → L
  TR.initial = (name) => {
    const words = String(name || '').trim().split(/[\s']+/).filter(Boolean);
    const skip = /^(la|le|les|l|un|une|des|du|de|d|the|a|an|mme|m|mr|mrs)$/i;
    const w = words.find((x) => !skip.test(x)) || words[0] || '?';
    return w.charAt(0).toUpperCase();
  };
  TR.hostOf = (url) => { try { const u = new URL(url); return u.host; } catch { return url || ''; } };

  function fitText(el, max, min) {
    if (!el || !el.isConnected) return;
    el.style.fontSize = max + 'px';
    if (!el.clientHeight && !el.clientWidth) return;
    let size = max;
    // tolérance : les capitales de certaines polices débordent légèrement de leur ligne
    while (size > min && (el.scrollHeight > el.clientHeight + Math.max(2, size * 0.22) || el.scrollWidth > el.clientWidth + 2)) {
      size -= 3;
      el.style.fontSize = size + 'px';
    }
  }
  TR.fitText = fitText;

  function fmtTime(s) {
    if (!Number.isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  }
  TR.fmtTime = fmtTime;
  // effet sonore : seulement sur l'écran de projection, jamais dans les aperçus de la régie
  const sfx = (S, name) => {
    if (!S || S.opts.preview) return;
    if (TR.sfx) TR.sfx.play(name);
    if (S.confetti) {
      if (name === 'victory') S.confetti(true);
      else if (name === 'tada' || name === 'correct') S.confetti(false);
      else if (name === 'envelope') { clearTimeout(S._envFx); S._envFx = setTimeout(() => S.confetti(true), 5400); }
    }
  };
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------ cadre art déco
  function stepped(x0, y0, x1, y1, s) {
    return `M${x0 + 3 * s},${y0} H${x1 - 3 * s} V${y0 + s} H${x1 - 2 * s} V${y0 + 2 * s} H${x1 - s} V${y0 + 3 * s} H${x1}` +
      ` V${y1 - 3 * s} H${x1 - s} V${y1 - 2 * s} H${x1 - 2 * s} V${y1 - s} H${x1 - 3 * s} V${y1}` +
      ` H${x0 + 3 * s} V${y1 - s} H${x0 + 2 * s} V${y1 - 2 * s} H${x0 + s} V${y1 - 3 * s} H${x0}` +
      ` V${y0 + 3 * s} H${x0 + s} V${y0 + 2 * s} H${x0 + 2 * s} V${y0 + s} H${x0 + 3 * s} Z`;
  }
  function frameSvg() {
    const rays = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.12 + 0.76 * (i / 10));
      const len = i % 2 ? 30 : 46;
      rays.push(`<line x1="${960 + Math.cos(a) * 12}" y1="${36 + Math.sin(a) * 12}" x2="${960 + Math.cos(a) * len}" y2="${36 + Math.sin(a) * len}"/>`);
    }
    return `<svg class="deco-frame" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      <defs><linearGradient id="trGold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style="stop-color:var(--or-clair)"/><stop offset=".5" style="stop-color:var(--or)"/><stop offset="1" style="stop-color:var(--or-3)"/></linearGradient></defs>
      <g fill="none" stroke="url(#trGold)">
        <path d="${stepped(150, 36, 1770, 1044, 14)}" stroke-width="2.5"/>
        <path d="${stepped(162, 48, 1758, 1032, 10)}" stroke-width="1" opacity=".55"/>
        <g stroke-width="1.6">${rays.join('')}</g>
        <path d="M942,36 A18,18 0 0 0 978,36" stroke-width="1.6"/>
      </g>
      <path d="M960,1031 L972,1044 L960,1057 L948,1044 Z" fill="url(#trGold)"/>
    </svg>
    <svg class="fr-crown" viewBox="860 -10 200 100" aria-hidden="true">
      <g fill="none" style="stroke:var(--or-1)" stroke-width="2.4" stroke-linecap="round">${rays.join('')}<path d="M942,36 A18,18 0 0 0 978,36"/></g>
    </svg>
    <div class="fr-fin" aria-hidden="true"></div>
    <div class="fr-runs" aria-hidden="true"><i class="fr-run a" style="offset-path: path('${stepped(150, 36, 1770, 1044, 14)}')"></i><i class="fr-run b" style="offset-path: path('${stepped(150, 36, 1770, 1044, 14)}')"></i></div>`;
  }

  // ------------------------------------------------------------ médias
  function makeMedia(media, preview) {
    if (!media || !media.src) return null;
    if (media.kind === 'image') return { el: h('img', { class: 'media-img', src: TR.mediaUrl(media.src), alt: '' }), isImage: true };
    const tag = media.kind === 'video' ? 'video' : 'audio';
    const src = TR.mediaUrl(media.src) + (preview && media.start ? '#t=' + media.start : '');
    const m = h(tag, { class: 'media-' + tag, src, preload: preview ? 'metadata' : 'auto', playsinline: '' });
    m.playsInline = true;
    if (preview) m.muted = true;
    const start = media.start || 0;
    m.addEventListener('loadedmetadata', () => { if (start && m.currentTime < start) { try { m.currentTime = start; } catch {} } });
    m.addEventListener('timeupdate', () => {
      if (media.end && m.currentTime >= media.end) { if (media.loop && !preview) { try { m.currentTime = start; } catch {} } else m.pause(); }
    });
    if (media.loop && !preview) m.addEventListener('ended', () => { try { m.currentTime = start; } catch {} const p = m.play(); if (p && p.catch) p.catch(() => {}); });
    return { el: m, player: m, media };
  }

  // ------------------------------------------------------------ constructeurs de slides
  const B = {};

  B.titre = (v, S) => {
    const s = v.slide;
    const title = h('h1', { class: 'titre-main gold-text', text: s.title || v.title || '' });
    // avec le mur de photos du photobooth : le titre en haut, les photos dessous, en grand
    if (v.wall || v.photowallLocked) {
      const sub = s.subtitle ? h('p', { class: 'titre-sub', text: s.subtitle }) : null;
      const pw = photoWall(v, S);
      const wel = h('div', { class: 'slide slide-titre ti-wall' },
        h('div', { class: 'titre-block ti-wall-head' }, title, h('div', { class: 'orn' }, h('span'), h('i'), h('span')), sub),
        h('div', { class: 'ti-wall-box' }, pw.el));
      return { el: wel, fit: () => { fitText(title, 92, 44); if (sub) fitText(sub, 40, 26); }, update: (nv) => pw.update(nv), destroy: () => pw.destroy(), chromeless: true, curtainOpen: true };
    }
    const el = h('div', { class: 'slide slide-titre' + (s.background ? ' has-bg' : '') },
      s.background ? h('div', { class: 'bg-img', style: 'background-image:' + cssUrl(s.background) }) : null,
      h('div', { class: 'sunburst' }),
      h('div', { class: 'titre-block' },
        title,
        h('div', { class: 'orn' }, h('span'), h('i'), h('span')),
        s.subtitle ? h('p', { class: 'titre-sub', text: s.subtitle }) : null));
    return { el, fit: () => fitText(title, 150, 60), chromeless: true, curtainOpen: true };
  };

  B.rejoindre = (v) => {
    const s = v.slide;
    const qr = h('div', { class: 'qr-box' });
    const url = h('div', { class: 'qr-url' });
    const count = h('b');
    const countLbl = h('span');
    const roster = h('div', { class: 'roster' });
    const el = h('div', { class: 'slide slide-rejoindre' },
      h('div', { class: 'rj-card' }, qr, url),
      h('div', { class: 'rj-text' },
        h('h2', { class: 'rj-title gold-text', text: s.title || 'Rejoignez la soirée' }),
        h('p', { class: 'rj-sub', text: s.subtitle || 'Sortez votre téléphone, c’est à vous de jouer.' }),
        h('ol', { class: 'rj-steps' },
          h('li', { text: 'Scannez le code avec l’appareil photo' }),
          h('li', { text: 'Choisissez votre nom de star' }),
          h('li', { text: 'Gardez l’écran allumé jusqu’à la fin' })),
        h('div', { class: 'rj-count' }, count, countLbl)),
      roster);
    let lastUrl = null;
    const seen = new Set();
    return {
      el, chromeless: true,
      update(v) {
        if (v.joinUrl !== lastUrl) { lastUrl = v.joinUrl; qr.innerHTML = TR.qrSvg(v.joinUrl); url.textContent = TR.hostOf(v.joinUrl); url.classList.toggle('long', url.textContent.length > 34); }
        const n = v.players || 0;
        count.textContent = n;
        countLbl.textContent = n > 1 ? 'stars dans la salle' : n === 1 ? 'star dans la salle' : 'La salle attend ses stars';
        roster.textContent = '';
        for (const p of (v.roster || []).slice(0, 48)) {
          const key = p.name;
          const chip = h('span', { class: 'chip' + (seen.has(key) ? '' : ' new') + (p.on ? '' : ' off') }, h('i', { text: p.avatar }), p.name);
          seen.add(key);
          roster.appendChild(chip);
        }
      },
    };
  };

  B.image = (v) => {
    const s = v.slide;
    const el = h('div', { class: 'slide slide-image' + (s.title ? ' has-title' : '') + (s.caption ? ' has-caption' : '') + (s.fit === 'cover' ? ' fit-cover' : '') },
      s.title ? h('h2', { class: 'img-title', text: s.title }) : null,
      s.image ? h('div', { class: 'img-frame' }, h('img', { src: TR.mediaUrl(s.image), alt: s.caption || s.title || '' })) : h('div', { class: 'placeholder', text: 'Ajoutez une image dans la régie' }),
      s.caption ? h('p', { class: 'img-caption', text: s.caption }) : null);
    return { el, chromeless: true };
  };

  function audioVisual(preview) {
    const bars = h('div', { class: 'eq' });
    for (let i = 0; i < 28; i++) bars.appendChild(h('span', { style: `--d:${(0.35 + ((i * 37) % 23) / 30).toFixed(2)}s;--h:${30 + ((i * 53) % 70)}%` }));
    const disc = h('div', { class: 'vinyl' }, h('div', { class: 'vinyl-label' }, h('span', { text: '♪' })));
    const prog = h('div', { class: 'a-prog' }, h('i'));
    const time = h('div', { class: 'a-time' });
    return { el: h('div', { class: 'audio-vis' }, disc, bars, prog, time), prog: prog.firstChild, time };
  }

  B.video = (v, S) => {
    const s = v.slide;
    const m = makeMedia(s.media, S.opts.preview);
    const el = h('div', { class: 'slide slide-video' + (s.title ? ' has-title' : '') },
      s.title ? h('h2', { class: 'vid-title', text: s.title }) : null,
      m ? h('div', { class: 'vid-box' }, m.el) : h('div', { class: 'placeholder', text: 'Ajoutez une vidéo dans la régie' }));
    return { el, chromeless: true, player: m && m.player, media: s.media };
  };

  B.audio = (v, S) => {
    const s = v.slide;
    const m = makeMedia(s.media, S.opts.preview);
    const vis = audioVisual();
    const el = h('div', { class: 'slide slide-audio' },
      h('h2', { class: 'aud-title', text: s.title || 'Écoutez bien…' }),
      m ? vis.el : h('div', { class: 'placeholder', text: 'Ajoutez un extrait sonore dans la régie' }),
      m ? m.el : null);
    return { el, chromeless: true, player: m && m.player, media: s.media, vis };
  };

  // les indices d'une question : un bandeau qui défile en bas de la slide (le plus récent d'abord).
  // Tant que la question a des indices à venir, la place du bandeau est gardée pour que rien ne bouge à son arrivée.
  const BULB = '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg>';
  function hintTicker(S) {
    const lblTxt = h('span', { text: 'Indice' });
    const track = h('div', { class: 'tk-track' });
    const win = h('div', { class: 'tk-win' }, track);
    const el = h('div', { class: 'q-ticker', 'aria-live': 'polite' }, h('div', { class: 'tk-lbl' }, h('span', { class: 'tk-ico', html: BULB }), lblTxt), win);
    let n = -1;
    // défilement continu de droite à gauche, à vitesse constante quelle que soit la longueur
    function roll() {
      if (S.opts.preview) { track.style.animation = 'none'; return; }
      requestAnimationFrame(() => {
        const W = win.clientWidth, T = track.scrollWidth, speed = 170;
        track.style.setProperty('--from', W + 'px');
        track.style.setProperty('--to', -T + 'px');
        track.style.animation = 'none';
        void track.offsetWidth;
        track.style.animation = `tickerMove ${((W + T) / speed).toFixed(2)}s linear infinite`;
      });
    }
    return {
      el,
      update(v) {
        const hs = v.phase === 'open' && Array.isArray(v.hints) ? v.hints : [];
        if (hs.length === n) return;
        const grew = n >= 0 && hs.length > n;
        n = hs.length;
        lblTxt.textContent = hs.length > 1 ? 'Indices' : 'Indice';
        track.textContent = '';
        hs.map((t, i) => [t, i]).reverse().forEach(([t, i], k) => {
          if (k) track.appendChild(h('span', { class: 'tk-sep', text: '✦' }));
          track.appendChild(h('span', { class: 'tk-item' }, hs.length > 1 ? h('b', { text: `Indice ${i + 1}` }) : null, h('span', { text: t })));
        });
        el.classList.toggle('on', hs.length > 0);
        if (hs.length) roll();
        if (grew) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); sfx(S, 'pop'); }
      },
    };
  }
  // la place du bandeau est gardée pendant que la question est ouverte, si elle a des indices
  const tickerCls = (v) => (v.phase === 'open' && v.hintsTotal ? 'has-ticker' : '');

  B.qcm = (v, S) => {
    const s = v.slide;
    const q = h('h2', { class: 'q-text', text: s.question || 'Votre question…' });
    const m = makeMedia(s.media, S.opts.preview);
    let vis = null;
    let mediaBox = null;
    if (m) {
      if (s.media.kind === 'audio') { vis = audioVisual(); mediaBox = h('div', { class: 'q-media is-audio' }, vis.el, m.el); }
      else mediaBox = h('div', { class: 'q-media is-' + s.media.kind }, m.el);
    }
    const hb = hintTicker(S);
    if (s.mode === 'text') return qcmText(v, S, s, q, m, vis, mediaBox, hb);
    const n = s.answers.length;
    const tiles = s.answers.map((a, i) => {
      const bar = h('div', { class: 'bar' });
      const cnt = h('div', { class: 'cnt' });
      const tile = h('div', { class: `tile c-${i}`, style: `--i:${i}` },
        bar, h('div', { class: 'shape-wrap', html: TR.shape(i) }), h('div', { class: 'tile-txt', text: a.text || '…' }), cnt,
        h('div', { class: 'ok-mark', html: '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' }));
      return { tile, bar, cnt };
    });
    const grid = h('div', { class: 'q-answers n' + n + (n > 4 ? ' cols3' : '') }, tiles.map((t) => t.tile));
    const el = h('div', { class: 'slide slide-qcm' + (m ? ' has-media media-' + s.media.kind : ' no-media') }, h('div', { class: 'q-head' }, q), mediaBox, grid, hb.el);
    let lastPhase = null;
    return {
      el, player: m && m.player, media: s.media, vis, stageCls: tickerCls,
      label: v.qn ? `Question ${v.qn.n} sur ${v.qn.of}` : '',
      fit(v) {
        const intro = v.phase === 'intro';
        fitText(q, intro && !m ? 96 : 68, 34);
        for (const t of tiles) fitText(t.tile.querySelector('.tile-txt'), n > 4 ? 40 : 46, 24);
      },
      update(v) {
        hb.update(v);
        const r = v.results;
        const total = r ? r.counts.reduce((a, b) => a + b, 0) : 0;
        tiles.forEach((t, i) => {
          const c = r ? r.counts[i] || 0 : 0;
          t.bar.style.transform = `scaleX(${r && total ? c / total : 0})`;
          t.cnt.textContent = r ? c : '';
          t.tile.classList.toggle('ok', !!(r && r.correct.includes(i)));
        });
        if (v.phase !== lastPhase) {
          if (lastPhase === 'open' && v.phase === 'reveal') sfx(S, 'correct');
          lastPhase = v.phase; this.fit(v);
        }
      },
    };
  };

  // question à réponse écrite : la salle tape sa réponse sur le téléphone
  function qcmText(v, S, s, q, m, vis, mediaBox, hb) {
    const prompt = h('div', { class: 'qt-box qt-ask' }, h('span', { class: 'qt-pen', html: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>' }), h('span', { class: 'qt-ph', text: 'Écrivez votre réponse sur votre téléphone' }), h('i', { class: 'qt-caret' }));
    const ans = h('div', { class: 'qt-box qt-ans' }, h('span', { class: 'qt-ok', html: '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>' }), h('b', { class: 'qt-answer' }));
    const stat = h('p', { class: 'qt-stat' });
    const top = h('div', { class: 'qt-top' });
    const panel = h('div', { class: 'qt-panel' }, prompt, ans, stat, top);
    const el = h('div', { class: 'slide slide-qcm qt' + (m ? ' has-media media-' + s.media.kind : ' no-media') }, h('div', { class: 'q-head' }, q), mediaBox, panel, hb.el);
    let lastPhase = null;
    return {
      el, player: m && m.player, media: s.media, vis, stageCls: tickerCls,
      label: v.qn ? `Question ${v.qn.n} sur ${v.qn.of}` : '',
      fit(v) {
        fitText(q, v.phase === 'intro' && !m ? 96 : 68, 34);
        fitText(el.querySelector('.qt-answer'), m ? 64 : 80, 34);
      },
      update(v) {
        hb.update(v);
        const r = v.results && v.results.text ? v.results : null;
        panel.classList.toggle('done', !!r);
        if (r) {
          el.querySelector('.qt-answer').textContent = r.answer || v.slide.answer || '';
          stat.textContent = r.n ? `${r.nOk} bonne${r.nOk > 1 ? 's' : ''} réponse${r.nOk > 1 ? 's' : ''} sur ${r.n}` : 'Personne n’a répondu';
          top.textContent = '';
          (r.top || []).slice(0, m ? 5 : 8).forEach((g, i) => top.appendChild(h('span', { class: 'qt-chip' + (g.ok ? ' ok' : ''), style: `--i:${i}` }, g.ok ? h('i', { text: '✓' }) : null, h('span', { text: g.w }), h('small', { text: '×' + g.n }))));
        }
        if (v.phase !== lastPhase) {
          if (lastPhase === 'open' && v.phase === 'reveal') sfx(S, 'correct');
          lastPhase = v.phase; this.fit(v);
        }
      },
    };
  }

  // titre de film d'un nommé ou d'un lauréat : « Titanic » (guillemets ajoutés s'ils manquent)
  TR.film = (f) => { const t = String(f || '').trim().replace(/^[«"“'‘\s]+|[»"”'’\s]+$/g, ''); return t ? '« ' + t + ' »' : ''; };
  B.vote = (v, S, opts = {}) => {
    const s = v.slide;
    const hasImg = s.nominees.some((n) => n.image);
    const cards = s.nominees.map((nm, i) => {
      const bar = h('i');
      const pct = h('em');
      const card = h('div', { class: 'nom', style: `--i:${i}` },
        hasImg ? h('div', { class: 'nom-img' + (nm.image ? '' : ' empty'), style: nm.image ? 'background-image:' + cssUrl(nm.image) : '' }, nm.image ? null : h('span', { text: TR.initial(nm.name) })) : null,
        h('div', { class: 'nom-name', text: nm.name || '…' }),
        nm.film ? h('div', { class: 'nom-film', text: TR.film(nm.film) }) : null,
        h('div', { class: 'nom-res' }, h('div', { class: 'nom-bar' }, bar), pct));
      return { card, bar, pct };
    });
    const status = h('div', { class: 'v-status' });
    const el = h('div', { class: 'slide slide-vote ' + (hasImg ? 'with-img' : 'no-img') + ' n' + s.nominees.length + (opts.posters ? ' posters' : '') },
      h('div', { class: 'v-head' },
        h('h2', { class: 'v-cat gold-text', text: s.title || 'Prix du public' }),
        h('p', { class: 'v-q', text: s.question || 'Les nommés sont…' })),
      h('div', { class: 'v-noms' }, cards.map((c) => c.card)),
      status);
    // enveloppe
    const winName = h('div', { class: 'win-name gold-text' });
    const winFilm = h('div', { class: 'win-film' });
    const winImg = h('div', { class: 'win-img' });
    const cardName = h('div', { class: 'card-name' });
    const cardFilm = h('div', { class: 'card-film' });
    const results = h('div', { class: 'win-results' });
    const sparks = h('div', { class: 'sparks' });
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2 + (i % 3) * 0.2;
      const d = 260 + ((i * 97) % 420);
      sparks.appendChild(h('i', { style: `--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d * 0.7)}px;--r:${(i * 47) % 360}deg;--t:${(1.4 + ((i * 13) % 10) / 10).toFixed(1)}s` }));
    }
    const reveal = h('div', { class: 'reveal' },
      h('div', { class: 'spot' }),
      h('div', { class: 'env' },
        h('div', { class: 'env-back' }),
        h('div', { class: 'env-card' }, h('p', { class: opts.cardCat ? 'card-cat' : null, text: opts.cardText || 'Et le prix est attribué à…' }), cardName, cardFilm),
        h('div', { class: 'env-front' }),
        h('div', { class: 'env-flap' })),
      h('div', { class: 'win' }, sparks, winImg, h('p', { class: 'win-lead', text: opts.lead || s.title || '' }), winName, winFilm),
      results);
    el.appendChild(reveal);
    let lastPhase = null;
    // les nommés entrent un par un pendant l'annonce (slide « Vote du public »)
    const stepped = s.type === 'vote' && !opts.allAtOnce && s.oneByOne !== false;
    function showNominees(v) {
      const k = v.phase === 'intro' ? Math.min(cards.length, v.step || 0) : cards.length;
      cards.forEach((c, i) => {
        const cl = c.card.classList;
        if (i >= k) { cl.add('nom-wait'); cl.remove('nom-in'); return; }
        if (!cl.contains('nom-wait')) return;
        cl.remove('nom-wait');
        // apparition saluée seulement en direct (pas à l'ouverture de l'écran en cours de route)
        if (lastPhase !== null && !S.opts.preview && v.phase === 'intro') {
          cl.remove('nom-in'); void c.card.offsetWidth; cl.add('nom-in');
          sfx(S, 'pop');
          requestAnimationFrame(() => { fitText(c.card.querySelector('.nom-name'), hasImg ? 40 : 52, 22); const f = c.card.querySelector('.nom-film'); if (f) fitText(f, hasImg ? 30 : 38, 18); });
        }
      });
    }
    return {
      el,
      fit() {
        fitText(el.querySelector('.v-cat'), 104, 44);
        cards.forEach((c) => { fitText(c.card.querySelector('.nom-name'), hasImg ? 40 : 52, 22); const f = c.card.querySelector('.nom-film'); if (f) fitText(f, hasImg ? 30 : 38, 18); });
      },
      update(v) {
        if (stepped) showNominees(v);
        const r = v.results;
        const total = r ? r.counts.reduce((a, b) => a + b, 0) : 0;
        cards.forEach((c, i) => {
          const n = r ? r.counts[i] || 0 : 0;
          const p = total ? Math.round((n / total) * 100) : 0;
          c.bar.style.transform = `scaleX(${total ? n / total : 0})`;
          c.pct.textContent = r ? p + ' %' : '';
          c.card.classList.toggle('winner', !!(r && r.winners && r.winners.includes(i)));
        });
        el.classList.toggle('show-res', !!r);
        const nb = v.answered || 0;
        status.textContent = v.phase === 'intro' ? (opts.introStatus || '') : v.phase === 'open' ? (nb ? `${nb} vote${nb > 1 ? 's' : ''} déposé${nb > 1 ? 's' : ''} dans l’urne` : (opts.openStatus || 'Votez sur votre téléphone')) : v.phase === 'closed' ? 'Les votes sont clos' : '';
        if (v.phase === 'reveal' && r) {
          const w = r.winners || [];
          const names = w.map((i) => s.nominees[i].name || '…');
          const txt = names.length ? names.join(' & ') : 'Aucun vote';
          cardName.textContent = txt;
          winName.textContent = txt;
          // le nom de la catégorie sur la carte de l'enveloppe : réduit s'il est long
          const cat = reveal.querySelector('.card-cat');
          if (cat) requestAnimationFrame(() => fitText(cat, 34, 20));
          const films = w.map((i) => TR.film(s.nominees[i].film)).filter(Boolean);
          cardFilm.textContent = films.join(' & ');
          winFilm.textContent = films.join(' & ');
          winName.classList.toggle('tie', names.length > 1);
          const img = w.length === 1 ? s.nominees[w[0]].image : '';
          winImg.style.backgroundImage = img ? cssUrl(img) : '';
          winImg.classList.toggle('has', !!img);
          reveal.querySelector('.win-lead').textContent = (opts.lead || s.title || '') + (names.length > 1 ? ' · ex æquo' : '');
          results.textContent = '';
          s.nominees.map((nm, i) => ({ nm, i, n: r.counts[i] || 0 })).sort((a, b) => b.n - a.n).forEach(({ nm, i, n }) => {
            results.appendChild(h('div', { class: 'wr' + (w.includes(i) ? ' w' : '') }, h('span', { text: nm.name || '…' }), nm.film ? h('i', { text: TR.film(nm.film) }) : null, h('b', { text: (total ? Math.round((n / total) * 100) : 0) + ' %' })));
          });
          if (lastPhase !== 'reveal') {
            reveal.classList.remove('play', 'final');
            void reveal.offsetWidth;
            const animate = lastPhase !== null && !S.opts.preview && !reduceMotion();
            reveal.classList.add(animate ? 'play' : 'final');
            if (lastPhase !== null) sfx(S, 'envelope');
            requestAnimationFrame(() => fitText(winName, names.length > 1 ? 110 : 150, 50));
            setTimeout(() => { fitText(winName, names.length > 1 ? 110 : 150, 50); if (films.length) fitText(winFilm, 60, 30); }, 50);
          }
        } else reveal.classList.remove('play', 'final');
        if (v.phase !== lastPhase) { lastPhase = v.phase; }
      },
    };
  };

  // nuage de mots (slide « Nuage de mots » et propositions du blind test)
  function wordCloud(CW, CH) {
    const cloud = h('div', { class: 'cloud', style: `width:${CW}px;height:${CH}px` });
    const placed = new Map(); // mot -> {node, x, y, w, h, size}
    const ctx = document.createElement('canvas').getContext('2d');
    const measure = (w, size) => { ctx.font = `600 ${size}px "Josefin Sans"`; return { w: ctx.measureText(w).width + size * 0.3, h: size * 1.05 }; };
    const hits = (a, b) => !(a.x + a.w / 2 < b.x - b.w / 2 || a.x - a.w / 2 > b.x + b.w / 2 || a.y + a.h / 2 < b.y - b.h / 2 || a.y - a.h / 2 > b.y + b.h / 2);
    const inside = (r) => r.x - r.w / 2 >= 0 && r.x + r.w / 2 <= CW && r.y - r.h / 2 >= 0 && r.y + r.h / 2 <= CH;
    function place(key, box) {
      const others = [...placed.entries()].filter(([k]) => k !== key).map(([, p]) => p);
      for (let t = 0; t < 2400; t++) {
        const a = t * 0.31, rad = 3.2 * a;
        const r = { x: CW / 2 + rad * Math.cos(a) * 1.7, y: CH / 2 + rad * Math.sin(a), w: box.w, h: box.h };
        if (!inside(r)) continue;
        if (!others.some((o) => hits(r, o))) return r;
      }
      return null;
    }
    const tones = ['t1', 't2', 't3', 't1', 't2'];
    return {
      el: cloud,
      update(words, big = 104) {
        words = words || [];
        const max = Math.max(1, ...words.map((w) => w.n));
        const keys = new Set();
        words.forEach((w, idx) => {
          const key = w.w.toLowerCase();
          keys.add(key);
          let size = Math.round(36 + (Math.sqrt(w.n / max)) * (words.length > 30 ? big * 0.77 : big));
          let p = placed.get(key);
          if (p && p.size === size) { p.node.querySelector('sup').textContent = w.n > 1 ? w.n : ''; return; }
          let box = measure(w.w, size);
          let pos = null;
          for (let k = 0; k < 6 && !pos; k++) { pos = place(key, box); if (!pos) { size = Math.round(size * 0.8); box = measure(w.w, size); } }
          if (!pos) return;
          if (!p) {
            const node = h('span', { class: 'word ' + (idx === 0 ? 't0' : tones[(key.length + idx) % 5]) }, w.w, h('sup'));
            cloud.appendChild(node);
            p = { node };
            placed.set(key, p);
          }
          Object.assign(p, pos, { size });
          p.node.style.left = pos.x + 'px';
          p.node.style.top = pos.y + 'px';
          p.node.style.fontSize = size + 'px';
          p.node.querySelector('sup').textContent = w.n > 1 ? w.n : '';
        });
        for (const [k, p] of placed) if (!keys.has(k)) { p.node.remove(); placed.delete(k); }
      },
    };
  }

  B.nuage = (v, S) => {
    const s = v.slide;
    const q = h('h2', { class: 'n-text', text: s.question || 'Votre question…' });
    const cloud = wordCloud(1500, 600);
    const hint = h('p', { class: 'n-hint' });
    const el = h('div', { class: 'slide slide-nuage' }, h('div', { class: 'n-head' }, q), cloud.el, hint);
    let lastPhase = null;
    return {
      el,
      fit() { fitText(q, 68, 34); },
      update(v) {
        const words = v.words || [];
        cloud.update(words);
        const nb = v.answered || 0;
        hint.textContent = v.phase === 'intro' ? 'Préparez vos mots…' : v.phase === 'open'
          ? (words.length ? `${nb} participant${nb > 1 ? 's' : ''} · jusqu’à ${s.maxWords} mot${s.maxWords > 1 ? 's' : ''} chacun` : `Envoyez jusqu’à ${s.maxWords} mot${s.maxWords > 1 ? 's' : ''} depuis votre téléphone`)
          : 'Les envois sont terminés';
        if (v.phase !== lastPhase) { lastPhase = v.phase; fitText(q, 68, 34); }
      },
    };
  };

  // couronne de laurier (deux branches dorées)
  function laurelSvg() {
    const leaves = [];
    const branch = (dir) => {
      for (let i = 0; i < 11; i++) {
        const t = 0.06 + (i / 10) * 0.9;
        // courbe de Bézier quadratique du bas (centre) vers le haut (extérieur)
        const x0 = 200, y0 = 200, cx = 40, cy = 190, x1 = 60, y1 = 30;
        const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
        const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1;
        const dx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy);
        const ang = Math.atan2(dy, dx) * 180 / Math.PI;
        const size = 1 - t * 0.35;
        for (const side of [-1, 1]) {
          const a = ang + side * 38;
          const ox = Math.cos((a * Math.PI) / 180) * 16 * size, oy = Math.sin((a * Math.PI) / 180) * 16 * size;
          const X = dir > 0 ? x + ox : 400 - (x + ox);
          const A = dir > 0 ? a : 180 - a;
          leaves.push(`<ellipse cx="${X.toFixed(1)}" cy="${(y + oy).toFixed(1)}" rx="${(20 * size).toFixed(1)}" ry="${(7.5 * size).toFixed(1)}" transform="rotate(${A.toFixed(1)} ${X.toFixed(1)} ${(y + oy).toFixed(1)})"/>`);
        }
      }
    };
    branch(1); branch(-1);
    return `<svg class="laurel" viewBox="0 0 400 220" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--or-1)"/><stop offset=".5" style="stop-color:var(--or)"/><stop offset="1" style="stop-color:var(--or-sombre)"/></linearGradient></defs>
      <g fill="url(#lg)">${leaves.join('')}</g>
      <path d="M200 200 Q 70 190 62 32 M200 200 Q 330 190 338 32" fill="none" style="stroke:var(--or-sombre)" stroke-width="2.5"/>
      <path d="M200 186 L212 206 L200 214 L188 206 Z" style="fill:var(--or)"/></svg>`;
  }

  B.prix = (v, S) => {
    const s = v.slide;
    const n = s.laureates.length;
    const intro = h('div', { class: 'px-layer px-intro' },
      h('div', { class: 'sunburst' }),
      h('div', { class: 'px-laurel', html: laurelSvg() }),
      h('h2', { class: 'px-cat gold-text', text: s.title || 'Prix' }),
      s.subtitle ? h('p', { class: 'px-sub', text: s.subtitle }) : null);
    // l'image du lauréat (une affiche de film, par exemple) en entier et en grand, le texte plus petit à droite
    const poster = (src) => {
      const img = h('img', { class: 'px-photo', src, alt: '', decoding: 'async' });
      // la plus grande taille possible dans 900 × 860, sans rogner et en gardant les proportions
      const size = () => {
        const a = img.naturalWidth / img.naturalHeight;
        if (!a) return;
        let hh = 860, w = hh * a;
        if (w > 900) { w = 900; hh = w / a; }
        img.style.width = Math.round(w) + 'px'; img.style.height = Math.round(hh) + 'px';
        img.classList.add('ready');
      };
      if (img.complete) size(); else img.addEventListener('load', size);
      return h('div', { class: 'px-poster' }, h('div', { class: 'spot' }), img);
    };
    const scenes = s.laureates.map((l) => h('div', { class: 'px-layer px-scene' + (l.image ? ' has-img' : ' no-img') },
      l.image ? null : h('div', { class: 'spot' }),
      l.image ? poster(l.image) : null,
      h('div', { class: 'px-info' },
        h('p', { class: 'px-cat-small', text: s.title || '' }),
        h('h2', { class: 'px-name gold-text', text: l.name || '…' }),
        l.film ? h('p', { class: 'px-film', text: TR.film(l.film) }) : null,
        l.text ? h('p', { class: 'px-text', text: l.text }) : null)));
    const voteSlide = { id: s.id, type: 'vote', title: s.title || 'Prix', question: '', live: false, nominees: s.laureates.map((l) => ({ name: l.name, film: l.film, image: l.image })) };
    // l'enveloppe porte le nom de la catégorie (comme aux Oscars), et il est repris au-dessus du lauréat
    const vote = B.vote(Object.assign({}, v, { slide: voteSlide }), S, { cardText: s.title || 'Et le prix est attribué à…', cardCat: !!s.title, lead: s.title || 'Le prix est attribué à', openStatus: 'Votez pour votre lauréat préféré', allAtOnce: true, posters: true });
    const voteLayer = h('div', { class: 'px-layer px-vote' }, vote.el);
    const el = h('div', { class: 'slide slide-prix' }, intro, scenes, voteLayer);
    let lastKey = null;
    const which = (v) => (v.phase !== 'intro' ? 'vote' : (v.step || 0) === 0 ? 'intro' : v.step <= n ? 'scene' + (v.step - 1) : 'vote');
    return {
      el,
      chromeless: (v) => v.phase === 'intro' && which(v) !== 'vote',
      fit(v) {
        fitText(intro.querySelector('.px-cat'), 130, 54);
        scenes.forEach((sc) => {
          const img = sc.classList.contains('has-img');
          fitText(sc.querySelector('.px-name'), img ? 80 : 124, img ? 38 : 44);
          const f = sc.querySelector('.px-film'); if (f) fitText(f, img ? 42 : 56, img ? 24 : 30);
          const t = sc.querySelector('.px-text'); if (t) fitText(t, img ? 34 : 44, img ? 22 : 26);
        });
        vote.fit && vote.fit();
      },
      update(v) {
        const w = which(v);
        intro.classList.toggle('on', w === 'intro');
        scenes.forEach((sc, i) => sc.classList.toggle('on', w === 'scene' + i));
        voteLayer.classList.toggle('on', w === 'vote');
        const q = vote.el.querySelector('.v-q');
        q.textContent = v.phase === 'intro' ? (s.subtitle || (n > 1 ? 'Les lauréats' : 'Le lauréat')) : v.phase === 'open' || v.phase === 'closed' ? 'Votez pour votre lauréat préféré' : '';
        vote.update(Object.assign({}, v, { slide: voteSlide }));
        if (w !== lastKey) {
          if (lastKey !== null && w.startsWith('scene')) sfx(S, 'tada');
          lastKey = w; requestAnimationFrame(() => this.fit(v));
        }
      },
    };
  };

  // ------------------------------------------------------------ activité sur scène
  function teamCard(i, name, members, opts = {}) {
    const list = h('div', { class: 'tc-members' });
    const card = h('div', { class: `team-card t${i}` }, h('div', { class: 'tc-head' }, h('span', { text: name })), list, opts.extra || null);
    const add = (m, animate) => list.appendChild(h('span', { class: 'tc-m' + (animate ? ' new' : '') }, h('i', { text: m.avatar || '★' }), m.name));
    (members || []).forEach((m) => add(m, false));
    card.classList.toggle('many', (members || []).length > 8);
    return { card, list, add, clear: () => { list.textContent = ''; } };
  }
  function sparksEl(count) {
    const sp = h('div', { class: 'sparks' });
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
      const d = 260 + ((i * 97) % 420);
      sp.appendChild(h('i', { style: `--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d * 0.7)}px;--r:${(i * 47) % 360}deg;--t:${(1.4 + ((i * 13) % 10) / 10).toFixed(1)}s` }));
    }
    return sp;
  }

  B.scene = (v, S) => {
    const s = v.slide;
    const names = s.teams;
    const layer = (cls, ...kids) => h('div', { class: 'sc-layer ' + cls }, ...kids);
    // titre
    const intro = layer('sc-intro', h('div', { class: 'sunburst' }),
      h('h2', { class: 'sc-title gold-text', text: s.title || 'Activité sur scène' }),
      h('div', { class: 'orn' }, h('span'), h('i'), h('span')),
      h('p', { class: 'sc-sub', text: 'Activité sur scène' }));
    // tirage au sort
    const colA = teamCard(0, names[0], []), colB = teamCard(1, names[1], []);
    const rouletteName = h('div', { class: 'rl-name', text: '?' });
    const rouletteCap = h('p', { class: 'rl-cap', text: 'Tirage au sort' });
    const roulette = h('div', { class: 'roulette' }, h('div', { class: 'rl-box' }, rouletteName), rouletteCap);
    const draw = layer('sc-draw', h('p', { class: 'sc-draw-title', text: s.title || 'Activité sur scène' }), colA.card, roulette, colB.card);
    // activité
    const m = makeMedia(s.media, S.opts.preview);
    let vis = null, mediaBox = null;
    if (m) {
      if (s.media.kind === 'audio') { vis = audioVisual(); mediaBox = h('div', { class: 'sc-media is-audio' }, vis.el, m.el); }
      else mediaBox = h('div', { class: 'sc-media is-' + s.media.kind }, m.el);
    }
    const strip = h('div', { class: 'sc-strip' });
    const act = layer('sc-act' + (m ? ' has-media' : ' no-media'),
      mediaBox,
      h('div', { class: 'sc-info' }, h('h2', { class: 'sc-act-title gold-text', text: s.title || 'Activité sur scène' }), s.text ? h('p', { class: 'sc-text', text: s.text }) : null),
      strip);
    // délibération / vote / victoire
    const duelA = teamCard(0, names[0], []), duelB = teamCard(1, names[1], []);
    const duelHead = h('p', { class: 'sc-duel-head' });
    const duelStatus = h('p', { class: 'sc-duel-status' });
    const duel = layer('sc-duel', duelHead, h('div', { class: 'sc-duel-row' }, duelA.card, h('div', { class: 'sc-vs', text: '?' }), duelB.card), duelStatus);
    const winName = h('h2', { class: 'sc-win-name' });
    const winLead = h('p', { class: 'sc-win-lead' });
    const winMembers = h('div', { class: 'sc-win-members' });
    const winRes = h('div', { class: 'win-results sc-win-res' });
    const winPts = h('p', { class: 'sc-win-pts' });
    const win = layer('sc-win', h('div', { class: 'spot' }), sparksEl(70), winLead, winName, winMembers, winPts, winRes);
    const el = h('div', { class: 'slide slide-scene' }, intro, draw, act, duel, win);

    const offset = () => S.offset || 0;
    let drawnKey = null, timers = [], lastPhase = null, teamsSig = null;
    const stopTimers = () => { timers.forEach(clearTimeout); timers = []; };
    function fillTeams(t) {
      colA.clear(); colB.clear();
      (t[0] || []).forEach((x) => colA.add(x, false));
      (t[1] || []).forEach((x) => colB.add(x, false));
      colA.card.classList.toggle('many', (t[0] || []).length > 8);
      colB.card.classList.toggle('many', (t[1] || []).length > 8);
    }
    function animateDraw(v) {
      stopTimers();
      colA.clear(); colB.clear();
      const t = v.teams || [[], []];
      const order = [];
      for (let i = 0; i < Math.max(t[0].length, t[1].length); i++) { if (t[0][i]) order.push([0, t[0][i]]); if (t[1][i]) order.push([1, t[1][i]]); }
      const pool = (v.pool && v.pool.length ? v.pool : order.map((o) => o[1].name)) || ['?'];
      if (!order.length) { rouletteName.textContent = '—'; rouletteCap.textContent = 'Personne n’est connecté pour le tirage'; return; }
      const few = order.length <= 8;
      let at = 400;
      const spin = (ms) => {
        const end = at + ms;
        let n = 0;
        for (let k = at; k < end; k += 70) { const tickNow = n++ % 2 === 0; timers.push(setTimeout(() => { rouletteName.textContent = pool[Math.floor(Math.random() * pool.length)]; roulette.classList.add('spinning'); if (tickNow) sfx(S, 'roll'); }, k)); }
        at = end;
      };
      if (few) {
        order.forEach(([team, mem]) => {
          spin(1000);
          timers.push(setTimeout(() => {
            roulette.classList.remove('spinning');
            rouletteName.textContent = mem.name;
            roulette.classList.remove('land0', 'land1'); void roulette.offsetWidth; roulette.classList.add('land' + team);
            (team ? colB : colA).add(mem, true);
            sfx(S, 'pop');
          }, at));
          at += 500;
        });
      } else {
        spin(2200);
        timers.push(setTimeout(() => { roulette.classList.remove('spinning'); rouletteName.textContent = 'Les équipes sont faites !'; sfx(S, 'pop'); }, at));
        order.forEach(([team, mem], i) => timers.push(setTimeout(() => (team ? colB : colA).add(mem, true), at + i * 60)));
        at += order.length * 60;
      }
      timers.push(setTimeout(() => { rouletteName.textContent = 'À vous de jouer !'; rouletteCap.textContent = 'Les équipes sont formées'; roulette.classList.add('done'); sfx(S, 'tada'); }, at + 900));
    }
    function fillStrip(t) {
      strip.textContent = '';
      if (!t) return;
      [0, 1].forEach((i) => strip.appendChild(h('div', { class: 'sc-pill t' + i }, h('b', { text: names[i] }), h('span', { text: (t[i] || []).map((x) => x.name).join(', ') || '—' }))));
    }
    const which = (v) => ({ intro: 'intro', draw: 'draw', activity: 'act', judge: 'duel', open: 'duel', closed: 'duel', reveal: 'win' }[v.phase] || 'intro');
    return {
      el, player: m && m.player, media: s.media, vis, manualAutoplay: true,
      chromeless: (v) => !(v.phase === 'open' || v.phase === 'closed'),
      destroy() { stopTimers(); if (TR.sfx) TR.sfx.stopRoll(); },
      fit() {
        fitText(intro.querySelector('.sc-title'), 130, 54);
        fitText(act.querySelector('.sc-act-title'), m ? 76 : 110, 40);
        const tx = act.querySelector('.sc-text'); if (tx) fitText(tx, m ? 40 : 50, 24);
        fitText(winName, 150, 54);
      },
      update(v) {
        const w = which(v);
        [['intro', intro], ['draw', draw], ['act', act], ['duel', duel], ['win', win]].forEach(([k, e]) => e.classList.toggle('on', k === w));
        const t = v.teams || null;
        const sig = JSON.stringify(t);
        // tirage : animation une seule fois, à l'écran de projection, si le tirage vient d'avoir lieu
        if (v.phase === 'draw' && v.drawAt !== drawnKey) {
          drawnKey = v.drawAt;
          const fresh = !S.opts.preview && Date.now() + offset() < v.drawAt + v.drawMs;
          roulette.classList.remove('done', 'land0', 'land1');
          rouletteCap.textContent = 'Tirage au sort';
          if (fresh && !reduceMotion()) animateDraw(v);
          else { stopTimers(); fillTeams(t || [[], []]); rouletteName.textContent = (t && (t[0].length + t[1].length)) ? 'À vous de jouer !' : '—'; roulette.classList.add('done'); rouletteCap.textContent = t && (t[0].length + t[1].length) ? 'Les équipes sont formées' : 'Personne n’est connecté pour le tirage'; }
        } else if (v.phase !== 'draw' && sig !== teamsSig) { stopTimers(); fillTeams(t || [[], []]); }
        if (sig !== teamsSig) {
          teamsSig = sig;
          fillStrip(t);
          duelA.clear(); duelB.clear();
          (t ? t[0] : []).forEach((x) => duelA.add(x, false));
          (t ? t[1] : []).forEach((x) => duelB.add(x, false));
        }
        // délibération et vote
        duel.classList.toggle('voting', v.phase === 'open' || v.phase === 'closed');
        duelHead.textContent = v.phase === 'judge' ? 'Et la victoire revient à…' : 'Votez pour l’équipe gagnante';
        const nb = v.answered || 0;
        duelStatus.textContent = v.phase === 'judge' ? '' : v.phase === 'open' ? (nb ? `${nb} vote${nb > 1 ? 's' : ''} déposé${nb > 1 ? 's' : ''}` : 'Votez sur votre téléphone') : v.phase === 'closed' ? 'Les votes sont clos' : '';
        // victoire
        if (v.phase === 'reveal') {
          const wn = v.winner || [];
          const tie = wn.length > 1;
          winLead.textContent = tie ? 'Égalité parfaite' : 'Victoire de';
          winName.textContent = tie ? names.join(' & ') : names[wn[0] || 0];
          win.className = 'sc-layer sc-win on ' + (tie ? 'tie' : 'w' + (wn[0] || 0)) + (lastPhase && lastPhase !== 'reveal' && !S.opts.preview ? ' play' : '');
          winMembers.textContent = '';
          for (const i of (tie ? [0, 1] : [wn[0] || 0])) for (const x of (t && t[i]) || []) winMembers.appendChild(h('span', { class: 'tc-m t' + i }, h('i', { text: x.avatar || '★' }), x.name));
          winPts.textContent = s.points ? `+${s.points.toLocaleString('fr-CH')} points pour chaque membre` : '';
          winRes.textContent = '';
          if (v.results) {
            const tot = v.results.counts.reduce((a, b) => a + b, 0);
            names.forEach((n, i) => winRes.appendChild(h('div', { class: 'wr' + (wn.includes(i) ? ' w' : '') }, h('span', { text: n }), h('b', { text: (tot ? Math.round((v.results.counts[i] / tot) * 100) : 0) + ' %' }))));
          }
          requestAnimationFrame(() => fitText(winName, tie ? 110 : 150, 54));
        }
        // média de l'activité : lecture automatique en arrivant sur l'activité, pause en la quittant
        if (v.phase !== lastPhase) {
          if (lastPhase !== null && !S.opts.preview && TR.sfx) {
            if (v.phase === 'judge') TR.sfx.startRoll(); else TR.sfx.stopRoll();
            if (v.phase === 'reveal') sfx(S, 'victory');
          }
          if (m && m.player && !S.opts.preview) {
            if (v.phase === 'activity' && s.media.autoplay && lastPhase !== null) setTimeout(() => { if (S.cur && S.cur.player === m.player) S.media('play'); }, 700);
            if (lastPhase === 'activity') m.player.pause();
          }
          lastPhase = v.phase;
          requestAnimationFrame(() => this.fit(v));
        }
      },
    };
  };

  // ------------------------------------------------------------ grand final
  // podium (3e, 2e, roulement de tambour, 1re), l'équipe gagnante monte sur scène, puis le rideau tombe et la chanson démarre
  let trophyN = 0;
  function trophySvg() {
    const id = 'trG' + ++trophyN;
    return `<svg viewBox="0 0 120 140" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="#8a6420"/><stop offset=".45" stop-color="#ffe7a3"/><stop offset="1" stop-color="#a87a26"/></linearGradient></defs>
      <path d="M30 14h60v26c0 22-13 38-30 40-17-2-30-18-30-40z" fill="url(#${id})"/>
      <path d="M31 22H15c0 18 8 28 21 30M89 22h16c0 18-8 28-21 30" fill="none" stroke="url(#${id})" stroke-width="6"/>
      <rect x="54" y="79" width="12" height="23" fill="url(#${id})"/>
      <path d="M36 102h48l6 15H30z" fill="url(#${id})"/><rect x="25" y="117" width="70" height="11" rx="2" fill="url(#${id})"/>
      <path d="M60 25l4.2 8.6 9.5 1.4-6.9 6.7 1.6 9.4L60 46.7l-8.5 4.4 1.6-9.4-6.9-6.7 9.5-1.4z" fill="#fff6d8" opacity=".92"/></svg>`;
  }
  B.final = (v, S) => {
    const s = v.slide;
    const title = () => s.title || (v.finalBy === 'stars' ? 'Le palmarès des stars' : 'L’Oscar de la meilleure équipe');
    const layer = (cls, ...kids) => h('div', { class: 'sc-layer ' + cls }, ...kids);
    const label = (t) => (t ? (t.avatar ? t.avatar + ' ' : '') + t.name : '');
    const ord = (n) => (n === 1 ? '1re' : n + 'e');
    const introTitle = h('h2', { class: 'sc-title gold-text', text: title() });
    const intro = layer('fi-intro sc-intro', h('div', { class: 'sunburst' }), h('div', { class: 'fi-trophy', html: trophySvg() }), introTitle,
      h('div', { class: 'orn' }, h('span'), h('i'), h('span')), h('p', { class: 'sc-sub', text: 'Le podium de la soirée' }));
    // le podium : 2e à gauche, 1re au centre, 3e à droite
    const cols = {};
    const row = h('div', { class: 'fi-row' });
    for (const place of [2, 1, 3]) {
      const crest = h('span', { class: 'fi-crest' });
      const nm = h('b', { class: 'fi-name' });
      const sc = h('span', { class: 'fi-score' });
      const card = h('div', { class: 'fi-card' }, place === 1 ? h('div', { class: 'fi-burst' }) : null, crest, nm, sc);
      const col = h('div', { class: 'fi-col fi-p' + place }, place === 1 ? h('div', { class: 'fi-q', text: '?' }) : null, card, h('div', { class: 'fi-block' }, h('span', { text: String(place) })));
      row.appendChild(col);
      cols[place] = { col, crest, nm, sc, shown: false, cls: '' };
    }
    const ptitle = h('h2', { class: 'fi-title gold-text', text: title() });
    const pcap = h('p', { class: 'fi-cap' });
    const podium = layer('fi-podium', h('div', { class: 'fi-beams' }, h('i'), h('i')), ptitle, pcap, row);
    // l'équipe gagnante sur scène
    const stLead = h('p', { class: 'sc-win-lead' });
    const stName = h('h2', { class: 'sc-win-name' });
    const stMembers = h('div', { class: 'sc-win-members' });
    const stPrize = h('p', { class: 'sc-win-pts' });
    const stageL = layer('sc-win fi-stage', h('div', { class: 'spot' }), sparksEl(70), stLead, stName, stMembers, stPrize);
    // la chanson de la soirée dansante
    const m = makeMedia(s.media, S.opts.preview);
    const el = h('div', { class: 'slide slide-final' }, intro, podium, stageL, m ? h('div', { hidden: '' }, m.el) : null);
    // le rideau, au-dessus de tout l'écran (cadre et bas de page compris)
    const curtain = h('div', { class: 'fi-curtain' + (S.opts.preview ? ' preview' : '') },
      h('div', { class: 'fi-drape' }, s.curtainText ? h('p', { class: 'fi-ctext gold-text', text: s.curtainText }) : null),
      h('div', { class: 'fi-black' }));
    S.fx.appendChild(curtain);
    let lastPhase = null, songT = null;
    const which = (ph) => ({ intro: 'intro', p3: 'podium', p2: 'podium', drum: 'podium', p1: 'podium', stage: 'stage', black: 'stage', curtain: 'stage' }[ph] || 'intro');
    function fill(place, t) {
      const c = cols[place];
      if (c.cls) c.col.classList.remove(c.cls);
      c.cls = t && t.i != null ? 'sq-' + (t.i % 12) : '';
      if (c.cls) c.col.classList.add(c.cls);
      c.crest.textContent = t ? t.avatar || '★' : '';
      c.nm.textContent = t ? t.name : '';
      c.sc.textContent = t ? t.score.toLocaleString('fr-CH') + ' pts' + (v.finalBy !== 'stars' && t.size && v.teamScoring === 'moyenne' ? ' de moyenne' : '') : '';
    }
    return {
      el, player: m && m.player, media: m ? s.media : null, manualAutoplay: true, chromeless: true,
      destroy() { clearTimeout(songT); curtain.remove(); if (TR.sfx) TR.sfx.stopRoll(); },
      fit() {
        fitText(introTitle, 130, 54);
        fitText(ptitle, 72, 40);
        [1, 2, 3].forEach((p) => fitText(cols[p].nm, p === 1 ? 58 : 44, 24));
        fitText(stName, 150, 54);
        const ct = curtain.querySelector('.fi-ctext'); if (ct) fitText(ct, 150, 60);
      },
      update(nv) {
        v = nv;
        const ph = v.phase;
        const first = lastPhase === null;
        const live = !S.opts.preview && !first;
        [['intro', intro], ['podium', podium], ['stage', stageL]].forEach(([k, e]) => e.classList.toggle('on', which(ph) === k));
        const pod = v.podium || [];
        const n = v.podiumN || 0;
        podium.classList.toggle('drum', ph === 'drum');
        podium.classList.toggle('fi-won', ['p1', 'stage', 'curtain'].includes(ph));
        pcap.textContent = ph === 'drum' ? (v.finalBy === 'stars' ? 'Et la grande gagnante de la soirée est…' : 'Et l’Oscar de la meilleure équipe revient à…') : '';
        for (const place of [1, 2, 3]) {
          const c = cols[place];
          const t = pod[place - 1] || null;
          c.col.classList.toggle('vacant', place > n && n > 0);
          if (t && !c.shown) {
            fill(place, t);
            c.shown = true;
            c.col.classList.add('shown');
            if (live && !reduceMotion()) { c.col.classList.remove('land'); void c.col.offsetWidth; c.col.classList.add('land'); }
            if (live) sfx(S, place === 1 ? 'victory' : 'tada');
          } else if (!t && c.shown) { c.shown = false; c.col.classList.remove('shown', 'land'); fill(place, null); }
        }
        // sur scène
        const w = pod[0];
        stLead.textContent = v.finalBy === 'stars' ? 'Montez sur scène !' : 'Montez sur scène !';
        stName.textContent = label(w);
        stMembers.textContent = '';
        if (w && v.finalBy !== 'stars') for (const x of w.members || []) stMembers.appendChild(h('span', { class: 'tc-m' + (w.i != null ? ' sq-' + (w.i % 12) : '') }, h('i', { text: x.avatar || '★' }), x.name));
        stPrize.textContent = s.prize ? 'Votre récompense : ' + s.prize : (v.finalBy === 'stars' ? 'Venez chercher votre récompense !' : 'Venez chercher votre récompense !');
        stageL.className = 'sc-layer sc-win fi-stage' + (which(ph) === 'stage' ? ' on' : '') + (ph === 'stage' && live ? ' play' : '');
        if (ph !== lastPhase) {
          if (TR.sfx && !S.opts.preview) { if (ph === 'drum') TR.sfx.startRoll(); else TR.sfx.stopRoll(); }
          if (ph === 'stage' && live) sfx(S, 'tada');
          // le rideau
          curtain.classList.remove('down', 'done', 'dark', 'dark-now');
          clearTimeout(songT);
          // l'écran passe au noir (fondu) ; au clic suivant, la chanson démarre : sur le noir, ou le rideau tombe avec son texte
          if (ph === 'black' || (ph === 'curtain' && s.songScreen !== 'curtain')) curtain.classList.add(S.opts.preview || first || reduceMotion() || ph === 'curtain' ? 'dark-now' : 'dark');
          if (ph === 'curtain') {
            if (s.songScreen === 'curtain') curtain.classList.add(S.opts.preview || first || reduceMotion() ? 'done' : 'down');
            if (m && m.player && !S.opts.preview) songT = setTimeout(() => { if (S.cur && S.cur.player === m.player) S.media('restart'); }, first ? 200 : 400);
          } else if (lastPhase === 'curtain' && m && m.player) m.player.pause();
          lastPhase = ph;
          requestAnimationFrame(() => this.fit(v));
        }
      },
    };
  };

  // ------------------------------------------------------------ duel d'équipes
  // deux équipes tirées au sort, puis des stars de chacune ; chrono lancé par la régie ; la régie désigne le vainqueur
  B.duel = (v, S) => {
    const s = v.slide;
    const name = s.title || 'Duel sur scène';
    const layer = (cls, ...kids) => h('div', { class: 'sc-layer ' + cls }, ...kids);
    const label = (x) => (x ? (x.avatar ? x.avatar + ' ' : '') + x.name : '');
    // titre
    const intro = layer('du-intro sc-intro', h('div', { class: 'sunburst' }),
      h('div', { class: 'du-emblem', text: 'VS' }),
      h('h2', { class: 'sc-title gold-text', text: name }),
      h('div', { class: 'orn' }, h('span'), h('i'), h('span')),
      h('p', { class: 'sc-sub', text: 'Deux équipes tirées au sort s’affrontent sur scène' }));
    // arène : les deux équipes face à face
    function sideEl(k) {
      const crest = h('span', { class: 'du-crest' });
      const nm = h('b', { class: 'du-name', text: '?' });
      const picks = h('ul', { class: 'du-picks' });
      const card = h('div', { class: 'du-side unknown ' + (k ? 'b' : 'a') }, h('div', { class: 'du-side-head' }, crest, nm), picks);
      let cls = '';
      return {
        card, picks,
        set(t) {
          if (cls) card.classList.remove(cls);
          cls = t ? 'sq-' + (t.i % 12) : '';
          if (cls) card.classList.add(cls);
          card.classList.toggle('unknown', !t);
          crest.textContent = t ? t.avatar || '' : '';
          nm.textContent = t ? t.name : '?';
        },
      };
    }
    const A = sideEl(0), B2 = sideEl(1);
    const sides = [A, B2];
    const head = h('p', { class: 'du-head' });
    const actHead = h('div', { class: 'du-act-head' }, h('h2', { class: 'du-act-title gold-text', text: name }), s.text ? h('p', { class: 'du-act-text', text: s.text }) : null);
    const vs = h('div', { class: 'du-vs', text: 'VS' });
    // la musique du duel démarre avec la slide, continue pendant les tirages et tourne en boucle jusqu'à la fin
    // de l'activité (« Coupez ! » ou le choix du vainqueur) ; la pause du chrono la suspend.
    // Une vidéo, elle, démarre quand le duel commence (elle n'est visible qu'à ce moment-là).
    const mMedia = s.media && s.media.kind !== 'image' ? Object.assign({}, s.media, { loop: true }) : s.media;
    const m = makeMedia(mMedia, S.opts.preview);
    const isAudio = !!(s.media && s.media.kind === 'audio');
    let mediaWant = null, mediaPaused = false, volTok = 0, duckTimer = null, startTimer = null;
    // volume en douceur (fondu, atténuation pendant les tirages) ; un nouvel ordre annule le précédent
    function ramp(to, ms, done) {
      if (!m || !m.player) return;
      const tok = ++volTok, p = m.player, v0 = p.volume, t0 = performance.now();
      const step = () => {
        if (tok !== volTok) return;
        const k = Math.min(1, (performance.now() - t0) / ms);
        p.volume = Math.max(0, Math.min(1, v0 + (to - v0) * k));
        if (k < 1) requestAnimationFrame(step); else if (done) done();
      };
      requestAnimationFrame(step);
    }
    const fadeStop = () => ramp(0, 1200, () => { m.player.pause(); m.player.volume = 1; });
    function musicWanted() {
      const ph = v.phase;
      if (ph === 'intro' || ph === 'teams' || ph === 'players') return isAudio;
      if (ph !== 'activity') return false;
      const t = v.timer;
      if (!t || !t.started) return true;
      return t.running && TR.timerLeft(t, offset()) > 0;
    }
    function syncMedia() {
      if (!m || !m.player || S.opts.preview || s.media.kind === 'image') return;
      const want = musicWanted();
      if (want === mediaWant) return;
      const was = mediaWant;
      mediaWant = want;
      clearTimeout(startTimer);
      if (want) {
        ++volTok; m.player.volume = 1;
        const cmd = mediaPaused || (was === false && !m.player.paused) ? 'play' : 'restart';
        mediaPaused = false;
        const go = () => { if (!(S.cur && S.cur.player === m.player && mediaWant)) return; if (S.intro) S._pendingPlay = true; else S.media(cmd); };
        // à l'arrivée sur la slide : un court instant, le temps que la slide se pose
        if (was === null) startTimer = setTimeout(go, 700); else go();
      } else if (was) {
        const t = v.timer;
        mediaPaused = !!(v.phase === 'activity' && t && t.started && !t.running && TR.timerLeft(t, offset()) > 0);
        if (mediaPaused) { ++volTok; m.player.pause(); } else fadeStop();
      }
    }
    // pendant les tirages au sort, la musique baisse pour laisser entendre la roulette
    function duck(ms) {
      if (!m || !m.player || S.opts.preview || !mediaWant) return;
      ramp(0.35, 400);
      clearTimeout(duckTimer);
      duckTimer = setTimeout(() => { if (mediaWant) ramp(1, 1200); }, Math.max(1500, ms));
    }
    let vis = null, mediaBox = null;
    if (m) {
      if (s.media.kind === 'audio') { vis = audioVisual(); mediaBox = h('div', { class: 'du-media is-audio' }, vis.el, m.el); }
      else mediaBox = h('div', { class: 'du-media is-' + s.media.kind }, m.el);
    }
    const C = 2 * Math.PI * 150;
    const tm = h('div', { class: 'du-timer idle', html: `<svg viewBox="0 0 340 340" aria-hidden="true"><circle class="trk" cx="170" cy="170" r="150"/><circle class="arc" cx="170" cy="170" r="150" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg>` });
    const digits = h('div', { class: 'du-digits' });
    const cap = h('p', { class: 'du-cap' });
    tm.append(digits, cap);
    const mid = h('div', { class: 'du-mid' }, mediaBox, vs, s.time > 0 ? tm : null);
    const arena = layer('du-arena' + (m && s.media.kind !== 'audio' ? ' has-media' : '') + (s.time > 0 ? ' timed' : ''), head, actHead, h('div', { class: 'du-row' }, A.card, mid, B2.card));
    // victoire
    const winName = h('h2', { class: 'sc-win-name' });
    const winLead = h('p', { class: 'sc-win-lead' });
    const winMembers = h('div', { class: 'sc-win-members' });
    const winPts = h('p', { class: 'sc-win-pts' });
    const win = layer('sc-win du-win', h('div', { class: 'spot' }), sparksEl(70), winLead, winName, winMembers, winPts);
    const el = h('div', { class: 'slide slide-duel' }, intro, arena, win);

    const offset = () => S.offset || 0;
    let timers = [], teamsKey = null, picksKey = null, lastPhase = null, timerShown = null, timerEnded = null, timerStarted = null, tickSec = null;
    const stopTimers = () => { timers.forEach(clearTimeout); timers = []; };
    const at = (ms, fn) => timers.push(setTimeout(fn, Math.max(0, ms)));
    const slotEl = (x, fresh) => h('li', { class: 'du-slot' + (fresh ? ' new' : '') }, h('i', { text: x.avatar || '★' }), h('span', { text: x.name }));
    const emptySlot = () => h('li', { class: 'du-slot empty', text: '?' });
    function sizeSlots(n) { el.style.setProperty('--pfs', (n <= 2 ? 44 : n <= 3 ? 40 : n <= 5 ? 32 : n <= 7 ? 26 : 21) + 'px'); }
    function fillPicks(picks) {
      const n = Math.max(1, ...[0, 1].map((k) => (picks ? (picks[k] || []).length : s.perTeam)));
      sizeSlots(n);
      [0, 1].forEach((k) => {
        const list = sides[k].picks;
        list.textContent = '';
        if (picks) (picks[k] || []).forEach((x) => list.appendChild(slotEl(x, false)));
        else for (let i = 0; i < Math.min(s.perTeam, 10); i++) list.appendChild(emptySlot());
      });
    }
    function setSides(list) { [0, 1].forEach((k) => sides[k].set(list ? list[k] : null)); }
    // tirage des deux équipes : chaque carte fait défiler les équipes, puis se pose
    function animateTeams(v) {
      stopTimers();
      setSides(null); fillPicks(null);
      vs.className = 'du-vs hide';
      [A, B2].forEach((x) => x.card.classList.remove('land'));
      const pool = (v.pool && v.pool.length ? v.pool : v.sides) || [];
      const t0 = v.drawAt + 400 - (Date.now() + offset());
      const spin = (k, from, ms, avoid) => {
        const list = pool.filter((x) => !avoid || x.i !== avoid.i);
        let n = 0;
        for (let t = 0; t < ms; t += 40 + Math.round(t * t / 22000)) {
          const tickNow = n++ % 2 === 0;
          at(t0 + from + t, () => { sides[k].set(list[Math.floor(Math.random() * list.length)] || null); sides[k].card.classList.add('spinning'); if (tickNow) sfx(S, 'roll'); });
        }
      };
      const land = (k, when) => at(t0 + when, () => {
        sides[k].card.classList.remove('spinning');
        sides[k].set(v.sides[k]);
        sides[k].card.classList.remove('land'); void sides[k].card.offsetWidth; sides[k].card.classList.add('land');
        sfx(S, 'pop');
      });
      head.textContent = 'Tirage au sort des équipes…';
      spin(0, 0, 1800); land(0, 1900);
      spin(1, 2200, 1800, v.sides[0]); land(1, 4100);
      at(t0 + 4600, () => { vs.className = 'du-vs slam'; head.textContent = label(v.sides[0]) + '  contre  ' + label(v.sides[1]); sfx(S, 'clap'); });
    }
    // tirage des stars : les places se remplissent une à une (A, B, A, B…)
    function animatePicks(v) {
      stopTimers();
      fillPicks(null);
      const n = Math.max(0, ...[0, 1].map((k) => (v.picks[k] || []).length));
      sizeSlots(Math.max(1, n));
      [0, 1].forEach((k) => {
        const list = sides[k].picks;
        list.textContent = '';
        for (let i = 0; i < (v.picks[k] || []).length; i++) list.appendChild(emptySlot());
      });
      const t0 = v.picksAt + 500 - (Date.now() + offset());
      let step = 0;
      head.textContent = 'Qui monte sur scène ?';
      for (let i = 0; i < n; i++) {
        for (const k of [0, 1]) {
          const x = (v.picks[k] || [])[i];
          if (!x) continue;
          const start = step * 1500;
          const pool = (v.picksPool && v.picksPool[k] && v.picksPool[k].length ? v.picksPool[k] : [x.name]);
          let c = 0;
          for (let t = 0; t < 1150; t += 45 + Math.round(t * t / 26000)) {
            const tickNow = c++ % 2 === 0;
            at(t0 + start + t, () => { const li = sides[k].picks.children[i]; if (!li) return; li.className = 'du-slot spinning'; li.textContent = pool[Math.floor(Math.random() * pool.length)]; if (tickNow) sfx(S, 'roll'); });
          }
          at(t0 + start + 1200, () => { const li = sides[k].picks.children[i]; if (li) li.replaceWith(slotEl(x, true)); sfx(S, 'pop'); });
          step++;
        }
      }
      at(t0 + step * 1500 + 300, () => { head.textContent = 'Place au duel !'; sfx(S, 'tada'); });
    }
    function render(txt) {
      digits.textContent = '';
      for (const ch of txt) digits.appendChild(h('span', { class: ch === ':' ? 'c' : 'd', text: ch }));
    }
    const which = (ph) => ({ intro: 'intro', teams: 'arena', players: 'arena', activity: 'arena', judge: 'arena', reveal: 'win' }[ph] || 'intro');
    return {
      el, player: m && m.player, media: s.media, vis, manualAutoplay: true, chromeless: true,
      destroy() { stopTimers(); clearTimeout(duckTimer); clearTimeout(startTimer); ++volTok; if (TR.sfx) TR.sfx.stopRoll(); },
      fit() {
        fitText(intro.querySelector('.sc-title'), 130, 54);
        fitText(actHead.querySelector('.du-act-title'), 66, 36);
        const tx = actHead.querySelector('.du-act-text'); if (tx) fitText(tx, 36, 22);
        sides.forEach((x) => fitText(x.card.querySelector('.du-name'), 50, 26));
        fitText(winName, 150, 54);
      },
      update(nv) {
        v = nv;
        const ph = v.phase;
        const w = which(ph);
        [['intro', intro], ['arena', arena], ['win', win]].forEach(([k, e]) => e.classList.toggle('on', k === w));
        ['teams', 'players', 'act', 'judge'].forEach((k) => arena.classList.toggle(k, (ph === 'activity' ? 'act' : ph) === k));
        const now = Date.now() + offset();
        // les équipes
        if (v.sides && v.drawAt !== teamsKey) {
          teamsKey = v.drawAt;
          picksKey = null;
          const fresh = ph === 'teams' && !S.opts.preview && !reduceMotion() && now < v.drawAt + v.drawMs;
          if (fresh) { animateTeams(v); duck(v.drawAt + v.drawMs - now); }
          else { stopTimers(); setSides(v.sides); vs.className = 'du-vs'; if (!v.picks) fillPicks(null); }
        } else if (!v.sides) { teamsKey = null; stopTimers(); setSides(null); fillPicks(null); vs.className = 'du-vs'; }
        // les stars sur scène
        if (v.picks && v.picksAt !== picksKey) {
          picksKey = v.picksAt;
          const fresh = ph === 'players' && !S.opts.preview && !reduceMotion() && now < v.picksAt + v.picksMs;
          if (fresh) { animatePicks(v); duck(v.picksAt + v.picksMs - now); } else { stopTimers(); setSides(v.sides); vs.className = 'du-vs'; fillPicks(v.picks); }
        } else if (!v.picks && picksKey !== null) { picksKey = null; fillPicks(null); }
        if (ph === 'teams' && !timers.length) head.textContent = v.sides ? label(v.sides[0]) + '  contre  ' + label(v.sides[1]) : 'Formez d’abord les équipes';
        if (ph === 'players' && !timers.length) head.textContent = 'Place au duel !';
        if (ph === 'judge') head.textContent = 'Et la victoire revient à…';
        vs.textContent = ph === 'judge' ? '?' : 'VS';
        // victoire
        if (ph === 'reveal') {
          const wn = v.winner || [];
          const tie = wn.length > 1;
          const sd = v.sides || [];
          winLead.textContent = tie ? 'Égalité parfaite' : 'Victoire de';
          winName.textContent = tie ? sd.map(label).join(' & ') : label(sd[wn[0] || 0]);
          win.className = 'sc-layer sc-win du-win on ' + (tie ? 'tie' : 'w' + (wn[0] || 0)) + (lastPhase && lastPhase !== 'reveal' && !S.opts.preview ? ' play' : '');
          winMembers.textContent = '';
          for (const k of (tie ? [0, 1] : [wn[0] || 0])) for (const x of (v.picks && v.picks[k]) || []) winMembers.appendChild(h('span', { class: 'tc-m sq-' + ((sd[k] ? sd[k].i : k) % 12) }, h('i', { text: x.avatar || '★' }), x.name));
          winPts.textContent = s.points ? `+${s.points.toLocaleString('fr-CH')} points pour chaque star de l’équipe` + (tie ? ' (les deux équipes)' : '') : '';
          requestAnimationFrame(() => fitText(winName, tie ? 100 : 150, 54));
        }
        if (ph !== lastPhase) {
          if (lastPhase !== null && !S.opts.preview && TR.sfx) {
            if (ph === 'judge') TR.sfx.startRoll(); else TR.sfx.stopRoll();
            if (ph === 'reveal') sfx(S, (v.winner || []).length > 1 ? 'tada' : 'victory');
          }
          lastPhase = ph;
          requestAnimationFrame(() => this.fit(v));
        }
        syncMedia();
        this.tick();
      },
      // chrono du duel
      tick() {
        syncMedia();
        const t = v.timer;
        if (!t || v.phase !== 'activity') return;
        const left = TR.timerLeft(t, offset());
        const end = left <= 0 && t.started;
        if (timerStarted === null) timerStarted = t.started;
        else if (t.started && !timerStarted) { timerStarted = true; if (t.running) { sfx(S, 'clap'); tm.classList.remove('go'); void tm.offsetWidth; tm.classList.add('go'); } }
        else if (!t.started) timerStarted = false;
        if (timerEnded === null) timerEnded = end; // pas de clap si l'écran s'ouvre après la fin
        else if (end && !timerEnded) { timerEnded = true; if (t.running || t.endsAt) sfx(S, 'clap'); }
        else if (!end) timerEnded = false;
        const txt = end ? 'Coupez !' : fmtCount(left);
        if (txt !== timerShown) {
          timerShown = txt;
          if (end) digits.textContent = txt; else render(txt);
          const secs = Math.ceil(left / 1000);
          if (!end && t.running && secs <= 5 && secs > 0 && tickSec !== secs) sfx(S, 'tick');
          tickSec = secs;
        }
        const arc = tm.querySelector('.arc');
        arc.style.strokeDashoffset = (C * (1 - Math.min(1, left / Math.max(1, t.total)))).toFixed(1);
        const state = end ? 'end' : !t.started ? 'idle' : t.running ? 'run' : 'pause';
        tm.className = 'du-timer ' + state + (!end && t.started && left <= 10000 ? ' final' : '') + (tm.classList.contains('go') ? ' go' : '');
        const c = state === 'idle' ? 'Prêt ?' : state === 'pause' ? 'Pause' : state === 'end' ? 'Temps écoulé' : '';
        if (cap.textContent !== c) cap.textContent = c;
      },
    };
  };

  // ------------------------------------------------------------ battle de danse
  // deux équipes tirées au sort choisissent leur danseur, la vidéo montre la chorégraphie, puis la battle :
  // la vidéo tourne en fond (en boucle), la salle vote en direct, une jauge et des cœurs montrent les votes
  B.danse = (v, S) => {
    const s = v.slide;
    const name = s.title || 'Battle de danse';
    const layer = (cls, ...kids) => h('div', { class: 'sc-layer ' + cls }, ...kids);
    const label = (x) => (x ? (x.avatar ? x.avatar + ' ' : '') + x.name : '');
    const offset = () => S.offset || 0;
    const pts = (n) => Number(n || 0).toLocaleString('fr-CH');
    // la vidéo : un seul élément pour toute la slide (elle ne repart pas de zéro d'une étape à l'autre)
    const vid = s.video ? h('video', { class: 'da-video', src: TR.mediaUrl(s.video.src), preload: S.opts.preview ? 'metadata' : 'auto', playsinline: '' }) : null;
    const vStart = s.video ? Math.max(0, s.video.start || 0) : 0;
    const vEnd = () => (s.video && s.video.end > vStart ? Math.min(s.video.end, vid.duration || s.video.end) : vid.duration);
    if (vid) {
      vid.loop = !!s.loop && !vStart && !(s.video && s.video.end); // extrait (début / fin) : la boucle est faite à la main
      if (S.opts.preview) vid.muted = true;
      vid.addEventListener('timeupdate', () => {
        const e = vEnd();
        if (s.video.end && isFinite(e) && vid.currentTime >= e - 0.03) { if (s.loop) { try { vid.currentTime = vStart; } catch {} } else vid.pause(); }
      });
      vid.addEventListener('ended', () => { if (s.loop && !vid.loop) { try { vid.currentTime = vStart; } catch {} vid.play().catch(() => {}); } });
    }
    const vbox = h('div', { class: 'da-vbox' }, vid);
    // titre et règles
    const solo = s.pick !== 'teams'; // volontaires choisis par la régie
    const NUMW = ['Deux', 'Deux', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit'];
    const nWord = () => NUMW[Math.max(2, Math.min(8, v.danceN || s.count || 2))];
    const rules = [
      ...(solo ? [['🙋', nWord() + ' volontaires montent sur scène']] : [['🎲', 'Deux équipes sont tirées au sort'], ['🙋', 'Chaque équipe choisit son danseur sur les téléphones']]),
      [s.video ? '🎬' : '💃', s.video ? 'Regardez bien la chorégraphie… puis reproduisez-la !' : 'Place à la chorégraphie !'],
      ['📱', 'Toute la salle vote en direct pour son danseur préféré'],
    ];
    const intro = layer('da-intro sc-intro', h('div', { class: 'sunburst' }),
      h('div', { class: 'du-emblem da-emblem', text: '💃' }),
      h('h2', { class: 'sc-title gold-text', text: name }),
      h('div', { class: 'orn' }, h('span'), h('i'), h('span')),
      s.text ? h('p', { class: 'sc-sub', text: s.text }) : null,
      h('ul', { class: 'da-rules' }, rules.map(([i, t]) => h('li', null, h('b', { text: i }), h('span', { text: t })))),
      s.points ? h('p', { class: 'da-prize', text: solo ? `🏆 +${pts(s.points)} points pour le danseur gagnant` : `🏆 +${pts(s.points)} points pour chaque star de l’équipe gagnante` }) : null,
      solo ? h('div', { class: 'da-vol' }, h('p', { class: 'da-vol-t' }), h('div', { class: 'da-vol-av' })) : null);
    const volT = intro.querySelector('.da-vol-t'), volAv = intro.querySelector('.da-vol-av');
    let volShown = -1;
    // les deux équipes face à face (tirage, choix du danseur, danseurs désignés)
    function sideEl(k) {
      const crest = h('span', { class: 'du-crest' });
      const nm = h('b', { class: 'du-name', text: '?' });
      const body = h('div', { class: 'da-body' });
      const card = h('div', { class: 'du-side unknown ' + (k ? 'b' : 'a') }, h('div', { class: 'du-side-head' }, crest, nm), body);
      let cls = '';
      return {
        card, body,
        set(t) {
          if (cls) card.classList.remove(cls);
          cls = t ? 'sq-' + (t.i % 12) : '';
          if (cls) card.classList.add(cls);
          card.classList.toggle('unknown', !t);
          crest.textContent = t ? t.avatar || '' : '';
          nm.textContent = t ? t.name : '?';
        },
      };
    }
    const A = sideEl(0), B2 = sideEl(1);
    const sides = [A, B2];
    const head = h('p', { class: 'du-head' });
    const vs = h('div', { class: 'du-vs', text: 'VS' });
    const arena = layer('du-arena da-arena', head, h('div', { class: 'du-row' }, A.card, h('div', { class: 'du-mid' }, vs), B2.card));
    // à partir de trois danseurs : une rangée au lieu du face-à-face
    const lhead = h('p', { class: 'du-head' });
    const lrow = h('div', { class: 'da-lrow' });
    const lineup = layer('da-lineup', lhead, lrow);
    const many = () => (v.dancers || []).length > 2;
    function lineCard(x, t, k) {
      return h('div', { class: 'da-lcard' + (t ? ' sq-' + (t.i % 12) : '') },
        h('div', { class: 'da-lteam' }, h('span', { text: t ? t.avatar || '' : '' }), h('b', { text: t ? t.name : '' })),
        h('div', { class: 'da-dancer' }, h('i', { text: x ? x.avatar || '★' : '?' }), h('b', { text: x ? x.name : '?' })));
    }
    function showLineup(anim) {
      stopTimers();
      const d = v.dancers || [], sd = v.sides || [];
      lrow.textContent = '';
      lrow.style.setProperty('--n', d.length);
      lrow.classList.toggle('compact', d.length >= 5);
      const cs = d.map((x, k) => lineCard(x, sd[k], k));
      cs.forEach((c) => lrow.appendChild(c));
      const fitL = () => cs.forEach((c) => fitText(c.querySelector('.da-dancer b'), d.length >= 5 ? 34 : 48, 18));
      requestAnimationFrame(fitL); setTimeout(fitL, 200);
      if (!anim) { lhead.textContent = 'Place à la battle !'; return; }
      lhead.textContent = 'Et sur scène, pour danser…';
      cs.forEach((c) => c.classList.add('wait'));
      const t0 = v.picksAt + 400 - (Date.now() + offset());
      cs.forEach((c, k) => at(t0 + 300 + k * 700, () => { c.classList.remove('wait'); c.classList.add('land'); sfx(S, 'pop'); }));
      at(t0 + 300 + cs.length * 700 + 200, () => { lhead.textContent = 'Place à la battle !'; sfx(S, 'tada'); });
    }
    // la vidéo de la chorégraphie, en plein écran
    const vtag = h('p', { class: 'da-vtag', text: '🎬 La chorégraphie' });
    const vnames = h('p', { class: 'da-vnames' });
    const vlayer = layer('da-vlayer', vtag, vnames);
    // la battle : chrono, deux danseurs, jauge des votes
    const tdig = h('b', { class: 'da-tdig' });
    const timer = h('div', { class: 'da-timer' }, tdig);
    function cardEl(k) {
      const av = h('span', { class: 'da-av' });
      const nm = h('b', { class: 'da-nm' });
      const tm = h('span', { class: 'da-tm' });
      const card = h('div', { class: 'da-card ' + (k ? 'b' : 'a') }, av, h('div', { class: 'da-who' }, nm, tm));
      return { card, av, nm, tm };
    }
    const C0 = cardEl(0), C1 = cardEl(1);
    const cards = [C0, C1];
    const fillA = h('i', { class: 'da-fill a' }), fillB = h('i', { class: 'da-fill b' });
    const knot = h('span', { class: 'da-knot', text: '💃' });
    const count = h('p', { class: 'da-count' });
    const pctA = h('b', { class: 'da-pc a' }), pctB = h('b', { class: 'da-pc b' });
    const meter = h('div', { class: 'da-meter' }, h('div', { class: 'da-pcs' }, pctA, pctB), h('div', { class: 'da-bar' }, fillA, fillB, knot), count);
    const call = h('p', { class: 'da-call', text: '📱 Votez sur votre téléphone !' });
    const band2 = h('div', { class: 'da-band' }, C0.card, meter, C1.card);
    const mband = h('div', { class: 'da-mband' });
    const mcount = h('p', { class: 'da-count da-mcount' });
    let mcards = [], mkey = null;
    const battle = layer('da-battle', h('div', { class: 'da-top' }, h('p', { class: 'da-btitle', text: name }), timer, call), band2, h('div', { class: 'da-mwrap' }, mband, mcount));
    // victoire
    const winLead = h('p', { class: 'sc-win-lead' });
    const winName = h('h2', { class: 'sc-win-name' });
    const winTeam = h('div', { class: 'sc-win-members' });
    const winVotes = h('p', { class: 'da-win-votes' });
    const winPts = h('p', { class: 'sc-win-pts' });
    const win = layer('sc-win du-win da-win', h('div', { class: 'spot' }), sparksEl(70), winLead, winName, winTeam, winVotes, winPts);
    // cœurs et avatars qui montent pendant la battle
    const fxc = h('canvas', { class: 'da-fxc', width: 1920, height: 1080 });
    const el = h('div', { class: 'slide slide-danse' }, vbox, intro, arena, lineup, vlayer, battle, win, fxc);

    let timers = [], teamsKey = null, picksKey = null, lastPhase = null, lastVotes = null, tickSec = null, volTok = 0;
    const stopTimers = () => { timers.forEach(clearTimeout); timers = []; };
    const at = (ms, fn) => timers.push(setTimeout(fn, Math.max(0, ms)));
    function setSides(list) { [0, 1].forEach((k) => sides[k].set(list ? list[k] : null)); }
    function animateTeams() {
      stopTimers();
      setSides(null);
      [0, 1].forEach((k) => { sides[k].body.textContent = ''; sides[k].body.appendChild(h('p', { class: 'da-wait', text: '💃 ?' })); sides[k].card.classList.remove('land'); });
      vs.className = 'du-vs hide';
      const pool = (v.pool && v.pool.length ? v.pool : v.sides) || [];
      const t0 = v.drawAt + 400 - (Date.now() + offset());
      const spin = (k, from, ms, avoid) => {
        const list = pool.filter((x) => !avoid || x.i !== avoid.i);
        let n = 0;
        for (let t = 0; t < ms; t += 40 + Math.round(t * t / 22000)) {
          const tickNow = n++ % 2 === 0;
          at(t0 + from + t, () => { sides[k].set(list[Math.floor(Math.random() * list.length)] || null); sides[k].card.classList.add('spinning'); if (tickNow) sfx(S, 'roll'); });
        }
      };
      const land = (k, when) => at(t0 + when, () => {
        sides[k].card.classList.remove('spinning');
        sides[k].set(v.sides[k]);
        sides[k].card.classList.remove('land'); void sides[k].card.offsetWidth; sides[k].card.classList.add('land');
        sfx(S, 'pop');
      });
      head.textContent = 'Tirage au sort des équipes…';
      spin(0, 0, 1800); land(0, 1900);
      spin(1, 2200, 1800, v.sides[0]); land(1, 4100);
      at(t0 + 4600, () => { vs.className = 'du-vs slam'; head.textContent = label(v.sides[0]) + '  contre  ' + label(v.sides[1]); sfx(S, 'clap'); });
    }
    // choix du danseur : qui est désigné par ses coéquipiers
    function renderChoose() {
      [0, 1].forEach((k) => {
        const c = (v.choose || [])[k] || { top: [], voters: 0, size: 0 };
        const max = Math.max(1, ...c.top.map((x) => x.n));
        const body = sides[k].body;
        body.textContent = '';
        body.append(h('ul', { class: 'da-tally' }, c.top.map((x, i) => h('li', { class: (i === 0 && x.n ? 'lead' : '') },
          h('i', { text: x.avatar || '★' }), h('span', { text: x.name }), h('em', { style: `--w:${x.n / max}` }, h('b', { text: x.n || '' }))))),
          h('p', { class: 'da-tnote', text: c.size ? `${c.voters} / ${c.size} ont choisi` : 'Personne dans cette équipe' }));
      });
    }
    // danseurs désignés : leur nom tourne parmi les coéquipiers, puis se pose
    function dancerEl(x, fresh) { return h('div', { class: 'da-dancer' + (fresh ? ' new' : '') }, h('i', { text: x ? x.avatar || '★' : '?' }), h('b', { text: x ? x.name : '?' })); }
    function showDancers(anim) {
      stopTimers();
      if (!anim) { [0, 1].forEach((k) => { sides[k].body.textContent = ''; sides[k].body.appendChild(dancerEl((v.dancers || [])[k], false)); }); return; }
      const t0 = v.picksAt + 400 - (Date.now() + offset());
      head.textContent = 'Et sur scène, pour danser…';
      if (solo) {
        [0, 1].forEach((k) => { sides[k].body.textContent = ''; sides[k].body.appendChild(h('p', { class: 'da-wait', text: '💃 ?' })); });
        vs.className = 'du-vs hide';
        [0, 1].forEach((k) => at(t0 + 300 + k * 900, () => {
          sides[k].body.textContent = ''; sides[k].body.appendChild(dancerEl((v.dancers || [])[k], true));
          sides[k].card.classList.remove('land'); void sides[k].card.offsetWidth; sides[k].card.classList.add('land');
          sfx(S, 'pop');
        }));
        at(t0 + 2000, () => { head.textContent = 'Place à la battle !'; vs.className = 'du-vs slam'; sfx(S, 'tada'); });
        return;
      }
      [0, 1].forEach((k) => {
        const body = sides[k].body;
        body.textContent = '';
        const spinEl = h('div', { class: 'da-dancer spinning' }, h('i', { text: '💃' }), h('b', { text: '?' }));
        body.appendChild(spinEl);
        const pool = (v.picksPool && v.picksPool[k] && v.picksPool[k].length ? v.picksPool[k] : [((v.dancers || [])[k] || {}).name || '?']);
        let c = 0;
        for (let t = 0; t < 1300; t += 50 + Math.round(t * t / 26000)) {
          const tickNow = c++ % 2 === 0;
          at(t0 + k * 1600 + t, () => { spinEl.lastChild.textContent = pool[Math.floor(Math.random() * pool.length)]; if (tickNow) sfx(S, 'roll'); });
        }
        at(t0 + k * 1600 + 1350, () => { body.textContent = ''; body.appendChild(dancerEl((v.dancers || [])[k], true)); sfx(S, 'pop'); });
      });
      at(t0 + 3300, () => { head.textContent = 'Place à la battle !'; vs.className = 'du-vs slam'; sfx(S, 'tada'); });
    }
    // vidéo : calée sur l'heure du serveur, pour que l'écran et la régie montrent le même moment
    function ramp(to, ms) {
      if (!vid) return;
      const tok = ++volTok, v0 = vid.volume, t0 = performance.now();
      const step = () => {
        if (tok !== volTok) return;
        const k = Math.min(1, (performance.now() - t0) / ms);
        vid.volume = Math.max(0, Math.min(1, v0 + (to - v0) * k));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    function syncVideo() {
      if (!vid) return;
      const want = !!v.videoAt && ['video', 'open', 'reveal'].includes(v.phase);
      if (!want) {
        if (!vid.paused) vid.pause();
        try { if (Math.abs(vid.currentTime - vStart) > 0.05 && vid.readyState) vid.currentTime = vStart; } catch {}
        return;
      }
      const dur = vEnd() - vStart;
      let t = Math.max(0, (Date.now() + offset() - v.videoAt) / 1000);
      if (isFinite(dur) && dur > 0) {
        if (s.loop) t %= dur;
        else if (t >= dur - 0.05) { if (!vid.paused) vid.pause(); return; } // vidéo terminée : la dernière image reste
      }
      let gap = Math.abs(vid.currentTime - vStart - t);
      if (isFinite(dur) && dur > 0 && s.loop) gap = Math.min(gap, dur - gap);
      if (gap > 1.2 && vid.readyState) { try { vid.currentTime = vStart + t; } catch {} }
      if (vid.paused && !vid.ended) {
        const pr = vid.play();
        if (pr && pr.catch) pr.catch(() => { if (!vid.muted) { vid.muted = true; vid.play().catch(() => {}); } });
      }
    }
    // jauge et cartes des danseurs
    function renderBattle() {
      const d = v.dancers || [], sd = v.sides || [];
      [0, 1].forEach((k) => {
        const c = cards[k], x = d[k], t = sd[k];
        c.card.className = 'da-card ' + (k ? 'b' : 'a') + (t ? ' sq-' + (t.i % 12) : '') + (c.card.classList.contains('bump') ? ' bump' : '');
        c.av.textContent = x ? x.avatar || '★' : '?';
        c.nm.textContent = x ? x.name : '?';
        c.tm.textContent = t ? label(t) : '';
      });
      const vt = v.votes || [0, 0], tot = vt[0] + vt[1];
      const pa = tot ? vt[0] / tot : 0.5;
      fillA.style.width = (pa * 100).toFixed(1) + '%';
      fillB.style.width = ((1 - pa) * 100).toFixed(1) + '%';
      knot.style.left = (pa * 100).toFixed(1) + '%';
      pctA.textContent = tot ? Math.round(pa * 100) + ' %' : '–';
      pctB.textContent = tot ? 100 - Math.round(pa * 100) + ' %' : '–';
      [0, 1].forEach((k) => { if (sd[k]) { const col = 'sq-' + (sd[k].i % 12); (k ? fillB : fillA).className = 'da-fill ' + (k ? 'b ' : 'a ') + col; } });
      count.textContent = tot ? `${tot} vote${tot > 1 ? 's' : ''}` + (v.voters ? ` sur ${v.voters}` : '') + ' · on peut changer d’avis' : 'Les votes sont ouverts !';
      if (lastVotes && v.phase === 'open') [0, 1].forEach((k) => { if (vt[k] > lastVotes[k]) bump(k); });
      lastVotes = vt.slice();
    }
    function renderMulti() {
      const d = v.dancers || [], sd = v.sides || [], vt = v.votes || d.map(() => 0);
      const key = JSON.stringify([d, sd]);
      if (key !== mkey) {
        mkey = key;
        mband.textContent = '';
        mband.style.setProperty('--n', d.length);
        mband.classList.toggle('compact', d.length >= 5);
        mcards = d.map((x, k) => {
          const pc = h('b', { class: 'da-mpc' }), bar = h('i', { class: 'da-mbar' });
          const nm = h('b', { class: 'da-mnm', text: x ? x.name : '?' });
          const card = h('div', { class: 'da-mcard' + (sd[k] ? ' sq-' + (sd[k].i % 12) : '') },
            h('span', { class: 'da-av', text: x ? x.avatar || '★' : '?' }), nm,
            h('span', { class: 'da-tm', text: sd[k] && !sd[k].solo ? (sd[k].avatar ? sd[k].avatar + ' ' : '') + sd[k].name : '' }), pc, h('span', { class: 'da-mtrack' }, bar));
          mband.appendChild(card);
          return { card, pc, bar, nm };
        });
        const fitAll = () => mcards.forEach((c) => (d.length >= 5 ? fitText(c.nm, 30, 16) : fitText(c.nm, 40, 20)));
        requestAnimationFrame(fitAll); setTimeout(fitAll, 150); setTimeout(fitAll, 900);
      }
      const tot = vt.reduce((a, b) => a + b, 0), max = Math.max(0, ...vt);
      mcards.forEach((c, k) => {
        const share = tot ? vt[k] / tot : 0;
        c.pc.textContent = tot ? Math.round(share * 100) + ' %' : '–';
        c.bar.style.width = (share * 100).toFixed(1) + '%';
        c.card.classList.toggle('lead', !!max && vt[k] === max);
      });
      mcount.textContent = tot ? `${tot} vote${tot > 1 ? 's' : ''}` + (v.voters ? ` sur ${v.voters}` : '') + ' · on peut changer d’avis' : 'Les votes sont ouverts !';
      if (lastVotes && v.phase === 'open') vt.forEach((n, k) => { if (n > (lastVotes[k] || 0)) bump(k); });
      lastVotes = vt.slice();
    }
    function bump(k) { const c = many() ? mcards[k] && mcards[k].card : cards[k] && cards[k].card; if (!c) return; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); }
    // particules
    const P = [];
    const imgCache = new Map();
    function emo(ch, size) {
      const key = ch + '|' + size;
      if (imgCache.has(key)) return imgCache.get(key);
      const c = document.createElement('canvas'); c.width = c.height = Math.ceil(size * 1.3);
      const g = c.getContext('2d'); g.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(ch, c.width / 2, c.height / 2 + size * 0.06);
      imgCache.set(key, c);
      return c;
    }
    const CHEERS = ['❤️', '🔥', '👏', '✨', '💃', '🕺', '🎉', '💖'];
    function spawn(side, kind, a) {
      if (S.opts.preview && !S.opts.live) return;
      if (P.length > 260) P.splice(0, P.length - 260);
      const n = (v.dancers || []).length;
      const x0 = n > 2 ? 40 + (1840 / n) * (side + 0.5) : side ? 1590 : 330, y0 = n > 2 ? 860 : 900;
      const now = performance.now();
      if (kind === 'vote') {
        P.push({ ch: a || '⭐', size: 70, x: x0 + (Math.random() - 0.5) * 120, y: y0 - 40, vx: (side ? -1 : 1) * (40 + Math.random() * 60), vy: -260 - Math.random() * 80, t0: now, life: 2600, sw: Math.random() * 6, plus: true });
        for (let i = 0; i < 7; i++) P.push({ ch: CHEERS[(Math.random() * 3) | 0], size: 34, x: x0 + (Math.random() - 0.5) * 220, y: y0, vx: (Math.random() - 0.5) * 220, vy: -200 - Math.random() * 220, t0: now, life: 1800 + Math.random() * 600, sw: Math.random() * 6 });
      } else {
        P.push({ ch: CHEERS[(Math.random() * CHEERS.length) | 0], size: 40 + Math.random() * 22, x: x0 + (Math.random() - 0.5) * 260, y: y0 + 20, vx: (Math.random() - 0.5) * 120, vy: -230 - Math.random() * 160, t0: now, life: 2000 + Math.random() * 800, sw: Math.random() * 6 });
      }
      if (!drawing) { drawing = true; requestAnimationFrame(draw); }
    }
    let drawing = false, lastT = 0;
    const g = fxc.getContext('2d');
    function draw(t) {
      const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016); lastT = t;
      g.clearRect(0, 0, 1920, 1080);
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i], age = t - p.t0;
        if (age > p.life) { P.splice(i, 1); continue; }
        p.x += p.vx * dt + Math.sin(age / 260 + p.sw) * 0.9; p.y += p.vy * dt; p.vy += 40 * dt; p.vx *= 0.985;
        const k = age / p.life;
        g.globalAlpha = k < 0.1 ? k * 10 : k > 0.7 ? (1 - k) / 0.3 : 1;
        const sc = (k < 0.12 ? 0.5 + k * 4.2 : 1) * p.size;
        const im = emo(p.ch, Math.round(p.size));
        g.drawImage(im, p.x - (im.width * sc) / p.size / 2, p.y - (im.height * sc) / p.size / 2, (im.width * sc) / p.size, (im.height * sc) / p.size);
        if (p.plus) { g.font = '800 34px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText('+1', p.x + 46, p.y - 30); g.fillStyle = '#ffe7a3'; g.fillText('+1', p.x + 46, p.y - 30); }
      }
      g.globalAlpha = 1;
      if (P.length) requestAnimationFrame(draw); else { drawing = false; lastT = 0; g.clearRect(0, 0, 1920, 1080); }
    }
    const which = (ph) => (ph === 'face' && many() ? 'line' : { intro: 'intro', teams: 'arena', choose: 'arena', face: 'arena', video: 'video', open: 'battle', reveal: 'win' }[ph] || 'intro');
    return {
      el, chromeless: true, ownTimer: true,
      stageCls: (nv) => (['video', 'open', 'reveal'].includes(nv.phase) && s.video ? 'da-full' : ''),
      fx(d) { if (d && Number.isInteger(d.side) && d.side >= 0 && d.side < Math.max(2, (v.dancers || []).length) && v.phase === 'open') { spawn(d.side, d.k, d.a); if (d.k === 'vote') bump(d.side); } },
      destroy() { stopTimers(); ++volTok; P.length = 0; if (vid) { try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch {} } },
      fit() {
        fitText(intro.querySelector('.sc-title'), 120, 54);
        sides.forEach((x) => fitText(x.card.querySelector('.du-name'), 50, 26));
        cards.forEach((c) => { fitText(c.nm, 56, 30); fitText(c.tm, 28, 20); });
        fitText(winName, 140, 54);
      },
      update(nv) {
        v = nv;
        const ph = v.phase;
        const w = which(ph);
        [['intro', intro], ['arena', arena], ['line', lineup], ['video', vlayer], ['battle', battle], ['win', win]].forEach(([k, e]) => e.classList.toggle('on', k === w));
        battle.classList.toggle('multi', many());
        if (solo) { const r0 = intro.querySelector('.da-rules li span'); if (r0) r0.textContent = nWord() + ' volontaires montent sur scène'; }
        // les volontaires qui se signalent sur leur téléphone
        if (volT && ph === 'intro') {
          const n = v.volN || 0;
          volT.textContent = n ? `🙋 ${n} volontaire${n > 1 ? 's' : ''}… qui d’autre ?` : '🙋 Qui veut danser ? Répondez sur votre téléphone !';
          if (n !== volShown) {
            const av = v.volAv || [];
            volAv.textContent = '';
            av.forEach((a, i) => volAv.appendChild(h('span', { class: i >= av.length - Math.max(0, n - volShown) && volShown >= 0 ? 'new' : '', text: a })));
            if (volShown >= 0 && n > volShown && !S.opts.preview) sfx(S, 'pop');
            volShown = n;
          }
        }
        el.classList.toggle('vid-on', !!vid && !!v.videoAt && ['video', 'open', 'reveal'].includes(ph));
        el.dataset.phase = ph;
        ['teams', 'choose', 'face'].forEach((k) => arena.classList.toggle(k, ph === k));
        const now = Date.now() + offset();
        // les équipes
        if (solo && v.sides && !timers.length) setSides(v.sides); // volontaires : la couleur suit l'équipe du danseur
        if (v.sides && v.drawAt !== teamsKey) {
          teamsKey = v.drawAt;
          const fresh = ph === 'teams' && !S.opts.preview && !reduceMotion() && now < v.drawAt + v.drawMs;
          if (fresh) animateTeams(); else { stopTimers(); setSides(v.sides); vs.className = 'du-vs'; }
        } else if (!v.sides) { teamsKey = null; stopTimers(); setSides(null); }
        if (ph === 'teams' && !timers.length) { head.textContent = v.sides ? label(v.sides[0]) + '  contre  ' + label(v.sides[1]) : 'Formez d’abord les équipes'; [0, 1].forEach((k) => { sides[k].body.textContent = ''; sides[k].body.appendChild(h('p', { class: 'da-wait', text: '💃 ?' })); }); }
        if (ph === 'choose') { stopTimers(); picksKey = null; head.textContent = 'Qui va danser ? Choisissez sur vos téléphones'; renderChoose(); vs.className = 'du-vs'; }
        if (ph === 'face' && v.dancers && many() && v.picksAt !== picksKey) {
          picksKey = v.picksAt;
          showLineup(!S.opts.preview && !reduceMotion() && now < v.picksAt + v.picksMs);
        } else if (ph === 'face' && v.dancers && v.picksAt !== picksKey) {
          picksKey = v.picksAt;
          const fresh = !S.opts.preview && !reduceMotion() && now < v.picksAt + v.picksMs;
          showDancers(fresh);
          if (!fresh) head.textContent = 'Place à la battle !';
        }
        if (ph === 'video') vnames.textContent = (v.dancers || []).map((x) => (x ? x.name : '?')).join(many() ? '  ·  ' : '  🆚  ') + '  ·  regardez bien !';
        if ((ph === 'open' || ph === 'reveal') && many()) renderMulti();
        else if (ph === 'open' || ph === 'reveal') { renderBattle(); if (lastPhase !== ph) requestAnimationFrame(() => cards.forEach((c) => { fitText(c.nm, 56, 30); fitText(c.tm, 28, 20); })); }
        // victoire
        if (ph === 'reveal' && v.result) {
          const wn = v.result.winner || [], tie = wn.length > 1, d = v.dancers || [], sd = v.sides || [];
          const vt = v.result.votes || [0, 0], tot = vt.reduce((a, b) => a + b, 0);
          winLead.textContent = tie ? 'Égalité parfaite !' : 'La salle a choisi';
          winName.textContent = tie ? wn.map((k) => (d[k] ? d[k].name : '?')).join(' & ') : (d[wn[0]] ? label(d[wn[0]]) : '?');
          winTeam.textContent = '';
          for (const k of wn) if (sd[k] && !sd[k].solo) winTeam.appendChild(h('span', { class: 'tc-m sq-' + (sd[k].i % 12) }, h('i', { text: sd[k].avatar || '★' }), sd[k].name));
          winVotes.textContent = !tot ? (solo ? 'Aucun vote : tous les danseurs se partagent la victoire' : 'Aucun vote : les deux équipes se partagent la victoire')
            : vt.length > 2 ? (tie ? `${vt[wn[0]]} voix chacun, sur ${tot}` : `${vt[wn[0]]} voix sur ${tot} · ${Math.round((vt[wn[0]] / tot) * 100)} % des votes`)
            : `${vt[0]} voix contre ${vt[1]}` + (tie ? '' : ` · ${Math.round((vt[wn[0]] / tot) * 100)} % des votes`);
          const pp = Math.round(s.points / Math.max(1, wn.length));
          winPts.textContent = !pp ? '' : solo ? `+${pts(pp)} points pour ` + (tie ? 'chaque gagnant' : 'le danseur') : `+${pts(pp)} points pour chaque star de l’équipe` + (tie ? ' (les deux équipes)' : '');
          win.className = 'sc-layer sc-win du-win da-win on ' + (tie ? 'tie' : 'w' + wn[0]) + (lastPhase && lastPhase !== 'reveal' && !S.opts.preview ? ' play' : '');
          requestAnimationFrame(() => fitText(winName, tie ? 100 : 140, 54));
        }
        if (ph !== lastPhase) {
          if (lastPhase !== null && !S.opts.preview) {
            if (ph === 'open' && lastPhase !== 'reveal') sfx(S, 'clap');
            if (ph === 'reveal') sfx(S, (v.result && v.result.winner.length > 1) ? 'tada' : 'victory');
          }
          if (vid && !S.opts.preview) { if (ph === 'reveal') ramp(0.25, 1500); else { ++volTok; vid.volume = 1; } }
          if (ph !== 'open') { lastVotes = null; P.length = 0; }
          lastPhase = ph;
          requestAnimationFrame(() => this.fit(v));
        }
        syncVideo();
        this.tick();
      },
      tick() {
        if (!this._vt || performance.now() - this._vt > 500) { this._vt = performance.now(); syncVideo(); }
        if (v.phase !== 'open' || !v.endsAt) return;
        const left = Math.max(0, v.endsAt - (Date.now() + offset()));
        const txt = left > 0 ? fmtTime(Math.ceil(left / 1000)) : 'Coupez !';
        if (tdig.textContent !== txt) {
          tdig.textContent = txt;
          const secs = Math.ceil(left / 1000);
          if (left > 0 && secs <= 5 && tickSec !== secs && !S.opts.preview) sfx(S, 'tick');
          tickSec = secs;
        }
        timer.classList.toggle('final', left > 0 && left <= 10000);
        timer.classList.toggle('end', left <= 0);
      },
    };
  };

  // ------------------------------------------------------------ blind test sur scène
  // un groupe tiré au sort joue une musique de film ; la salle tape le titre ; le premier qui trouve gagne
  B.blindtest = (v, S) => {
    const s = v.slide;
    const name = s.title || 'Blind test sur scène';
    const layer = (cls, ...kids) => h('div', { class: 'sc-layer ' + cls }, ...kids);
    const notes = h('div', { class: 'bt-notes', 'aria-hidden': 'true' }, ['♪', '♫', '♩', '♬', '♪', '♫', '♬', '♩'].map((n, i) => h('i', { text: n, style: `--i:${i}` })));
    // titre
    const intro = layer('sc-intro bt-intro', h('div', { class: 'sunburst' }), notes,
      name.trim().toLowerCase() !== 'blind test sur scène' ? h('p', { class: 'bt-kicker', text: 'Blind test sur scène' }) : null,
      h('h2', { class: 'sc-title gold-text', text: name }),
      h('div', { class: 'orn' }, h('span'), h('i'), h('span')),
      h('p', { class: 'sc-sub', text: s.text || 'Une équipe joue une musique de film, la salle devine le titre.' }));
    // tirage au sort
    const rlAv = h('div', { class: 'bt-rl-av' });
    const rouletteName = h('div', { class: 'rl-name', text: '?' });
    const rouletteCap = h('p', { class: 'rl-cap', text: 'Qui va monter sur scène ?' });
    const roulette = h('div', { class: 'roulette bt-roulette' }, h('div', { class: 'rl-box' }, rlAv, rouletteName), rouletteCap);
    const draw = layer('bt-draw', h('p', { class: 'sc-draw-title', text: name }), roulette);
    // le groupe joue, la salle devine
    const eq = h('span', { class: 'bt-eq' }, [0, 1, 2, 3, 4].map((i) => h('i', { style: `--i:${i}` })));
    const playWho = h('span', { class: 'bt-who' });
    // vidéo (ou image) projetée pendant le chrono : seule à l'écran, presque plein écran, avec le compte à rebours
    const vm = makeMedia(s.video, S.opts.preview);
    const cloud = wordCloud(1560, 470);
    const playHint = h('p', { class: 'n-hint bt-hint' });
    const play = vm
      ? layer('bt-play with-video', h('div', { class: 'bt-video is-' + s.video.kind }, vm.el))
      : layer('bt-play', h('div', { class: 'bt-stage-pill' }, eq, playWho), h('h2', { class: 'bt-ask', text: 'Quel est ce film ?' }), cloud.el, playHint);
    function videoOn(on, fresh) {
      if (!vm || !vm.player || S.opts.preview) return;
      const p = vm.player;
      if (on) {
        p.muted = !s.videoSound; p.volume = 1;
        if (fresh) { try { p.currentTime = s.video.start || 0; } catch {} }
        const pr = p.play(); if (pr && pr.catch) pr.catch(() => {});
      } else if (!p.paused) { if (s.videoSound) fadeOut(p); else p.pause(); }
    }
    // musique de la slide : dès l'arrivée, pendant que la salle devine, ou après la réponse
    const when = s.musicWhen || 'start';
    const m = makeMedia(s.media, S.opts.preview);
    let vis = null;
    if (m && when === 'reveal') {
      const bar = h('div', { class: 'a-prog' }, h('i'));
      const time = h('div', { class: 'a-time' });
      vis = { el: h('div', { class: 'bt-orig' }, h('span', { class: 'bt-eq' }, [0, 1, 2, 3, 4].map((i) => h('i', { style: `--i:${i}` }))), h('span', { class: 'bt-orig-txt', text: 'La musique originale' }), bar, time, m.el), prog: bar.firstChild, time };
    }
    const winLead = h('p', { class: 'sc-win-lead' });
    const winName = h('h2', { class: 'sc-win-name bt-win-name' });
    const winTime = h('p', { class: 'bt-win-time' });
    const solLead = h('p', { class: 'bt-sol-lead' });
    const solution = h('h3', { class: 'bt-solution gold-text' });
    const winPts = h('p', { class: 'sc-win-pts' });
    const win = layer('sc-win bt-win', h('div', { class: 'spot' }), sparksEl(70), winLead, winName, winTime, solLead, solution, winPts, vis ? vis.el : null);
    const el = h('div', { class: 'slide slide-scene slide-blindtest' }, intro, draw, play, win, m && !vis ? h('div', { class: 'bt-audio', hidden: '' }, m.el) : null);
    const wantsMusic = (ph) => (when === 'start' ? ph === 'intro' || ph === 'draw' || (ph === 'open' && !s.cutMusic) : when === 'open' ? ph === 'open' : ph === 'reveal');
    // la musique s'efface doucement au lieu de s'arrêter net
    function fadeOut(p) {
      if (!p || p.paused) return;
      const v0 = p.volume, t0 = performance.now();
      const step = () => {
        const k = (performance.now() - t0) / 900;
        if (k >= 1 || p.paused) { p.pause(); p.volume = 1; return; }
        p.volume = Math.max(0, v0 * (1 - k));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    function startMusic(delay, restart) {
      clearTimeout(playTimer);
      playTimer = setTimeout(() => {
        if (!(S.cur && S.cur.player === m.player && S.view && wantsMusic(S.view.phase))) return;
        m.player.volume = 1;
        if (S.intro) { S._pendingPlay = true; return; }
        S.media(restart ? 'restart' : 'play');
      }, delay);
    }

    const offset = () => S.offset || 0;
    let drawnKey = null, timers = [], lastPhase = null, playTimer = null;
    const stopTimers = () => { timers.forEach(clearTimeout); timers = []; };
    const showName = (p) => { rlAv.textContent = (p && p.avatar) || ''; rouletteName.textContent = p ? p.name : '—'; };
    function landed(v, sounds) {
      roulette.classList.remove('spinning', 'land0'); void roulette.offsetWidth;
      showName(v.performer);
      if (!v.performer) { rouletteCap.textContent = 'Personne n’est connecté pour le tirage'; return; }
      roulette.classList.add('land0');
      rouletteCap.textContent = v.performer.team ? 'à vous de jouer !' : 'monte sur scène !';
      if (sounds) { sfx(S, 'pop'); timers.push(setTimeout(() => sfx(S, 'tada'), 700)); }
    }
    function animateDraw(v) {
      stopTimers();
      roulette.classList.remove('land0');
      rouletteCap.textContent = 'Qui va monter sur scène ?';
      const pool = v.pool && v.pool.length ? v.pool : [v.performer ? v.performer.name : '?'];
      if (v.drawManual) { landed(v, true); return; }
      rlAv.textContent = '';
      let n = 0;
      // la roulette ralentit avant de s'arrêter
      let at = 300;
      for (let k = 0; at < 3200; k++) {
        const tickNow = n++ % 2 === 0;
        timers.push(setTimeout(() => { rouletteName.textContent = pool[Math.floor(Math.random() * pool.length)]; roulette.classList.add('spinning'); if (tickNow) sfx(S, 'roll'); }, at));
        at += 60 + Math.pow(k / 46, 3) * 260;
      }
      timers.push(setTimeout(() => landed(v, true), at));
    }
    const fmtSecs = (ms) => { const t = Math.round(ms / 1000); return t < 60 ? `${t} seconde${t > 1 ? 's' : ''}` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };
    const which = (v) => ({ intro: 'intro', draw: 'draw', open: 'play', reveal: 'win' }[v.phase] || 'intro');
    return {
      el, player: m && m.player, media: s.media, vis, manualAutoplay: true,
      chromeless: (v) => v.phase !== 'open' || !!vm,
      // avec une vidéo : pendant le chrono, rien d'autre que la vidéo et le compte à rebours
      stageCls: (v) => (vm && v.phase === 'open' ? 'bt-full' + (s.time > 0 ? ' bt-full-timer' : '') : ''),
      label: '',
      destroy() { stopTimers(); clearTimeout(playTimer); if (vm && vm.player) vm.player.pause(); },
      fit() {
        fitText(intro.querySelector('.sc-title'), 130, 54);
        fitText(rouletteName, 110, 44);
        fitText(winName, 140, 50);
        fitText(solution, 120, 44);
      },
      update(v) {
        const w = which(v);
        [['intro', intro], ['draw', draw], ['play', play], ['win', win]].forEach(([k, e]) => e.classList.toggle('on', k === w));
        // tirage : animation une seule fois, à l'écran de projection, si le tirage vient d'avoir lieu
        if (v.phase === 'draw' && v.drawAt !== drawnKey) {
          drawnKey = v.drawAt;
          const fresh = !S.opts.preview && Date.now() + offset() < v.drawAt + v.drawMs;
          if (fresh && !reduceMotion()) animateDraw(v);
          else { stopTimers(); landed(v, false); }
        }
        // le groupe joue
        const p = v.performer;
        playWho.textContent = '';
        if (p && p.team) playWho.append('Sur scène : ', h('b', { text: (p.avatar ? p.avatar + ' ' : '') + p.name }));
        else if (p) playWho.append(h('b', { text: (p.avatar ? p.avatar + ' ' : '') + p.name }), ' joue une musique de film');
        else playWho.append('Une musique de film sur scène');
        cloud.update(v.words || [], 88);
        const nb = v.answered || 0;
        playHint.textContent = nb ? `${nb} proposition${nb > 1 ? 's' : ''} · le premier qui trouve le titre gagne la manche` : 'Tapez le titre du film sur votre téléphone : le premier qui trouve gagne !';
        // réponse
        if (v.phase === 'reveal') {
          const f = v.found;
          win.classList.toggle('nobody', !f);
          winLead.textContent = f ? 'Trouvé par' : 'Le temps est écoulé !';
          winName.textContent = f ? (f.avatar ? f.avatar + ' ' : '') + f.name : 'Personne n’a trouvé';
          winTime.textContent = f ? (f.by ? 'grâce à ' + f.by + ', ' : '') + 'en ' + fmtSecs(f.ms) : '';
          solLead.textContent = f ? 'Le film' : 'C’était';
          solution.textContent = v.solution || '';
          // pas de titre saisi dans la régie : on n'affiche pas de réponse vide
          solLead.hidden = solution.hidden = !v.solution;
          const pts = [];
          if (f && s.points) pts.push(`+${s.points.toLocaleString('fr-CH')} points pour ${f.name}`);
          if (f && f.performer && s.playerPoints && p) pts.push(`+${s.playerPoints.toLocaleString('fr-CH')} pour ${p.name}, ${p.team ? 'sur scène' : 'qui a joué'}`);
          winPts.textContent = pts.join(' · ');
          if (lastPhase !== 'reveal') requestAnimationFrame(() => { fitText(winName, f ? 140 : 110, 50); fitText(solution, 120, 44); });
        }
        if (v.phase !== lastPhase) {
          // la vidéo démarre avec le chrono (« C'est parti ») et s'arrête à la réponse
          if (v.phase === 'open') videoOn(true, true); else if (lastPhase === 'open') videoOn(false);
          win.classList.toggle('play', v.phase === 'reveal' && lastPhase !== null && lastPhase !== 'reveal' && !S.opts.preview);
          if (lastPhase !== null && !S.opts.preview && v.phase === 'reveal') sfx(S, v.found ? (m && when === 'reveal' ? 'tada' : 'victory') : 'whoosh');
          if (m && !S.opts.preview) {
            const now = wantsMusic(v.phase), before = lastPhase !== null && wantsMusic(lastPhase);
            if (lastPhase === null) { if (now && when !== 'reveal') startMusic(900, false); }
            else if (now && !before) startMusic(when === 'reveal' ? (v.found ? 2800 : 2200) : 150, true);
            else if (!now && before) { clearTimeout(playTimer); fadeOut(m.player); }
          }
          if (v.phase !== 'draw') stopTimers();
          lastPhase = v.phase;
          requestAnimationFrame(() => this.fit(v));
        }
      },
    };
  };

  // ------------------------------------------------------------ entracte
  // cloches de fin d'entracte (réglage propre à chaque slide « Entracte »)
  TR.chime = function () { if (TR.sfx) TR.sfx.play('chime', { force: true }); };
  // nom d'équipe saisi avec son émoji (« 🍿 Les Pop-Corn Stars »)
  TR.splitTeamName = function (t) {
    const m = /^\s*(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*(.*)$/u.exec(t || '');
    return m && m[2].trim() ? { avatar: m[1], name: m[2].trim() } : { avatar: '', name: String(t || '').trim() };
  };

  // formation des équipes : les stars inscrites sont réparties une à une dans les équipes
  B.equipes = (v, S) => {
    const s = v.slide;
    const title = h('h2', { class: 'eq-title gold-text', text: s.title || 'Formation des équipes' });
    const sub = h('p', { class: 'eq-sub' });
    const grid = h('div', { class: 'eq-grid' });
    const el = h('div', { class: 'slide slide-equipes' }, h('div', { class: 'eq-head' }, title, sub), grid);
    let cards = [], sig = null, drawnKey = null, timers = [], animating = false;
    const stopTimers = () => { timers.forEach(clearTimeout); timers = []; animating = false; };
    const offset = () => S.offset || 0;
    function build(squads) {
      const names = squads.map((q) => q.avatar + '|' + q.name).join('§');
      if (names === sig && cards.length) return;
      sig = names;
      grid.textContent = '';
      const n = squads.length;
      grid.style.setProperty('--cols', n <= 4 ? n : Math.ceil(n / 2) <= 6 ? Math.ceil(n / 2) : Math.ceil(n / 3));
      cards = squads.map((q, i) => {
        const list = h('ul', { class: 'eq-list' });
        const card = h('div', { class: 'eq-card sq-' + (i % 12) },
          h('div', { class: 'eq-card-head' }, q.avatar ? h('span', { class: 'eq-emoji', text: q.avatar }) : null, h('b', { class: 'eq-name', text: q.name })),
          list);
        grid.appendChild(card);
        return { card, list };
      });
    }
    const memberEl = (m, fresh) => h('li', { class: fresh ? 'new' : '' }, h('i', { text: m.avatar || '★' }), h('span', { text: m.name }));
    function fill(squads) {
      squads.forEach((q, i) => {
        const c = cards[i];
        if (!c) return;
        c.list.textContent = '';
        for (const m of q.members) c.list.appendChild(memberEl(m, false));
        c.card.classList.toggle('empty', !q.members.length);
      });
      sizeLists(squads);
    }
    // taille du texte selon l'équipe la plus nombreuse
    function sizeLists(squads) {
      const max = Math.max(1, ...squads.map((q) => q.members.length));
      const rows = Math.ceil(squads.length / (Number(grid.style.getPropertyValue('--cols')) || 4));
      const avail = rows <= 1 ? 560 : rows === 2 ? 236 : 140;
      const twoCols = max * 34 > avail * 1.25;
      const per = twoCols ? Math.ceil(max / 2) : max;
      const fs = Math.max(15, Math.min(30, Math.floor(avail / per / 1.42)));
      grid.style.setProperty('--fs', fs + 'px');
      grid.classList.toggle('two-cols', twoCols);
      shrinkToFit(fs);
    }
    // si une liste déborde encore (nom d'équipe sur 3 lignes, équipe plus nombreuse), on réduit le texte
    function shrinkToFit(fs) {
      if (!el.isConnected) { requestAnimationFrame(() => el.isConnected && shrinkToFit(fs)); return; }
      const over = () => cards.some((c) => c.list.scrollHeight > c.list.clientHeight + 1);
      while (fs > 14 && over()) { fs -= 1; grid.style.setProperty('--fs', fs + 'px'); }
    }
    function animate(v) {
      stopTimers();
      animating = true;
      const squads = v.squads || [];
      const all = [];
      squads.forEach((q, i) => q.members.forEach((m) => all.push([m.k ?? 0, i, m])));
      all.sort((a, b) => a[0] - b[0]);
      cards.forEach((c) => { c.list.textContent = ''; c.card.classList.add('empty'); });
      sizeLists(squads);
      const step = v.teamStep || 250;
      const t0 = v.drawAt + 600 - (Date.now() + offset());
      all.forEach(([, i, m], idx) => {
        timers.push(setTimeout(() => {
          const c = cards[i];
          if (!c) return;
          c.list.appendChild(memberEl(m, true));
          c.card.classList.remove('empty');
          c.card.classList.remove('ping'); void c.card.offsetWidth; c.card.classList.add('ping');
          sub.textContent = '';
          sub.append(h('span', { class: 'eq-who', text: (m.avatar ? m.avatar + ' ' : '') + m.name }), ' rejoint ', h('b', { text: (squads[i].avatar ? squads[i].avatar + ' ' : '') + squads[i].name }));
          sfx(S, 'roll');
        }, Math.max(0, t0 + idx * step)));
      });
      timers.push(setTimeout(() => {
        animating = false;
        sizeLists(squads);
        sfx(S, 'tada');
        el.classList.add('done');
        if (S.view && S.view.slide && S.view.slide.id === s.id) upd(S.view);
      }, Math.max(0, t0 + all.length * step + 300)));
    }
    let lastSquads = null;
    function upd(v) {
      const squads = v.squads || [];
      lastSquads = squads;
      build(squads);
      const drawn = v.phase !== 'intro' && squads.some((q) => q.members.length);
      el.classList.toggle('drawn', drawn);
      if (drawn && v.drawAt !== drawnKey) {
        drawnKey = v.drawAt;
        const fresh = !S.opts.preview && !reduceMotion() && Date.now() + offset() < v.drawAt + v.drawMs;
        if (fresh) { el.classList.remove('done'); sub.textContent = 'Tirage au sort des équipes…'; animate(v); return; }
      }
      if (animating) return;
      if (!drawn) {
        stopTimers(); drawnKey = null;
        fill(squads);
        const n = v.stars || 0;
        sub.textContent = `${squads.length} équipes · ${n} star${n > 1 ? 's' : ''} inscrite${n > 1 ? 's' : ''}`;
        return;
      }
      fill(squads);
      el.classList.add('done');
      sub.textContent = s.text || 'Les équipes sont faites ! Votre téléphone vous dit où vous êtes.';
    }
    return {
      el,
      update: upd,
      // une fois les polices chargées, les en-têtes peuvent prendre plus de place : on refait la mise en page
      fit: () => { fitText(title, 64, 36); if (lastSquads && !animating) sizeLists(lastSquads); },
      destroy: stopTimers,
    };
  };

  function fmtCount(ms) {
    const sec = Math.ceil(ms / 1000);
    const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
    return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
  }
  TR.fmtCount = fmtCount;
  TR.timerLeft = (t, offset) => (!t ? 0 : t.running ? Math.max(0, t.endsAt - (Date.now() + (offset || 0))) : t.remaining);

  // lien du mur de photos du photobooth (le lien, ou la ligne <iframe …> copiée depuis /admin)
  TR.wallUrl = (x) => {
    let t = String(x || '').trim();
    if (!t) return '';
    const mm = t.match(/src\s*=\s*["']([^"']+)["']/i);
    if (mm) t = mm[1];
    t = t.replace(/&amp;/g, '&');
    if (!/^https?:\/\//i.test(t)) t = 'https://' + t;
    try {
      const u = new URL(t);
      if (!['https:', 'http:'].includes(u.protocol) || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return '';
      if (['/', '', '/admin', '/cabine', '/index.html'].includes(u.pathname)) u.pathname = '/ecran';
      if (!u.searchParams.has('embed')) u.searchParams.set('embed', '1');
      return u.toString();
    } catch { return ''; }
  };

  B.entracte = (v, S) => {
    const s = v.slide;
    if (v.wall || v.photowallLocked) return entracteWall(v, S);
    const m = makeMedia(s.media, S.opts.preview);
    let vis = null, mediaBox = null;
    if (m) {
      if (s.media.kind === 'audio') { vis = audioVisual(); mediaBox = h('div', { class: 'en-media is-audio' }, vis.el, m.el); }
      else mediaBox = h('div', { class: 'en-media is-' + s.media.kind }, m.el);
    }
    const count = h('div', { class: 'en-count', 'aria-live': 'off' });
    const status = h('p', { class: 'en-status' });
    const title = h('h2', { class: 'en-title gold-text', text: s.title || 'Entracte' });
    const text = s.text ? h('p', { class: 'en-text', text: s.text }) : null;
    const info = h('div', { class: 'en-info' }, title, h('div', { class: 'orn' }, h('span'), h('i'), h('span')), count, status, text);
    const audioOnly = m && s.media.kind === 'audio';
    const el = h('div', { class: 'slide slide-entracte ' + (m && !audioOnly ? 'has-media media-' + s.media.kind : audioOnly ? 'has-audio' : 'no-media') }, audioOnly ? null : mediaBox, info, audioOnly ? mediaBox : null);
    let timer = v.timer, shown = null, ended = null;
    function render(txt) {
      // chiffres à largeur fixe : le compte à rebours ne « danse » pas
      count.textContent = '';
      for (const ch of txt) count.appendChild(h('span', { class: ch === ':' ? 'c' : 'd', text: ch }));
    }
    return {
      el, player: m && m.player, media: s.media, vis, chromeless: true,
      fit() { fitText(title, m && !audioOnly ? 84 : 120, 48); if (text) fitText(text, m && !audioOnly ? 40 : 46, 26); },
      update(v) { timer = v.timer; this.tick(); },
      tick() {
        if (!timer) return;
        const left = TR.timerLeft(timer, S.offset);
        const isEnd = left <= 0 && timer.started;
        if (ended === null) ended = isEnd; // pas de carillon si l'écran s'ouvre après la fin
        else if (isEnd && !ended) { ended = true; if (!S.opts.preview && s.chime && timer.running) TR.chime(); }
        else if (!isEnd) ended = false;
        const txt = isEnd ? '' : fmtCount(left);
        if (txt !== shown) {
          shown = txt;
          if (isEnd) { count.textContent = s.endText || 'La soirée reprend !'; }
          else render(txt);
        }
        el.classList.toggle('ended', isEnd);
        el.classList.toggle('final10', !isEnd && timer.running && left <= 10000);
        const st = !timer.started ? 'Le compte à rebours va commencer' : !timer.running && !isEnd ? 'En pause' : '';
        if (status.textContent !== st) status.textContent = st;
      },
    };
  };

  // Le mur de photos du photobooth, dessiné ici (sans le rideau ni le cadre du photobooth) : les photos en grand,
  // en fondu l'une après l'autre ; une nouvelle photo passe devant avec « Nouvelle photo ! ».
  // Le serveur relaie la liste des photos (v.wall) ; un écran qui n'est pas ouvert depuis la régie ne la reçoit pas.
  function photoWall(v0, S) {
    const DUR = 7000, NEW_DUR = 10000;
    const layers = [h('img', { class: 'pw-ph', alt: '', decoding: 'async' }), h('img', { class: 'pw-ph', alt: '', decoding: 'async' })];
    const badge = h('div', { class: 'pw-badge', text: 'Nouvelle photo !' });
    const msgBig = h('b'), msgSmall = h('span');
    const empty = h('div', { class: 'pw-empty' }, msgBig, msgSmall);
    const area = h('div', { class: 'pw-area' }, layers[0], layers[1], badge, empty);
    let list = [], order = [], prio = [], shownId = null, front = 0, timer = null, lastSwitch = 0, running = false, again = false;
    let tilt = 1, loaded = false, dead = false, nShown = -1;
    const byId = (id) => list.find((p) => p.id === id);
    const setMsg = (big, small) => { empty.hidden = !big; msgBig.textContent = big || ''; msgSmall.textContent = small || ''; };
    function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
    function nextFromOrder() {
      if (!order.length) { order = shuffle(list.map((p) => p.id)); if (order.length > 1 && order[0] === shownId) order.push(order.shift()); }
      return order.shift();
    }
    let showSeq = 0;
    async function show(p, isNew) {
      const seq = ++showSeq;
      const img = layers[1 - front];
      img.src = p.url;
      try { await img.decode(); } catch (e) { return false; }
      if (dead || seq !== showSeq) return true; // une photo plus récente a pris la place entre-temps
      tilt = -tilt;
      img.style.setProperty('--r', (S.opts.preview ? 0 : tilt * (0.4 + Math.random() * 0.8)).toFixed(2) + 'deg');
      img.classList.add('in');
      layers[front].classList.remove('in');
      front = 1 - front; shownId = p.id; lastSwitch = performance.now();
      badge.classList.toggle('on', !!isNew && !S.opts.preview);
      empty.hidden = true;
      return true;
    }
    async function tick() {
      if (dead) return;
      if (running) { again = true; return; }
      running = true; clearTimeout(timer);
      let delay = DUR;
      try {
        if (!list.length) { layers.forEach((l) => l.classList.remove('in')); badge.classList.remove('on'); shownId = null; delay = 3000; }
        else {
          let ok = false, tries = 0;
          while (!ok && tries++ < 5 && list.length) {
            const isNew = prio.length > 0;
            const p = byId(isNew ? prio.shift() : nextFromOrder());
            if (!p) continue;
            ok = await show(p, isNew);
            if (ok && isNew) delay = NEW_DUR;
          }
        }
      } finally {
        running = false;
        // dans les aperçus de la régie : la dernière photo, sans défilement
        if (!dead && !S.opts.preview) timer = setTimeout(tick, delay);
        if (again) { again = false; kick(); }
      }
    }
    // une nouvelle photo s'affiche dès que la précédente a eu 1,5 s d'écran
    function kick() { if (dead) return; clearTimeout(timer); timer = setTimeout(tick, Math.max(0, 1500 - (performance.now() - lastSwitch))); }
    function update(v) {
      if (v.photowallLocked && !v.wall) { setMsg('Mur de photos', 'Pour l’afficher, ouvrez cet écran depuis la régie (bouton « Ouvrir l’écran de projection »).'); return; }
      const w = v.wall || { status: 'wait', photos: [] };
      const photos = Array.isArray(w.photos) ? w.photos : [];
      const ids = new Set(photos.map((p) => p.id));
      const lostShown = shownId && !ids.has(shownId);
      list = list.filter((p) => ids.has(p.id)); order = order.filter((id) => ids.has(id)); prio = prio.filter((id) => ids.has(id));
      const was = list.length;
      // à la première liste reçue, rien n'est « nouveau » ; ensuite, chaque photo qui arrive passe devant
      photos.forEach((p) => { if (!byId(p.id)) { list.push(p); if (loaded) prio.push(p.id); } });
      if (w.status === 'ok' || photos.length) loaded = true;
      if (S.opts.preview) {
        const last = list[list.length - 1];
        if (last && last.id !== shownId) { prio = []; shownId = last.id; show(last, false); }
      } else if (prio.length || lostShown || (!was && list.length)) kick();
      else if (!timer && !running) kick();
      if (list.length) empty.hidden = true;
      else if (w.status === 'err') setMsg('Mur de photos injoignable', w.error === 'code' ? 'Le photobooth refuse le code : recollez la ligne de sa page /admin dans la régie.' : 'Vérifiez que le photobooth est bien en ligne.');
      else if (!loaded) setMsg('', '');
      else setMsg('Silence, on tourne…', 'Les premières photos du photobooth arrivent bientôt.');
      if (list.length !== nShown) { nShown = list.length; if (onCount) onCount(list.length); }
    }
    let onCount = null;
    update(v0);
    return { el: area, update, onCount: (f) => { onCount = f; f(list.length); }, destroy() { dead = true; clearTimeout(timer); } };
  }
  // entracte avec le mur de photos du photobooth : les photos en grand, dessous « Passez au photobooth ! » et le compte à rebours
  function entracteWall(v, S) {
    const s = v.slide;
    const m = s.media && s.media.kind === 'audio' ? makeMedia(s.media, S.opts.preview) : null;
    const pw = photoWall(v, S);
    const count = h('span', { class: 'en-pill-count' });
    const pill = h('div', { class: 'en-pill' }, h('span', { class: 'en-pill-lbl', text: 'Reprise dans' }), count);
    const nb = h('span', { class: 'pw-count' });
    const cap = h('p', { class: 'pw-cap' }, h('span', { text: 'Passez au photobooth !' }), nb);
    pw.onCount((n) => { nb.textContent = n ? ` · ${n} photo${n > 1 ? 's' : ''}` : ''; });
    const el = h('div', { class: 'slide slide-entracte en-wall' }, pw.el, h('div', { class: 'en-wall-row' }, cap, pill), m ? h('div', { hidden: '' }, m.el) : null);
    let timer = v.timer, shown = null, ended = null;
    return {
      el, player: m && m.player, media: m ? s.media : null, chromeless: true,
      destroy() { pw.destroy(); },
      update(v) { pw.update(v); timer = v.timer; this.tick(); },
      tick() {
        pill.hidden = !timer;
        if (!timer) return;
        const left = TR.timerLeft(timer, S.offset);
        const isEnd = left <= 0 && timer.started;
        if (ended === null) ended = isEnd;
        else if (isEnd && !ended) { ended = true; if (!S.opts.preview && s.chime && timer.running) TR.chime(); }
        else if (!isEnd) ended = false;
        const txt = isEnd ? (s.endText || 'La soirée reprend !') : !timer.started ? fmtCount(left) : fmtCount(left);
        if (txt !== shown) { shown = txt; count.textContent = txt; }
        pill.classList.toggle('ended', isEnd);
        pill.classList.toggle('final10', !isEnd && timer.running && left <= 10000);
      },
    };
  }

  function boardView(v, s, progressive) {
    const list = v.board || [];
    const podium = h('div', { class: 'podium' });
    const order = [1, 0, 2]; // 2e, 1er, 3e
    const pods = order.map((i) => {
      const p = list[i];
      const rank = p ? p.rank : i + 1;
      return h('div', { class: `pod pod-${i + 1}` + (p ? '' : ' vacant') },
        h('div', { class: 'pod-person' },
          h('div', { class: 'pod-av' }, h('span', { text: p ? p.avatar : '' }), h('b', { text: '?' })),
          h('div', { class: 'pod-name', text: p ? p.name : '' }),
          h('div', { class: 'pod-score', text: p ? p.score.toLocaleString('fr-CH') + ' pts' : '' })),
        h('div', { class: 'pod-block' }, h('span', { text: String(rank) })));
    });
    pods.forEach((p) => podium.appendChild(p));
    const rest = h('ol', { class: 'board-list' + (list.length - 3 > 5 ? ' two' : '') },
      list.slice(3).map((p) => h('li', null, h('span', { class: 'r', text: p.rank }), h('span', { class: 'a', text: p.avatar }), h('span', { class: 'n', text: p.name }), h('span', { class: 's', text: p.score.toLocaleString('fr-CH') }))));
    const el = h('div', { class: 'board' + (list.length ? '' : ' empty') },
      h('h2', { class: 'board-title gold-text', text: (s && s.title) || (v.boardTeams ? 'Classement des équipes' : 'Classement') }),
      v.boardTeams && v.teamNote ? h('p', { class: 'board-note', text: v.teamNote }) : null,
      list.length ? podium : h('p', { class: 'placeholder', text: 'Personne n’a encore marqué de points' }),
      list.length > 3 ? rest : null);
    function setStep(step, steps) {
      const n = list.length;
      el.classList.remove('show-list', 'show-3', 'show-2', 'show-1');
      if (!progressive) { el.classList.add('show-list', 'show-3', 'show-2', 'show-1'); return; }
      if (n > 3) {
        if (step >= 1) el.classList.add('show-list');
        if (step >= 2) el.classList.add('show-3');
        if (step >= 3) el.classList.add('show-2');
        if (step >= 4) el.classList.add('show-1');
      } else {
        // révélation du dernier au premier
        const shown = Math.min(step, n);
        for (let k = 0; k < shown; k++) el.classList.add('show-' + (n - k));
      }
    }
    return { el, setStep };
  }

  // ------------------------------------------------------------ chasse aux références
  // L'image en grand ; à droite, le compteur de la salle, les meilleurs détectives et les dernières trouvailles.
  // À la révélation, chaque référence est entourée l'une après l'autre, avec son film et le nombre de personnes qui l'ont trouvée.
  B.cherche = (v, S) => {
    const s = v.slide;
    const ratio = s.ratio || 1;
    const img = s.image ? h('img', { class: 'ch-img', src: TR.mediaUrl(s.image), alt: '' }) : h('div', { class: 'placeholder', text: 'Ajoutez l’image dans la régie' });
    const spots = h('div', { class: 'ch-spots' });
    const pic = h('div', { class: 'ch-pic' + (s.image ? '' : ' empty') }, img, spots);
    const title = h('h2', { class: 'ch-title gold-text', text: s.title || 'Chasse aux références' });
    const sub = h('p', { class: 'ch-sub', text: s.text || 'Repérez les clins d’œil au cinéma cachés dans l’image et touchez-les sur votre téléphone !' });
    const big = h('div', { class: 'ch-big' });
    const bigLbl = h('div', { class: 'ch-big-lbl' });
    const boardTitle = h('h3', { class: 'ch-h3', text: 'Meilleurs détectives' });
    const board = h('ol', { class: 'ch-board' });
    const feed = h('div', { class: 'ch-feed' });
    const rules = h('ul', { class: 'ch-rules' },
      h('li', null, h('b', { text: '👆' }), h('span', { text: 'Touchez une référence sur l’image de votre téléphone (zoomez avec deux doigts)' })),
      s.askFilm !== false ? h('li', null, h('b', { text: '🎬' }), h('span', { text: s.choices === 0 ? 'Choisissez ensuite le bon film dans la liste de tous les films de l’image' : 'Choisissez ensuite le bon film parmi ' + (['', '', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit'][s.choices || 4] || 'quatre') })) : null,
      h('li', null, h('b', { text: '⏳' }), h('span', { text: 'Touché à côté ? Deux secondes de pénalité' })),
      s.firstBonus !== false ? h('li', null, h('b', { text: '🥇' }), h('span', { text: 'Le premier à trouver une référence gagne 50 % de points en plus' })) : null);
    const refs = h('ol', { class: 'ch-list' });
    const podium = h('div', { class: 'ch-podium' });
    const panel = h('div', { class: 'ch-panel' }, h('div', { class: 'ch-count' }, big, bigLbl), rules, boardTitle, board, feed, refs, podium);
    const el = h('div', { class: 'slide slide-cherche' }, h('div', { class: 'ch-head' }, title, sub), h('div', { class: 'ch-main' }, pic, panel));
    let seen = null, revealedSig = '', lastPhase = null, lastPop = 0;
    const timers = [];
    function size(phase) {
      const W = phase === 'intro' ? 1060 : phase === 'reveal' ? 1040 : 1300, H = phase === 'intro' ? 700 : 920;
      let w = W, hh = w * ratio;
      if (hh > H) { hh = H; w = hh / ratio; }
      pic.style.width = Math.round(w) + 'px';
      pic.style.height = Math.round(hh) + 'px';
    }
    // révélation : les références s'allument l'une après l'autre ; chacune montre un instant son film,
    // puis garde son numéro ; la liste à droite reprend les numéros, les films et le nombre de trouvailles
    function reveal(list) {
      spots.textContent = ''; refs.textContent = '';
      const anim = !S.opts.preview && !reduceMotion();
      const step = list.length > 24 ? 0.55 : 0.8;
      refs.classList.toggle('two', list.length > 10);
      refs.style.setProperty('--rows', Math.ceil(list.length / 2));
      list.forEach((p, i) => {
        const d = anim ? (0.3 + i * step).toFixed(2) : 0;
        const tagBelow = p.y < 70;
        const c = h('div', { class: 'ch-spot' + (p.n ? '' : ' none'), style: `left:${p.x}%;top:${p.y}%;width:${(2 * p.r).toFixed(2)}%;--d:${d}s` },
          h('i', { class: 'ch-ring' }), h('b', { class: 'ch-num', text: i + 1 }),
          anim ? h('div', { class: 'ch-tag ' + (tagBelow ? 'below' : 'above') + (p.x < 14 ? ' l' : p.x > 86 ? ' r' : '') },
            h('b', { text: p.film || '?' }), p.what ? h('small', { text: p.what }) : null) : null);
        spots.appendChild(c);
        refs.appendChild(h('li', { class: p.n ? '' : 'none', style: `--d:${d}s` }, h('span', { class: 'ch-ln', text: i + 1 }),
          h('span', { class: 'ch-lt' }, h('b', { text: p.film || '?' }), p.what ? h('small', { text: p.what }) : null),
          h('em', { text: p.n ? String(p.n) : '0', title: p.n ? p.n + ' trouvaille(s)' : 'personne' })));
        if (anim && i < 40) timers.push(setTimeout(() => sfx(S, 'pop'), (0.3 + i * step) * 1000));
      });
      if (anim) timers.push(setTimeout(() => sfx(S, 'tada'), (0.9 + list.length * step) * 1000));
    }
    return {
      el, chromeless: true,
      stageCls: (v) => 'ch-' + v.phase,
      destroy() { timers.forEach(clearTimeout); },
      update(v) {
        if (v.phase !== lastPhase) {
          size(v.phase);
          if (lastPhase === 'intro' && v.phase === 'open') sfx(S, 'whoosh');
          lastPhase = v.phase;
        }
        const n = v.spotsN != null ? v.spotsN : (s.spots || []).length;
        if (v.phase === 'intro') { big.textContent = n; bigLbl.textContent = n > 1 ? 'références cachées dans l’image' : 'référence cachée dans l’image'; }
        else { big.textContent = `${v.foundAny || 0} / ${n}`; bigLbl.textContent = 'références déjà repérées par la salle'; }
        board.textContent = '';
        const list = v.hunters || [];
        podium.textContent = '';
        if (v.phase === 'reveal' && list.length) podium.append(h('span', { class: 'ch-pl', text: 'Meilleurs détectives' }), ...list.slice(0, 3).map((p, i) => h('span', { class: 'ch-pp' }, h('i', { text: ['🥇', '🥈', '🥉'][i] }), h('b', { text: p.avatar + ' ' + p.name }), h('em', { text: p.n }))));
        boardTitle.textContent = v.phase === 'reveal' ? 'Les meilleurs détectives' : 'En tête';
        list.forEach((p, i) => board.appendChild(h('li', { style: `--i:${i}` }, h('span', { class: 'ch-rk', text: i + 1 }), h('span', { class: 'ch-av', text: p.avatar }), h('span', { class: 'ch-nm', text: p.name }), h('b', { text: p.n }))));
        if (!list.length && v.phase !== 'intro') board.appendChild(h('li', { class: 'ch-none', text: 'Personne pour l’instant…' }));
        // dernières trouvailles (sans dire lesquelles)
        const fd = v.feed || [];
        if (seen === null) seen = fd.reduce((m, f) => Math.max(m, f.k), 0);
        for (const f of fd) {
          if (f.k <= seen) continue;
          seen = f.k;
          const chip = h('div', { class: 'ch-chip' }, h('span', { text: f.avatar }), h('b', { text: f.name }), h('span', { text: f.n > 1 ? ` en a trouvé ${f.n} !` : ' en a trouvé une !' }));
          feed.prepend(chip);
          while (feed.childElementCount > 4) feed.lastChild.remove();
          const now = performance.now();
          if (now - lastPop > 160) { lastPop = now; sfx(S, 'pop'); }
        }
        const all = v.phase === 'reveal' ? v.spots || [] : [];
        const sig = JSON.stringify(all.map((p) => [p.x, p.y, p.r, p.film, p.what, p.n]));
        if (sig !== revealedSig) { revealedSig = sig; timers.forEach(clearTimeout); timers.length = 0; if (all.length) reveal(all); else { spots.textContent = ''; refs.textContent = ''; } }
      },
    };
  };

  // ------------------------------------------------------------ jeu d'arène
  // Le serveur envoie les positions 20 fois par seconde (événement « arena ») ; l'écran dessine 60 fois par seconde
  // en interpolant entre deux positions reçues (rendu avec un léger retard de 120 ms, pour une animation fluide).
  const AR_EMOJI = ['🍿', '🎟️', '🎞️', '🎬', '⭐', '🏆'];
  const AR_VAL = [1, 2, 2, 3, 5, 10];
  // couleurs des équipes (comme sur les téléphones, en plus lumineux sur le plateau sombre), puis des stars sans équipe
  const AR_COLORS = ['#d0303f', '#3a72d6', '#25a86c', '#e2a630', '#9460d4', '#22a2b3', '#e2703f', '#cf4b91', '#78a83b', '#6b8fd0', '#bd9445', '#9a9ea8',
    '#ef4f5f', '#4f8ff0', '#38c483', '#f5be42', '#a97cf0', '#2fc0d3', '#ff8a4d', '#ee6aa9', '#94c94a', '#7fa2e6'];
  TR.AR_COLORS = AR_COLORS;
  TR.AR_EMOJI = AR_EMOJI;
  const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
  const emojiCache = new Map();
  function emojiImg(e, size) {
    const key = e + '|' + size;
    let c = emojiCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    const pad = Math.ceil(size * 0.3);
    c.width = c.height = size + pad * 2;
    const g = c.getContext('2d');
    g.font = `${size}px ${EMOJI_FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(e, c.width / 2, c.height / 2 + size * 0.06);
    emojiCache.set(key, c);
    return c;
  }
  const labelCache = new Map();
  function labelImg(text, size, color) {
    const key = text + '|' + size + '|' + color;
    let c = labelCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    const g0 = c.getContext('2d');
    const font = `700 ${size}px "Josefin Sans", system-ui, sans-serif`;
    g0.font = font;
    const w = Math.ceil(g0.measureText(text).width) + size * 1.1, hh = Math.ceil(size * 1.55);
    c.width = w; c.height = hh;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(8,6,4,.72)';
    const r = hh / 2;
    g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(r, hh); g.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); g.fill();
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color || '#f4ecda';
    g.fillText(text, w / 2, hh / 2 + size * 0.08);
    labelCache.set(key, c);
    if (labelCache.size > 600) labelCache.clear();
    return c;
  }
  const arField = { x0: 40, x1: 1880, y0: 152, y1: 1046 };
  // mêmes loges que le serveur (aperçu de la régie)
  function arBases(teams) {
    const cx = (arField.x0 + arField.x1) / 2, cy = (arField.y0 + arField.y1) / 2;
    const n = teams || 4;
    const r = n > 10 ? 62 : n > 8 ? 72 : 86;
    const rx = (arField.x1 - arField.x0) / 2 - r - 26, ry = (arField.y1 - arField.y0) / 2 - r - 22;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = teams ? Math.PI + (i * 2 * Math.PI) / n : Math.PI / 4 + (i * Math.PI) / 2;
      out.push({ x: Math.round(cx + Math.cos(a) * rx), y: Math.round(cy + Math.sin(a) * ry), r });
    }
    return out;
  }
  function arFloor() {
    const c = document.createElement('canvas');
    c.width = 1920; c.height = 1080;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(960, 600, 80, 960, 600, 1150);
    bg.addColorStop(0, '#2a1d10'); bg.addColorStop(0.55, '#170f08'); bg.addColorStop(1, '#070504');
    g.fillStyle = bg; g.fillRect(0, 0, 1920, 1080);
    // parquet du plateau
    g.save();
    g.beginPath(); g.rect(arField.x0, arField.y0, arField.x1 - arField.x0, arField.y1 - arField.y0); g.clip();
    for (let y = arField.y0, row = 0; y < arField.y1; y += 46, row++) {
      g.fillStyle = row % 2 ? 'rgba(255,220,160,.025)' : 'rgba(0,0,0,.08)';
      g.fillRect(arField.x0, y, arField.x1 - arField.x0, 46);
      g.strokeStyle = 'rgba(0,0,0,.32)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(arField.x0, y); g.lineTo(arField.x1, y); g.stroke();
      for (let x = arField.x0 + ((row * 157) % 260); x < arField.x1; x += 260) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 46); g.stroke(); }
    }
    // marques de scène (croix au sol)
    g.strokeStyle = 'rgba(245,227,168,.12)'; g.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const x = arField.x0 + 120 + ((i * 397) % (arField.x1 - arField.x0 - 240)), y = arField.y0 + 90 + ((i * 263) % (arField.y1 - arField.y0 - 180));
      g.beginPath(); g.moveTo(x - 12, y); g.lineTo(x + 12, y); g.moveTo(x, y - 12); g.lineTo(x, y + 12); g.stroke();
    }
    const vg = g.createRadialGradient(960, 600, 500, 960, 600, 1200);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vg; g.fillRect(0, 0, 1920, 1080);
    g.restore();
    // cadre doré
    g.strokeStyle = '#c79a45'; g.lineWidth = 4;
    g.strokeRect(arField.x0 - 6, arField.y0 - 6, arField.x1 - arField.x0 + 12, arField.y1 - arField.y0 + 12);
    g.strokeStyle = 'rgba(245,227,168,.35)'; g.lineWidth = 1.5;
    g.strokeRect(arField.x0 - 14, arField.y0 - 14, arField.x1 - arField.x0 + 28, arField.y1 - arField.y0 + 28);
    return c;
  }
  // une scène de démonstration pour l'aperçu de la régie (avant que le jeu ne tourne)
  function arDemo(v) {
    const teams = v.arenaMode === 'teams' ? Math.max(2, (v.arenaTeams || []).length || 8) : 0;
    const names = ['Sophie', 'Marc', 'Léa', 'Thomas', 'Camille', 'Nicolas', 'Julie', 'David', 'Laura', 'Pierre', 'Sarah', 'Julien', 'Claire', 'Antoine', 'Émilie', 'Vincent'];
    const avs = ['🍿', '🎩', '🌹', '🦸', '🎭', '🕶️', '🦁', '👽', '🎬', '⭐', '🤖', '🧛', '🐧', '🦄', '👑', '🎷'];
    let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const P = [], M = [], I = [];
    names.forEach((nm, i) => {
      const team = teams ? i % teams : null;
      M.push([i + 1, nm, avs[i], team != null ? team % 12 : 12 + (i % 10), team]);
      P.push([i + 1, Math.round(arField.x0 + 140 + rnd() * 1560), Math.round(arField.y0 + 110 + rnd() * 680), i === 3 ? 1 : i === 5 ? 4 : 0, i % 3 === 0 ? '01' : i % 4 === 1 ? '3' : '']);
    });
    for (let i = 0; i < 26; i++) I.push([i + 1, i === 0 ? 5 : [0, 0, 0, 1, 2, 3, 4][i % 7], Math.round(arField.x0 + 100 + rnd() * 1640), Math.round(arField.y0 + 80 + rnd() * 740)]);
    const bases = arBases(teams);
    const tn = v.arenaTeams || [];
    return { s: v.slide.id, t: 0, ph: v.phase === 'intro' ? 'warm' : 'play', go: 0, end: 0, P, I, E: [], demo: true,
      S: teams ? bases.map((_, i) => [i, Math.round(40 - i * 4.5)]) : P.slice(0, 5).map((p, i) => [p[0], 30 - i * 5]),
      M: { v: 1, teams, p: M, b: bases.map((b, i) => [b.x, b.y, b.r, teams ? (tn[i] && tn[i].name) || 'Équipe ' + (i + 1) : 'Loge', teams ? (tn[i] && tn[i].avatar) || '🎬' : '🎥', teams ? i % 12 : -1]) } };
  }

  B.arene = (v, S) => {
    const s = v.slide;
    // le plateau (dessiné une fois) sous une couche transparente où bougent les personnages
    const floor = arFloor();
    floor.className = 'ar-cv ar-floor';
    const cv = h('canvas', { class: 'ar-cv', width: 1920, height: 1080 });
    const g = cv.getContext('2d');
    const rules = h('ul', { class: 'ar-rules' },
      h('li', null, h('b', { text: '🕹️' }), h('span', { text: 'Dirigez votre personnage avec le joystick de votre téléphone' })),
      h('li', null, h('b', { text: '🍿' }), h('span', { text: 'Ramassez pop-corn, tickets, bobines, claps, étoiles… et l’Oscar !' })),
      h('li', null, h('b', { text: '🏠' }), h('span', { text: v.arenaMode === 'teams' ? 'Rapportez-les à la loge de votre équipe pour marquer' : 'Rapportez-les dans une loge pour marquer' })),
      s.attacks !== false ? h('li', null, h('b', { text: '💥' }), h('span', { text: 'Foncez dans un adversaire chargé : tout le monde lâche tout et voit trente-six chandelles !' })) : null,
      v.arenaMode === 'teams' ? h('li', null, h('b', { text: '🎁' }), h('span', { text: 'Attention : traverser chargé la loge d’une autre équipe… c’est lui faire cadeau de tout !' })) : null,
      h('li', null, h('b', { text: '⚡' }), h('span', { text: 'Sprint pour filer (ou percuter) · « Où suis-je ? » pour vous repérer' })));
    const values = h('div', { class: 'ar-values' }, AR_EMOJI.map((e, k) => h('span', null, h('i', { text: e }), h('b', { text: AR_VAL[k] + (AR_VAL[k] > 1 ? ' pts' : ' pt') }))));
    const card = h('div', { class: 'ar-card' }, h('h2', { class: 'ar-title gold-text', text: s.title || 'La Ruée vers l’Oscar' }), s.text ? h('p', { class: 'ar-text', text: s.text }) : null, rules, values,
      h('p', { class: 'ar-warm', text: 'Échauffement : bougez, votre personnage est déjà sur le plateau !' }));
    const banner = h('div', { class: 'ar-banner' });
    const results = h('div', { class: 'ar-results' });
    const el = h('div', { class: 'slide slide-arene' }, floor, cv, card, banner, results);
    const frames = [];
    let meta = null, off = null, alive = true, raf = 0, lastFrame = null;
    const metaP = new Map();
    const fx = [];
    const trails = new Map();
    const sounds = {};
    const snd = (name, gap) => { const now = performance.now(); if (now - (sounds[name] || 0) < gap) return; sounds[name] = now; sfx(S, name); };
    let lastCount = null;
    function setMeta(M) {
      meta = M;
      metaP.clear();
      for (const p of M.p) metaP.set(p[0], { name: p[1], avatar: p[2], col: p[3], team: p[4] });
    }
    function color(n) { const m = metaP.get(n); return AR_COLORS[m ? m.col : 12] || '#d4af5a'; }
    function addFx(e, now) {
      const P = lastFrame && lastFrame.P.find((p) => p[0] === e.n);
      if (e.t === 'pick') { fx.push({ k: 'spark', x: e.x, y: e.y, t: now, c: color(e.n) }); snd('pop', 140); }
      else if (e.t === 'bank') { fx.push({ k: 'pts', x: e.x, y: e.y - 40, t: now, txt: '+' + e.p, c: color(e.n) }); fx.push({ k: 'ring', x: meta && meta.b[e.b] ? meta.b[e.b][0] : e.x, y: meta && meta.b[e.b] ? meta.b[e.b][1] : e.y, t: now, c: color(e.n), r0: 40, r1: 150, d: 700 }); snd('chime', 220); }
      else if (e.t === 'cut') { fx.push({ k: 'cut', x: e.x, y: e.y, t: now, c: color(e.n) }); snd('clap', 90); }
      else if (e.t === 'bump') { fx.push({ k: 'bump', x: e.x, y: e.y, t: now, l: e.l }); snd('clap', 120); }
      else if (e.t === 'gift') {
        const bs = meta && meta.b[e.b];
        const bc = bs && bs[5] >= 0 ? AR_COLORS[bs[5]] : '#ffe7a3';
        fx.push({ k: 'pts', x: e.x, y: e.y - 40, t: now, txt: 'Oups ! 🎁', c: '#ff9aa2' });
        if (bs) { fx.push({ k: 'pts', x: bs[0], y: bs[1] - 30, t: now, txt: '+' + e.p + ' merci !', c: bc }); fx.push({ k: 'ring', x: bs[0], y: bs[1], t: now, c: bc, r0: 40, r1: 150, d: 700 }); }
        snd('whoosh', 300);
      }
      else if (e.t === 'stun' && P) { fx.push({ k: 'pts', x: P[1], y: P[2] - 70, t: now, txt: e.l ? `−${e.l} 💥` : '💫', c: '#ff9aa2' }); }
      else if (e.t === 'oscar') { fx.push({ k: 'oscar', x: e.x, y: e.y, t: now }); fx.push({ k: 'banner', t: now, txt: '🏆 Un Oscar est apparu sur le plateau !' }); snd('tada', 800); }
      else if (e.t === 'dash' && P) { fx.push({ k: 'ring', x: P[1], y: P[2], t: now, c: color(e.n), r0: 30, r1: 70, d: 350 }); }
    }
    function interp(now) {
      if (!frames.length) return null;
      if (frames.length === 1 || off === null) return frames[frames.length - 1];
      const rt = now + off - 120;
      let a = frames[0], b = frames[frames.length - 1];
      if (rt >= b.t) return b;
      for (let i = frames.length - 1; i > 0; i--) if (frames[i - 1].t <= rt) { a = frames[i - 1]; b = frames[i]; break; }
      const k = Math.max(0, Math.min(1, (rt - a.t) / Math.max(1, b.t - a.t)));
      const pa = new Map(a.P.map((p) => [p[0], p]));
      const P = b.P.map((p) => { const q = pa.get(p[0]); if (!q || Math.hypot(p[1] - q[1], p[2] - q[2]) > 260) return p; return [p[0], q[1] + (p[1] - q[1]) * k, q[2] + (p[2] - q[2]) * k, p[3], p[4]]; });
      return Object.assign({}, b, { P });
    }
    function drawBase(b, t) {
      const [x, y, r, name, av, ci] = b;
      const col = ci >= 0 ? AR_COLORS[ci] : '#d4af5a';
      g.save();
      g.globalAlpha = 0.22; g.fillStyle = col;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.lineWidth = 5; g.strokeStyle = col;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.setLineDash([10, 12]); g.lineDashOffset = -t / 60; g.lineWidth = 2; g.strokeStyle = 'rgba(255,243,214,.55)';
      g.beginPath(); g.arc(x, y, r - 12, 0, Math.PI * 2); g.stroke();
      g.restore();
      const em = emojiImg(av || '🎥', 46);
      g.drawImage(em, x - em.width / 2, y - em.height / 2);
      const lb = labelImg(name || '', 20, '#fff3d6');
      const ly = y < 600 ? y + r + 18 : y - r - 18;
      g.drawImage(lb, x - lb.width / 2, ly - lb.height / 2);
    }
    function drawItem(it, t) {
      const k = it[1], x = it[2], y = it[3] + Math.sin(t / 380 + it[0]) * 4;
      if (k >= 4) {
        const rg = g.createRadialGradient(x, y, 4, x, y, k === 5 ? 70 : 44);
        rg.addColorStop(0, k === 5 ? 'rgba(255,220,120,.65)' : 'rgba(255,240,170,.45)'); rg.addColorStop(1, 'rgba(255,220,120,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x, y, k === 5 ? 70 : 44, 0, Math.PI * 2); g.fill();
      }
      const em = emojiImg(AR_EMOJI[k], k === 5 ? 62 : 42);
      g.drawImage(em, x - em.width / 2, y - em.height / 2);
    }
    function drawPlayer(p, t, ph) {
      let [n, x, y, f, carry] = p; // let : un personnage déboussolé tremble
      const m = metaP.get(n) || { name: '?', avatar: '🎬', col: 12 };
      const col = AR_COLORS[m.col] || '#d4af5a';
      const stun = f & 1, shield = f & 2, dash = f & 4, ping = f & 8, offl = f & 16, daze = f & 32;
      if (daze) { x += Math.sin(t / 38) * 5; y += Math.cos(t / 47) * 3; }
      if (dash) {
        const tr = trails.get(n) || [];
        tr.forEach((q, i) => { g.globalAlpha = 0.08 + i * 0.05; g.fillStyle = col; g.beginPath(); g.arc(q[0], q[1], 26, 0, Math.PI * 2); g.fill(); });
        g.globalAlpha = 1;
      }
      if (ping) {
        const k = (t % 900) / 900;
        g.strokeStyle = col; g.lineWidth = 6; g.globalAlpha = 1 - k;
        g.beginPath(); g.arc(x, y, 38 + k * 70, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
        const ar = labelImg('▼ ' + m.name + ' ▼', 26, '#ffe7a3');
        g.drawImage(ar, x - ar.width / 2, y - 112 - Math.abs(Math.sin(t / 160)) * 8);
      }
      g.globalAlpha = offl ? 0.3 : shield && Math.floor(t / 110) % 2 ? 0.5 : 1;
      g.fillStyle = 'rgba(0,0,0,.45)';
      g.beginPath(); g.ellipse(x, y + 26, 26, 9, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = stun ? '#5d5a55' : col;
      g.beginPath(); g.arc(x, y, 30, 0, Math.PI * 2); g.fill();
      g.lineWidth = 3.5; g.strokeStyle = stun ? '#a9a39a' : '#fff3d6';
      g.beginPath(); g.arc(x, y, 30, 0, Math.PI * 2); g.stroke();
      const em = emojiImg(m.avatar || '🎬', 34);
      g.drawImage(em, x - em.width / 2, y - em.height / 2);
      if (carry) {
        const ks = carry.split('').map(Number);
        const w = 22;
        ks.forEach((k, i) => { const ce = emojiImg(AR_EMOJI[k], 24); const cx = x + (i - (ks.length - 1) / 2) * w; g.drawImage(ce, cx - ce.width / 2, y - 52 - ce.height / 2 - Math.sin(t / 200 + i) * 2); });
      }
      if (stun) { const se = emojiImg('💫', 30); g.save(); g.translate(x, y - (carry ? 84 : 50)); g.rotate(t / 250); g.drawImage(se, -se.width / 2, -se.height / 2); g.restore(); }
      if (daze) {
        const se = emojiImg('⭐', 18);
        for (let j = 0; j < 3; j++) { const a = t / 160 + (j * Math.PI * 2) / 3; g.drawImage(se, x + Math.cos(a) * 30 - se.width / 2, y - 44 + Math.sin(a) * 9 - se.height / 2); }
      }
      const lb = labelImg(m.name || '?', 17, ping ? '#ffe7a3' : '#f4ecda');
      g.drawImage(lb, x - lb.width / 2, y + 36);
      g.globalAlpha = 1;
    }
    function drawFx(t) {
      for (let i = fx.length - 1; i >= 0; i--) {
        const e = fx[i];
        const age = t - e.t;
        if (e.k === 'spark') {
          if (age > 450) { fx.splice(i, 1); continue; }
          const k = age / 450;
          g.strokeStyle = e.c; g.globalAlpha = 1 - k; g.lineWidth = 3;
          for (let j = 0; j < 6; j++) { const a = (j / 6) * Math.PI * 2; g.beginPath(); g.moveTo(e.x + Math.cos(a) * 14 * k * 2, e.y + Math.sin(a) * 14 * k * 2); g.lineTo(e.x + Math.cos(a) * (14 + 26 * k), e.y + Math.sin(a) * (14 + 26 * k)); g.stroke(); }
        } else if (e.k === 'pts') {
          if (age > 1300) { fx.splice(i, 1); continue; }
          const k = age / 1300;
          g.globalAlpha = k < 0.75 ? 1 : (1 - k) * 4;
          g.font = '900 40px Cinzel, Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(e.txt, e.x, e.y - k * 70);
          g.fillStyle = e.c; g.fillText(e.txt, e.x, e.y - k * 70);
        } else if (e.k === 'ring') {
          if (age > e.d) { fx.splice(i, 1); continue; }
          const k = age / e.d;
          g.globalAlpha = 1 - k; g.strokeStyle = e.c; g.lineWidth = 6;
          g.beginPath(); g.arc(e.x, e.y, e.r0 + (e.r1 - e.r0) * k, 0, Math.PI * 2); g.stroke();
        } else if (e.k === 'cut') {
          if (age > 700) { fx.splice(i, 1); continue; }
          const k = age / 700;
          g.globalAlpha = 1 - k; g.lineWidth = 10 * (1 - k) + 2; g.strokeStyle = '#ffe7a3';
          g.beginPath(); g.arc(e.x, e.y, 30 + 150 * Math.min(1, k * 1.6), 0, Math.PI * 2); g.stroke();
          g.strokeStyle = e.c; g.lineWidth = 4; g.beginPath(); g.arc(e.x, e.y, 20 + 140 * Math.min(1, k * 1.3), 0, Math.PI * 2); g.stroke();
          g.globalAlpha = Math.min(1, (1 - k) * 2);
          const sc = 1 + 0.4 * Math.sin(Math.min(1, k * 3) * Math.PI);
          g.font = `900 ${Math.round(34 * sc)}px Cinzel, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText('COUPEZ !', e.x, e.y - 78);
          g.fillStyle = '#ffe7a3'; g.fillText('COUPEZ !', e.x, e.y - 78);
        } else if (e.k === 'bump') {
          if (age < 0) continue;
          if (age > 650) { fx.splice(i, 1); continue; }
          const k = age / 650;
          g.globalAlpha = 1 - k; g.fillStyle = '#ffe7a3';
          for (let j = 0; j < 8; j++) {
            const a = (j / 8) * Math.PI * 2 + 0.3, r0 = 18 + 30 * k, r1 = r0 + 26 * (1 - k) + 10;
            g.beginPath(); g.moveTo(e.x + Math.cos(a - 0.12) * r0, e.y + Math.sin(a - 0.12) * r0); g.lineTo(e.x + Math.cos(a) * r1, e.y + Math.sin(a) * r1); g.lineTo(e.x + Math.cos(a + 0.12) * r0, e.y + Math.sin(a + 0.12) * r0); g.fill();
          }
          g.globalAlpha = Math.min(1, (1 - k) * 2);
          const sc = 1 + 0.35 * Math.sin(Math.min(1, k * 3) * Math.PI);
          g.font = `900 ${Math.round(30 * sc)}px Cinzel, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.85)'; g.strokeText(e.l ? 'BOUM !' : 'BOUM', e.x, e.y - 64 - k * 20);
          g.fillStyle = '#ffd36b'; g.fillText(e.l ? 'BOUM !' : 'BOUM', e.x, e.y - 64 - k * 20);
        } else if (e.k === 'oscar') {
          if (age > 1200) { fx.splice(i, 1); continue; }
          const k = age / 1200;
          g.globalAlpha = 1 - k; g.fillStyle = 'rgba(255,225,140,.5)';
          g.beginPath(); g.arc(e.x, e.y, 40 + 260 * k, 0, Math.PI * 2); g.fill();
        } else if (e.k === 'banner') {
          if (age > 2600) { fx.splice(i, 1); continue; }
          const k = age / 2600;
          g.globalAlpha = k < 0.1 ? k * 10 : k > 0.8 ? (1 - k) * 5 : 1;
          const lb = labelImg(e.txt, 40, '#ffe7a3');
          g.drawImage(lb, 960 - lb.width / 2, 210);
        }
        g.globalAlpha = 1;
      }
    }
    function drawHud(F, t, now) {
      g.save();
      const hg = g.createLinearGradient(0, 0, 0, 140);
      hg.addColorStop(0, 'rgba(0,0,0,.85)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = hg; g.fillRect(0, 0, 1920, 140);
      g.font = '700 34px Cinzel, Georgia, serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = '#e8c772';
      g.fillText(s.title || 'La Ruée vers l’Oscar', 52, 70);
      // chrono
      const srv = now + (off || 0);
      let left = null;
      if (F.ph === 'play' || F.ph === 'count') left = Math.max(0, F.end - Math.max(srv, F.go));
      if (F.ph === 'end') left = 0;
      if (left != null) {
        const secs = Math.ceil(left / 1000);
        const txt = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
        const urgent = F.ph === 'play' && secs <= 10;
        g.font = `900 ${urgent ? 76 : 66}px Cinzel, Georgia, serif`; g.textAlign = 'center';
        g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(txt, 960, 72);
        g.fillStyle = urgent ? (Math.floor(t / 250) % 2 ? '#ff6b75' : '#fff3d6') : '#fff3d6'; g.fillText(txt, 960, 72);
        if (urgent && lastCount !== secs && secs > 0) { lastCount = secs; snd('tick', 300); }
      } else if (F.ph === 'warm') {
        g.font = '600 28px "Josefin Sans", system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#f5e3a8';
        g.fillText('Échauffement', 960, 72);
      }
      // scores
      const sc = (F.S || []).slice();
      if (meta && meta.teams) {
        sc.sort((a, b) => b[1] - a[1]);
        const list = sc.slice(0, 8);
        let x = 1880;
        for (let i = list.length - 1; i >= 0; i--) {
          const [ti, pts] = list[i];
          const b = meta.b[ti] || [];
          const em = emojiImg(b[4] || '🎬', 30);
          const lb = labelImg(String(pts), 24, i === 0 && pts > 0 ? '#ffe7a3' : '#f4ecda');
          const w = em.width - 18 + lb.width;
          x -= w + 10;
          g.fillStyle = AR_COLORS[(b[5] >= 0 ? b[5] : 0)] || '#555'; g.globalAlpha = 0.85;
          g.beginPath(); g.roundRect ? g.roundRect(x - 6, 46, w + 12, 50, 25) : g.rect(x - 6, 46, w + 12, 50); g.fill();
          g.globalAlpha = 1;
          g.drawImage(em, x - 8, 71 - em.height / 2);
          g.drawImage(lb, x + em.width - 22, 71 - lb.height / 2);
        }
      } else if (sc.length) {
        let x = 1880;
        const list = sc.slice(0, 5);
        for (let i = list.length - 1; i >= 0; i--) {
          const [n, pts] = list[i];
          const m = metaP.get(n) || { name: '?', avatar: '🎬', col: 12 };
          const lb = labelImg(`${m.avatar} ${m.name.slice(0, 10)} · ${pts}`, 21, i === 0 ? '#ffe7a3' : '#f4ecda');
          x -= lb.width + 8;
          g.drawImage(lb, x, 71 - lb.height / 2);
        }
      }
      g.restore();
    }
    function render() {
      if (!alive) return;
      raf = requestAnimationFrame(render);
      const t = performance.now();
      const now = Date.now();
      const F = interp(now) || (S.opts.preview && !S.opts.live ? arDemo(S.view || v) : null);
      g.clearRect(0, 0, 1920, 1080);
      if (!F) return;
      if (F.M) setMeta(F.M);
      if (meta) for (const b of meta.b) drawBase(b, t);
      for (const it of F.I || []) drawItem(it, t);
      for (const p of F.P || []) {
        if (p[3] & 4) { const tr = trails.get(p[0]) || []; tr.push([p[1], p[2]]); if (tr.length > 6) tr.shift(); trails.set(p[0], tr); } else trails.delete(p[0]);
      }
      const ps = (F.P || []).slice().sort((a, b) => a[2] - b[2]);
      for (const p of ps) drawPlayer(p, t, F.ph);
      drawFx(t);
      drawHud(F, t, now);
      // compte à rebours de départ
      if (F.ph === 'count' && !F.demo) {
        const srv = now + (off || 0);
        const k = Math.ceil((F.go - srv) / 1000);
        const txt = k > 0 ? String(Math.min(3, k)) : 'Action !';
        if (banner.textContent !== txt) { banner.textContent = txt; banner.className = 'ar-banner on' + (k > 0 ? '' : ' go'); void banner.offsetWidth; banner.classList.add('pop'); snd(k > 0 ? 'tick' : 'whoosh', 400); }
      } else if (F.ph === 'play' && banner.textContent === 'Action !' && now + (off || 0) - F.go < 1200) {
        // « Action ! » reste un instant
      } else if (F.ph === 'end' && !F.demo) {
        if (banner.textContent !== 'Coupez !') { banner.textContent = 'Coupez !'; banner.className = 'ar-banner on end pop'; snd('clap', 500); }
      } else if (banner.className !== 'ar-banner') { banner.className = 'ar-banner'; banner.textContent = ''; }
    }
    raf = requestAnimationFrame(render);
    function showResults(r) {
      results.textContent = '';
      if (!r) return;
      const box = h('div', { class: 'ar-res' }, h('p', { class: 'ar-res-lead', text: 'C’est dans la boîte !' }), h('h2', { class: 'gold-text', text: s.title || 'La Ruée vers l’Oscar' }));
      if (r.teams && r.teams.length) {
        const max = Math.max(1, ...r.teams.map((t) => t.pts));
        box.appendChild(h('ol', { class: 'ar-res-teams' }, r.teams.slice(0, 10).map((tm, i) => h('li', { class: 'sq-' + (tm.i % 12), style: `--i:${i};--w:${Math.max(4, (tm.pts / max) * 100).toFixed(1)}%` },
          h('span', { class: 'ar-rk', text: i + 1 }), h('span', { class: 'ar-em', text: tm.avatar || '🎬' }), h('span', { class: 'ar-nm', text: tm.name }), h('i', { class: 'ar-bar' }), h('b', { text: tm.pts + ' pts' })))));
        if (r.note) box.appendChild(h('p', { class: 'ar-note', text: r.note }));
      }
      if (r.top && r.top.length) box.appendChild(h('div', { class: 'ar-res-top' }, h('h3', { text: 'Meilleurs ramasseurs' }), h('div', { class: 'ar-tops' }, r.top.slice(0, 3).map((p, i) => h('span', { class: 'ar-top', style: `--i:${i}` }, h('i', { text: ['🥇', '🥈', '🥉'][i] }), h('b', { text: p.avatar + ' ' + p.name }), h('em', { text: p.pts + ' pts' }))))));
      if (!r.top || !r.top.length) box.appendChild(h('p', { class: 'ar-note', text: 'Personne n’a rapporté de butin cette fois.' }));
      results.appendChild(box);
    }
    let lastPhase = null, resSig = '';
    return {
      el, chromeless: true, ownTimer: true,
      stageCls: (v) => 'ar-full ar-' + v.phase,
      arena(d) {
        const now = Date.now();
        const o = d.t - now;
        off = off === null ? o : off * 0.9 + o * 0.1;
        if (d.M) setMeta(d.M);
        for (const e of d.E || []) addFx(e, performance.now());
        frames.push(d);
        lastFrame = d;
        while (frames.length > 12) frames.shift();
      },
      update(v) {
        S.view = v;
        if (v.phase !== lastPhase) {
          if (lastPhase && v.phase === 'reveal') sfx(S, 'victory');
          if (v.phase === 'open') { frames.length = 0; fx.length = 0; }
          lastPhase = v.phase;
        }
        const sig = JSON.stringify(v.arenaResults || null);
        if (sig !== resSig) { resSig = sig; showResults(v.phase === 'reveal' ? v.arenaResults : null); }
        if (S.opts.preview && !S.opts.live && v.phase === 'reveal' && !v.arenaResults) showResults(arDemoResults(v));
      },
      destroy() { alive = false; cancelAnimationFrame(raf); },
    };
  };
  function arDemoResults(v) {
    const tn = v.arenaMode === 'teams' ? (v.arenaTeams || []).slice(0, 8) : [];
    return { teams: tn.map((t, i) => ({ i, name: t.name, avatar: t.avatar, pts: 62 - i * 7 })), top: [{ name: 'Sophie', avatar: '🍿', pts: 34 }, { name: 'Marc', avatar: '🎩', pts: 29 }, { name: 'Léa', avatar: '🌹', pts: 23 }] };
  }

  B.classement = (v, S) => {
    const s = v.slide;
    const wrap = h('div', { class: 'slide slide-classement' });
    let sig = null, bv = null, lastStep = null;
    return {
      el: wrap,
      update(v) {
        const nsig = JSON.stringify(v.board || []);
        if (nsig !== sig) { sig = nsig; wrap.textContent = ''; bv = boardView(v, s, s.progressive); wrap.appendChild(bv.el); }
        const step = S.opts.preview && !S.opts.live ? 99 : v.step || 0;
        bv.setStep(step, v.steps);
        if (lastStep !== null && step > lastStep) {
          const n = (v.board || []).length;
          const last = step >= (v.steps || 0);
          sfx(S, last ? 'victory' : n > 3 && step === 1 ? 'whoosh' : 'tada');
        }
        lastStep = step;
      },
    };
  };

  // ------------------------------------------------------------ la scène
  class Stage {
    constructor(host, opts = {}) {
      this.opts = Object.assign({ preview: false, live: false }, opts);
      this.host = host;
      this.offset = 0;
      this.cur = null;
      this.key = null;
      this.view = null;
      this.mediaListeners = [];
      this.wrap = h('div', { class: 'stage-wrap' });
      this.root = h('div', { class: 'stage' + (this.opts.preview ? ' is-preview' : '') });
      this.bg = h('div', { class: 'st-bg' }, h('div', { class: 'st-glow' }));
      if (!this.opts.preview) {
        const motes = h('div', { class: 'st-motes' });
        for (let i = 0; i < 16; i++) {
          motes.appendChild(h('i', { style: `left:${(6 + i * 5.8 + Math.random() * 3).toFixed(1)}%;--d:${(18 + Math.random() * 14).toFixed(1)}s;--dl:${(-Math.random() * 30).toFixed(1)}s;--x:${Math.round(-60 + Math.random() * 120)}px;--s:${(0.6 + Math.random() * 0.9).toFixed(2)};--o:${(0.35 + Math.random() * 0.45).toFixed(2)}` }));
        }
        this.bg.appendChild(motes);
      }
      this.sweep = h('div', { class: 'st-sweep' });
      this.fx = h('div', { class: 'st-fx' });
      this.curtL = h('div', { class: 'curtain l' });
      this.curtR = h('div', { class: 'curtain r' });
      this.frame = h('div', { class: 'st-frame', html: frameSvg() });
      this.content = h('div', { class: 'st-content' });
      this.label = h('div', { class: 'st-label' });
      this.timer = h('div', { class: 'st-timer', html: '<svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="44"/><circle class="arc" cx="50" cy="50" r="44"/></svg><span></span>' });
      this.footTitle = h('div', { class: 'ft-title' });
      this.footCount = h('div', { class: 'ft-count' });
      this.footJoinQr = h('div', { class: 'ft-qr' });
      this.footJoinTxt = h('div', { class: 'ft-join' });
      this.footer = h('div', { class: 'st-footer' }, this.footTitle, this.footCount, h('div', { class: 'ft-right' }, this.footJoinTxt, this.footJoinQr));
      this.ovQr = h('div', { class: 'ov ov-qr' });
      this.ovBoard = h('div', { class: 'ov ov-board' });
      this.ovBlack = h('div', { class: 'ov ov-black' });
      this.decoBack = h('div', { class: 'st-deco back' });
      this.decoFront = h('div', { class: 'st-deco front' });
      this.introLayer = h('div', { class: 'st-intro' });
      this.root.append(this.bg, this.decoBack, this.content, this.decoFront, this.curtL, this.curtR, this.frame, this.sweep, this.label, this.timer, this.footer, this.fx, this.ovBoard, this.ovQr, this.introLayer, this.ovBlack);
      this.wrap.appendChild(this.root);
      host.appendChild(this.wrap);
      this.resize = this.resize.bind(this);
      if (window.ResizeObserver) new ResizeObserver(this.resize).observe(host); else window.addEventListener('resize', this.resize);
      this.resize();
      this.tick = this.tick.bind(this);
      requestAnimationFrame(this.tick);
    }
    resize() {
      const w = this.host.clientWidth, hh = this.host.clientHeight;
      if (!w || !hh) return;
      const s = Math.min(w / W, hh / H);
      this.root.style.transform = `translate(${(w - W * s) / 2}px, ${(hh - H * s) / 2}px) scale(${s})`;
    }
    // battle de danse : un vote ou un encouragement vient d'arriver
    danceFx(d) { if (this.cur && this.cur.fx && this.view && this.view.slide && d && d.s === this.view.slide.id) this.cur.fx(d); }
    set(v) {
      if (!v || !v.slide) return;
      this.view = v;
      if (!this.opts.preview && v.t) this.offset = v.t - Date.now();
      const key = this.slideKey(v);
      const remount = key !== this.key;
      if (v.index !== this._idx) { this._idx = v.index; this._introDone = false; this.stopIntro(); }
      if (remount) this.mount(v);
      this.setDeco(TR.theme ? TR.theme.decoFor(v.slide, v.theme || TR.theme.current) : (v.slide.anim || ''));
      const r = this.root;
      const chromeless = typeof this.cur.chromeless === 'function' ? this.cur.chromeless(v) : this.cur.chromeless;
      r.className = 'stage' + (this.opts.preview ? ' is-preview' : '') + (v.ambiance === false ? ' calm' : '') + ' type-' + v.slide.type + ' phase-' + v.phase + (chromeless ? ' chromeless' : '') + (this.cur.player && !this.cur.player.paused ? ' media-playing' : '') + (this.decoCls ? ' ' + this.decoCls : '') + (this.intro ? ' intro-on' : '') + (this.cur.stageCls ? ' ' + (this.cur.stageCls(v) || '') : '');
      if (this.cur.update) this.cur.update(v);
      this.chrome(v);
      if (remount) {
        const doFit = () => this.cur && this.cur.fit && this.cur.fit(v);
        doFit();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(doFit);
      }
      // ouverture (compte à rebours, clap) : une fois à l'arrivée sur la slide, quand l'écran est lancé
      if (!this.opts.preview && this.introReady && v.slide.intro && !this._introDone) { this._introDone = true; this.playIntro(); }
    }
    // nouveau thème : cadre, décor et slide redessinés avec les nouvelles couleurs et polices
    retheme() {
      this.frame.innerHTML = frameSvg();
      const name = this.decoName; this.decoName = null; this.setDeco(name || '');
      if (this.view) { this.key = null; this.set(this.view); }
    }
    // décor animé : conservé d'une slide à l'autre s'il ne change pas
    setDeco(name) {
      const D = TR.DECORS || {};
      if (!D[name]) name = '';
      if (name === this.decoName) return;
      if (this.deco) { try { this.deco.stop(); } catch {} }
      this.decoBack.textContent = ''; this.decoFront.textContent = '';
      this.deco = null; this.decoCls = ''; this.decoName = name;
      if (!name) return;
      try {
        this.deco = D[name].make({ preview: !!this.opts.preview });
        (D[name].layer === 'front' ? this.decoFront : this.decoBack).appendChild(this.deco.el);
        this.decoCls = D[name].rootClass || '';
      } catch (e) { this.deco = null; }
    }
    playIntro() {
      const v = this.view;
      const I = TR.INTROS || {};
      if (!v || !v.slide || !I[v.slide.intro]) return;
      this.stopIntro();
      const curtains = !reduceMotion();
      if (curtains) { this.curtL.classList.add('closed'); this.curtR.classList.add('closed'); }
      let intro;
      const done = () => {
        if (this.intro !== intro) return;
        this.stopIntro();
        if (curtains) { void this.curtL.offsetWidth; setTimeout(() => { this.curtL.classList.remove('closed'); this.curtR.classList.remove('closed'); }, 60); }
        if (this._pendingPlay) { this._pendingPlay = false; this.media('play'); }
      };
      intro = I[v.slide.intro].play(this, v, done);
      this.intro = intro;
      this.introLayer.appendChild(intro.el);
      this.root.classList.add('intro-on');
    }
    stopIntro() {
      if (!this.intro) return;
      try { this.intro.stop(); } catch {}
      this.intro = null;
      this.introLayer.textContent = '';
      this.root.classList.remove('intro-on');
      this.curtL.classList.remove('closed'); this.curtR.classList.remove('closed');
    }
    // identité d'une slide : la révélation des bonnes réponses d'un quiz ne doit pas la reconstruire
    // (sinon la vidéo repartirait de zéro et les animations seraient rejouées)
    // (le décor animé et l'ouverture non plus : changer de décor ne referme pas le rideau)
    slideKey(v) {
      const sl = Object.assign({}, v.slide, { anim: '', intro: '' });
      if (sl.type === 'qcm') { sl.answers = sl.answers.map((a) => ({ text: a.text })); delete sl.answer; delete sl.alternatives; } // la réponse arrive à la révélation : même slide
      return v.index + ':' + JSON.stringify(sl);
    }
    mount(v) {
      const old = this.cur;
      if (old && old.destroy) { try { old.destroy(); } catch {} }
      if (old && old.player) { try { old.player.pause(); old.player.removeAttribute('src'); old.player.load(); } catch {} }
      this.content.textContent = '';
      this.key = this.slideKey(v);
      const build = B[v.slide.type] || B.titre;
      this.cur = build(v, this);
      this.content.appendChild(this.cur.el);
      if (old && !this.opts.preview && !reduceMotion() && v.ambiance !== false) {
        this.sweep.classList.remove('go'); void this.sweep.offsetWidth; this.sweep.classList.add('go');
        requestAnimationFrame(() => this.entrance(this.cur && this.cur.el));
      }
      // rideaux : ouverture solennelle sur les slides de titre
      this.root.classList.remove('opening');
      if (this.cur.curtainOpen && !this.opts.preview && !reduceMotion() && (!old || old !== this.cur)) {
        this.curtL.classList.add('closed'); this.curtR.classList.add('closed');
        void this.curtL.offsetWidth;
        setTimeout(() => { if (this.intro) return; this.curtL.classList.remove('closed'); this.curtR.classList.remove('closed'); }, 120);
      }
      const p = this.cur.player;
      if (p) {
        const vis = this.cur.vis;
        const upd = () => {
          this.root.classList.toggle('media-playing', !p.paused);
          if (vis) {
            vis.el.classList.toggle('playing', !p.paused);
            const st = this.cur.media && this.cur.media.start || 0;
            const en = (this.cur.media && this.cur.media.end) || p.duration || 0;
            const len = Math.max(0.1, en - st);
            vis.prog.style.transform = `scaleX(${Math.min(1, Math.max(0, (p.currentTime - st) / len))})`;
            vis.time.textContent = fmtTime(p.currentTime - st) + ' / ' + fmtTime(len);
          }
          if (this.onMediaState) this.onMediaState({ playing: !p.paused, time: p.currentTime, duration: p.duration || 0 });
        };
        ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ended'].forEach((ev) => p.addEventListener(ev, upd));
        if (!this.opts.preview && this.cur.media && this.cur.media.autoplay && !this.cur.manualAutoplay && ['intro', 'show'].includes(v.phase)) {
          setTimeout(() => { if (this.cur && this.cur.player === p) { if (this.intro) this._pendingPlay = true; else this.media('play'); } }, 900);
        }
      }
    }
    // les titres et blocs principaux de la slide entrent en douceur, l'un après l'autre
    entrance(root) {
      if (!root || !root.animate) return;
      const sel = 'h1, h2, h3, .sc-sub, .orn, .q-media, .rj-qr, .rj-steps, .titre-sub, .eq-grid, .board-rows, .n-hint, .en-count, .media-img';
      let n = 0;
      for (const el of root.querySelectorAll(sel)) {
        if (n >= 8) break;
        if (el.offsetParent === null || el.closest('.sc-layer:not(.on)')) continue;
        if (el.getAnimations().some((a) => a.playState === 'running' && a.animationName !== 'goldShine')) continue;
        const delay = 120 + n * 130;
        el.animate([{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0px)' }], { duration: 900, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
        el.animate([{ transform: 'translateY(34px) scale(.97)' }, { transform: 'translateY(0) scale(1)' }], { duration: 1000, delay, easing: 'cubic-bezier(.2,.9,.25,1.05)', fill: 'backwards', composite: 'add' });
        n++;
      }
    }
    // confettis : deux canons au bas de l'écran, et une pluie depuis le haut pour les grandes victoires
    confetti(big) {
      if (this.opts.preview || reduceMotion() || (this.view && this.view.ambiance === false)) return;
      if (!this.fxCv) {
        this.fxCv = h('canvas', { width: 1920, height: 1080 });
        this.fx.appendChild(this.fxCv);
        this.fxParts = [];
      }
      // confettis aux couleurs du thème (et quelques couleurs d'équipes)
      const th = TR.theme && TR.theme.current;
      const cols = th && th.preset !== 'cinema' ? TR.theme.confetti(th).concat(TR.theme.confetti(th), ['#a8172b', '#1e4e9e', '#18784e']) : ['#f6dd8f', '#e3b54e', '#fff3cf', '#c99a3a', '#a8172b', '#1e4e9e', '#18784e', '#6b3d9e', '#f4ecda'];
      const P = this.fxParts, rnd = (a, b) => a + Math.random() * (b - a);
      const add = (x, y, ang, spd, n) => {
        for (let i = 0; i < n; i++) {
          const a = ang + rnd(-0.32, 0.32), v = spd * rnd(0.55, 1.15);
          P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: rnd(10, 19), hh: rnd(6, 10), r: rnd(0, 6.28), vr: rnd(-9, 9), f: rnd(0, 6.28), vf: rnd(6, 14), c: cols[Math.floor(Math.random() * cols.length)], t: 0, life: rnd(2.6, 4) });
        }
      };
      const n = big ? 95 : 45;
      add(230, 1090, -1.08, 1750, n);
      add(1690, 1090, -2.06, 1750, n);
      if (big) for (let i = 0; i < 90; i++) P.push({ x: rnd(200, 1720), y: rnd(-260, -20), vx: rnd(-40, 40), vy: rnd(120, 300), w: rnd(10, 18), hh: rnd(6, 9), r: rnd(0, 6.28), vr: rnd(-6, 6), f: rnd(0, 6.28), vf: rnd(5, 11), c: cols[Math.floor(Math.random() * cols.length)], t: 0, life: 5.5 });
      if (this.fxRaf) return;
      const g = this.fxCv.getContext('2d');
      let last = performance.now();
      const frame = (now) => {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        g.clearRect(0, 0, 1920, 1080);
        for (let i = P.length - 1; i >= 0; i--) {
          const p = P[i];
          p.t += dt;
          p.vy += 1500 * dt * (p.life > 5 ? 0.12 : 1);
          const drag = Math.pow(p.life > 5 ? 0.5 : 0.25, dt);
          p.vx *= drag; p.vy = p.vy * drag + (p.vy > 260 ? -(p.vy - 260) * 0.08 : 0);
          p.x += p.vx * dt + Math.sin(p.t * 3 + p.f) * 22 * dt; p.y += p.vy * dt;
          p.r += p.vr * dt; p.f += p.vf * dt;
          if (p.y > 1120 || p.t > p.life) { P.splice(i, 1); continue; }
          const sh = Math.cos(p.f);
          g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.scale(1, Math.max(0.12, Math.abs(sh)));
          g.globalAlpha = Math.min(1, (p.life - p.t) * 1.6);
          g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.hh / 2, p.w, p.hh);
          if (sh > 0.85) { g.globalAlpha *= 0.6; g.fillStyle = '#fff'; g.fillRect(-p.w / 2, -p.hh / 2, p.w, p.hh); }
          g.restore();
        }
        if (P.length) this.fxRaf = requestAnimationFrame(frame);
        else { this.fxRaf = 0; g.clearRect(0, 0, 1920, 1080); }
      };
      this.fxRaf = requestAnimationFrame(frame);
    }
    // jeu d'arène : les positions envoyées par le serveur
    arena(d) {
      if (d && this.cur && this.cur.arena && this.view && this.view.slide && d.s === this.view.slide.id) this.cur.arena(d);
    }
    media(cmd) {
      if (cmd === 'stopall') { this.root.querySelectorAll('video,audio').forEach((m) => m.pause()); return; }
      const p = this.cur && this.cur.player;
      if (!p) return;
      const md = this.cur.media || {};
      const start = md.start || 0;
      const play = () => {
        if ((md.end && p.currentTime >= md.end - 0.15) || p.ended) { try { p.currentTime = start; } catch {} }
        const pr = p.play();
        if (pr && pr.catch) pr.catch(() => { if (this.onBlocked) this.onBlocked(); });
      };
      if (cmd === 'play') play();
      else if (cmd === 'pause') p.pause();
      else if (cmd === 'toggle') p.paused ? play() : p.pause();
      else if (cmd === 'restart') { try { p.currentTime = start; } catch {} play(); }
    }
    chrome(v) {
      const s = v.slide;
      this.label.textContent = this.cur.label || '';
      this.footTitle.textContent = v.title || '';
      let count = '';
      if (s.type === 'qcm' && v.phase === 'open') count = `${v.answered || 0} réponse${(v.answered || 0) > 1 ? 's' : ''} sur ${v.connected || 0}`;
      if (s.type === 'qcm' && v.phase === 'intro') count = 'Préparez-vous à répondre…';
      if (s.type === 'qcm' && v.phase === 'reveal') count = `${v.answered || 0} réponse${(v.answered || 0) > 1 ? 's' : ''}`;
      this.footCount.textContent = count;
      if (v.joinUrl !== this._join) {
        this._join = v.joinUrl;
        this.footJoinQr.innerHTML = TR.qrSvg(v.joinUrl);
        this.footJoinTxt.textContent = '';
        this.footJoinTxt.append(h('span', { text: 'Pour jouer' }), h('b', { text: TR.hostOf(v.joinUrl) }));
        this.ovQr.textContent = '';
        this.ovQr.append(h('div', { class: 'ovq-card' }, h('div', { class: 'ovq-code', html: TR.qrSvg(v.joinUrl) }), h('div', { class: 'ovq-url', text: TR.hostOf(v.joinUrl) })),
          h('div', { class: 'ovq-txt' }, h('h2', { class: 'gold-text', text: 'Rejoignez la soirée' }), h('p', { text: 'Scannez le code avec l’appareil photo de votre téléphone.' })));
      }
      const ov = v.overlay || {};
      this.ovQr.classList.toggle('on', !!ov.qr);
      this.ovBlack.classList.toggle('on', !!ov.black);
      const boardOn = !!ov.board && s.type !== 'classement';
      if (boardOn) {
        const sig = JSON.stringify(v.board || []);
        if (sig !== this._boardSig) { this._boardSig = sig; this.ovBoard.textContent = ''; const bv = boardView(v, { title: v.boardTeams ? 'Classement des équipes' : 'Classement provisoire' }, false); bv.setStep(99); this.ovBoard.appendChild(bv.el); }
      } else this._boardSig = null;
      this.ovBoard.classList.toggle('on', boardOn);
      this.timer.classList.toggle('on', !!v.endsAt && v.phase === 'open' && !this.cur.ownTimer);
      this.tick(true);
    }
    tick(once) {
      const v = this.view;
      if (v && v.endsAt && v.phase === 'open') {
        const total = (v.slide.time || 20) * 1000;
        const left = Math.max(0, v.endsAt - (Date.now() + this.offset));
        const secs = Math.ceil(left / 1000);
        const arc = this.timer.querySelector('.arc');
        const C = 2 * Math.PI * 44;
        arc.style.strokeDasharray = C;
        arc.style.strokeDashoffset = C * (1 - Math.min(1, left / Math.max(total, left)));
        const span = this.timer.querySelector('span');
        if (span.textContent !== String(secs)) {
          span.textContent = secs;
          if (once !== true && secs > 0 && secs <= 5 && this._tickSec !== secs) sfx(this, 'tick');
          this._tickSec = secs;
        }
        this.timer.classList.toggle('urgent', secs <= 5);
      }
      if (this.cur && this.cur.tick) this.cur.tick();
      if (once !== true) requestAnimationFrame(this.tick);
    }
  }
  TR.Stage = Stage;
})();
