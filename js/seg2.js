/* Module 3 · Segment 2 · Your Row on the Schedule — seven stages from the "Module 3 Debrief sheet" (Seg 2, stages 2.1 to 2.7),
   built on the Segment 5 app (same screens, controls and feedback rules).
   Every spoken / shown line comes from js/lines.js (window.S2_LINES). With HAS_VO = true each line plays assets/vo/<ID>.mp4;
   until those recordings exist the device voice reads the lines. Sound effects: assets/sfx/<name>.wav. Pictures: assets/img/.
   Ungraded practice (Segments 1-9 are not graded). Only which stages are finished is kept (sent to the platform with SAA.saveState). */
'use strict';

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const announce = m => { const l = $('#live'); l.textContent = ''; requestAnimationFrame(() => { l.textContent = m; }); };
const LOCK_STAGES = false;   // all stages open for now; set to true to play them one by one
const REVIEW = /[?&]review\b/.test(location.search);
const LINES = window.S2_LINES || {};
const L = id => LINES[id] !== undefined ? LINES[id] : id;               // text for a line ID (or the text itself)
const plain = html => String(html).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[‘’]/g, "'");
const IMG = 'assets/img/';
const HAS_VO = false;   // set to true once assets/vo/<line ID>.mp4 recordings are added
const NOTO = n => `<img class="noto" src="assets/icons/${n}.svg" alt="">`;   // Noto Emoji icons (Apache 2.0)
const FB_ICON = { good: 'tick', fix: 'bulb', reveal: 'bulb', info: 'speaker' };   // simple status icons (no character faces);

/* ---------------- sound effects ---------------- */
const Sfx = {
  on: true, pool: {},
  play(n) {
    if (!this.on || (window.S5Sound && S5Sound.muted)) return;
    try {
      const list = this.pool[n] || (this.pool[n] = [0, 1].map(() => { const a = new Audio(`assets/sfx/${n}.wav`); a.preload = 'auto'; a.volume = .55; return a; }));
      const a = list.find(x => x.paused) || list[0]; a.currentTime = 0; a.play().catch(() => {});
    } catch (e) { /* no audio */ }
  }
};

/* ---------------- voice: recorded clips by line ID, device speech as fallback ---------------- */
const Voice = {
  on: true, last: [], lastAny: [], audio: new Audio(), token: 0,
  pick() {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices();
    return vs.find(v => /en[-_]IN/i.test(v.lang)) || vs.find(v => /en[-_]GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
  },
  /* ids: a line ID, a list of IDs, or plain text */
  play(ids, keep = true) {
    ids = [].concat(ids).filter(Boolean);
    if (keep) this.last = ids;
    this.lastAny = ids;
    this.stop();
    if (!this.on || !ids.length) return;
    if (window.S5Sound) S5Sound.apply();
    // a stage is opening behind the dark title screen: speak only once that screen has gone
    if (typeof Motion !== 'undefined' && Motion.busy) { this.pending = [ids, keep]; return; }
    const tok = ++this.token;
    const step = i => {
      if (tok !== this.token) return;
      if (i >= ids.length) { Cap.hide(); const f = this.after; this.after = null; if (f) f(); return; }
      const id = ids[i];
      Cap.show(id);
      if (LINES[id] === undefined || !HAS_VO) { this.tts(plain(L(id)), () => step(i + 1), LINES[id] !== undefined ? id : undefined); return; }
      const a = this.audio;
      a.onended = () => { Karaoke.stop(); step(i + 1); };
      a.onerror = () => { if (tok === this.token) this.tts(plain(LINES[id]), () => step(i + 1), id); };
      a.src = `assets/vo/${id}.mp4`;
      try { if (window.NarrLevel && NarrLevel.ctx && NarrLevel.ctx.state !== 'running') NarrLevel.ctx.resume(); } catch (e) { /* none */ }
      a.play().then(() => { if (tok === this.token) Karaoke.start(id, a); })
        .catch(() => { if (tok === this.token) this.tts(plain(LINES[id]), () => step(i + 1), id); });
    };
    step(0);
  },
  tts(text, done, id) {
    if (!('speechSynthesis' in window)) { done && done(); return; }
    try {
      speechSynthesis.cancel();
      this.ttsAt = Date.now(); this.ttsMax = 4000 + text.length * 110;   // a generous length for the line (see voiceBusy)
      const u = new SpeechSynthesisUtterance(text); u.volume = window.S5Sound && S5Sound.muted ? 0 : 1;
      const v = this.pick(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
      if (id) { Karaoke.prepare(id); u.onboundary = e => Karaoke.at(id, e.charIndex / Math.max(1, text.length)); }
      u.rate = .92; u.onend = () => { Karaoke.stop(); done && done(); };
      speechSynthesis.speak(u);
    } catch (e) { done && done(); }
  },
  replay() { if (this.last.length) this.play(this.last); },
  again() { const t = this.lastAny.length ? this.lastAny : this.last; if (t.length) this.play(t, false); },
  stop() { this.pending = null; this.token++; this.after = null; Karaoke.stop(); Cap.hide(); try { this.audio.pause(); } catch (e) { /* none */ } try { speechSynthesis.cancel(); } catch (e) { /* none */ } }
};


/* ---------------- read-along: the word being spoken lights up in blue ----------------
   Any element with data-vo="<line ID>" follows its clip. Words are timed from where they sit in the
   spoken line (the clips have no word timings), which keeps the highlight close to the voice. */
const Karaoke = {
  raf: 0, cur: null,
  words(el) {
    if (!el.dataset.kar) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() && !n.parentElement.closest('.sico, .steps b, svg') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
      nodes.forEach(n => {
        const frag = document.createDocumentFragment();
        n.nodeValue.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          const w = document.createElement('span'); w.className = 'kw8'; w.textContent = part; frag.appendChild(w);
        });
        n.parentNode.replaceChild(frag, n);
      });
      el.dataset.kar = '1';
    }
    return $$('.kw8', el);
  },
  prepare(id) {
    const spoken = plain(L(id)).toLowerCase();
    const els = $$(`[data-vo="${id}"]`).filter(e => e.offsetParent !== null);
    this.cur = els.map(el => {
      let from = 0;
      const ws = this.words(el).map(w => {
        const key = w.textContent.toLowerCase().replace(/[^a-z0-9':]/g, '');
        let pos = key ? spoken.indexOf(key, from) : -1;
        if (pos < 0) pos = from; else from = pos + key.length;
        return { w, f: pos / Math.max(1, spoken.length) };
      });
      return ws;
    });
    return this.cur;
  },
  at(id, frac) {
    if (!this.cur) return;
    this.cur.forEach(ws => {
      let on = null;
      ws.forEach(x => { if (x.f <= frac + 0.005) on = x; });
      ws.forEach(x => x.w.classList.toggle('speaking', x === on));
    });
  },
  start(id, audio) {
    cancelAnimationFrame(this.raf);
    if (!this.prepare(id).length) return;
    const lead = 0.12, tail = 0.15;
    const tick = () => {
      const d = audio.duration;
      if (audio.paused || !isFinite(d) || d <= 0) { if (!audio.ended) this.raf = requestAnimationFrame(tick); return; }
      this.at(id, Math.max(0, (audio.currentTime - lead) / Math.max(0.1, d - lead - tail)));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  },
  stop() { cancelAnimationFrame(this.raf); $$('.kw8.speaking').forEach(w => w.classList.remove('speaking')); this.cur = null; }
};
const LV = id => `<span class="vo" data-vo="${id}">${L(id)}</span>`;   // text that follows its voice clip
/* captions: while the narrator is on screen, what she says shows at the bottom of the screen
   (not while the feedback sheet is up: it already shows the words) */
/* When the narrator speaks (not feedback): she comes up at the bottom left, the screen goes a little blurry,
   the part she is talking about stays sharp and highlighted, and her words show as a caption at the bottom. */
const FOCUS = {};   // lines that are about something other than the panel that shows their words
const Focus = {
  els: [],
  on(id) {
    this.off();
    let t = FOCUS[id] ? FOCUS[id]() : null;
    t = [].concat(t || []).filter(e => e && e.offsetParent !== null);
    if (!t.length) {   // the words on screen that she is reading out
      const v = $$(`#stageView [data-vo="${id}"]`).find(e => e.offsetParent !== null && !e.closest('#cap, #fb'));
      const c = v && v.closest('.instr, .lay .box, .notice-pop, .popcard, .scene-wrap');
      if (c) t = [c];
    }
    t = [...new Set(t.map(e => e.closest('.lay.place, .kw-scene') || e))];   // a picture scene keeps its cards inside: lift the whole scene
    t.forEach(e => e.classList.add('nar-focus')); this.els = t;
    document.body.classList.add('nar-talk');
  },
  off() { this.els.forEach(e => e.classList.remove('nar-focus')); this.els = []; document.body.classList.remove('nar-talk'); }
};
const Presenter = {
  el: null,
  show() {
    if (!this.el) {
      const el = document.createElement('div'); el.className = 'presenter'; el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el); this.el = el;
      if (window.VNarr) this.n = new VNarr(el, { src: 'assets/vid/narrator-v3.webm', idle: 0, mouth: NARR_MOUTH });   // the narrator video used inside the stages
    }
    // a little wave each time she comes up after a while away
    if (!this.el.classList.contains('on') && this.n && (!this.offAt || performance.now() - this.offAt > 3000)) this.n.gesture('wave', 900);
    this.el.classList.add('on');
  },
  hide() { if (this.el && this.el.classList.contains('on')) { this.el.classList.remove('on'); this.offAt = performance.now(); } }
};
const Cap = {
  show(id) {
    const el = $('#cap'); if (!el) return;
    clearTimeout(this.t);
    if ($('#stageView').hidden || !$('#modal').hidden) { this.hideNow(); return; }
    if (!$('#fb').hidden) {   // feedback: she says it too; the sheet already shows the words, so no caption and no blur
      el.classList.remove('on'); Focus.off();
      return;   // feedback: only her voice (no narrator on screen)
    }
    document.body.classList.remove('fb-nar');
    el.classList.remove('on');   // no caption bar: the opening scene shows her words under the picture
    if ($('#stBody .scene-wrap.nar-on .narr-host')) { Focus.off(); return; }   // the opening scene has its own narrator
    Focus.on(id);   // inside the stages: only her voice and the highlight (no narrator on screen)
  },
  // she stays on screen between lines that follow one another (e.g. the four steps): hide only after a short pause
  hide() { clearTimeout(this.t); this.t = setTimeout(() => this.hideNow(), 1600); },
  hideNow() { clearTimeout(this.t); const el = $('#cap'); if (el) el.classList.remove('on'); Presenter.hide(); Focus.off(); document.body.classList.remove('fb-nar'); }
};

/* ---------------- progress (stage done flags only) ---------------- */
const Store = {
  // Progress lives in memory and is saved to the platform with SAA.saveState (no browser storage).
  data: {},
  get() { return this.data; },
  set(d) { this.data = d; try { window.SAA && SAA.saveState(d); } catch (e) { /* not in the player */ } },
  done(i) { const d = this.get(); d.done = Array.from(new Set([...(d.done || []), i])); this.set(d); },
  isDone(i) { return (this.get().done || []).includes(i); },
  reset() { this.set({}); }
};

/* ---------------- timer ---------------- */
const Clock = {
  // One half-ring over the time: it fills left to right as the stage's time is used up.
  t: 0, left: 0, total: 0, cb: null,
  start(sec, onEnd) { this.stop(); this.total = this.left = sec; this.cb = onEnd; $('#clock').hidden = false; $('#clock').classList.remove('paused'); this.render(); this.run(); },
  run() { $('#clock').classList.remove('paused'); this.t = setInterval(() => { this.left--; this.render(); if (this.left > 0 && this.left <= 5) Sfx.play('tick'); if (this.left <= 0) { this.stop(); const cb = this.cb; this.cb = null; if (cb) cb(); } }, 1000); },
  stop() { clearInterval(this.t); this.t = 0; },
  pause() { this.stop(); $('#clock').classList.add('paused'); },
  resume() { if (!this.t && this.left > 0 && this.cb) this.run(); },
  hide() { this.stop(); this.cb = null; $('#clock').hidden = true; },
  render() {
    const l = Math.max(0, this.left), used = 1 - l / (this.total || 1);
    $('#clockTxt').textContent = `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}`;
    const fill = $('#clock .lv-fill'); fill.style.strokeDasharray = '1 1'; fill.style.strokeDashoffset = String(1 - used); fill.style.opacity = used > 0.001 ? '1' : '0';
    $('#clock').classList.toggle('warn', l > 0 && l <= 30);
    $('#clock').classList.toggle('over', l <= 0);
  }
};


/* ---------------- Pause ⇄ Replay ----------------
   While a question is open the header shows Pause. Once it is answered (or the stage is finished)
   the same button turns into Replay: it starts that question (or the whole stage) again. */
const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.3"/><rect x="13.5" y="5" width="4" height="14" rx="1.3"/></svg>';
const ICON_REPLAY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>';
const Replay = {
  fn: null, mode: 'pause',
  set(fn) { this.fn = fn; this.show('pause'); },          // a new question starts
  ready(fn) { if (fn) this.fn = fn; if (this.fn) this.show('replay'); Hint.off(); },   // it is answered
  show(m) {
    this.mode = m; const b = $('#pauseBtn'); if (!b) return;
    b.innerHTML = m === 'replay' ? ICON_REPLAY : ICON_PAUSE;
    b.title = m === 'replay' ? 'Try this again' : 'Pause';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('is-replay', m === 'replay');
  },
  run() { const fn = this.fn; if (!fn) return; FB.hide(); Modal.close(); Voice.stop(); Sfx.play('whoosh'); this.show('pause'); fn(); }
};


/* ---------------- Swiftee hint button ----------------
   Each question sets its own hint: Swiftee plays an animation that fits the task (reading a list, writing,
   thinking...), and tapping it shows a gentle clue in the notification and points at the key part. */
const Hint = {
  cfg: null,
  // Questions: no hint before the first try. The button stays hidden until unlock() (the 1st wrong try),
  // and then shows the same text as the 2nd-wrong hint. now = true: show at once (screens with nothing to answer).
  set(anim, text, act, now = false) {
    this.cfg = { anim, text, act };
    const b = $('#hintBtn'); b.classList.remove('used'); b.hidden = true;
    if (now) this.unlock();
  },
  unlock() {
    const c = this.cfg, b = $('#hintBtn'); if (!c || !b || !b.hidden) return;
    b.hidden = false; Swiftee.mount($('#fb .hint-sw') || $('#hintBtn .hint-sw'), c.anim); FB.align();
  },
  off() { this.cfg = null; const b = $('#hintBtn'); if (b) b.hidden = true; },
  show() {
    const c = this.cfg; if (!c) return;
    Sfx.play('pop'); $('#hintBtn').classList.add('used');
    FB.show('info', c.text, { sfx: false });
    if (c.act) c.act();
  }
};

/* ---------------- Swiftee break: after every 2 answered questions ----------------
   A short, friendly pause: Swiftee does something fun, the timer waits, and the learner taps on. */
const Break = {
  n: 0, k: 0,
  moments: [
    ['playful', 'Two down!', 'Swiftee is doing a little dance for you.'],
    ['proud', "You're on a roll!", 'Swiftee is proud of you.'],
    ['celebrating', 'Great going!', 'Take a breath, then keep going.'],
    ['love', 'Careful reading!', 'Swiftee loves how closely you look.'],
    ['happy', 'Nice work!', 'Ready for the next one?'],
    ['waving', 'Swiftee says hi!', 'Two more done. Keep going.']
  ],
  count() { return false; },   // no Swiftee break pop-ups between questions
  show(next) {
    const [anim, title, sub] = this.moments[this.k++ % this.moments.length];
    Clock.pause(); Voice.stop(); Sfx.play('celebrate');
    const el = document.createElement('div');
    el.className = 'break'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title);
    el.innerHTML = `<div class="break-card"><div class="break-sw"></div><h3>${title}</h3><p>${sub}</p><button class="btn primary" type="button">Keep going</button></div>`;
    document.body.appendChild(el);
    Swiftee.mount($('.break-sw', el), anim);
    Voice.play(`${title} ${sub}`, false);
    const go = () => { if (!el.isConnected) return; el.remove(); Voice.stop(); Clock.resume(); next(); };
    $('button', el).onclick = () => { Sfx.play('tap'); go(); };
    setTimeout(go, 2600);
    setTimeout(() => $('button', el).focus(), 50);
  }
};

/* ---------------- feedback bar ----------------
   kind: good | fix | reveal | info. ids: line ID(s) from lines.js. */
