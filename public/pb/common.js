/* Outils partagés par les pages du photobooth */
window.PB = (() => {
  // chaque soirée a son photobooth : /<adresse>/cabine, /<adresse>/photos, /<adresse>/mur
  const BASE = window.TR_BASE || '';
  const KEY = BASE + '|pb-code';

  function store(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ }
  }
  function read(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }

  // Le code vient de l'adresse (?code=…) ou de ce qui a été saisi sur cet appareil
  // (sur un appareil qui a déjà ouvert la régie de la soirée, son jeton suffit)
  function getCode() {
    const fromUrl = new URLSearchParams(location.search).get('code');
    if (fromUrl) { store(KEY, fromUrl); return fromUrl; }
    return read(KEY) || read(BASE + '|tr-token') || read('tr-owner') || '';
  }
  function setCode(c) { store(KEY, c); }

  // un jeton (déjà enregistré) ou le mot de passe de la soirée tapé à la main : le serveur renvoie alors un jeton
  async function check(code) {
    try {
      let r = await fetch(BASE + '/api/pb/check', { headers: { 'x-code': /^[\x20-\x7e]*$/.test(code) ? code : '' }, cache: 'no-store' });
      if (r.status === 401 && code) r = await fetch(BASE + '/api/pb/check', { headers: { 'x-password': encodeURIComponent(code) }, cache: 'no-store' });
      if (r.status === 429) return { ok: false, reason: 'wait' };
      if (r.status === 401) return { ok: false, reason: 'code' };
      if (!r.ok) return { ok: false, reason: 'server' };
      const j = await r.json();
      if (j.token) setCode(j.token);
      return { ok: true, ...j, code: j.token || code };
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  }

  async function config() {
    try {
      const r = await fetch(BASE + '/api/pb/config', { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (e) { /* hors ligne */ }
    const ev = window.TR_EVENT || {};
    return { title: ev.title || 'Photobooth', date: ev.date || '', theme: ev.theme || null };
  }

  // Petit formulaire de code, affiché par-dessus la page tant que le code n'est pas bon
  function gate(message) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'pb-gate';
      wrap.innerHTML = `
        <form class="pb-gate-card">
          <p class="pb-gate-title">Photobooth</p>
          <label for="pb-gate-input">Mot de passe de la soirée</label>
          <input id="pb-gate-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
          <p class="pb-gate-msg" role="alert"></p>
          <button type="submit">Entrer</button>
        </form>`;
      const style = document.createElement('style');
      style.textContent = `
        .pb-gate{position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:rgba(var(--fond-rgb),.94);padding:16px}
        .pb-gate-card{width:min(360px,100%);background:var(--panel);border:1px solid rgba(var(--or-rgb),.3);border-radius:14px;padding:24px;color:var(--ivoire);font:500 18px/1.4 var(--pb-ui);display:grid;gap:10px}
        .pb-gate-title{margin:0 0 6px;font:32px/1.1 var(--pb-titre);color:var(--or)}
        .pb-gate-card input{font:inherit;font-size:20px;padding:12px 14px;border-radius:10px;border:1px solid rgba(var(--or-rgb),.4);background:var(--champ);color:var(--ivoire)}
        .pb-gate-card input:focus-visible,.pb-gate-card button:focus-visible{outline:3px solid var(--or);outline-offset:2px}
        .pb-gate-card button{font:700 20px/1 var(--pb-ui);letter-spacing:.02em;padding:14px;border:0;border-radius:10px;background:var(--or);color:var(--sur-or);cursor:pointer;min-height:48px}
        .pb-gate-msg{margin:0;min-height:1.4em;color:#ff9a8a}`;
      document.head.appendChild(style);
      document.body.appendChild(wrap);
      const form = wrap.querySelector('form');
      const input = wrap.querySelector('input');
      const msg = wrap.querySelector('.pb-gate-msg');
      msg.textContent = message || '';
      input.focus();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const c = input.value.trim();
        if (!c) return;
        msg.textContent = 'Vérification…';
        const res = await check(c);
        if (res.ok) {
          wrap.remove();
          style.remove();
          resolve(res.code);
        } else {
          msg.textContent = res.reason === 'code' ? 'Mot de passe incorrect.' : res.reason === 'wait' ? 'Trop d’essais : patientez un peu.' : 'Serveur injoignable, vérifiez la connexion.';
        }
      });
    });
  }

  // Renvoie un code valide (demande à l'utilisateur si besoin)
  async function ensureCode() {
    const c = getCode();
    if (!c && (await check('')).ok) return ''; // ordinateur qui fait tourner l'application
    if (c) {
      const res = await check(c);
      if (res.ok) return res.code;
      if (res.reason === 'network') return c; // on réessaiera plus tard
      return gate('Saisissez le mot de passe de la soirée.');
    }
    return gate('');
  }

  // Version à imprimer : exactement au format du papier carte postale 100 × 148 mm
  // (Canon RP-108, SELPHY CP1500), à environ 300 dpi, avec une marge blanche
  // de 4 mm en haut et en bas pour que rien ne soit rogné, même en impression sans bordure.
  const PRINT_W = 1776, PRINT_H = 1200, PRINT_M = 48;
  // Une photo en portrait donne une carte en hauteur (100 × 148), une photo en paysage une carte en largeur.
  function printCanvas(src, sw, sh) {
    const tall = sh > sw;
    const c = document.createElement('canvas');
    c.width = tall ? PRINT_H : PRINT_W; c.height = tall ? PRINT_W : PRINT_H;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    let w = c.width - 2 * PRINT_M, h = w * sh / sw;
    if (h > c.height - 2 * PRINT_M) { h = c.height - 2 * PRINT_M; w = h * sw / sh; }
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, (c.width - w) / 2, (c.height - h) / 2, w, h);
    return c;
  }

  // Impression directe (AirPrint sur iPad) : la version à imprimer, seule sur la feuille.
  // Deux versions sont préparées : normale pour une feuille en paysage,
  // tournée d'un quart de tour pour une feuille en portrait.
  function printSource(src, w, h) {
    let box = document.getElementById('pb-print');
    if (!box) {
      const st = document.createElement('style');
      st.textContent = `
        #pb-print{display:none}
        @media print{
          @page{margin:0}
          html,body{background:#fff!important;margin:0!important;padding:0!important;height:auto!important;overflow:hidden!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
          body>*:not(#pb-print){display:none!important}
          #pb-print{display:block!important;margin:0;padding:0}
          #pb-print canvas{display:none;width:99%;height:auto;margin:0 auto;break-inside:avoid;page-break-inside:avoid}
        }
        @media print and (orientation:landscape){#pb-print canvas.land{display:block}}
        @media print and (orientation:portrait){#pb-print canvas.port{display:block}}`;
      document.head.appendChild(st);
      box = document.createElement('div');
      box.id = 'pb-print';
      document.body.appendChild(box);
    }
    box.textContent = '';
    // telle quelle pour une feuille dans le même sens que la photo, tournée sinon
    const wide = w >= h;
    const land = document.createElement('canvas');
    land.className = wide ? 'land' : 'port'; land.width = w; land.height = h;
    land.getContext('2d').drawImage(src, 0, 0, w, h);
    const port = document.createElement('canvas');
    port.className = wide ? 'port' : 'land'; port.width = h; port.height = w;
    const c = port.getContext('2d');
    c.translate(h, 0); c.rotate(Math.PI / 2); c.drawImage(src, 0, 0, w, h);
    box.append(land, port);
    window.print();
  }

  // iPad et iPhone (un iPad récent se présente comme un Mac avec écran tactile)
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // Fichier JPEG tiré d'un canvas, de façon synchrone : le menu Partager doit s'ouvrir
  // dans le même geste que le toucher sur « Imprimer », sans attente.
  function canvasFile(canvas, name) {
    const url = canvas.toDataURL('image/jpeg', 0.92);
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: 'image/jpeg' });
  }

  // Impression d'une photo au format carte postale.
  // Sur iPad et iPhone : menu Partager → « Imprimer », le même chemin que l'app Photos
  // (la fenêtre d'impression de Safari est capricieuse, surtout depuis l'écran d'accueil).
  // Sur ordinateur : fenêtre d'impression du navigateur.
  // Renvoie une promesse : 'shared', 'cancelled', 'error' ou 'printed'.
  function printPhoto(src, sw, sh, name) {
    const pc = printCanvas(src, sw, sh);
    if (isIOS && navigator.share && navigator.canShare) {
      try {
        const file = canvasFile(pc, name || 'photobooth-10x15.jpg');
        if (navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file] })
            .then(() => 'shared', (e) => (e && e.name === 'AbortError' ? 'cancelled' : 'error'));
        }
      } catch (e) { /* on passe à la fenêtre d'impression */ }
    }
    printSource(pc, pc.width, pc.height);
    return Promise.resolve('printed');
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  return { BASE, getCode, setCode, check, config, gate, ensureCode, esc, store, read, printSource, printCanvas, printPhoto, isIOS, PRINT_W, PRINT_H };
})();
