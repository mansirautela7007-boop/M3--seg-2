/* Swiftee, the course mascot (sprite sheets from swiftee-assets: 256 px cells, pivot at the centre, 20 fps).
   Swiftee.mount(el, 'reading')  plays that loop inside el (el's size sets the size). Only the clips this segment uses are copied in.
   Made by tools/make_swiftee.py from swiftee-assets/atlas/swiftee.manifest.json. */
'use strict';
const SWIFTEE_CLIPS = {
 "talking": {
  "src": "assets/swiftee/swiftee_talking@1x.webp",
  "cols": 3,
  "frames": 8,
  "pingpong": false
 },
 "talk_start": {
  "src": "assets/swiftee/swiftee_talk_start@1x.webp",
  "cols": 2,
  "frames": 3,
  "pingpong": false
 },
 "talk_stop": {
  "src": "assets/swiftee/swiftee_talk_stop@1x.webp",
  "cols": 3,
  "frames": 5,
  "pingpong": false
 },
 "blinking": {
  "src": "assets/swiftee/swiftee_blinking@1x.webp",
  "cols": 7,
  "frames": 40,
  "pingpong": false
 },
 "reading": {
  "src": "assets/swiftee/swiftee_reading@1x.webp",
  "cols": 6,
  "frames": 30,
  "pingpong": false
 },
 "learning": {
  "src": "assets/swiftee/swiftee_learning@1x.webp",
  "cols": 8,
  "frames": 50,
  "pingpong": false
 },
 "thinking": {
  "src": "assets/swiftee/swiftee_thinking@1x.webp",
  "cols": 7,
  "frames": 47,
  "pingpong": false
 },
 "writing": {
  "src": "assets/swiftee/swiftee_writing@1x.webp",
  "cols": 8,
  "frames": 60,
  "pingpong": false
 },
 "focussed": {
  "src": "assets/swiftee/swiftee_focussed@1x.webp",
  "cols": 7,
  "frames": 37,
  "pingpong": false
 },
 "curious": {
  "src": "assets/swiftee/swiftee_curious@1x.webp",
  "cols": 6,
  "frames": 33,
  "pingpong": false
 },
 "puzzleing": {
  "src": "assets/swiftee/swiftee_puzzleing@1x.webp",
  "cols": 7,
  "frames": 37,
  "pingpong": false
 },
 "playful": {
  "src": "assets/swiftee/swiftee_playful@1x.webp",
  "cols": 6,
  "frames": 30,
  "pingpong": true
 },
 "proud": {
  "src": "assets/swiftee/swiftee_proud@1x.webp",
  "cols": 7,
  "frames": 40,
  "pingpong": false
 },
 "celebrating": {
  "src": "assets/swiftee/swiftee_celebrating@1x.webp",
  "cols": 8,
  "frames": 50,
  "pingpong": false
 },
 "happy": {
  "src": "assets/swiftee/swiftee_happy@1x.webp",
  "cols": 7,
  "frames": 40,
  "pingpong": false
 },
 "love": {
  "src": "assets/swiftee/swiftee_love@1x.webp",
  "cols": 7,
  "frames": 37,
  "pingpong": true
 },
 "waving": {
  "src": "assets/swiftee/swiftee_waving@1x.webp",
  "cols": 6,
  "frames": 30,
  "pingpong": false
 },
 "flapping": {
  "src": "assets/swiftee/swiftee_flapping@1x.webp",
  "cols": 6,
  "frames": 27,
  "pingpong": false
 },
 "listening": {
  "src": "assets/swiftee/swiftee_listening@1x.webp",
  "cols": 7,
  "frames": 40,
  "pingpong": false
 },
 "surprised": {
  "src": "assets/swiftee/swiftee_surprised@1x.webp",
  "cols": 7,
  "frames": 47,
  "pingpong": true
 }
};
const Swiftee = (() => {
  const live = new Set();
  function draw(p) {
    const c = SWIFTEE_CLIPS[p.clip]; if (!c) return;
    const size = p.el.clientWidth || 64, col = p.f % c.cols, row = Math.floor(p.f / c.cols);
    p.el.style.backgroundImage = `url("${c.src}")`;
    p.el.style.backgroundSize = `${c.cols * size}px auto`;
    p.el.style.backgroundPosition = `${-col * size}px ${-row * size}px`;
  }
  setInterval(() => {
    live.forEach(p => {
      if (!document.body.contains(p.el)) { live.delete(p); return; }
      const c = SWIFTEE_CLIPS[p.clip]; if (!c) return;
      if (c.pingpong) { p.f += p.dir; if (p.f >= c.frames - 1 || p.f <= 0) p.dir *= -1; }
      else if (++p.f >= c.frames) { if (p.then) { p.clip = p.then; p.then = null; } p.f = 0; }
      draw(p);
    });
  }, 50);
  return {
    mount(el, clip, then) {
      let p = [...live].find(x => x.el === el);
      if (!p) { p = { el, f: 0, dir: 1 }; live.add(p); el.classList.add('swiftee'); }
      if (p.clip !== clip) { p.clip = clip; p.f = 0; p.dir = 1; }
      p.then = then || null; draw(p); return p;
    },
    play(el, clip, then) { return this.mount(el, clip, then); }
  };
})();