const FB = {
  show(kind, ids, opts = {}) {
    ids = [].concat(ids);
    const myTok = (FB.tok = (FB.tok || 0) + 1);   // a newer message (or hide) cancels any move-on still waiting
    // A small tip never replaces an answer that is waiting for its Next / Continue button.
    if (kind === 'info' && !opts.next && !$('#fb').hidden && !$('#fbNext').hidden) return;
    const fb = $('#fb');
    Cap.hide(); fb.hidden = false; fb.className = `fb ${kind}`; document.body.classList.add('notif-on');
    try { Fit.later(); } catch (e) { /* none */ }   // the panel floats over the stage; nothing is squeezed
    // sit in the free space of the header: between Back + dots (left) and Hint / Pause / Listen / timer (right)
    try {
      const vis = e => e && !e.hidden && e.offsetParent !== null;
      const leftEl = vis($('#stDots')) && $('#stDots').children.length ? $('#stDots') : $('#backBtn');
      const rightEl = [$('#hintBtn'), $('#pauseBtn')].find(vis);
      if (false && vis(leftEl) && rightEl) {   // the panel now sits at the bottom: width comes from the CSS
        // centred on the screen; as wide as the free space allows on both sides of the centre
        const mid = innerWidth / 2;
        const half = Math.min(mid - (leftEl.getBoundingClientRect().right + 14), (rightEl.getBoundingClientRect().left - 14) - mid);
        fb.style.left = '50%'; fb.style.width = `${Math.max(280, Math.min(760, half * 2))}px`;
      } else { fb.style.left = ''; fb.style.width = ''; }
    } catch (e) { /* default centring */ }
    const BADGE = {
      good: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
      fix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
      info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/></svg>' };
    BADGE.reveal = BADGE.fix;
    const TITLE = {};   // no titles: the colour and the icon already say right / not quite
    $('#fbIco').innerHTML = `<i class="fb-badge3">${BADGE[kind] || BADGE.info}</i>`;
    const sw = document.createElement('span');
    if (kind === 'fix' && ids[0] !== 'fb.fix') ids = ['fb.fix'].concat(ids);   // the title is spoken too, so the voice matches the words
    const lead = (id, i) => {   // "That's right!" / "Here it is." at the start of the line: shown as the title
      const t = L(id), m = i === 0 && /^(good|reveal)$/.test(kind) ? t.match(/^(Here it is\.|[^<.!?]{2,28}!)(\s+|$)/) : null;
      return m ? `<span class="vo" data-vo="${id}"><b class="fb-title">${m[1]}</b>${m[2]}${t.slice(m[0].length)}</span>` : LV(id);
    };
    const html = ids.map((id, i) => id === 'fb.fix' ? `<b class="fb-title">${LV(id)}</b>` : LINES[id] !== undefined ? lead(id, i) : L(id)).join(' ');
    $('#fbMsg').innerHTML = `${TITLE[kind] ? `<b class="fb-title">${TITLE[kind]}</b>` : ''}<span class="fb-text">${html}</span>`;
    const btn = $('#fbNext');
    const breakNow = opts.next && !/^Finish/.test(opts.label || '') && Break.count();
    if (opts.next) {   // no Next button: move on by itself once the message has been heard
      btn.hidden = true; Replay.ready();
      const tok = myTok;
      whenQuiet(() => { if (FB.tok !== tok) return; FB.hide(); if (breakNow) Break.show(opts.next); else opts.next(); }, kind === 'good' ? 700 : 1400);
    }
    else { btn.hidden = true; btn.onclick = null; }
    if (opts.sfx !== false) Sfx.play(kind === 'good' ? 'correct' : kind === 'fix' ? 'wrong' : kind === 'reveal' ? 'reveal' : 'pop');
    if (opts.speak !== false) Voice.play(ids, false);
    announce(plain(html));
    fb.classList.remove('pop'); void fb.offsetWidth; fb.classList.add('pop');
    FB.align(); requestAnimationFrame(() => FB.align());
  },
  // the message starts where the stage's content starts (left edge of the instruction panel / containers)
  align() {
    const fb = $('#fb'); if (!fb || fb.hidden) return;
    const ref = [$('#instr'), $('#stBody > *')].find(e => e && !e.hidden && e.offsetParent !== null); if (!ref) { FB.lift(); return; }
    const r = ref.getBoundingClientRect(), f = fb.getBoundingClientRect();
    const sw = $('#fb .fb-sw'), hb = $('#hintBtn'), swOn = sw && hb && !hb.hidden;
    let pl = Math.max(24, r.left - f.left);
    if (swOn) { const w = sw.getBoundingClientRect().width; pl = Math.max(pl, w + 30); sw.style.setProperty('left', `${Math.max(8, pl - w - 14)}px`, 'important'); }
    fb.style.setProperty('padding-left', `${pl}px`, 'important');
    fb.style.setProperty('padding-right', `${Math.max(24, f.right - r.right)}px`, 'important');
    FB.lift();
  },
  lift() {
    const fb = $('#fb'); if (!fb || fb.hidden) return;
    document.body.style.setProperty('--fbLift', `${Math.max(0, Math.round(innerHeight - fb.getBoundingClientRect().top))}px`);
  },
  hide() { FB.tok = (FB.tok || 0) + 1; $('#fb').hidden = true; document.body.classList.remove('notif-on'); try { Fit.later(); } catch (e) { /* none */ } }
};

/* ---------------- modal ---------------- */
const Modal = {
  open({ title, text, img = '', pauseIcon = false, swiftee = '', buttons }) {
    $('#modalTitle').textContent = title; $('#modalText').innerHTML = text;
    $('#modalText').hidden = !text;
    $('#modalArt').innerHTML = img ? `<img src="${IMG}${img}" alt="">` : pauseIcon ? '<span class="mi pause"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.3"/><rect x="13.5" y="5" width="4" height="14" rx="1.3"/></svg></span>' : '';
    if (swiftee) { $('#modalArt').innerHTML = '<span class="modal-sw"></span>'; Swiftee.mount($('#modalArt .modal-sw'), swiftee); }   // Swiftee cheers instead of a picture
    const box = $('#modalBtns'); box.innerHTML = '';
    buttons.forEach(b => { const el = document.createElement('button'); el.type = 'button'; el.className = `btn ${b.kind || 'primary'}`; el.textContent = b.label; el.onclick = () => { Modal.close(); Sfx.play('tap'); b.go(); }; box.appendChild(el); });
    $('#modal').hidden = false; setTimeout(() => box.lastChild && box.lastChild.focus(), 50);
  },
  close() { $('#modal').hidden = true; }
};

// time up: a gentle note, nothing is lost — the learner keeps their answers and finishes the stage
function timeUp(id) {
  FB.hide(); Sfx.play('timeup'); Voice.play(id, false);
  const t = L(id), cut = t.indexOf('. ');
  Modal.open({ title: t.slice(0, cut), text: esc(t.slice(cut + 2)), img: '../icons/hourglass.svg', buttons: [{ label: 'Keep going', go: () => {} }] });
}

function dots(n, at) {
  $('#stDots').innerHTML = n ? Array.from({ length: n }, (_, i) => `<i class="${i < at ? 'ok' : i === at ? 'cur' : ''}"></i>`).join('') : '';
  $('#stDots').hidden = !n;
}
const narrate = ids => Voice.play(ids);
const readBtn = () => '';   // one speaker button only: the one in the stage header plays the current line
document.addEventListener('click', e => { const b = e.target.closest('.read-btn'); if (b) { e.stopPropagation(); Voice.play(b.dataset.vo.split(','), false); } });

/* A tap-one-option question with the shared hint rule:
   Hint ladder (3 choices): 1st wrong: that option's line + hint() (a glow); 2nd wrong: the answer with the reason, and move on.
   A wrong option is greyed out, so it can't be tapped again. */
function choice(host, { q, options, right, reveal, hint, onDone, nextLabel = 'Continue', big = false, speak = true, keep = false }) {
  const wrap = document.createElement('div');
  wrap.className = 'choice' + (big ? ' big' : '');
  wrap.innerHTML = `<div class="opts"></div>`;
  if (q) Instr.set(LV(q));
  const box = $('.opts', wrap);
  let tries = 0, over = false;
  (keep ? options : shuffle(options)).forEach(o => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'opt' + (o.img ? ' has-pic' : ''); b.innerHTML = (o.h || esc(o.t)) + (o.img ? `<img class="opt-pic" src="${IMG}${o.img}" alt="">` : ''); b.dataset.ok = o.ok ? '1' : '';
    b.onclick = () => {
      if (over || b.disabled) return;
      if (o.ok) {
        over = true; b.classList.add('right'); $$('.opt', box).forEach(x => { x.disabled = true; });
        FB.show('good', right, { next: onDone, label: nextLabel });
      } else {
        tries++; b.classList.add('wrong'); b.disabled = true; wobble(b); setTimeout(() => b.classList.add('out'), 650);
        Hint.unlock();
        if (tries >= 2) {
          over = true; $$('.opt', box).forEach(x => { x.disabled = true; });
          const r = $('.opt[data-ok="1"]', box); if (r) r.classList.add('reveal');
          FB.show('reveal', reveal, { next: onDone, label: nextLabel });
        } else { FB.show('fix', o.w); if (hint) hint(); }
      }
    };
    box.appendChild(b);
  });
  host.appendChild(wrap);
  sweep(wrap);
  if (q && speak) Voice.play(q);
  return wrap;
}
function attention(el) { if (el) sweep(el); }
/* a blue highlight passes over each answer option in turn, so the learner sees where to tap */
function sweep(root) {
  if (!root) return;
  $$('.opt', root).forEach((o, i) => { o.classList.remove('sweep'); void o.offsetWidth; o.style.setProperty('--d', `${0.45 + i * 0.4}s`); o.classList.add('sweep'); });
}
function wobble(el) { el.classList.remove('wob'); void el.offsetWidth; el.classList.add('wob'); }
function pulse(el) { if (!el) return; el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
const pulseKw = root => $$('.kw', root).forEach(pulse);

/* tap-a-word bubbles (the glossary words in the passage) */
const GLOSS = { schedule: 'schedule', accomplishing: 'accomplishing', employees: 'employees', shiftwork: 'Shift work', standard: 'standard working day', divided: 'divided', overnight: 'overnight', swing: 'swing shift', extends: 'extends', timezone: 'time zone', utc: 'Coordinated Universal Time', dst: 'Daylight Saving Time', sms: 'SMS' };
const tw = k => `<button type="button" class="tw" data-g="${k}">${GLOSS[k]}</button>`;
/* The meaning shows in a pop-up just above the word, pointing at it. It sits on top of the page (not inside the passage,
   which scrolls and would crop it), follows the word while the passage scrolls, flips under the word if there is no room
   above, and closes when the word scrolls out of sight, another word is tapped, or the screen changes. */
const GlossPop = {
  el: null, word: null, raf: 0,
  close() { cancelAnimationFrame(this.raf); if (this.el) this.el.remove(); if (this.word) this.word.classList.remove('open'); this.el = this.word = null; },
  open(t) {
    this.close();
    const id = 'g.' + t.dataset.g, txt = L(id), cut = txt.indexOf('. ');
    const b = this.el = document.createElement('div');
    b.className = 'gloss-pop'; b.setAttribute('role', 'note');
    b.innerHTML = `<b>${esc(GLOSS[t.dataset.g])}</b><span>${esc(txt.slice(cut + 2))}</span><i class="gp-tail"></i>`;
    document.body.appendChild(b); this.word = t; t.classList.add('open');
    const place = () => {
      if (this.el !== b) return;
      if (!t.isConnected || $('#stageView').hidden) { this.close(); return; }
      const r = t.getClientRects()[0] || t.getBoundingClientRect(), box = t.closest('.passage'), br = box ? box.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      b.style.visibility = r.bottom < br.top + 4 || r.top > br.bottom - 4 ? 'hidden' : '';   // the word has scrolled out of sight
      const w = b.offsetWidth, h = b.offsetHeight, gap = 12, cx = r.left + r.width / 2;
      const left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
      const below = r.top - h - gap < 8;
      b.classList.toggle('below', below);
      b.style.left = `${left}px`; b.style.top = `${below ? r.bottom + gap : r.top - h - gap}px`;
      b.style.setProperty('--tail', `${Math.max(16, Math.min(w - 16, cx - left))}px`);
      this.raf = requestAnimationFrame(place);
    };
    place();
    Sfx.play('bubble'); Voice.play(GLOSS[t.dataset.g], false);   // only the word is said; the meaning shows
  }
};
document.addEventListener('click', e => {
  const t = e.target.closest('.tw');
  if (e.target.closest('.gloss-pop')) return;
  if (!t) { GlossPop.close(); return; }
  e.stopPropagation();
  if (GlossPop.word === t) { GlossPop.close(); return; }
  GlossPop.open(t);
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') GlossPop.close(); });

/* a picture of the place, with the board on top of it */
const scene = (img, inner, cls = '') => `<div class="board-scene ${cls}" style="background-image:url('${IMG}${img}')">${inner}</div>`;

/* no drag ghosts of text or pictures */
document.addEventListener('dragstart', e => e.preventDefault());

/* ---------------- content standards (team, Dec 2026) ----------------
   1 · everything sits in containers · 2 · the instruction panel is its own container at the top, never merged
   3 · containers resize to the content · 4 · left = what the learner looks at, right = where they answer
   5 · 120 px side margins; content shrinks inside them · 6 · no Next button: a correct answer moves on by itself */
const Instr = {
  set(html) { const el = $('#instr'); if (!el) return; $('#instrText').innerHTML = html; el.hidden = false; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); Fit.later(); },
  clear() { const el = $('#instr'); if (el) { el.hidden = true; $('#instrText').innerHTML = ''; } }
};
// left (visual) and right (answer) containers under the instruction panel
const lay = (left, right, cls = '') => `<div class="lay ${cls}"><section class="box lay-l" id="layL">${left}</section><section class="box lay-r" id="layR">${right}</section></div>`;
// once the voice is quiet (or after `wait` ms if it never starts), run fn
// is the voice still going? A clip that has stopped moving for 4 s, or a speech voice running far past the length of
// its line (Chrome's speech can hang and never say it ended), counts as finished, so a screen never waits for ever
const VoiceWatch = { src: '', t: -1, at: 0 };
function voiceBusy() {
  try {
    if (Voice.pending) return typeof Motion !== 'undefined' && !!Motion.busy;   // held until the stage title screen has gone
    const a = Voice.audio, now = Date.now();
    if (!a.paused && !a.ended) {
      if (a.src !== VoiceWatch.src || a.currentTime !== VoiceWatch.t) { VoiceWatch.src = a.src; VoiceWatch.t = a.currentTime; VoiceWatch.at = now; }
      return now - VoiceWatch.at < 4000;
    }
    if (window.speechSynthesis && speechSynthesis.speaking) return now - (Voice.ttsAt || 0) < (Voice.ttsMax || 0);
    return false;
  } catch (e) { return false; }
}
/* lip-sync for the narrator: while the voice plays, the mouth flips between closed, half open and open */
/* the course narrator, small, bottom-left, shown whenever she speaks (lip-sync, blinks, nods: js/narrator.js) */
const NarChip = { el: null, attach() {}, detach() {} };
function whenQuiet(fn, after = 900) {
  let quiet = 0, t0 = Date.now();
  const busy = voiceBusy;
  const tick = () => {
    if (!document.body.contains($('#stBody'))) return;
    quiet = busy() ? 0 : quiet + 1;
    if ((quiet >= 3 && Date.now() - t0 > 600) || Date.now() - t0 > 20000) setTimeout(fn, after); else setTimeout(tick, 200);
  };
  setTimeout(tick, 250);
}

const ICON_SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const ICON_MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
// after the voice has finished (and while the stage is still open and not paused), run fn
function afterVoice(live, fn, gap = 350) {
  let quiet = 0;
  const tick = () => {
    if (!live()) return;
    if (!$('#modal').hidden || voiceBusy()) quiet = 0; else quiet++;
    if (quiet * 150 >= gap) fn(); else setTimeout(tick, 150);
  };
  setTimeout(tick, 400);
}
// a picture screen (the story's end, the bridges): the picture, her words under it and what comes next; on by itself after
function pictureScreen(S, { img, alt, line, next, contain = false, live, then, mine = '' }) {
  const capHTML = `${mine}<p class="scene-cap">${LV(line)}</p>`;
  S.body.innerHTML = contain
    ? `<div class="scene-wrap s5 still"><div class="photo contain"><img class="bg" src="${IMG}${img}" alt="${esc(alt)}"></div>${capHTML}</div>`
    : `<div class="scene-wrap s5 still full"><div class="photo"><img class="bg" src="${IMG}${img}" alt="${esc(alt)}">${capHTML}</div></div>`;
  const wrap = S.body.firstElementChild;   // this screen only: a restart or a jump replaces it
  Instr.clear(); Voice.play(line);
  afterVoice(() => live() && wrap.isConnected, then, 1200);
}
// a short, quiet line at the top of the answer area: how to answer (tap, type, drag)
const actHint = html => `<p class="act-hint">${html}</p>`;
const qn = (n, of, html) => `<span class="qn">${n} of ${of}</span> ${html}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------- stages ---------------- */
// the part of the stage now on screen (the numbers of JUMP_PARTS): the previous / next buttons step from it
const at = k => { App.part = k; if (window.S5Nav) S5Nav.sync(); };



/* ---------- shared pieces ---------- */
// a picture of the place with something on top of it (a notice paper, a board)
const onBoard = (img, inner = '', cls = '') => `<div class="s1-scene ${cls}"${img ? ` style="background-image:url('${IMG}${img}')"` : ''}>${inner}</div>`;
// a notice on paper. n = { head, lines: [html…], sign }. glow: the line that lights up. faint: lines after the first are faint.
const paper = (n, { cls = '', glow = -1, faint = false, label = '' } = {}) => `<div class="s1-paper ${cls}${faint ? ' faint' : ''}">
    ${label ? `<span class="s1-plabel">${label}</span>` : ''}
    <h4 class="s1-head">${n.head}</h4>
    ${n.lines.map((l, i) => `<p data-l="${i}" class="${i === glow ? 'glow' : ''}">${l}</p>`).join('')}
    ${n.sign ? `<small class="s1-sign">${n.sign}</small>` : ''}</div>`;
const glowLine = (i, root = $('#stBody')) => { $$('.s1-paper p.glow', root).forEach(p => p.classList.remove('glow')); const p = $(`.s1-paper p[data-l="${i}"]`, root); if (p) { p.classList.add('glow'); pulse(p); } };
const aboutCard = html => `<div class="s1-about"><span>About you</span>${html}</div>`;
// the next screen comes after the voice (or a Next button for cards the learner reads)
const nextBtn = (label = 'Next') => `<div class="s1-next"><button type="button" class="btn primary" id="s1Next" disabled>${label}</button></div>`;
function armNext(live, go, wait = 0) {
  const b = $('#s1Next'); if (!b) return;
  const on = () => { if (b.isConnected) { b.disabled = false; pulse(b); } };
  if (wait) setTimeout(on, wait); else afterVoice(live, on, 300);
  setTimeout(on, 9000);   // never stuck if the voice is off
  b.onclick = () => { if (b.disabled) return; Sfx.play('tap'); go(); };
}
// a tap-one-of-three question with the segment's hint rule (no hint first; hint after the 1st wrong; answer after the 2nd)
function ask(task, base, opts, { mood = 'thinking', hintAct = null, onDone, hint = base + '.hint' } = {}) {
  Hint.set(mood, hint, hintAct);
  choice(task, {
    q: null, keep: false,
    options: opts.map(([t, ok, w]) => ({ t, ok: !!ok, w: w || hint })),
    right: base + '.right', reveal: base + '.reveal', hint: hintAct, onDone
  });
  task.insertAdjacentHTML('afterbegin', actHint('Tap to select an option.'));
  attention(task);
}
// a question screen: what to look at on the left, the options on the right
function qScreen(S, { n = 0, of = 0, base, q = base, left, opts, mood, hintAct, next, cls = 'w55' }) {
  Instr.set(of ? qn(n, of, LV(q)) : LV(q));
  S.body.innerHTML = lay(left, '', cls);
  ask($('#layR'), base, opts, { mood, hintAct, onDone: next });
  Voice.play(q);
}
// a card the learner reads, then taps to go on (story card, start card)
function cardScreen(S, { img, alt = '', tag = '', line, btn = 'Continue', icon = '', then, live }) {
  Instr.clear();
  S.body.innerHTML = `<div class="s1-card">
      ${img ? `<figure class="s1-card-pic"><img src="${IMG}${img}" alt="${esc(alt)}"></figure>` : ''}
      <div class="s1-card-txt">${icon ? `<img class="s1-card-ico" src="${IMG}${icon}" alt="">` : ''}${tag ? `<span class="s1-tag">${tag}</span>` : ''}<p>${LV(line)}</p>${nextBtn(btn)}</div>
    </div>`;
  Voice.play(line);
  armNext(live, then, 1200);
}
const sayBubble = (who, id, pos) => `<div class="says"><div class="say-bub" style="left:${pos.l}%;top:${pos.t}%;width:${pos.w}%;--tail:${pos.tail}%"><b>${who}</b>${LV(id)}</div></div>`;
// the stage's last screen: a picture and the narrator's words, then the stage is done
const endScreen = (S, img, line, live, alt = '') => pictureScreen(S, { img, alt, line, live, then: () => S.done() });

/* ================= Module 3 · Segment 2 · Your Row on the Schedule: content ================= */

/* ---------- tables: the work schedule, the rosters and the timetable ---------- */
// a value in a box: "M|Set up hall" → M on top, the place under it
const cv = s => {
  const [a, b] = String(s).split('|');
  const cls = a === 'OFF' ? 'v-off' : /^[A-Z]$/.test(a) ? 'v-' + a.toLowerCase() : 'v-t';
  return `<b class="${cls}">${/M\./.test(a) ? a.replace(' – ', ' –<br>') : a.replace(/ – /g, '–')}</b>${b ? `<small>${b}</small>` : ''}`;
};
// a table. hs = true: every name, box and key part is a tap target (data-k = n:<row> · c:<row>:<day> · key:<x> · brk:<x>)
function table({ title, sub = '', cols, rows, key = '', cls = '', hs = false }) {
  const cell = (k, html) => hs ? `<button type="button" class="hs" data-k="${k}" disabled>${html}</button>` : `<span class="nb">${html}</span>`;
  return `<div class="s2-sheet ${cls}">
    ${title ? `<div class="s2-sh-head"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>` : ''}
    <table class="s2-tbl"><thead><tr>${cols.map((c, i) => `<th data-c="${i - 1}">${c}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr data-r="${r.k}"><th data-c="-1">${cell('n:' + r.k, r.head)}</th>${r.cells.map((c, i) => `<td data-c="${i}">${cell(`c:${r.k}:${i}`, cv(c))}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${key}</div>`;
}
const keyItem = (k, html, hs) => hs ? `<button type="button" class="hs s2-ki" data-k="${k}" disabled>${html}</button>` : `<span class="s2-ki" data-k="${k}">${html}</span>`;
const keyBox = (items, brk, hs) => `<div class="s2-key"><span class="s2-kh">Key</span>${items.map(([k, h]) => keyItem(k, h, hs)).join('')}<span class="s2-kh">Break</span>${brk.map(([k, h]) => keyItem(k, h, hs)).join('')}</div>`;

const WEEK = ['Mon 16', 'Tue 17', 'Wed 18', 'Thu 19', 'Fri 20', 'Sat 21<small>Annual Day</small>'];
const SCHED = [
  { k: 'you', head: 'You<small>helper</small>', cells: ['9 – 5|Front desk', 'M|Set up hall', 'A|Store room', 'OFF', 'M|Meeting room', '7:30 – 2|Welcome desk'] },
  { k: 'divya', head: 'Divya<small>front desk</small>', cells: ['9 – 5', 'M', 'M', 'M', 'OFF', '7:30 – 2|Front desk'] },
  { k: 'ravi', head: 'Ravi<small>store room</small>', cells: ['9 – 5', 'M', 'M', 'A', 'M', '7:30 – 2|Store room'] },
  { k: 'salma', head: 'Salma<small>cleaning</small>', cells: ['9 – 5', 'M', 'A', 'OFF', 'A', '7:30 – 2|Hall'] }
];
const SCHED_KEY = hs => keyBox([['key:M', '<b>M</b> = morning shift, 8 A.M. – 4 P.M.'], ['key:A', '<b>A</b> = afternoon shift, 12 noon – 8 P.M.'], ['key:OFF', '<b>OFF</b> = day off']],
  [['brk:M', 'morning shift 10:30 – 10:45 A.M.'], ['brk:A', 'afternoon shift 4 – 4:15 P.M.']], hs);
const schedule = (hs = false, cls = '') => table({ title: 'WORK SCHEDULE: Week of 16 September', sub: 'Updated: Monday, 16 September', cols: ['Name', ...WEEK], rows: SCHED, key: SCHED_KEY(hs), cls: 's2-work ' + cls, hs });
const schedVal = k => { const [, r, d] = k.split(':'); const row = SCHED.find(x => x.k === r); return row && d !== undefined ? row.cells[+d].split('|')[0] : ''; };

const LATA_ROSTER = () => table({ title: 'HOTEL GREEN LEAF: KITCHEN ROSTER', sub: '16–20 September', cols: ['Name', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Where'], cls: 's2-lata',
  rows: [
    { k: 'lata', head: 'Lata', cells: ['6 A.M. – 2 P.M.', '6 A.M. – 2 P.M.', 'OFF', '2 P.M. – 10 P.M.', '2 P.M. – 10 P.M.', 'Main kitchen'] },
    { k: 'mohan', head: 'Mohan', cells: ['2 P.M. – 10 P.M.', '2 P.M. – 10 P.M.', '6 A.M. – 2 P.M.', 'OFF', '6 A.M. – 2 P.M.', 'Wash area'] },
    { k: 'farah', head: 'Farah', cells: ['5 A.M. – 1 P.M.', '5 A.M. – 1 P.M.', '5 A.M. – 1 P.M.', '5 A.M. – 1 P.M.', 'OFF', 'Bakery'] },
    { k: 'joseph', head: 'Joseph', cells: ['OFF', '6 A.M. – 2 P.M.', '2 P.M. – 10 P.M.', '6 A.M. – 2 P.M.', '2 P.M. – 10 P.M.', 'Main kitchen'] }
  ] });
const SUNIL_ROSTER = () => table({ title: 'PACKING UNIT: ROSTER', sub: '16–21 September · Today: Monday', cols: ['Name', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Task'], cls: 's2-sunil',
  rows: [
    { k: 'imran', head: 'Imran', cells: ['D', 'D', 'OFF', 'N', 'N', 'D', 'Packing, Line 1'] },
    { k: 'sunil', head: 'Sunil', cells: ['D', 'N', 'N', 'OFF', 'D', 'D', 'Packing, Line 3'] },
    { k: 'rekha', head: 'Rekha', cells: ['N', 'OFF', 'D', 'D', 'N', 'N', 'Store'] },
    { k: 'harish', head: 'Harish', cells: ['OFF', 'N', 'N', 'D', 'D', 'D', 'Packing, Line 2'] }
  ],
  key: keyBox([['key:D', '<b>D</b> = day shift, 8 A.M. – 4 P.M.'], ['key:N', '<b>N</b> = night shift, 8 P.M. – 4 A.M.'], ['key:OFF', '<b>OFF</b> = day off']],
    [['brk:D', 'D 12 noon – 12:30 P.M.'], ['brk:N', 'N 12 midnight – 12:30 A.M.']], false) });

// light up a part of the table on screen (hints, teaching)
const lightRow = r => $$(`#stBody tr[data-r="${r}"]`).forEach(e => { e.classList.add('glow'); pulse(e); });
const lightCol = c => $$(`#stBody .s2-tbl [data-c="${c}"]`).forEach(e => e.classList.add('glow'));
const lightCell = k => { const b = $(`#stBody [data-k="${k}"]`); if (b) { b.classList.add('lit'); pulse(b); } };
const lightKey = k => { const b = $(`#stBody .s2-ki[data-k="${k}"]`); if (b) { b.classList.add('lit'); pulse(b); } };

/* Tap a part of a table. Hint rule: no hint on the first try; a hint after the 1st wrong tap (Swiftee);
   after the 2nd wrong tap the right part glows and the answer is shown with the reason. */
function hotspot(root, { right, why, base, mood = 'reading', hintAct, onRight, onDone }) {
  const all = $$('.hs', root);
  all.forEach(b => { b.disabled = false; b.classList.remove('lit', 'reveal'); });
  root.classList.add('tapping');
  Hint.set(mood, base + '.hint', hintAct);
  let tries = 0, over = false;
  const finish = (kind, b) => {
    over = true; root.classList.remove('tapping'); all.forEach(x => { x.disabled = true; });
    if (b) { b.classList.add(kind === 'good' ? 'lit' : 'reveal'); pulse(b); if (onRight) onRight(b); }
    FB.show(kind, base + (kind === 'good' ? '.right' : '.reveal'), { next: onDone });
  };
  all.forEach(b => b.onclick = () => {
    if (over) return;
    const k = b.dataset.k;
    if (k === right) { finish('good', b); return; }
    tries++; wobble(b); b.classList.add('miss'); setTimeout(() => b.classList.remove('miss'), 900); Hint.unlock();
    if (tries >= 2) { finish('reveal', $(`.hs[data-k="${right}"]`, root)); return; }
    FB.show('fix', why(k));
  });
  attention(root);
}
// a small pop-up over a key part (M = morning shift…)
const keyPop = (b, id) => { if (!b || $('.s2-pop', b)) return; b.insertAdjacentHTML('beforeend', `<span class="s2-pop">${esc(L(id))}</span>`); Sfx.play('reveal'); };

/* Word chips into the gaps of a sentence (2.3 replies, 2.7 reason). Nothing is typed.
   def = { base, parts: ['text', 0, 'text', 1 …], chips: [[label, gap number or null, line for a wrong chip]] }.
   When every gap is full the sentence is checked; a wrong chip goes back to the bank with its reason.
   1st wrong: reason + hint; 2nd wrong: the right words go in, with the reason. */
const sentText = def => def.parts.map(p => typeof p === 'number' ? def.chips.find(c => c[1] === p)[0] : p).join('');
function chipSentence(host, def, { mood = 'thinking', hintAct, onSent, onDone, help = 'Drag a word into each gap, or tap a word.' } = {}) {
  host.innerHTML = `${actHint(help)}
    <p class="s2-reply">${def.parts.map(p => typeof p === 'number' ? `<button type="button" class="s2-gap" data-g="${p}" aria-label="Gap ${p + 1}"><span>&nbsp;</span></button>` : esc(p)).join('')}</p>
    <div class="s2-bank">${shuffle(def.chips.map((c, i) => [c, i])).map(([c, i]) => `<button type="button" class="s2-chip" data-i="${i}">${esc(c[0])}</button>`).join('')}</div>`;
  Hint.set(mood, def.base + '.hint', hintAct);
  let tries = 0, over = false;
  const gaps = $$('.s2-gap', host);
  const back = g => {
    if (g.dataset.c === undefined) return;
    const chip = $(`.s2-chip[data-i="${g.dataset.c}"]`, host); if (chip) chip.hidden = false;
    delete g.dataset.c; g.firstElementChild.innerHTML = '&nbsp;'; g.classList.remove('full', 'bad');
  };
  const lock = () => $$('.s2-chip, .s2-gap', host).forEach(b => { b.disabled = true; });
  const fill = (g, i) => { g.dataset.c = i; g.firstElementChild.textContent = def.chips[i][0]; g.classList.add('full'); };
  const check = () => {
    if (over) return;
    const wrong = gaps.filter(g => def.chips[+g.dataset.c][1] !== +g.dataset.g);
    if (!wrong.length) { over = true; gaps.forEach(g => g.classList.add('ok')); lock(); if (onSent) onSent(); FB.show('good', def.base + '.right', { next: onDone }); return; }
    tries++; Hint.unlock();
    if (tries >= 2) {
      over = true;
      gaps.forEach(g => { fill(g, def.chips.findIndex(c => c[1] === +g.dataset.g)); g.classList.remove('bad'); g.classList.add('ok'); });
      $$('.s2-chip', host).forEach(c => { c.hidden = true; }); lock(); if (onSent) onSent();
      FB.show('reveal', def.base + '.reveal', { next: onDone });
      return;
    }
    const c = def.chips[+wrong[0].dataset.c];
    wrong.forEach(g => { g.classList.add('bad'); wobble(g); });
    setTimeout(() => wrong.forEach(back), 750);
    FB.show('fix', c[2] || 's2.order');
  };
  const put = (chip, gap) => {
    if (over || chip.hidden) return;
    gap = gap || gaps.find(g => g.dataset.c === undefined); if (!gap) return;
    back(gap); fill(gap, +chip.dataset.i); chip.hidden = true; Sfx.play('drop');
    if (gaps.every(g => g.dataset.c !== undefined)) setTimeout(check, 300);
  };
  $$('.s2-chip', host).forEach(chip => dragify(chip, {
    tap: () => put(chip),
    drop: (x, y) => { const el = document.elementFromPoint(x, y), g = el && el.closest('.s2-gap'); if (g && host.contains(g)) put(chip, g); else Sfx.play('drop'); }
  }));
  gaps.forEach(g => g.onclick = () => { if (!over && g.dataset.c !== undefined) { Sfx.play('tap'); back(g); } });
  attention(host);
}

/* ---------- the voice recorder (2.1): practice only, kept on the device ---------- */
const Rec = { mr: null, stream: null, sr: null, t: 0, max: 0 };
function stopRec() { try { if (Rec.mr && Rec.mr.state === 'recording') Rec.mr.stop(); } catch (e) { /* none */ } }
async function toggleRec(SR, onText, onAudio, max = 30) {
  if (Rec.mr && Rec.mr.state === 'recording') { Rec.mr.stop(); return; }
  Voice.stop();
  try {
    Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = []; Rec.mr = new MediaRecorder(Rec.stream);
    const btn = $('#s2Mic'), tm = $('#s2Time'), t0 = Date.now();
    let heard = '', interim = '';
    if (SR) { try { const sr = new SR(); sr.lang = 'en-IN'; sr.continuous = true; sr.interimResults = true;
      sr.onresult = e => { interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) heard = (heard + ' ' + r[0].transcript).trim(); else interim += r[0].transcript; } onText([heard, interim].filter(Boolean).join(' ')); };
      sr.onerror = () => {}; sr.onend = () => { if (Rec.mr && Rec.mr.state === 'recording') try { sr.start(); } catch (e) { /* on */ } };
      sr.start(); Rec.sr = sr; } catch (e) { Rec.sr = null; } }
    Rec.mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    Rec.mr.onstop = () => {
      clearInterval(Rec.t); Rec.stream.getTracks().forEach(t => t.stop()); Sfx.play('drop');
      if (Rec.sr) { const sr = Rec.sr; Rec.sr = null; sr.onend = null; try { sr.stop(); } catch (e) { /* none */ } }
      if (btn.isConnected) { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); tm.textContent = 'Recorded. Listen to it, or tap the mic to record again.'; onAudio(URL.createObjectURL(new Blob(chunks, { type: Rec.mr.mimeType || 'audio/webm' }))); }
    };
    Rec.mr.start(); Sfx.play('pickup');
    btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true');
    Rec.t = setInterval(() => {
      if (!btn.isConnected) { stopRec(); return; }
      const s = Math.floor((Date.now() - t0) / 1000);
      tm.textContent = `Recording… 0:${String(s).padStart(2, '0')} of 0:${max} · tap to stop`;
      if (s >= max) stopRec();
    }, 250);
  } catch (e) { FB.show('info', 'The microphone is not available here. You can type your answer instead.', { sfx: false }); const t = $('#s2Type'); if (t) t.focus(); }
}

/* ---------- the reading text (2.4): shown in full, never read aloud; dotted words open their meaning ---------- */
const sent = (k, html) => `<span class="s2-s" data-s="${k}">${html}</span>`;
const PASSAGE = () => `<div class="s2-read passage" id="s2Read">
    <h3 class="s2-rtitle" data-s="title">Shifts and Time</h3>
    <p data-p="1">${sent('first', `A ${tw('schedule')} is a plan for ${tw('accomplishing')} certain things on certain dates.`)} Many people use a schedule to help them be organised. Jobs often require their ${tw('employees')} to use a schedule and turn in projects or documents on certain dates.</p>
    <p data-p="2">${tw('shiftwork')} is a working practice which is designed to use all 24 hours of a day, and not only the ${tw('standard')} hours. ${sent('div', `A day for example can be ${tw('divided')} into three eight-hour shifts.`)} An employee only works one of the shifts in each day. ${sent('over', `The “first shift” is in the morning, the “second shift” is in the afternoon and evening and the “third shift” is ${tw('overnight')}.`)} ${sent('swing', `The “second shift”, also known as the ${tw('swing')} in some places, is the work shift which takes place in the afternoon and evening.`)} It usually ${tw('extends')} from 4 PM (16:00) to midnight, or from 3 PM (15:00) to 11 PM (23:00). ${sent('third', 'The “third shift”, the night shift, is usually from 11 PM (23:00) or 12-midnight (00:00) to 07:00 or 08:00 in the morning.')}</p>
    <p data-p="3">${sent('ist', `Indian Standard Time (IST) is the ${tw('timezone')} for India and Sri Lanka.`)} It is 5 hours and 30 minutes forward to ${tw('utc')} (UTC+5:30). It does not use ${tw('dst')} (DST).</p>
    <div class="s2-gloss gloss"><b>Words</b><dl>${['schedule', 'accomplishing', 'employees', 'shiftwork', 'standard', 'divided', 'overnight', 'swing', 'extends', 'timezone', 'utc', 'dst'].map(k => { const t = L('g.' + k), c = t.indexOf('. '); return `<div><dt>${esc(GLOSS[k])}</dt><dd>${esc(t.slice(c + 2))}</dd></div>`; }).join('')}</dl></div>
    <p class="s2-credit">Text from the Simple English Wikipedia articles ‘Schedule’, ‘Shift work’ and ‘Indian Standard Time’, by Wikipedia contributors. Licence: <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Some sentences were left out. Retrieved 9 December 2026.</p>
  </div>`;
const glowSent = k => { $$('#stBody .s2-s.glow, #stBody .s2-rtitle.glow').forEach(e => e.classList.remove('glow')); const s = $(`#stBody [data-s="${k}"]`); if (s) { s.classList.add('glow'); s.scrollIntoView({ block: 'center', behavior: 'smooth' }); pulse(s); } };

/* ---------------- stages ---------------- */
const STAGES = [
  /* ===== 2.1 Your Row on the Schedule · Problem ===== */
  {
    name: 'Your Row on the Schedule', kind: 'Problem', color: '#E8B37F', chips: ['Reading', 'Schedule'], stats: [['6', 'taps + 1 recording'], ['10 min', 'time limit']], time: '10 min', icon: '../icons/st1-board.webp',
    blurb: 'The new weekly schedule is up. Ravi read the wrong column. Find your own row, your day, the key and your break.',
    run(S) {
      Clock.start(600, () => timeUp('tu.stage'));
      const live = () => App.cur === 0 && App.S === S;
      const otherOff = k => /^c:/.test(k) && schedVal(k) === 'OFF';
      const Q = [
        { base: 's21.q1', right: 'n:you', mood: 'reading', why: k => k.startsWith('n:') ? 's21.q1.w.name' : k.startsWith('c:') ? 's21.q1.w.cell' : 's21.q1.w.key', hint: () => lightCol(-1) },
        { base: 's21.q2', right: 'c:you:4', mood: 'focussed', why: k => k.startsWith('c:you:') ? 's21.q2.w.day' : /^c:\w+:4$/.test(k) ? 's21.q2.w.row' : 's21.q2.w.else', hint: () => { lightRow('you'); lightCol(4); } },
        { base: 's21.q3', right: 'key:M', mood: 'curious', why: k => k.startsWith('c:') ? 's21.q3.w.cell' : /^(key|brk):/.test(k) ? 's21.q3.w.key' : 's21.q3.w.else', hint: () => pulse($('#stBody .s2-key')), pop: true },
        { base: 's21.q4', right: 'c:you:3', mood: 'thinking', why: k => k === 'key:OFF' ? 's21.q4.w.key' : k.startsWith('c:you:') ? 's21.q4.w.day' : otherOff(k) ? 's21.q4.w.row' : 's21.q4.w.else', hint: () => lightRow('you') },
        { base: 's21.q5', right: 'brk:M', mood: 'focussed', why: k => k === 'brk:A' ? 's21.q5.w.a' : k === 'c:you:1' ? 's21.q5.w.box' : 's21.q5.w.else', hint: () => { lightCell('c:you:1'); lightKey('brk:M'); } }
      ];
      const parts = [story, story, ravi, () => q(0), () => q(1), () => q(2), () => q(3), () => q(4), rec, end];
      (parts[S.part] || story)();

      function story() { at(1); stopRec(); Replay.set(story); dots(0); Hint.off();
        cardScreen(S, { img: 'schedule-board.webp', alt: 'The notice board by the entrance: the notice, and the new weekly schedule next to it. The clock shows 9.', tag: 'Monday · 9 A.M.', line: 's21.story', live, then: ravi });
      }
      function ravi() { at(2); stopRec(); Replay.set(ravi); dots(6, 0); FB.hide();
        Instr.set(qn(1, 6, LV('s21.r.q')));
        S.body.innerHTML = lay(`<figure class="pic-card"><img src="${IMG}ravi.webp" alt="Ravi, from the store room, looks at the clock. It is 12 noon."><figcaption>${LV('s21.ravi')}</figcaption></figure>`,
          schedule(true, 'compact'), 'w35 s2-ravi');
        Voice.play(['s21.ravi', 's21.r.q']);
        hotspot($('#layR'), { right: 'c:ravi:3', base: 's21.r', mood: 'reading',
          why: k => k === 'n:ravi' ? 's21.r.name' : k.startsWith('c:ravi:') ? (schedVal(k) === 'M' ? 's21.r.m' : 's21.r.t') : /^(n|c):/.test(k) ? 's21.r.row' : 's21.r.key',
          hintAct: () => { lightRow('ravi'); lightKey('key:A'); }, onDone: () => q(0) });
      }
      function q(n) { at(3 + n); stopRec();
        const x = Q[n], next = () => (n < Q.length - 1 ? q(n + 1) : rec());
        Replay.set(() => q(n)); dots(6, n + 1); FB.hide();
        Instr.set(qn(n + 2, 6, LV(x.base)));
        S.body.innerHTML = `<div class="lay one"><section class="box s2-schedbox">${schedule(true)}</section></div>`;
        Voice.play(x.base);
        hotspot($('#stBody .s2-schedbox'), { right: x.right, base: x.base, mood: x.mood, why: x.why, hintAct: x.hint, onRight: x.pop ? b => keyPop(b, 's21.q3.pop') : null, onDone: next });
      }
      // record the Saturday shift: 15 to 30 seconds, play it back; the app listens only for the key facts (no model answer)
      function rec() { at(8); stopRec(); Replay.set(rec); dots(6, 6); FB.hide();
        Instr.set(LV('s21.rec.q'));
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        const canRec = !!(navigator.mediaDevices && window.MediaRecorder);
        S.body.innerHTML = lay(schedule(false, 'compact'),
          `<div class="s2-recwrap">
            <div class="s2-frame"><span class="s1-tag">Saturday · Annual Day</span>
              <p>On Saturday, I work at the <i>________</i>. My shift starts at <i>______</i> and ends at <i>______</i>.</p></div>
            <div class="s1-phone">
              <button type="button" class="s1-mic" id="s2Mic" aria-pressed="false" aria-label="Record your answer"${canRec ? '' : ' hidden'}>${ICON_MIC}<span class="mic-wave" aria-hidden="true">${'<i></i>'.repeat(7)}</span></button>
              <span class="s1-mtime" id="s2Time">${canRec ? 'Tap the mic and talk (15 to 30 seconds)' : 'Type your answer below'}</span>
              <p class="s1-heard" id="s2Heard" aria-live="polite"></p>
              <input type="text" id="s2Type" maxlength="300" autocomplete="off" placeholder="${canRec ? 'Or type your answer…' : 'Type your answer…'}" aria-label="Your answer">
            </div>
            <p class="s2-private">Practice only. Your recording stays on this device.</p>
            <div class="s1-next"><button type="button" class="btn primary" id="s2Check" disabled>Check my answer</button></div>
          </div>`, 'w55 s2-rec');
        Voice.play('s21.rec.q');
        Hint.set('listening', 's21.rec.hint', () => lightCol(5), true);
        const FACTS = [['the welcome desk', 'where you work', /welcome|desk/], ['7:30 A.M.', 'when your shift starts', /7[:.\s]?30|seven\s*thirty|half past seven/], ['2 P.M.', 'when your shift ends', /\b(2|two)\s*(p\.?\s*m|o.?clock|in the afternoon)|\bto\s*(2|two)\b|\bat\s*(2|two)\b|14[:.]?00/]];
        let said = '', audio = '';
        const ready = () => { $('#s2Check').disabled = !said.trim() && !audio; };
        $('#s2Type').oninput = e => { said = e.target.value; ready(); };
        $('#s2Mic').onclick = () => toggleRec(SR, t => { said = t; $('#s2Heard').textContent = t ? `“${t}”` : ''; ready(); },
          url => { audio = url; ready(); const a = $('#stBody .s1-phone audio'); if (a) a.remove(); $('#s2Time').insertAdjacentHTML('afterend', `<audio controls src="${url}"></audio>`); });
        $('#s2Check').onclick = () => {
          if ($('#s2Check').disabled) return; stopRec(); Sfx.play('tap'); $('#s2Check').disabled = true;
          const t = said.toLowerCase();
          if (!t.trim()) { FB.show('info', 'Your recording is saved on this device. Listen to it: did you say where you work, when your shift starts and when it ends?', { next: end }); return; }
          const has = FACTS.filter(f => f[2].test(t)), miss = FACTS.filter(f => !f[2].test(t));
          const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
          if (!miss.length) { FB.show('good', 's21.rec.all', { next: end }); return; }
          FB.show('info', `${has.length ? `Your answer has ${list(has.map(f => f[0]))}.`.replace('..', '.') : 'Your answer does not have the key facts yet.'} Look at your Saturday box again for ${list(miss.map(f => f[1]))}.`, { next: end });
        };
      }
      function end() { at(9); stopRec(); Replay.ready(() => S.restart()); Hint.off(); dots(6, 6);
        endScreen(S, 'ravi.webp', 's21.end', live, 'Ravi looks at the clock in the store room.');
      }
    }
  },

  /* ===== 2.2 Quick Help for Lata · Practice ===== */
  {
    name: 'Quick Help for Lata', kind: 'Practice', color: '#7FA9E8', chips: ['Scanning', 'Roster'], stats: [['3', 'questions'], ['6 min', 'time limit']], time: '6 min', icon: '../icons/st6-door.webp',
    blurb: 'Your neighbour Lata has a new kitchen roster, and her bus leaves in five minutes. Find the three facts she needs.',
    run(S) {
      Clock.start(360, () => timeUp('tu.stage'));
      const live = () => App.cur === 1 && App.S === S;
      const Q = [
        { lata: 's22.q1.lata', q: 's22.q1', base: 's22.q1', tag: 'a number', opts: [['Farah', 1], ['Lata', 0, 's22.q1.w1'], ['Mohan', 0, 's22.q1.w2']], hint: () => lightCol(0) },
        { lata: 's22.q2.lata', q: 's22.q2', base: 's22.q2', tag: 'a name', opts: [['Wednesday', 1], ['Thursday', 0, 's22.q2.w1'], ['Monday', 0, 's22.q2.w2']], hint: () => lightRow('lata') },
        { lata: 's22.q3.lata', q: 's22.q3', base: 's22.q3', tag: 'a word', opts: [['Mohan', 1], ['Farah', 0, 's22.q3.w1'], ['Joseph', 0, 's22.q3.w2']], hint: () => lightCol(5) }
      ];
      const parts = [door, door, () => q(0), () => q(1), () => q(2), thanks];
      (parts[S.part] || door)();

      function door() { at(1); Replay.set(door); dots(0); Hint.off(); Instr.clear();
        S.body.innerHTML = `<div class="s1-card">
            <figure class="s1-card-pic s2-bubpic"><img src="${IMG}lata.webp" alt="Lata at your door. She holds her kitchen roster and looks at her watch.">${sayBubble('Lata', 's22.lata', { l: 3, t: 5, w: 50, tail: 84 })}</figure>
            <div class="s1-card-txt"><span class="s1-tag">Her bus leaves in 5 minutes</span><p>${LV('s22.go')}</p>${nextBtn('Help Lata')}</div></div>`;
        Sfx.play('bubble'); Voice.play(['s22.lata', 's22.go']);
        armNext(live, () => q(0));
      }
      function q(n) { at(2 + n);
        const x = Q[n], next = () => (n < Q.length - 1 ? q(n + 1) : thanks());
        Replay.set(() => q(n)); dots(3, n); FB.hide();
        Instr.set(`<span class="s2-who">Lata</span> ${LV(x.lata)} <span class="task-help">${LV(x.q)}</span>`);
        S.body.innerHTML = lay(LATA_ROSTER(), `<div class="s2-asker"><img src="${IMG}lata-face.webp" alt=""><div><b>Lata asks for ${x.tag}</b><span>${esc(L(x.lata))}</span></div></div><div id="s2Ask"></div>`, 'w60 s2-lataq');
        ask($('#s2Ask'), x.base, x.opts, { mood: 'reading', hintAct: x.hint, onDone: next });
        Voice.play([x.lata, x.q]);
      }
      function thanks() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(3, 3); FB.hide(); Instr.clear();
        S.body.innerHTML = `<div class="s1-card">
            <figure class="s1-card-pic s2-bubpic"><img src="${IMG}lata.webp" alt="Lata smiles and hurries to her bus.">${sayBubble('Lata', 's22.thanks.lata', { l: 3, t: 5, w: 50, tail: 84 })}</figure>
            <div class="s1-card-txt"><span class="s1-tag">A number · a name · a word</span><p>${LV('s22.end')}</p>${nextBtn('Continue')}</div></div>`;
        Sfx.play('bubble'); Voice.play(['s22.thanks.lata', 's22.end']);
        armNext(live, () => S.done());
      }
    }
  },

  /* ===== 2.3 Help Your Cousin · Practice ===== */
  {
    name: 'Help Your Cousin', kind: 'Practice', color: '#F4A483', chips: ['Chat', 'Short letters'], stats: [['3', 'replies'], ['8 min', 'time limit']], time: '8 min', icon: '../icons/st1-swipe.webp',
    blurb: 'Your cousin Sunil cannot read his factory roster. It uses short letters: D, N and OFF. Build three replies from word chips.',
    run(S) {
      Clock.start(480, () => timeUp('tu.stage'));
      const live = () => App.cur === 2 && App.S === S;
      const MSG = [
        { q: 's23.m1.sunil', base: 's23.m1', parts: ['Your day off is ', 0, '.'], chips: [['Thursday', 0], ['Wednesday', null, 's23.m1.wed'], ['Tuesday', null, 's23.m1.tue']], hint: () => lightRow('sunil') },
        { q: 's23.m2.sunil', base: 's23.m2', parts: ['Tomorrow, you are on the ', 0, '. It starts at ', 1, ' and ends at ', 2, '.'],
          chips: [['night shift', 0], ['day shift', null, 's23.m2.day'], ['8 P.M.', 1], ['8 A.M.', null, 's23.m2.8am'], ['4 A.M.', 2], ['4 P.M.', null, 's23.m2.4pm']], hint: () => { lightCol(1); lightKey('key:N'); } },
        { q: 's23.m3.sunil', base: 's23.m3', parts: ['On Friday, your break is from ', 0, ' to ', 1, '.'],
          chips: [['12 noon', 0], ['12 midnight', null, 's23.m3.mid'], ['12:30 P.M.', 1], ['12:30 A.M.', null, 's23.m3.am']], hint: () => { lightCol(4); lightKey('brk:D'); } }
      ];
      const parts = [start, start, () => msg(0), () => msg(1), () => msg(2), end];
      (parts[S.part] || start)();

      // the roster photo on the left, the chat on the right; earlier messages and replies stay in the chat
      function screen(k) {
        const hist = MSG.slice(0, k).map(m => `<div class="s2-msg them">${LV(m.q)}</div><div class="s2-msg me">${esc(sentText(m))}</div>`).join('');
        S.body.innerHTML = lay(`<div class="s2-photo"><span class="s2-photo-tag">Photo from Sunil</span>${SUNIL_ROSTER()}</div>`,
          `<div class="s2-phone"><div class="s2-ph-top"><img src="${IMG}sunil-face.webp" alt=""><b>Sunil</b><small>cousin</small></div>
            <div class="s2-chat" id="s2Chat"><div class="s2-msg them">${LV('s23.m0.sunil')}<span class="s2-att">Photo: my roster</span></div>${hist}</div>
            <div class="s2-compose" id="s2Compose"></div></div>`, 'w55 s2-cousin');
      }
      function scrollChat() { const c = $('#s2Chat'); if (c) c.scrollTop = c.scrollHeight; }
      function start() { at(1); Replay.set(start); dots(0); Hint.off(); FB.hide();
        Instr.set(LV('s23.start'));
        screen(0);
        $('#s2Compose').innerHTML = nextBtn('Reply to Sunil');
        Sfx.play('bubble'); Voice.play(['s23.start', 's23.m0.sunil']);
        armNext(live, () => msg(0));
      }
      function msg(k) { at(2 + k);
        const m = MSG[k], next = () => (k < MSG.length - 1 ? msg(k + 1) : end());
        Replay.set(() => msg(k)); dots(3, k); FB.hide();
        Instr.set(qn(k + 1, 3, LV('s23.q')));
        screen(k);
        $('#s2Chat').insertAdjacentHTML('beforeend', `<div class="s2-msg them">${LV(m.q)}</div>`); scrollChat();
        Sfx.play('bubble'); Voice.play([m.q, 's23.q']);
        chipSentence($('#s2Compose'), m, { mood: 'reading', hintAct: m.hint, onDone: next,
          onSent: () => { $('#s2Chat').insertAdjacentHTML('beforeend', `<div class="s2-msg me">${esc(sentText(m))}</div>`); scrollChat(); Sfx.play('whoosh'); } });
      }
      function end() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(3, 3); FB.hide();
        Instr.set(LV('s23.end'));
        screen(3);
        $('#s2Chat').insertAdjacentHTML('beforeend', `<div class="s2-msg them">${LV('s23.thanks.sunil')}</div>`); scrollChat();
        $('#s2Compose').innerHTML = nextBtn('Continue');
        Sfx.play('bubble'); Voice.play(['s23.thanks.sunil', 's23.end']);
        armNext(live, () => S.done());
      }
    }
  },

  /* ===== 2.4 Read: Shifts and Time · Practice ===== */
  {
    name: 'Read: Shifts and Time', kind: 'Practice', color: '#7FA9E8', chips: ['Reading text', 'Skim, then scan'], stats: [['8', 'questions'], ['12 min', 'time limit']], time: '12 min', icon: '../icons/st1-book.webp',
    blurb: 'A short text about schedules, shifts and Indian Standard Time. Say what kind of text it is, skim it, then scan for six facts.',
    run(S) {
      Clock.start(720, () => timeUp('tu.stage'));
      const live = () => App.cur === 3 && App.S === S;
      const SCAN = [
        { base: 's24.q1', tag: 'a number', s: 'div', opts: [['eight', 1], ['three', 0, 's24.q1.w2'], ['twenty-four', 0, 's24.q1.w3']] },
        { base: 's24.q2', tag: 'a number', s: 'third', opts: [['07:00 or 08:00 in the morning', 1], ['4 P.M.', 0, 's24.q2.w2'], ['11 P.M.', 0, 's24.q2.w3']] },
        { base: 's24.q3', tag: 'a name', s: 'ist', opts: [['India and Sri Lanka', 1], ['India only', 0, 's24.q3.w2'], ['India and Nepal', 0, 's24.q3.w3']] },
        { base: 's24.q4', tag: 'a name', s: 'ist', opts: [['Indian Standard Time', 1], ['International Shift Time', 0, 's24.q4.w2'], ['India Summer Time', 0, 's24.q4.w3']] },
        { base: 's24.q5', tag: 'a word', s: 'over', opts: [['the third shift', 1], ['the first shift', 0, 's24.q5.w2'], ['the second shift', 0, 's24.q5.w3']] },
        { base: 's24.q6', tag: 'a word', s: 'swing', opts: [['the swing shift', 1], ['the night shift', 0, 's24.q6.w2'], ['the day shift', 0, 's24.q6.w3']] }
      ];
      const SKIM_SEC = REVIEW ? 4 : 25;
      const parts = [kind, kind, skim, ...SCAN.map((_, i) => () => scan(i)), end];
      (parts[S.part] || kind)();

      function page(right) { S.body.innerHTML = lay(PASSAGE(), right, 'w55 s2-reading'); }
      function kind() { at(1); Replay.set(kind); dots(8, 0); FB.hide();
        Instr.set(LV('s24.kind'));
        page(`<p class="s2-predict"><b>Some workplaces are open day and night. How do they plan the work?</b></p><div id="s2Ask"></div>`);
        $('#stBody .s2-read').classList.add('first-line');
        ask($('#s2Ask'), 's24.kind', [['General information about schedules and shifts', 1], ['An instruction for your work today', 0, 's24.kind.w2'], ['A message from a friend', 0, 's24.kind.w3']],
          { mood: 'reading', hintAct: () => glowSent('first'), onDone: skim });
        Voice.play('s24.kind');
      }
      function skim() { at(2); Replay.set(skim); dots(8, 1); FB.hide(); Hint.off();
        const tok = skim.tok = (skim.tok || 0) + 1, ok = () => live() && skim.tok === tok;
        Instr.set(LV('s24.skim.go'));
        page(`<div class="s1-wait s2-skim"><span class="s1-tag in">Skim</span><div class="s1-count"><b id="s2Cnt">${SKIM_SEC}</b><span>seconds to skim</span></div><div class="s1-timebar"><i></i></div><button type="button" class="btn ghost" id="s2Done">I've skimmed it</button></div>`);
        $('#stBody .s2-read').classList.add('skimming');
        Voice.play('s24.skim.go');
        const bar = $('#stBody .s1-timebar i');
        let left = SKIM_SEC, done = false;
        const go = () => { if (done || !ok()) return; done = true; clearInterval(t); question(); };
        afterVoice(ok, () => { if (done) return; bar.style.transition = `width ${SKIM_SEC}s linear`; bar.style.width = '0%'; }, 100);
        const t = setInterval(() => { if (!ok()) { clearInterval(t); return; } if (voiceBusy()) return; left--; $('#s2Cnt').textContent = Math.max(0, left); if (left <= 0) go(); }, 1000);
        $('#s2Done').onclick = () => { Sfx.play('tap'); go(); };
        function question() {
          Sfx.play('whoosh'); $('#stBody .s2-read').classList.remove('skimming');
          Instr.set(LV('s24.skim'));
          $('#layR').innerHTML = '<div id="s2Ask"></div>';
          ask($('#s2Ask'), 's24.skim', [['Schedules, work shifts and the time in India', 1], ['How to find and keep a good job in India', 0, 's24.skim.w2'], ['The history of clocks and watches in India', 0, 's24.skim.w3']],
            { mood: 'reading', hintAct: () => $('#stBody .s2-read').classList.add('fl'), onDone: () => scan(0) });
          Voice.play('s24.skim');
        }
      }
      function scan(n) { at(3 + n);
        const x = SCAN[n], next = () => (n < SCAN.length - 1 ? scan(n + 1) : end());
        Replay.set(() => scan(n)); dots(8, 2 + n); FB.hide();
        Instr.set(qn(n + 1, 6, LV(x.base)));
        page(`${n === 0 ? `<p class="s2-predict sm">${LV('s24.scan.go')}</p>` : ''}<span class="s2-need">Find ${x.tag}</span><div id="s2Ask"></div>`);
        ask($('#s2Ask'), x.base, x.opts, { mood: 'focussed', hintAct: () => glowSent(x.s), onDone: next });
        Voice.play(n === 0 ? ['s24.scan.go', x.base] : x.base);
      }
      function end() { at(9); Replay.ready(() => S.restart()); Hint.off(); dots(8, 8);
        endScreen(S, 'shifts.webp', 's24.end', live, 'A factory in the morning, the evening and at night.');
      }
    }
  },

  /* ===== 2.5 How to Scan a Schedule · Teaching ===== */
  {
    name: 'How to Scan a Schedule', kind: 'Teaching', color: '#6FC3A0', chips: ['Scanning', '4 steps'], stats: [['4', 'steps'], ['6 min', 'time limit']], time: '6 min', icon: '../icons/st6-scan.webp',
    blurb: 'How did you find your Friday shift so fast? Put scanning into words, learn four steps, then sort six reading jobs.',
    run(S) {
      Clock.start(360, () => timeUp('tu.stage'));
      const live = () => App.cur === 4 && App.S === S;
      const parts = [reflect, reflect, recall, steps, game, end];
      (parts[S.part] || reflect)();

      function reflect() { at(1); Replay.set(reflect); dots(0); FB.hide();
        Hint.set('thinking', 'Any answer is fine. Tap the one that is closest to what you did.', null, true);
        Instr.set(LV('s25.ref'));
        const W = ['I read every box from the top.', 'I found my name, then Friday.', 'I guessed my shift.'];
        S.body.innerHTML = lay(schedule(false, 'compact'), `${actHint('Tap to select an option. There is no right or wrong answer.')}<div class="choice"><div class="opts">${W.map(t => `<button type="button" class="opt">${esc(t)}</button>`).join('')}</div></div>`, 'w55');
        lightCell('c:you:4');
        Voice.play('s25.ref'); attention($('#layR'));
        $$('#layR .opt').forEach(b => b.onclick = () => {
          $$('#layR .opt').forEach(o => { o.disabled = true; }); b.classList.add('right');
          try { window.SAA && SAA.respond({ m3_s2_how_found_friday: b.textContent }); } catch (e) { /* not in the player */ }
          Hint.off(); lightRow('you'); lightCol(4);
          FB.show('info', 's25.ref.fb', { next: recall });
        });
      }
      function recall() { at(2); Replay.set(recall); dots(0); Hint.off(); FB.hide();
        Instr.set('Read the cards. Then tap Next.');
        S.body.innerHTML = `<div class="lay one"><section class="box s2-recall">
            <div class="s2-rc scan"><span class="s1-step">Scan</span><h3>Look fast for one fact.</h3><p>A number, a name or a word.</p><div class="s2-eg"><span>A schedule</span><span>A list</span></div></div>
            <div class="s2-rc skim"><span class="s1-step">Skim</span><h3>Know what it is about.</h3><p>As in Segment 1, with the notices.</p><div class="s2-eg"><span>A notice</span><span>A short email</span></div></div>
            <span class="vo s2-hide" data-vo="s25.recall">${L('s25.recall')}</span>
            <div class="s2-rnext">${nextBtn()}</div></section></div>`;
        Voice.play('s25.recall');
        armNext(live, steps);
      }
      function steps() { at(3); Replay.set(steps); dots(0); Hint.off(); FB.hide();
        const tok = steps.tok = (steps.tok || 0) + 1, ok = () => live() && steps.tok === tok;
        Instr.set('How to scan a schedule. Watch each step. Then tap Next.');
        S.body.innerHTML = lay(schedule(false, 'compact'),
          `<div class="s1-teach"><span class="s1-step">4 steps</span><h3>How to scan a schedule</h3>
            <ol class="s1-ol"><li data-m="1">Find your name.</li><li data-m="2">Go across to the day.</li><li data-m="3">Read the box.</li><li data-m="4">Check the key for short letters.</li></ol>
            <span class="vo s2-hide" data-vo="s25.steps">${L('s25.steps')}</span></div>${nextBtn()}`, 'w55 s2-steps');
        Voice.play('s25.steps');
        const acts = [() => lightCell('n:you'), () => { lightRow('you'); lightCol(4); }, () => lightCell('c:you:4'), () => lightKey('key:M')];
        [1, 2, 3, 4].forEach((m, i) => setTimeout(() => { if (!ok()) return; $(`#stBody .s1-ol li[data-m="${m}"]`)?.classList.add('on'); acts[i](); Sfx.play('pop'); }, REVIEW ? 300 + i * 300 : 1800 + i * 2300));
        armNext(live, game);
      }
      function game() { at(4); Replay.set(game); dots(6, 0); FB.hide();
        Instr.set(LV('s25.game'));
        const CARDS = [['find your Wednesday shift', 'scan', 's25.g1'], ['see what a new notice is about', 'skim', 's25.g2'], ['find a phone number in a list', 'scan', 's25.g3'],
          ['know what a short email from your manager is about', 'skim', 's25.g4'], ['find the price of rice on a long bill', 'scan', 's25.g5'], [`check if a text message (${tw('sms')}) from your bank is about you`, 'skim', 's25.g6']];
        S.body.innerHTML = `<div class="lay one"><section class="box s2-sort">${actHint('Drag a card into a group, or tap a card and then a group.')}
            <div class="s2-cards">${shuffle(CARDS.map((c, i) => [c, i])).map(([c, i]) => `<div class="s2-card" data-i="${i}" role="button" tabindex="0">${c[0]}</div>`).join('')}</div>
            <div class="s2-bins">${[['skim', 'Skim', 'to know what it is about'], ['scan', 'Scan', 'to find one fact']].map(([k, b, s]) => `<div class="s2-bin" data-b="${k}" role="button" tabindex="0"><b>${b}</b><small>${s}</small><div class="s2-slot"></div></div>`).join('')}</div></section></div>`;
        Voice.play('s25.game');
        Hint.set('thinking', 's25.g.hint', () => $$('#stBody .s2-bin small').forEach(pulse));
        let held = null, placed = 0; const tries = {};
        const sel = c => { $$('#stBody .s2-card.sel').forEach(e => e.classList.remove('sel')); held = c && held !== c ? c : null; if (held) held.classList.add('sel'); Sfx.play('tap'); };
        const place = (card, bin) => {
          if (!card || card.classList.contains('placed')) return;
          const i = +card.dataset.i, c = CARDS[i]; held = null; card.classList.remove('sel');
          const goIn = (b, cls) => { $('.s2-slot', b).appendChild(card); card.classList.add('placed', cls); placed++; Sfx.play('drop'); };
          if (bin.dataset.b === c[1]) { goIn(bin, 'ok'); if (placed === CARDS.length) FB.show('good', ['s25.ok', c[2], 's25.done'], { next: end }); else FB.show('good', ['s25.ok', c[2]]); return; }
          tries[i] = (tries[i] || 0) + 1; wobble(card); Hint.unlock();
          if (tries[i] >= 2) { goIn($(`#stBody .s2-bin[data-b="${c[1]}"]`), 'reveal'); FB.show('reveal', placed === CARDS.length ? ['Here it is.', c[2], 's25.done'] : ['Here it is.', c[2]], placed === CARDS.length ? { next: end } : {}); return; }
          FB.show('fix', 's25.g.hint');
        };
        $$('#stBody .s2-card').forEach(card => {
          dragify(card, { tap: () => sel(card), drop: (x, y) => { const el = document.elementFromPoint(x, y), b = el && el.closest('.s2-bin'); if (b) place(card, b); else Sfx.play('drop'); } });
          card.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sel(card); } };
        });
        $$('#stBody .s2-bin').forEach(b => { b.onclick = e => { if (held && !e.target.closest('.s2-card')) place(held, b); }; b.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && held) { e.preventDefault(); place(held, b); } }; });
      }
      function end() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(6, 6);
        endScreen(S, 'schedule-board.webp', 's25.end', live, 'The weekly schedule on the notice board.');
      }
    }
  },

  /* ===== 2.6 Word Game: Schedule Words · Practice ===== */
  {
    name: 'Word Game: Schedule Words', short: 'Schedule Words', kind: 'Practice', color: '#7FA9E8', chips: ['Vocabulary', 'Match and fill'], stats: [['6', 'words'], ['10 min', 'time limit']], time: '10 min', icon: '../icons/st6-memo.webp',
    blurb: 'Match six schedule words to pictures, fill four gaps with look-alike traps, then learn how to talk about your shift.',
    run(S) {
      Clock.start(600, () => timeUp('tu.stage'));
      const live = () => App.cur === 5 && App.S === S;
      const WORDS = [['morning shift', 'w-morning', 'morning'], ['afternoon shift', 'w-afternoon', 'afternoon'], ['day off', 'w-dayoff', 'dayoff'], ['break', 'w-break', 'break'], ['noon', 'w-noon', 'noon'], ['schedule', 'w-schedule', 'schedule']];
      const GAPS = [
        { base: 's26.g1', s: 'You work from 12 noon to 8 P.M. You are on the ___.', opts: [['afternoon shift', 1], ['late for your shift', 0, 's26.g1.w2'], ['morning shift', 0, 's26.g1.w3']] },
        { base: 's26.g2', s: "Lunch is at 12 o'clock in the day. That is ___.", opts: [['12 noon (12 P.M.)', 1], ['12 midnight (12 A.M.)', 0, 's26.g2.w2'], ['12:30 at night (A.M.)', 0, 's26.g2.w3']] },
        { base: 's26.g3', s: 'Today is Monday. Your shift is on Tuesday. Your shift is ___.', opts: [['tomorrow', 1], ['today', 0, 's26.g3.w2'], ['yesterday', 0, 's26.g3.w3']] },
        { base: 's26.g4', s: 'Your shift ___ at 8 A.M. and ends at 4 P.M.', opts: [['starts', 1], ['ends', 0, 's26.g4.w2'], ['is off', 0, 's26.g4.w3']] }
      ];
      const parts = [match, match, ...GAPS.map((_, i) => () => gap(i)), card1, card2, check, end];
      (parts[S.part] || match)();

      // a sentence with a gap; the gap fills in when the question is answered
      function sentCard(s, extra = '') { return `<div class="s2-sentcard"><p>${esc(s).replace('___', '<span class="s2-blank" id="s2Blank">&nbsp;</span>')}</p>${extra}</div>`; }
      function fillBlank() { const done = $('#layR .opt.right, #layR .opt.reveal'), b = $('#s2Blank'); if (done && b && !b.classList.contains('on')) { b.textContent = done.textContent.trim(); b.classList.add('on'); } }
      function watchBlank() { new MutationObserver((_, o) => { if (!$('#s2Blank')) { o.disconnect(); return; } fillBlank(); }).observe($('#layR'), { subtree: true, attributes: true, attributeFilter: ['class'] }); }

      function match() { at(1); Replay.set(match); dots(0); FB.hide();
        Instr.set(LV('s26.r1'));
        S.body.innerHTML = `<div class="lay one"><section class="box s2-match">
            <div class="s2-bank s2-wbank">${shuffle(WORDS.map((w, i) => [w, i])).map(([w, i]) => `<button type="button" class="s2-chip s2-word" data-i="${i}">${esc(w[0])}</button>`).join('')}</div>
            <div class="s2-pics">${WORDS.map((w, i) => `<button type="button" class="s2-pic" data-i="${i}" aria-label="Picture ${i + 1}"><img src="${IMG}${w[1]}.webp" alt=""><span class="s2-slot">Drop a word here</span></button>`).join('')}</div></section></div>`;
        Voice.play('s26.r1');
        Hint.set('learning', 's26.r1.hint', () => $$('#stBody .s2-word:not([hidden])').forEach(pulse));
        let held = null, done = 0; const tries = {};
        const sel = c => { $$('#stBody .s2-word.sel').forEach(e => e.classList.remove('sel')); held = c && held !== c ? c : null; if (held) { held.classList.add('sel'); Voice.play(c.textContent, false); } Sfx.play('tap'); };
        const fix = (pic, w, cls) => { pic.classList.add('ok', cls); pic.disabled = true; $('.s2-slot', pic).textContent = WORDS[+pic.dataset.i][0]; w.hidden = true; done++; Sfx.play('drop'); };
        const drop = (w, pic) => {
          if (!w || !pic || pic.disabled) return;
          const i = +w.dataset.i; held = null; w.classList.remove('sel');
          const last = () => done === WORDS.length;
          if (+pic.dataset.i === i) { fix(pic, w, 'right'); if (last()) FB.show('good', 's26.r1.done', { next: () => gap(0) }); else FB.show('good', 'Yes!', { speak: false }); return; }
          tries[i] = (tries[i] || 0) + 1; wobble(w); wobble(pic); Hint.unlock();
          if (tries[i] >= 2) { const rp = $(`#stBody .s2-pic[data-i="${i}"]`); fix(rp, w, 'reveal'); FB.show('reveal', ['Here it is.', `s26.p.${WORDS[i][2]}`], last() ? { next: () => gap(0) } : {}); return; }
          FB.show('fix', `s26.p.${WORDS[+pic.dataset.i][2]}`);
        };
        $$('#stBody .s2-word').forEach(w => dragify(w, { tap: () => sel(w), drop: (x, y) => { const el = document.elementFromPoint(x, y), p = el && el.closest('.s2-pic'); if (p) drop(w, p); else Sfx.play('drop'); } }));
        $$('#stBody .s2-pic').forEach(p => p.onclick = () => { if (held) drop(held, p); });
      }
      function gap(n) { at(2 + n);
        const x = GAPS[n], next = () => (n < GAPS.length - 1 ? gap(n + 1) : card1());
        Replay.set(() => gap(n)); dots(4, n); FB.hide();
        Instr.set(qn(n + 1, 4, LV('s26.r2')));
        S.body.innerHTML = lay(sentCard(x.s), '', 'w55 s2-gaps');
        ask($('#layR'), x.base, x.opts, { mood: 'thinking', hintAct: () => pulse($('#stBody .s2-sentcard')), onDone: next });
        watchBlank();
        Voice.play('s26.r2');
      }
      function card1() { at(6); Replay.set(card1); dots(0); Hint.off(); FB.hide();
        Instr.set('Read the card and listen. Then tap Next.');
        const ss = t => t.replace(/\b(start|end)s\b/g, '$1<b class="s2-s-hi">s</b>');
        S.body.innerHTML = `<div class="lay one"><section class="box s2-teachcard">
            <div class="s1-teach"><span class="s1-step">Talk about your shift</span>
              <ul class="s2-talk">${['My shift starts at 8 A.M.', 'My shift ends at 4 P.M.', 'I have a break at 10:30 A.M.', 'Thursday is my day off.'].map((t, i) => `<li data-m="${i + 1}">${ss(esc(t))}</li>`).join('')}</ul>
              <span class="vo s2-hide" data-vo="s26.card1">${L('s26.card1')}</span></div>${nextBtn()}</section></div>`;
        Voice.play('s26.card1');
        [1, 2, 3, 4].forEach((m, i) => setTimeout(() => { if (live()) { $(`#stBody .s2-talk li[data-m="${m}"]`)?.classList.add('on'); Sfx.play('pop'); } }, REVIEW ? 200 * i : 1600 + i * 1900));
        armNext(live, card2);
      }
      function remember() { return `<div class="s2-remember"><b>Remember</b><p>My shift start<b class="s2-s-hi">s</b> · Ravi start<b class="s2-s-hi">s</b> · She start<b class="s2-s-hi">s</b></p><p class="i">I start</p></div>`; }
      function card2() { at(7); Replay.set(card2); dots(0); Hint.off(); FB.hide();
        Instr.set('Read the green box and listen. Then tap Next.');
        S.body.innerHTML = `<div class="lay one"><section class="box s2-teachcard">${remember()}<span class="vo s2-hide" data-vo="s26.card2">${L('s26.card2')}</span>${nextBtn()}</section></div>`;
        Voice.play('s26.card2');
        armNext(live, check);
      }
      function check() { at(8); Replay.set(check); dots(0); FB.hide();
        Instr.set(LV('s26.chk'));
        S.body.innerHTML = lay(sentCard('Lata ___ at 7 A.M.', remember()), '', 'w55 s2-gaps');
        ask($('#layR'), 's26.chk', [['starts', 1], ['start', 0, 's26.chk.w2'], ['starting', 0, 's26.chk.w3']], { mood: 'thinking', hintAct: () => pulse($('#stBody .s2-remember')), onDone: end });
        watchBlank();
        Voice.play('s26.chk');
      }
      function end() { at(9); Replay.ready(() => S.restart()); Hint.off(); dots(0);
        endScreen(S, 'words.webp', 's26.end', live, 'Pictures of the six schedule words.');
      }
    }
  },

  /* ===== 2.7 Your Saturday Train · Back to work ===== */
  {
    name: 'Your Saturday Train', kind: 'Back to work', color: '#F4A483', chips: ['Notice', 'Timetable'], stats: [['4', 'questions'], ['7 min', 'time limit']], time: '7 min', icon: '../icons/st1-timer.webp',
    blurb: 'On Annual Day you must be at the welcome desk by 7:30 A.M. Read the station notice and the timetable, then pick your train.',
    run(S) {
      Clock.start(420, () => timeUp('tu.stage'));
      const live = () => App.cur === 6 && App.S === S;
      const NOTICE = { head: 'NOTICE', lines: ['Saturday, 21 September.', 'All trains will leave from <b>Platform 3</b>, <span class="kn">not</span> Platform 1.'] };
      const TRAINS = [['6:10 A.M.', '7:05 A.M.'], ['6:40 A.M.', '7:35 A.M.'], ['7:00 A.M.', '7:55 A.M.'], ['7:20 A.M.', '8:15 A.M.']];
      const timetable = (hs, pick = -1) => `<div class="s2-sheet s2-tt"><div class="s2-sh-head"><b>LOCAL TRAIN: Shanti Nagar to City Station</b><small>Every day</small></div>
          <div class="s2-tt-h"><span>Leaves Shanti Nagar</span><span>Arrives City Station</span></div>
          ${TRAINS.map(([a, b], i) => hs ? `<button type="button" class="hs s2-tt-r" data-k="t:${i}" disabled><span>${a}</span><span>${b}</span></button>` : `<div class="s2-tt-r${i === pick ? ' lit' : ''}"><span>${a}</span><span>${b}</span></div>`).join('')}</div>`;
      const about = aboutCard('Saturday · Welcome desk · shift starts at <b>7:30 A.M.</b>');
      const parts = [q1, q1, q2, train, why, end];
      (parts[S.part] || q1)();

      function q1() { at(1); Replay.set(q1); dots(4, 0);
        qScreen(S, { n: 1, of: 4, base: 's27.q1', cls: 'w55', left: onBoard('station.webp', paper(NOTICE, { cls: 'big' }), 's1-on-board'),
          opts: [['On Saturday, trains leave from Platform 3, not Platform 1.', 1], ['On Saturday, all trains will be late by one hour.', 0, 's27.q1.w2'], ['On Saturday, the station will be closed all day.', 0, 's27.q1.w3']],
          mood: 'reading', hintAct: () => glowLine(1), next: q2 });
      }
      function q2() { at(2); Replay.set(q2); dots(4, 1);
        qScreen(S, { n: 2, of: 4, base: 's27.q2', cls: 'w55', left: `<div class="s1-two">${onBoard('station.webp', paper(NOTICE, { cls: 'big' }), 's1-on-board')}${about}</div>`,
          opts: [['Yes. I travel on Saturday morning.', 1], ['No. It is about a train next week.', 0, 's27.q2.w2'], ['No. I do not work this Saturday.', 0, 's27.q2.w3']],
          mood: 'thinking', hintAct: () => { glowLine(0); pulse($('#stBody .s1-about')); }, next: train });
      }
      function train() { at(3); Replay.set(train); dots(4, 2); FB.hide();
        Instr.set(qn(3, 4, LV('s27.tt')));
        S.body.innerHTML = lay(timetable(true), `<div class="s2-shiftcard">${about}<figure class="pic-card"><img src="${IMG}welcome.webp" alt="The welcome desk for the Annual Day."><figcaption>Your shift starts at 7:30 A.M.</figcaption></figure></div>`, 'w55 s2-train');
        Voice.play('s27.tt');
        hotspot($('#layL'), { right: 't:0', base: 's27.tt', mood: 'focussed', why: () => 's27.tt.late', hintAct: () => $$('#stBody .s2-tt-r span:last-child').forEach(pulse), onDone: why });
      }
      function why() { at(4); Replay.set(why); dots(4, 3); FB.hide();
        Instr.set(qn(4, 4, LV('s27.why')));
        S.body.innerHTML = lay(timetable(false, 0), '<div id="s2Why"></div>', 'w55 s2-train');
        Voice.play('s27.why');
        chipSentence($('#s2Why'), { base: 's27.why', parts: ['It ', 0, ' at 7:05 A.M., ', 1, ' my shift starts at 7:30 A.M.'],
          chips: [['arrives', 0], ['leaves', null, 's27.why.leaves'], ['starts', null, 's27.why.starts'], ['before', 1], ['after', null, 's27.why.after'], ['at', null, 's27.why.at']] },
          { mood: 'thinking', hintAct: () => pulse($('#stBody .s2-tt-r.lit')), onDone: end });
      }
      function end() { at(5); Replay.ready(() => S.restart()); Hint.off(); dots(4, 4); FB.hide();
        cardScreen(S, { img: 'welcome.webp', alt: 'The Annual Day welcome desk, ready for Saturday morning.', tag: 'Next: After work today', line: 's27.end', btn: 'Continue', live, then: () => S.done() });
      }
    }
  }
];


/* ---------------- the opening of every stage ----------------
   The narrator (Module 3 art: orange safety vest) stands on the left and speaks; the stage's picture sits on the right
   with her words under it. When she finishes, she steps away and the picture zooms to full width; then the stage begins. */
const INTROS = [
  { img: 'schedule-board.webp', alt: 'The new weekly schedule pinned next to the notice on the board.', line: 'intro.1' },
  { img: 'lata.webp', alt: 'Lata at your door with her kitchen roster.', line: 'intro.2' },
  { img: 'sunil.webp', alt: 'Sunil takes a photo of his roster at the factory.', line: 'intro.3' },
  { img: 'shifts.webp', alt: 'A factory in the morning, in the evening and at night.', line: 'intro.4' },
  { img: 'schedule-board.webp', alt: 'The weekly schedule on the notice board.', line: 'intro.5' },
  { img: 'words.webp', alt: 'Six pictures of schedule words.', line: 'intro.6' },
  { img: 'station.webp', alt: 'A local train station early in the morning.', line: 'intro.7' }
];
const NARR_MOUTH = '';
function introScene(S, I, i, then) {
  S.body.innerHTML = `<div class="scene-wrap nar-on intro"><div class="scene-frame">
      <div class="nar-card" aria-hidden="true"><div class="narr-host s1-narr"><img src="${IMG}narrator.webp" alt="" draggable="false"></div></div>
      <div class="photo${I.contain ? ' contain' : ''}"><img class="bg" src="${IMG}${I.img}" alt="${esc(I.alt)}"></div>
      <p class="intro-say">${LV(I.line)}</p>
    </div></div>`;
  Instr.clear(); Hint.off(); dots(0);
  const live = () => App.cur === i && $('#stBody .scene-wrap.intro');
  // she stands on the bottom edge of the stage: her card runs from the top of the picture down to the bottom of the stage
  const pin = () => {
    const w = $('#stBody .scene-wrap.intro'), f = w && $('.scene-frame', w), c = w && $('.nar-card', w), sv = $('#stageView');
    if (!c || !w.classList.contains('nar-on')) return;
    if (matchMedia('(max-width: 700px)').matches) { c.removeAttribute('style'); return; }
    const fr = f.getBoundingClientRect(), svr = sv.getBoundingClientRect();
    Object.assign(c.style, { position: 'fixed', left: `${fr.left - fr.width * .06}px`, width: `${fr.width * .4}px`, top: `${fr.top}px`, bottom: `${innerHeight - svr.bottom}px`, height: 'auto' });
  };
  requestAnimationFrame(pin); setTimeout(pin, 300); addEventListener('resize', pin);
  // she moves a little while she talks (the picture has no lip-sync)
  const host = $('#stBody .s1-narr');
  const talk = setInterval(() => { if (!live() || !host.isConnected) { clearInterval(talk); return; } host.classList.toggle('talk', voiceBusy()); }, 200);
  Voice.play(I.line);
  // her words under the picture: one sentence at a time, the next one when she starts saying it
  const say = $('#stBody .intro-say');
  let sents = null;
  const sub = setInterval(() => {
    if (!live()) { clearInterval(sub); return; }
    const ws = $$('.kw8', say); if (!ws.length) return;
    if (!sents) { let k = 0; sents = ws.map(w => { const s = k; if (/[.?!]['’”]?$/.test(w.textContent)) k++; return s; }); say.classList.add('one-line'); }
    const on = ws.findIndex(w => w.classList.contains('speaking'));
    const cur = on < 0 ? (say.dataset.s ? +say.dataset.s : 0) : sents[on];
    say.dataset.s = cur;
    ws.forEach((w, k) => w.classList.toggle('off', sents[k] !== cur));
  }, 80);
  let gone = false;
  const grow = fast => {
    if (gone || !live()) return; gone = true;
    const w = $('#stBody .scene-wrap.intro'); w.classList.add('grow'); w.classList.remove('nar-on');   // the picture zooms to full width
    setTimeout(() => { if (live()) { Sfx.play('zoom'); then(); } }, fast ? 700 : 1900);
  };
  whenQuiet(() => grow(), 300);
}

/* ---------------- drag (pointer events, works with touch) ---------------- */
function dragify(el, { tap, drop }) {
  let sx = 0, sy = 0, moved = false, on = false, k = 1;   // k: the zoom the card is drawn at (Fit / big screens), so it stays under the finger
  el.addEventListener('pointerdown', e => {
    if (el.classList.contains('placed') || e.button > 0 || e.target.closest('.tw')) return;
    on = true; moved = false; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!on) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!moved && Math.hypot(dx, dy) > 6) { moved = true; el.classList.add('dragging'); Sfx.play('pickup'); }
    if (moved) { el.style.transform = `translate(${dx / k}px, ${dy / k}px) rotate(${Math.max(-6, Math.min(6, dx / 40))}deg)`; $$('.bin, .sg-target:not(.ok), .s1-drop:not(.ok), .s2-gap:not(.ok), .s2-bin, .s2-pic:not(.ok)').forEach(b => { const r = b.getBoundingClientRect(); b.classList.toggle('over', e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); }); }
  });
  const end = e => {
    if (!on) return; on = false;
    $$('.bin, .sg-target, .s1-drop, .s2-gap, .s2-bin, .s2-pic').forEach(b => b.classList.remove('over'));
    el.classList.remove('dragging'); el.style.transform = '';
    if (!moved) { tap(); return; }
    el.style.pointerEvents = 'none';
    drop(e.clientX, e.clientY);
    el.style.pointerEvents = '';
  };
  el.addEventListener('pointerup', end);
  const reset = () => { if (!on) return; on = false; $$('.bin, .sg-target, .s1-drop, .s2-gap, .s2-bin, .s2-pic').forEach(b => b.classList.remove('over')); el.classList.remove('dragging'); el.style.transform = ''; };
  el.addEventListener('pointercancel', reset);
  el.addEventListener('lostpointercapture', () => setTimeout(reset, 0));   // never left floating
}

/* ---------------- roadmap line (same as the Speech and Text tools) ----------------
   Pick a stage: the line travels to it (a glowing head leads the way) and the dot lights up when it arrives. */
const Roadmap = {
  len: null, full: '', raf: 0,
  draw(instant) {
    const svg = $('#rmLine'), nav = $('#roadmap'); if (!svg || !nav.offsetParent) return;
    if (instant) this.len = null;
    const R = nav.getBoundingClientRect(), T = $('#rmTitle').getBoundingClientRect();
    const zz = parseFloat(getComputedStyle(nav.closest('.home-wrap') || nav).zoom) || 1;   // big screens: the home is zoomed, the drawing is in unzoomed units
    const dots = $$('.rm-dot', nav).map(d => { const r = d.getBoundingClientRect(); return { x: Math.round((r.left + r.width / 2 - R.left) / zz), y: Math.round((r.top + r.height / 2 - R.top) / zz), r: d.offsetWidth / 2 }; });
    if (!dots.length) return;
    const steps = $$('.rm-step', nav);
    let sel = steps.findIndex(li => li.classList.contains('sel')); if (sel < 0) sel = 0;
    const pad = parseFloat(getComputedStyle($('#rmTitle')).paddingLeft) || 0;
    const lx = dots[0].x, x0 = 3, r = 22, g = 5;
    const y0 = Math.round(T.top - R.top + 20), y1 = Math.round(T.bottom - R.top + 24), sx = Math.round(T.left - R.left + pad - 8);
    const bracket = true   // no curve from the title: the line starts at the first stage
      ? `M${lx} ${dots[0].y}`
      : nav.classList.contains('mid')
      ? `M${lx} ${Math.round(T.bottom - R.top + 12)} V${dots[0].y - dots[0].r - g}`   // the line in the middle, from under 'Your 6 stages'
      : `M${sx} ${y0} H${x0 + r} Q${x0} ${y0} ${x0} ${y0 + r} V${y1 - r} Q${x0} ${y1} ${x0 + r} ${y1} H${lx - r} Q${lx} ${y1} ${lx} ${y1 + r} V${dots[0].y - dots[0].r - g}`;
    let full = bracket;
    for (let i = 1; i < dots.length; i++) full += ` V${dots[i].y}`;
    const last = dots[dots.length - 1];
    svg.setAttribute('viewBox', `0 0 ${R.width / zz} ${R.height / zz}`);
    if (!svg.querySelector('.blue')) svg.innerHTML = '<defs><linearGradient id="rmFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dce2"/><stop offset="1" stop-color="#d9dce2" stop-opacity="0"/></linearGradient></defs><path class="grey"/><path class="tail" stroke="url(#rmFade)"/><path class="blue"/><circle class="head" r="6"/>';
    const blue = svg.querySelector('.blue'), head = svg.querySelector('.head');
    svg.querySelector('.grey').setAttribute('d', full);
    svg.querySelector('.tail').setAttribute('d', `M${lx} ${last.y} V${last.y + 70}`);
    blue.setAttribute('d', full);
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    probe.setAttribute('d', bracket + dots.slice(1, sel + 1).map(d => ` V${d.y}`).join('') + (sel === 0 ? ` V${dots[0].y}` : '')); svg.appendChild(probe);
    const total = blue.getTotalLength(), target = probe.getTotalLength(); probe.remove();
    blue.style.strokeDasharray = `${total} ${total}`;
    // Swiftee rides the line instead of a dot: flapping while it travels, blinking when it lands
    let bird = $('.rm-swiftee', nav);
    if (!bird) { bird = document.createElement('div'); bird.className = 'rm-swiftee'; bird.setAttribute('aria-hidden', 'true'); nav.appendChild(bird); }
    const set = len => { blue.style.strokeDashoffset = total - len; const p = blue.getPointAtLength(len); head.setAttribute('cx', p.x); head.setAttribute('cy', p.y); bird.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    const arrive = () => { steps.forEach((li, i) => li.classList.toggle('lit', i === sel)); head.classList.remove('on'); Swiftee.mount(bird, 'blinking'); };
    cancelAnimationFrame(this.raf);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.len === null || this.full !== full || reduced || Math.abs(target - this.len) < 1) { this.len = target; this.full = full; set(target); arrive(); return; }
    const from = this.len, dist = Math.abs(target - from), dur = Math.min(950, Math.max(420, dist * 2.6)), t0 = performance.now();
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    steps.forEach(li => li.classList.remove('lit'));
    head.classList.add('on'); Swiftee.mount(bird, 'flapping');
    const tick = now => {
      const k = Math.min(1, (now - t0) / dur), cur = from + (target - from) * ease(k);
      this.len = cur; set(cur);
      if (k < 1) this.raf = requestAnimationFrame(tick); else arrive();
    };
    this.raf = requestAnimationFrame(tick);
  }
};


/* ---------------- fit: every stage screen fits the window (nothing cut at the bottom) ----------------
   If a screen's content is taller than the space (small window, long text), it is scaled down a little
   (never below 70%) until nothing is clipped. Runs after every screen change and on resize. */
/* Big screens: everything grows with the screen (1280×720 is the design size), up to 1.6×. Sets --uz for the CSS. */
const UZ = {
  get() { const z = Math.min(innerWidth / 1280, innerHeight / 720); return z < 1.08 ? 1 : Math.min(1.6, Math.round(z * 100) / 100); },
  set() { const z = this.get(); document.documentElement.style.setProperty('--uz', z); document.body.classList.toggle('uz', z > 1); }
};
UZ.set(); addEventListener('resize', () => { UZ.set(); try { FB.align(); } catch (e) { /* not ready */ } });
/* One gap everywhere (20px, growing on big screens): from the stage title row (its buttons and title, not the taller
   timer arc) to the instruction panel, from the panel to the content, and from the title row to the content when there
   is no panel. The title row's own height changes with the screen, so its bottom margin is measured, not fixed. */
const Space = {
  GAP: 20,
  fix() {
    const head = $('.stage-head'); if (!head || $('#stageView').hidden) return;
    const uz = UZ.get(), g = this.GAP * uz;
    const vis = Math.max(...['#backBtn', '#stName', '#pauseBtn', '#speakBtn'].map(sel => { const e = $(sel); return e && e.getClientRects().length ? e.getBoundingClientRect().bottom : 0; }));
    if (!vis) return;
    head.style.setProperty('margin-bottom', `${((vis + g - head.getBoundingClientRect().bottom) / uz).toFixed(2)}px`, 'important');
  }
};
const Fit = {
  raf: 0,
  clipped(root) {
    const host = $('#stBody');
    if (host.scrollHeight > host.clientHeight + 2) return true;
    if (root.scrollHeight > root.clientHeight + 2) return true;   // the screen itself runs past the bottom
    // content centred in the stage can also spill out at the top (over the title) — scrollHeight does not see that
    const hr = host.getBoundingClientRect();
    for (const k of host.children) for (const el of [k, ...k.children]) {
      const r = el.getBoundingClientRect();
      if (r.height && (r.top < hr.top - 2 || r.bottom > hr.bottom + 2)) return true;
    }
    for (const el of root.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || el.tagName === 'TEXTAREA' || el.classList.contains('sr-only') || el.closest('.photo, .nar-card, .kw-scene, .passage, .gloss')) continue;   // a picture crops its own contents on purpose; the passage and glossary scroll
      if ((cs.overflowY !== 'visible' || cs.overflowX === 'hidden') && el.scrollHeight > el.clientHeight + 2) return true;
    }
    return false;
  },
  run() {
    const host = $('#stBody'); if (!host || $('#stageView').hidden) return;
    if (matchMedia('(max-width: 700px)').matches) { [...host.children].forEach(k => { k.style.zoom = ''; }); return; }
    Space.fix();
    host.style.setProperty('--bodyH', `${host.clientHeight}px`);
    const kids = [...host.children]; if (!kids.length) return;
    // big screens (full screen on a monitor): start larger, then shrink only if something gets cut
    // (the Segment 5 picture screens size themselves to the screen already, so they start at their own size)
    let z = kids.some(k => k.matches('.scene-wrap.s5')) ? 1 : UZ.get();
    kids.forEach(k => { k.style.zoom = z === 1 ? '' : z; });
    while (this.clipped(host) && z > 0.62) { z = Math.round((z - 0.04) * 100) / 100; kids.forEach(k => { k.style.zoom = z; }); }
  },
  later() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => requestAnimationFrame(() => this.run())); }
};
new MutationObserver(() => Fit.later()).observe(document.getElementById('stBody'), { childList: true, subtree: true });
addEventListener('resize', () => Fit.later());
document.fonts && document.fonts.ready.then(() => Fit.later());

/* ---------------- app shell ---------------- */
const App = {
  cur: -1,
  // one by one: a stage opens when the one before it is done (?review opens all of them, for checking)
  // LOCK_STAGES = true: a stage opens only when the one before it is done (?review always opens all)
  unlocked(i) { return !LOCK_STAGES || REVIEW || i === 0 || Store.isDone(i - 1); },
  sel: null,
  renderPath() {
    const done = STAGES.filter((_, i) => Store.isDone(i)).length;
    $('#topProg em').textContent = `${done} of ${STAGES.length} done`;
    $('#segBars').innerHTML = STAGES.map((_, i) => `<i class="${Store.isDone(i) ? 'on' : ''}"></i>`).join('');
    const nextI = STAGES.findIndex((_, i) => !Store.isDone(i));
    if (this.sel === null) this.sel = nextI < 0 ? 0 : nextI;
    $('#rmSteps').innerHTML = STAGES.map((s, i) => {
      const st = Store.isDone(i) ? 'done' : this.unlocked(i) ? 'open' : 'locked';
      return `<li class="rm-step ${st}" style="--i:${i}"><button type="button" data-pick="${i}">
        <span class="rm-num">${i + 1}</span><span class="rm-dot"></span>
        <span class="rm-txt"><b>${s.name}</b><small>${s.kind} · ${s.time}${i === nextI ? ' · <span class="rm-here">Up next</span>' : st === 'locked' ? ' · Locked' : ''}</small></span>
      </button></li>`;
    }).join('');
    Roadmap.len = null;
    $$('.jump-select').forEach(sel => Jump.fill(sel));   // locked stages can't be jumped to
    this.pick(this.sel, true);
  },
  pick(i, instant) {
    this.sel = i;
    $$('#rmSteps .rm-step').forEach((li, k) => { li.classList.toggle('sel', k === i); li.firstElementChild.setAttribute('aria-pressed', String(k === i)); });
    this.overview(i);
    requestAnimationFrame(() => Roadmap.draw(instant));
  },
  overview(i) {
    const s = STAGES[i], done = Store.isDone(i), open = this.unlocked(i);
    const nextI = STAGES.findIndex((_, k) => !Store.isDone(k));
    const pill = done ? '<span class="ov-pill done">Done</span>' : !open ? '<span class="ov-pill">Locked</span>' : i === nextI ? '<span class="ov-pill next">Up next</span>' : '<span class="ov-pill">New</span>';
    const box = $('#overview');
    box.style.setProperty('--c', s.color);
    box.innerHTML = `<div class="ov-in">
      <div class="ov-main">
        <h3 class="ov-title">${s.name}</h3>
        <div class="ov-body"><p class="ov-short">${s.blurb}</p>
          <div class="ov-chips">${s.chips.map(c => `<span>${c}</span>`).join('')}</div></div>
        <div class="ov-act"><div class="ov-stats">${s.stats.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
        <div class="ov-foot">${open ? `<button class="ov-go" type="button" id="ovGo">${done ? 'Play again' : 'Start'}</button>` : `<p class="ov-lock">${NOTO('lock')}<span>Finish <b>${STAGES[i - 1].name}</b> first.</span></p>`}</div></div>
      </div>
      <div class="ov-art" aria-hidden="true"><i class="ov-ring r1"></i><i class="ov-ring r2"></i><span class="ov-ico"><img src="${IMG}${s.icon}" alt=""></span></div>
    </div>`;
    const go = $('#ovGo'); if (go) go.onclick = () => { Sfx.play('tap'); this.open(i); };
  },
  home() {
    Clock.hide(); stopRec(); Voice.stop(); Cap.hideNow(); FB.hide(); Modal.close(); Instr.clear();
    if (this.sel !== null && Store.isDone(this.sel)) this.sel = null;
    this.cur = -1; $('#stageView').hidden = true; document.body.classList.remove('in-stage'); $('#pathView').hidden = false;
    this.renderPath(); window.scrollTo(0, 0);
  },
  open(i, part = 0) {
    this.sel = i;
    this.cur = i; stopRec(); Voice.stop(); FB.hide(); Modal.close(); Voice.last = [];
    $$('.break').forEach(b => b.remove()); Clock.hide();
    $('#pathView').hidden = true; $('#stageView').hidden = false; document.body.classList.add('in-stage');
    const s = STAGES[i];
    $('#stName').textContent = s.short || s.name;
    $('#stIcon').src = IMG + s.icon;
    const body = $('#stBody'); body.innerHTML = ''; body.className = `stage-body s${i + 1}`;
    Replay.set(() => this.open(i)); Hint.off(); Instr.clear();
    this.S = { body, part, restart: () => this.open(i), done: () => this.finish(i) };
    this.part = part; if (window.S5Nav) S5Nav.sync();
    Jump.sync(i, part);
    if (!part && INTROS[i]) introScene(this.S, INTROS[i], i, () => s.run(this.S));
    else s.run(this.S);
    window.scrollTo(0, 0);
  },
  finish(i) {
    Clock.hide(); Store.done(i); FB.hide();
    // Tell the platform only when every stage is done (stages can be played in any order)
    const allDone = STAGES.every((_, k) => Store.isDone(k));
    if (allDone) { try { if (window.SAA && !App.completed) { App.completed = true; SAA.complete(); } } catch (e) { /* not in the player */ } }
    if (i === STAGES.length - 1) { Sfx.play('complete'); this.home(); return; }   // the end card already said what comes next
    Sfx.play('complete');
    Modal.open({
      title: 'Stage done!', text: `${STAGES[i].name} · Next: ${STAGES[i + 1].name}`, swiftee: 'celebrating',
      buttons: []
    });
    const nx = i + 1; setTimeout(() => { if (!$('#modal').hidden && App.cur === i) { Modal.close(); this.open(nx); } }, 2600);
  }
};

/* ---------------- wire up ---------------- */
// the Hint button (Swiftee) lives in the bottom feedback bar, not in the header
{ const hb = $('#hintBtn'), fb = $('#fb'); if (hb && fb) { fb.appendChild(hb); const sw = $('.hint-sw', hb); if (sw) { sw.classList.add('fb-sw'); sw.title = 'Get a hint'; sw.setAttribute('role', 'button'); sw.tabIndex = 0; sw.onclick = () => Hint.show(); sw.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Hint.show(); } }; fb.appendChild(sw); } } }   // no Hint button: tap Swiftee (left of the message) for the hint
$('#backBtn').onclick = () => App.home();   // (hidden: the top bar has Back)
$('#speakBtn').onclick = () => Voice.replay();
$('#hintBtn').onclick = () => Hint.show();
/* ---------------- Jump to: a native drop-down with every stage and its parts ---------------- */
const JUMP_PARTS = [
  ['Opening scene', 'Story card', "Ravi's 12 noon shift", 'Question 1 · Your name', 'Question 2 · Your Friday', 'Question 3 · What M means', 'Question 4 · Your day off', 'Question 5 · Your Tuesday break', 'Say your Saturday shift', 'End of the stage'],
  ['Opening scene', 'Lata at your door', 'Question 1 · A number', 'Question 2 · A name', 'Question 3 · A word', 'Thank you'],
  ['Opening scene', "Sunil's photo", 'Reply 1 · Day off', 'Reply 2 · Tomorrow', 'Reply 3 · Friday break', 'Thank you'],
  ['Opening scene', 'What kind of text', 'Skim', 'Scan 1 · Hours', 'Scan 2 · Third shift', 'Scan 3 · Countries', 'Scan 4 · IST', 'Scan 5 · Overnight', 'Scan 6 · Swing shift', 'End of the stage'],
  ['Opening scene', 'How did you find it?', 'Scan and skim', 'Four steps', 'Skim or scan game', 'End of the stage'],
  ['Opening scene', 'Round 1 · Match', 'Round 2 · Gap 1', 'Round 2 · Gap 2', 'Round 2 · Gap 3', 'Round 2 · Gap 4', 'Talk about your shift', 'Remember', 'Check', 'End of the stage'],
  ['Opening scene', 'Station notice', 'Does it affect you?', 'Pick a train', 'Why this train', 'End card']
];
const Jump = {
  fill(sel) {
    sel.innerHTML = '<option value="" disabled selected>Jump to…</option>' + STAGES.map((st, i) =>
      `<optgroup label="${i + 1}. ${esc(st.name)}${App.unlocked(i) ? '' : ' (locked)'}" ${App.unlocked(i) ? '' : 'disabled'}>${JUMP_PARTS[i].map((p, k) => `<option value="${i}:${k}">${esc(p)}</option>`).join('')}</optgroup>`).join('');
  },
  sync() { /* the menu is an icon now: nothing to show */ },
  go(v) { if (!v) return; const [i, k] = v.split(':').map(Number); if (!App.unlocked(i)) return; Sfx.play('whoosh'); App.open(i, k); }
};
$$('.jump-select').forEach(sel => { Jump.fill(sel); sel.onchange = () => { const v = sel.value; sel.value = ''; Jump.go(v); }; });   // reset, so any part can be picked again


/* ---------------- screen animations ----------------
   1. Opening a stage (or going back to the roadmap): glass stripes sweep across, the stage name shows through
      them, and the stripes sweep away to show the new screen.
   2. Every new screen inside a stage: its cards, boards and options rise in one after another. */
const Motion = {
  reduce: matchMedia('(prefers-reduced-motion: reduce)').matches || /[?&]noanim\b/.test(location.search),   // ?noanim: no screen wipes (for checking screens)
  busy: false,
  // the black screen from the Speech and Text tools: black grows in a circle from where you tapped,
  // the stage's name shows, then the black lifts away upwards
  tapX: innerWidth / 2, tapY: innerHeight / 2,
  async stripes(label, title, swap) {
    if (this.reduce || this.busy) { swap(); return; }
    this.busy = true;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const x = this.tapX, y = this.tapY;
    const el = document.createElement('div');
    el.className = 'sc-cover'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="sc-in"><p class="sc-k">${esc(label)}</p><p class="sc-t">${esc(title)}</p></div>`;
    document.body.appendChild(el);
    const far = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))) + 24;
    const inner = el.firstElementChild; inner.style.opacity = 0;
    Sfx.play('whoosh');
    await el.animate([{ clipPath: `circle(24px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }],
      { duration: 550, easing: 'cubic-bezier(.7,0,.84,0)', fill: 'forwards' }).finished.catch(() => {});
    inner.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    try { swap(); } catch (e) { console.error(e); }
    await wait(1300);
    inner.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-28px)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    await el.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 650, delay: 60, easing: 'cubic-bezier(.7,0,.25,1)', fill: 'forwards' }).finished.catch(() => {});
    el.remove(); this.busy = false;
    if (Voice.pending) { const [ids, keep] = Voice.pending; Voice.pending = null; Voice.play(ids, keep); }   // the held voice starts now
  },
  // the parts of a screen that rise in, in reading order
  BLOCK: '.two-col > div, .center-card .popcard, .scene-wrap:not(.s5) > .photo, .qflow > .q-card, .swipe > *, .plan-wrap > *, .col-task > *, .choice .opts .opt, .steps li, .pw-grid .pw, #checks .choice > .task',
  rise(els) {
    if (this.reduce) return;
    els = [...new Set(els)].filter(e => e.isConnected && e.getClientRects().length).slice(0, 16);
    els.forEach((e, k) => e.animate([{ opacity: 0, scale: '.96', filter: 'blur(4px)' }, { opacity: 1, scale: '1', filter: 'blur(0)' }],
      { duration: 700, delay: 80 + k * 70, easing: 'cubic-bezier(.28,.11,.32,1)', fill: 'backwards' }));
  },
  watch(root, sel) {
    new MutationObserver(ms => {
      const els = [];
      ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.matches(sel)) els.push(n); els.push(...n.querySelectorAll(sel)); }));
      if (els.length) this.rise(els);
    }).observe(root, { childList: true, subtree: true });
  }
};
document.addEventListener('pointerdown', e => { Motion.tapX = e.clientX; Motion.tapY = e.clientY; }, true);
Motion.watch($('#stBody'), Motion.BLOCK);
// story scenes: the picture shows first; the pop-up comes in 1 second after the picture is on screen (after any stage transition)
new MutationObserver(() => {
  const pop = $('#stBody .scene-pop:not(.wait)'); if (!pop) return;
  pop.classList.add('wait');
  const go = () => { if (!pop.isConnected) return; if (Motion.busy) { setTimeout(go, 120); return; } setTimeout(() => pop.isConnected && pop.classList.add('show'), 1000); };
  go();
}).observe($('#stBody'), { childList: true, subtree: true });
// story scenes fill the screen: mark the page while one is showing
new MutationObserver(() => document.body.classList.toggle('scene-full', !!$('#stBody .scene-wrap') && !$('#stageView').hidden)).observe($('#stBody'), { childList: true });
new MutationObserver(() => document.body.classList.toggle('scene-full', !!$('#stBody .scene-wrap') && !$('#stageView').hidden)).observe($('#stageView'), { attributes: true, attributeFilter: ['hidden'] });
Motion.watch($('#overview'), '.ov-title, .ov-body, .ov-stats > div, .ov-foot, .ov-art');
// stage name stripes when a stage opens (not when the same stage restarts) and on the way back to the roadmap
App._open = App.open; App._home = App.home;
App.open = function (i, part = 0) {
  const fresh = this.cur !== i || $('#stageView').hidden;
  if (!fresh) return this._open(i, part);
  Motion.stripes(`Stage ${i + 1} of ${STAGES.length} · ${STAGES[i].kind}`, STAGES[i].name, () => this._open(i, part));
};
App.home = function () {
  if (this.cur < 0) return this._home();
  Clock.hide(); Voice.stop();
  Motion.stripes('Segment 2', 'Your Row on the Schedule', () => this._home());
};

/* Pause: stops the timer and the voice until the learner resumes */
const pauseStage = () => {
  if (App.cur < 0 || !$('#modal').hidden) return;
  Clock.pause(); Voice.stop(); Sfx.play('tap');
  Modal.open({ title: 'Paused', text: 'Take a break. The timer is stopped.', pauseIcon: true,
    buttons: [{ label: 'Back to the roadmap', kind: 'ghost', go: () => App.home() }, { label: 'Resume', go: () => { Clock.resume(); Voice.replay(); } }] });
};
$('#pauseBtn').onclick = () => (Replay.mode === 'replay' ? Replay.run() : pauseStage());
document.addEventListener('keydown', e => { if ((e.key === 'p' || e.key === 'P') && !e.target.closest('input, textarea') && Replay.mode === 'pause') pauseStage(); });
document.addEventListener('click', e => {
  const go = e.target.closest('[data-open]'); if (go && !App.unlocked(+go.dataset.open)) return; if (go) { e.stopPropagation(); Sfx.play('tap'); App.open(+go.dataset.open); return; }
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const i = +b.dataset.pick;
  if (!App.unlocked(i)) { const li = b.closest('.rm-step'); if (li) wobble(li); return; }   // locked: play the stages one by one
  if (i === App.sel && e.detail > 1 && App.unlocked(i)) { App.open(i); return; }
  if (i !== App.sel) { Sfx.play('tap'); App.pick(i); if (innerWidth < 900) $('#overview').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
});
document.addEventListener('keydown', e => {
  if ($('#pathView').hidden || !$('#modal').hidden || e.target.closest('input, textarea')) return;
  const i = App.sel;
  if (['ArrowDown', 'ArrowRight'].includes(e.key) && i < STAGES.length - 1 && App.unlocked(i + 1)) { e.preventDefault(); App.pick(i + 1); }
  if (['ArrowUp', 'ArrowLeft'].includes(e.key) && i > 0) { e.preventDefault(); App.pick(i - 1); }
  if (e.key === 'Enter' && !e.target.closest('button') && App.unlocked(i)) { e.preventDefault(); App.open(i); }
});
addEventListener('resize', () => requestAnimationFrame(() => Roadmap.draw(true)));
document.addEventListener('keydown', e => { if (false && App.cur === 4 && App.S && App.S.keys && $('#modal').hidden && !$('.break') && !e.target.closest('input, textarea')) App.S.keys(e); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden && $('#modalTitle').textContent === 'Start over?') Modal.close(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) Clock.pause(); else if ($('#modal').hidden) Clock.resume(); });
App.renderPath();
if (window.SAA) SAA.onContext(ctx => { if (ctx && ctx.state && Array.isArray(ctx.state.done)) { Store.data = { done: ctx.state.done.slice() }; App.sel = null; if (App.cur < 0) App.renderPath(); } });
const m = location.hash.match(/^#stage(\d)(?:\.(\d+))?$/); if (m && STAGES[m[1] - 1] && App.unlocked(m[1] - 1)) App.open(m[1] - 1, +(m[2] || 0));

/* ---------------- full screen ---------------- */
{
  const root = document.documentElement;
  const on = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const can = !!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const sync = () => {
    document.body.classList.toggle('is-fs', on());
    $$('.fs-btn').forEach(b => { b.title = b.ariaLabel = on() ? 'Exit full screen' : 'Full screen'; });
  };
  $$('.fs-btn').forEach(b => {
    if (!can) { b.hidden = true; return; }   // e.g. inside a frame that does not allow it
    b.onclick = () => {
      Sfx.play('tap');
      if (on()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    };
  });
  document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync); sync();
}

/* ---------------- sound on / off (bottom left, above the jump menu) ----------------
   Mutes the voice and the sound effects; everything still runs at the same pace (the words still light up in time).
   With the loudness meter on (the narrator's lip-sync), the voice is silenced after the meter, so her mouth still moves. */
const Sound = {
  muted: (() => { try { return localStorage.getItem('m3s2.muted') === '1'; } catch (e) { return false; } })(),
  apply() {
    const lv = window.NarrLevel, a = Voice.audio;
    if (lv && lv.ok && lv.gain) { lv.gain.gain.value = this.muted ? 0 : 1; a.muted = false; } else a.muted = this.muted;
    const b = $('#muteBtn');
    if (b) { b.classList.toggle('off', this.muted); b.setAttribute('aria-pressed', String(this.muted)); b.title = b.ariaLabel = this.muted ? 'Sound off · tap to turn it on' : 'Sound on · tap to turn it off'; }
  },
  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem('m3s2.muted', this.muted ? '1' : '0'); } catch (e) { /* private window */ }
    try { if (this.muted && window.speechSynthesis && speechSynthesis.speaking) speechSynthesis.cancel(); } catch (e) { /* none */ }
    this.apply(); Sfx.play('tap');
  }
};
window.S5Sound = Sound;
{ const b = $('#muteBtn'); if (b) b.onclick = () => Sound.toggle(); Sound.apply(); }

/* ---------------- previous / next part (bottom right, inside a stage) ----------------
   Steps through the parts of the stage (the same parts as the jump menu); past the last part it opens the next stage,
   before the first part the last part of the stage before. */
const SceneNav = {
  pos(d) {
    let i = App.cur, k = (App.part || 0) + d;
    if (i < 0) return null;
    if (k < 0) { i--; if (i < 0) return null; k = JUMP_PARTS[i].length - 1; }
    else if (k >= JUMP_PARTS[i].length) { i++; k = 0; if (i >= STAGES.length) return null; }
    return App.unlocked(i) ? [i, k] : null;
  },
  go(d) { const t = this.pos(d); if (!t) return; Sfx.play('tap'); GlossPop.close(); App.open(t[0], t[1]); },
  sync() {
    const pv = $('#prevPart'), nx = $('#nextPart'); if (!pv || !nx || typeof App === 'undefined') return;
    const a = this.pos(-1), b = this.pos(1), name = t => t ? `${STAGES[t[0]].name} · ${JUMP_PARTS[t[0]][t[1]]}` : '';
    pv.disabled = !a; nx.disabled = !b;
    pv.title = pv.ariaLabel = a ? `Back: ${name(a)}` : 'This is the first part';
    nx.title = nx.ariaLabel = b ? `Next: ${name(b)}` : 'This is the last part';
  }
};
window.S5Nav = SceneNav;
{ const pv = $('#prevPart'), nx = $('#nextPart'); if (pv) pv.onclick = () => SceneNav.go(-1); if (nx) nx.onclick = () => SceneNav.go(1); SceneNav.sync(); }
