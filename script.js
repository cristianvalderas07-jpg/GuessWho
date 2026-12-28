/* GUESS WHO? Arcade Edition. Plain JavaScript, no dependencies.
   Everything lives inside this function: the secret characters are never
   attached to window, saved to disk, logged, or written into the page while hidden. */
(() => {
'use strict';

/* ================= CHARACTERS =================
   The roster lives in the database (game_characters) and is changed in the CHARACTER EDITOR.
   assets/roster-default.js only seeded it, and is the fallback when there is no server.
   CAST is the roster in use right now: an online match's frozen copy, or the latest
   active roster in the menu and in same-screen matches. Characters are always found by id. */
const DEFAULT_KEYS = Object.fromEntries((window.GW_DEFAULT_ROSTER || []).map(r => [r.id, r.key || []]));
const DEFAULT_IDS = Object.keys(DEFAULT_KEYS);
function norm(r) {
  const c = {...r, traits: r.traits || [], active: r.active !== false};
  c.job = c.profession; c.from = normCountry(c.country) || c.nationality || ''; c.g = c.gender;
  c.key = [...new Set([...(DEFAULT_KEYS[c.id] || []), ...c.id.split('-').filter(w => w.length > 2)])];
  return c;
}
const COUNTRY_ALIASES = {'united states':'USA','united states of america':'USA','us':'USA','u.s.':'USA','u.s.a.':'USA','eeuu':'USA','ee.uu.':'USA','estados unidos':'USA','usa':'USA',
  'united kingdom':'UK','great britain':'UK','britain':'UK','england':'UK','scotland':'UK','wales':'UK','northern ireland':'UK','uk':'UK','reino unido':'UK',
  'españa':'Spain','espana':'Spain','spain':'Spain','puerto rico':'Puerto Rico'};
function normCountry(s) { const t = String(s || '').trim(); return COUNTRY_ALIASES[t.toLowerCase()] || t; }
let ROSTER = (window.GW_DEFAULT_ROSTER || []).map(norm), rosterInfo = {version:0, me:{}, live:false};
let CAST = [], TOTAL = 0, byId = {}, ideaCache = null;
function setCast(list) {
  CAST = list; TOTAL = list.length; ideaCache = null;
  byId = Object.fromEntries([...ROSTER, ...list].map(c => [c.id, c]));
}
const activeRoster = () => ROSTER.filter(c => c.active);
setCast(activeRoster());

const ymd = s => s.split('-').map(Number);
function ageAt(born, end) {
  const [y,m,d] = ymd(born), e = end ? ymd(end) : (n => [n.getFullYear(), n.getMonth()+1, n.getDate()])(new Date());
  return e[0] - y - (e[1] < m || (e[1] === m && e[2] < d) ? 1 : 0);
}
const years = c => c.born ? ageAt(c.born, c.died) : c.approx_age ?? null;
const age = c => c.died ? `${c.born ? c.born.slice(0,4) : '?'}–${c.died.slice(0,4)}` : c.born ? String(years(c)) : c.age_note || (c.approx_age != null ? `~${c.approx_age}` : '?');
const GENDER = {m:'Man', f:'Woman', x:'Other'};
const facts = c => `${c.job} · ${c.from || '?'} · ${age(c)}`;
const longFacts = c => `${c.job}${c.secondary ? ' / ' + c.secondary : ''} · ${c.nationality || c.from || '?'} · ${c.died ? `${age(c)} (historical)` : c.born ? `born ${c.born.slice(0,4)}, age ${years(c)}` : c.age_note ? `age ${c.age_note}` : 'age unknown'}`;

/* ================= QUESTIONS =================
   Every answer is worked out from the character's fields, so editing a character
   changes the hints at once. null means the data cannot say, so the game stays out of it. */
const jobTxt = c => `${c.profession} ${c.secondary}`.toLowerCase();
const hasJob = re => c => re.test(jobTxt(c));
const known = (v, t) => v == null || v === '' || v === 'unknown' ? null : t(v);
const ctry = c => normCountry(c.country);
const yrs = (c, t) => { const y = years(c); return y == null ? null : t(y); };
const STATIC_IDEAS = {
  GENERAL: [
    ['Man?','Is your character a man?',c => c.gender === 'm'],['Woman?','Is your character a woman?',c => c.gender === 'f'],
    ['Under 30?','Is your character younger than 30?',c => c.died ? false : yrs(c, y => y < 30)],
    ['Over 40?','Is your character older than 40?',c => yrs(c, y => y > 40)],
    ['Teenager?','Is your character a teenager?',c => c.died ? false : yrs(c, y => y >= 13 && y <= 19)],
    ['Alive today?','Is your character alive today?',c => !c.died],
    ['Famous worldwide?','Is your character famous worldwide?',() => null]
  ],
  JOB: [
    ['Footballer?','Is your character a football player?',hasJob(/football|soccer/)],
    ['Singer?','Is your character a singer?',hasJob(/singer|rapper|musician/)],
    ['Actor?','Is your character an actor?',hasJob(/actor|actress/)],
    ['Politician?','Is your character a politician?',hasJob(/politic|president|prime minister/)],
    ['YouTuber?','Is your character a YouTuber?',c => hasJob(/youtub|streamer|content creator/)(c) || c.category === 'Internet'],
    ['Athlete?','Is your character an athlete?',c => c.category === 'Sports' || !!c.athlete],
    ['Ever led a country?','Has your character ever led a country?',c => !!c.led_country]
  ],
  ORIGIN: [
    ['European?','Is your character European?',c => c.region ? c.region === 'Europe' : null],
    ['American?','Is your character American?',c => ctry(c) ? ['USA','Puerto Rico'].includes(ctry(c)) : null],
    ['From the USA?','Is your character from the USA?',c => !ctry(c) || ctry(c) === 'Puerto Rico' ? null : ctry(c) === 'USA'],
    ['Latin America?','Is your character from Latin America?',c => c.region ? c.region === 'Latin America' : null],
    ['Spanish?','Is your character Spanish?',c => ctry(c) ? ctry(c) === 'Spain' : null],
    ['British?','Is your character British?',c => ctry(c) ? ctry(c) === 'UK' : null],
    ['Puerto Rican?','Is your character Puerto Rican?',c => ctry(c) ? ctry(c) === 'Puerto Rico' : null]
  ],
  OTHER: [
    ['Social media?','Is your character associated with social media?',c => c.category === 'Internet' || null],
    ['Known for music?','Is your character primarily known for music?',c => c.category === 'Music'],
    ['Movies or TV?','Is your character known for movies or television?',c => c.category === 'Film & TV' || (['Music','Politics'].includes(c.category) ? null : false)],
    ['Sings in Spanish?','Does your character sing in Spanish?',c => c.category !== 'Music' ? false : c.language ? /spanish|español|espanol|castilian/i.test(c.language) : null],
    ['Stage name?','Does your character use a stage name?',c => !!c.stage_name],
    ['Dark hair?','Does your character have dark hair?',c => known(c.hair_color, v => v === 'dark')],
    ['Blonde?','Is your character blonde?',c => known(c.hair_color, v => v === 'blonde')],
    ['Long hair?','Does your character have long hair?',c => known(c.hair_length, v => v === 'long')],
    ['Facial hair?','Does your character have facial hair?',c => known(c.facial_hair, v => v === 'yes')]
  ]
};
// The fixed ideas, plus one per profession and per country found in the roster in use.
function ideas() {
  if (ideaCache && ideaCache.cast === CAST) return ideaCache.v;
  const v = Object.fromEntries(Object.entries(STATIC_IDEAS).map(([k,l]) => [k,[...l]]));
  const art = w => /^[aeiou]/i.test(w) ? 'an' : 'a';
  for (const j of [...new Set(CAST.map(c => c.profession).filter(Boolean))].sort()) {
    const people = CAST.filter(c => c.profession === j);
    if (!STATIC_IDEAS.JOB.some(([, , t]) => people.every(c => t(c) === true))) v.JOB.push([`${j}?`, `Is your character ${art(j)} ${j.toLowerCase()}?`, c => c.profession === j]);
  }
  for (const l of [...new Set(CAST.map(ctry).filter(Boolean))].filter(x => !['Spain','UK','USA','Puerto Rico'].includes(x)).sort())
    v.ORIGIN.push([`${l}?`, `Is your character from ${l}?`, c => ctry(c) ? ctry(c) === l : null]);
  ideaCache = {cast:CAST, v}; return v;
}
const allIdeas = () => Object.values(ideas()).flat();

/* ================= SMALL HELPERS ================= */
const $ = s => document.querySelector(s);
const screenEl = $('#screen'), modalEl = $('#modal'), curtain = $('#curtain'), toasts = $('#toasts');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k,v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'value' || k === 'disabled') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false));
  return e;
}
const ICON = {
  gear:['..#..#..','.######.','##.##.##','.#....#.','.#....#.','##.##.##','.######.','..#..#..'],
  sound:['...#....','..##..#.','####.#.#','####.#.#','####.#.#','####.#.#','..##..#.','...#....'],
  mute:['...#....','..##....','####.#.#','####..#.','####..#.','####.#.#','..##....','...#....'],
  help:['.####...','##..##..','....##..','...##...','..##....','........','..##....','..##....'],
  door:['######..','#....#..','#....###','#..#.###','#....###','#....#..','######..','........'],
  eye:['........','..####..','.#....#.','#..##..#','#..##..#','.#....#.','..####..','........'],
  shut:['#.......','.#####..','.##...#.','#..#...#','#...#..#','.#...##.','..#####.','.......#'],
  cup:['.######.','########','#.####.#','########','..####..','...##...','...##...','..####..'],
  cam:['........','..###...','########','##...###','#..#..##','##...###','########','........'],
  bolt:['....##..','...##...','..##....','.######.','...##...','..##....','.##.....','.#......'],
  info:['...##...','...##...','........','..###...','...##...','...##...','..####..','........'],
  grid:['##.##.##','##.##.##','........','##.##.##','##.##.##','........','##.##.##','##.##.##'],
  star:['...##...','...##...','########','.######.','..####..','.######.','.##..##.','##....##'],
  target:['..####..','.#....#.','#..##..#','#.####.#','#.####.#','#..##..#','.#....#.','..####..']
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg','svg'), p = document.createElementNS(s.namespaceURI,'path');
  s.setAttribute('viewBox','0 0 8 8'); s.setAttribute('class','ico'); s.setAttribute('aria-hidden','true');
  p.setAttribute('fill','currentColor');
  p.setAttribute('d', ICON[n].map((r,y) => [...r].map((c,x) => c === '#' ? `M${x} ${y}h1v1h-1z` : '').join('')).join(''));
  s.append(p); return s;
}
const btn = (label, cls, fn, ic) => h('button',{class:'btn '+cls,type:'button',onclick:() => { sfx('click'); fn(); }}, ic && icon(ic), label);
const iconBtn = (ic, label, fn) => h('button',{class:'iconbtn',type:'button','aria-label':label,title:label,onclick:() => { sfx('click'); fn(); }}, icon(ic));
const rand = n => { const a = new Uint32Array(1), lim = 2**32 - 2**32 % n; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
// Fisher-Yates, using the same unbiased random source as everything else.
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i],a[j]] = [a[j],a[i]]; } return a; }
// Reshuffle until no more than two of the same gender sit together in a row (reading order)
// and every column is mixed. For unusual rosters where that is impossible, the rules relax.
function boardOrder(list = CAST) {
  for (let t = 1; ; t++) {
    const o = shuffle(list); let ok = true;
    if (t <= 6000) for (let i = 2; ok && i < o.length; i++) ok = !(o[i].g === o[i-1].g && o[i].g === o[i-2].g);
    if (t <= 3000 && o.length >= 12) for (let c = 0; ok && c < 6; c++) ok = new Set(o.filter((_,i) => i % 6 === c).map(x => x.g)).size > 1;
    if (ok) return o;
  }
}
const plural = (n,w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const store = {
  get(k,d) { try { const v = JSON.parse(localStorage.getItem('gw.'+k)); return v ?? d; } catch { return d; } },
  set(k,v) { try { localStorage.setItem('gw.'+k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem('gw.'+k); } catch {} }
};
function toast(text, opts = {}) {
  const t = h('div',{class:'toast'+(opts.gold ? ' gold' : '')}, opts.icon && icon(opts.icon), h('div',{}, opts.title && h('b',{},opts.title), text));
  toasts.append(t); while (toasts.children.length > 3) toasts.firstChild.remove();
  setTimeout(() => t.remove(), opts.ms || 3200);
}

/* ================= SETTINGS + AUDIO ================= */
const S = Object.assign({musicOn:true,sfxOn:true,mute:false,music:45,sfx:80,crt:true,facts:true,view:'large'}, store.get('settings',{}));
function applySettings() {
  store.set('settings',S);
  document.body.classList.toggle('nocrt',!S.crt);
  document.body.classList.toggle('nofacts',!S.facts);
  document.body.classList.toggle('fitall',S.view === 'all');
  audio.levels();
}
const audio = (() => {
  let ctx, master, mus, fx, filter, buf = {}, started = false;
  const decode = async k => {
    const s = atob(window.GW_AUDIO.files[k]), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    buf[k] = await ctx.decodeAudioData(b.buffer);
  };
  return {
    async start() {                       // only ever called from a click or key press
      if (started) return; started = true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || !window.GW_AUDIO) return;
      ctx = new AC(); master = ctx.createGain(); mus = ctx.createGain(); fx = ctx.createGain();
      filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 18000;
      filter.connect(mus); mus.connect(master); fx.connect(master); master.connect(ctx.destination);
      this.levels(); ctx.resume();
      try {
        await Promise.all(Object.keys(window.GW_AUDIO.files).filter(k => k !== 'music').map(decode));
        this.play('coin');
        await decode('music');
        const n = ctx.createBufferSource(); n.buffer = buf.music; n.loop = true;
        n.loopStart = 1; n.loopEnd = 1 + window.GW_AUDIO.loop;   // the file repeats its opening, so this joins seamlessly
        n.connect(filter); n.start();
      } catch { toast('Sound could not be loaded. The game still works.'); }
    },
    levels() {
      if (!ctx) return; const t = ctx.currentTime, set = (g,v) => g.gain.setTargetAtTime(v,t,.02);
      set(master, S.mute ? 0 : 1); set(mus, S.musicOn ? (S.music/100)**2 * .9 : 0); set(fx, S.sfxOn ? (S.sfx/100)**2 : 0);
    },
    play(k) {
      if (!ctx || !buf[k] || S.mute || !S.sfxOn) return;
      const n = ctx.createBufferSource(); n.buffer = buf[k]; n.connect(fx); n.start();
    },
    muffle(on) { if (ctx) filter.frequency.setTargetAtTime(on ? 480 : 18000, ctx.currentTime, on ? .08 : .25); }
  };
})();
const sfx = k => audio.play(k);

/* ================= PHOTOS ================= */
// Order of preference: the roster's shared photo (Supabase Storage) > Photo Booth (this browser) > photo-pack.js > assets/images/<id>.jpg
const PH_W = 500, PH_H = 501;             // the bundled "missing" images have this exact size
const photos = {};
const okImg = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
const booth = id => { const s = store.get('photo.'+id); return okImg(s) ? s : null; };
const packed = id => { const s = window.GW_PHOTO_PACK && window.GW_PHOTO_PACK[id]; return okImg(s) ? s : null; };
const fileSrc = {};
function resolvePhoto(id) { photos[id] = booth(id) || packed(id) || fileSrc[id] || null; }
function loadPhotos() {
  return Promise.all(DEFAULT_IDS.map(id => ({id})).map(c => new Promise(res => {
    resolvePhoto(c.id);
    const i = new Image();
    i.onload = () => { if (i.naturalWidth !== PH_W || i.naturalHeight !== PH_H) fileSrc[c.id] = i.src; resolvePhoto(c.id); res(); };
    i.onerror = res;
    i.src = `${location.protocol.startsWith('http') ? '/' : ''}assets/images/${c.id}.jpg`;
  })));
}
const srcOf = c => (c.photo_path && storageUrl(c.photo_path)) || photos[c.id] || null;
const photoCount = () => CAST.filter(c => srcOf(c)).length;
const HUES = [222,268,322,196];
function placeholder(c) {
  const n = CAST.indexOf(c);
  return h('div',{class:'ph',style:`--h:${HUES[(n + Math.floor(n/6)) % 4]}`}, h('b',{},c.name.split(' ').flatMap(w => [h('span',{},w),' '])), h('i',{},'PHOTO MISSING'));
}
function photo(c) {
  const box = h('div',{class:'photo'});
  const src = srcOf(c);
  if (src) {
    const i = h('img',{alt:'',draggable:'false'});
    i.onerror = () => i.replaceWith(placeholder(c));
    i.src = src; box.append(i);
  } else box.append(placeholder(c));
  return box;
}
function card(c, tag = 'div', props = {}) {
  return h(tag, {...props, class:'card '+(props.class || '')}, photo(c),
    h('span',{class:'nm'+(c.name.length > 15 ? ' long' : '')}, c.name, h('small',{}, facts(c))));
}
function crossOut() {
  const s = document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 100 100'); s.setAttribute('preserveAspectRatio','none'); s.setAttribute('class','x');
  for (const k of ['sh','ln']) for (const d of ['M12 9L88 79','M88 9L12 79']) { const p = document.createElementNS(s.namespaceURI,'path'); p.setAttribute('d',d); p.setAttribute('class',k); s.append(p); }
  return s;
}

/* ================= MODAL ================= */
let modalClose = null;
function modal({title, body, actions = [], size = '', cls = '', locked = false, onclose}) {
  hideSecret(); closeModal(true);
  const back = document.activeElement;
  const box = h('div',{class:`dlg panel ${size} ${cls}`,role:'dialog','aria-modal':'true','aria-label':title || 'Dialog'},
    title && h('h2',{},title), body,
    actions.length > 0 && h('div',{class:'foot'}, actions.map(a => btn(a.label, a.cls || 'ghost', () => { if (a.keep !== true) closeModal(); a.fn && a.fn(); }))));
  modalEl.replaceChildren(box); modalEl.hidden = false; screenEl.inert = true;
  modalClose = {locked, done: quiet => { modalEl.hidden = true; modalEl.replaceChildren(); screenEl.inert = false; onclose && onclose(); if (!quiet && back && back.isConnected) back.focus({preventScroll:true}); }};
  const f = box.querySelector('.foot .btn:last-child') || box.querySelector('button'); f && f.focus({preventScroll:true});
  return box;
}
function closeModal(quiet) { const m = modalClose; modalClose = null; if (m) m.done(quiet); }
addEventListener('keydown', e => { if (e.key === 'Escape' && modalClose && !modalClose.locked) { sfx('click'); closeModal(); } });
modalEl.addEventListener('mousedown', e => { if (e.target === modalEl && modalClose && !modalClose.locked) closeModal(); });

/* ================= GAME STATE ================= */
let G = null;                 // current match
let secrets = null;           // [id, id]. Never leaves this closure while hidden.
let wipeSecret = null;        // returns the open secret panel to its locked state
let names = store.get('names',['CRISTIAN','PAIGE']);
if (!Array.isArray(names) || names.length !== 2) names = ['CRISTIAN','PAIGE'];
names = names.map((n,i) => String(n).slice(0,12) || ['CRISTIAN','PAIGE'][i]);
let session = [0,0];
const theme = p => { document.body.classList.toggle('p1',p === 0); document.body.classList.toggle('p2',p === 1); };
const hideSecret = () => { if (wipeSecret) wipeSecret(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) hideSecret(); });
addEventListener('beforeunload', e => { if (G && G.live) { e.preventDefault(); e.returnValue = ''; } });

let lastPair = [];            // previous match's secrets, so a rematch deals new ones. Memory only.
function newMatch() {
  netStop();
  confetti.stop();
  setCast(activeRoster());   // this match keeps this roster even if someone edits it meanwhile
  // Secrets first, board order second: two independent draws.
  secrets = shuffle(CAST.map(c => c.id).filter(id => !lastPair.includes(id))).slice(0,2);
  G = {live:true, phase:'setup', order:boardOrder(), first:null, cur:null, turn:0, off:[new Set(),new Set()], log:[], two:[false,false], scroll:[0,0], nextId:1};
  closeModal(true); wipeSecret = null; toasts.replaceChildren(); sfx('newgame');
  setup(0);
}
// Timers belong to one match: if it is abandoned, they do nothing.
const later = (ms, fn) => { const m = G; setTimeout(() => { if (G === m && m && m.live) fn(); }, ms); };
const round = () => Math.floor(G.turn / 2) + 1;
const remaining = p => TOTAL - G.off[p].size;

/* ================= SECRET PANEL (locked by default) ================= */
function secretPanel(p) {
  const slot = h('div',{class:'slot'}), info = h('div',{class:'info'});
  function lock() {
    wipeSecret = null;
    slot.replaceChildren(h('div',{class:'lock','aria-label':'Hidden character'},'?'));
    info.replaceChildren(h('h3',{},'YOUR SECRET CHARACTER'), btn('REVEAL MY CHARACTER','me sm',reveal,'eye'));
  }
  function reveal() {
    const c = byId[secrets[p]], hide = btn('HIDE CHARACTER','pink sm',() => { sfx('hide'); lock(); },'shut');
    slot.replaceChildren(photo(c));
    info.replaceChildren(h('div',{class:'open'}, h('div',{}, h('h3',{},'YOUR SECRET CHARACTER'), h('div',{class:'who'},c.name), h('div',{class:'fct'},longFacts(c))), hide));
    wipeSecret = lock; sfx('reveal'); hide.focus({preventScroll:true});
  }
  lock();
  return {slot, info};
}

/* ================= INITIAL SETUP =================
   Player 1 reveals and memorises, then Player 2, then VS and countdown.
   Entirely separate from turns: nobody has a turn until the countdown ends. */
function setup(p) {
  theme(p); screenEl.inert = false;
  const o = 1 - p, slot = h('div',{class:'slot'}), info = h('div',{class:'sinfo'});
  function lock() {
    wipeSecret = null;
    slot.replaceChildren(h('div',{class:'lock','aria-label':'Hidden character'},'?'));
    const b = btn('REVEAL MY CHARACTER','me big',reveal,'eye'); b.disabled = true;
    info.replaceChildren(h('p',{class:'ask'},`Player ${p+1}, reveal your secret character.`), b);
    later(700, () => { if (b.isConnected) { b.disabled = false; b.focus({preventScroll:true}); } });   // a double click cannot carry over
  }
  function reveal() {
    const c = byId[secrets[p]];
    slot.replaceChildren(photo(c));
    const go = btn('HIDE & CONTINUE','pink big',() => {
      wipeSecret = null; slot.remove(); info.remove(); screenEl.replaceChildren();      // gone before anything else happens
      sfx(p ? 'setup2' : 'setup1'); locked(p);
    },'shut');
    info.replaceChildren(h('div',{class:'who'},c.name), h('div',{class:'fct'},longFacts(c)), h('p',{class:'ask'},'Memorise it. Your opponent will ask you about it.'), go);
    wipeSecret = lock; sfx('reveal');
  }
  lock();
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}),
    h('div',{class:'tools corner'}, muteBtn(), iconBtn('door','Quit to main menu',quit)),
    h('div',{class:'setin'},
      h('div',{class:'sw'}, 'SECRET CHARACTER SETUP', h('span',{class:'steps'}, [0,1].map(i => h('i',{class:i < p ? 'done' : i === p ? 'now' : ''},`${i+1}P`)))),
      h('h2',{}, `PLAYER ${p+1} — ${names[p]}`),
      h('h1',{}, `PLAYER ${o+1}, CLOSE YOUR EYES!`),
      slot, info)));
}
function locked(p) {
  const o = 1 - p, col = `var(--p${p+1})`;
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}), h('div',{class:'setin'},
    h('div',{class:'stamp',style:`--s:${col}`},'LOCKED IN'),
    h('h2',{},names[p]),
    p ? h('h1',{},'OPEN YOUR EYES!') : h('h1',{},'PASS THE CONTROLS!'),
    h('p',{class:'ask'}, p ? 'Both secrets are safe. Everyone can look now.' : `${names[p]}, close your eyes. ${names[o]}, you are next.`))));
  later(p ? 2000 : 2300, p ? versus : () => setup(1));
}
function versus() {
  document.body.classList.remove('p1','p2'); G.phase = 'versus'; audio.muffle(true); sfx('vs');
  const mid = h('div',{class:'vsmid'},'VS');
  const side = i => h('div',{class:'vsside s'+(i+1)}, h('small',{},`PLAYER ${i+1}`), h('b',{},names[i]), h('span',{},`SCORE ${session[i]}`));
  screenEl.replaceChildren(h('div',{class:'vs'}, side(0), mid, side(1)));
  const beat = (t, text, snd, cls) => later(t, () => { mid.replaceWith(mid.cloneNode()); const m = screenEl.querySelector('.vsmid'); m.textContent = text; m.className = 'vsmid '+cls; sfx(snd); });
  beat(2000,'3','count','num'); beat(2800,'2','count','num'); beat(3600,'1','count','num'); beat(4400,'FIGHT!','fight','fight');
  later(5400, () => {
    G.first = rand(2); G.phase = 'turns'; const f = G.first; theme(f); sfx('turn');
    screenEl.replaceChildren(h('div',{class:'center first'}, h('div',{}, h('h2',{},'FIRST TURN'), h('h1',{},names[f]), h('p',{class:'ask'},`Player ${f+1} asks the first question.`))));
    later(1700, () => { audio.muffle(false); G.at = Date.now(); playTurn(); });
  });
}

/* ================= TURN TRANSITION ================= */
// The outgoing screen is destroyed and an opaque curtain shown in the same step,
// so the browser never paints a frame containing the previous player's information.
// The incoming player's screen is not created until they confirm.
function handoff(to, next) {
  hideSecret(); closeModal(true); wipeSecret = null;
  curtain.className = ''; curtain.hidden = false;
  screenEl.replaceChildren(); screenEl.inert = true;
  toasts.replaceChildren();
  const away = 1 - to, col = p => `var(--p${p+1})`;
  const ready = h('button',{class:'btn big '+(to ? 'pink' : ''),type:'button',disabled:true,onclick:() => {
    ready.disabled = true; sfx('click'); audio.muffle(false); theme(to);
    screenEl.inert = false; next();            // builds the next screen, always locked
    curtain.classList.add('leave');
    setTimeout(() => { curtain.hidden = true; curtain.replaceChildren(); curtain.className = ''; }, reduced ? 0 : 370);
  }}, "I'M READY — SHOW MY BOARD");
  const tagOf = p => h('span',{style:`background:${col(p)}`}, names[p]);
  const safe = h('div',{class:'safe'}, h('i',{}), h('b',{},'HIDING THE BOARD'));
  curtain.replaceChildren(h('div',{class:'chev'+(to ? '' : ' rev')}), h('div',{class:'shut top'}), h('div',{class:'shut bot'}), h('div',{class:'hand',style:`--away:${col(away)};--in:${to ? '#ff86bf' : '#7db2ff'}`},
    h('div',{class:'sw'},'SWITCHING PLAYERS'),
    h('h1',{}, `CLOSE YOUR EYES, ${names[away]}!`),
    h('div',{class:'swap'}, tagOf(away), h('div',{class:'arrow'}, [0,1,2].map(() => h('i',{},'>'))), tagOf(to)),
    h('h2',{}, `PLAYER ${to+1} — ${names[to]}`),
    h('p',{}, `Pass the controls! ${names[to]}, get ready. ${names[away]}, please look away.`),
    safe, ready));
  audio.muffle(true); sfx('turn');
  // Short delay so a double click on END TURN cannot skip straight through.
  setTimeout(() => { safe.classList.add('ok'); safe.lastChild.textContent = 'SCREEN IS SAFE'; ready.disabled = false; ready.focus({preventScroll:true}); }, 1100);
}

/* ================= MAIN TURN SCREEN ================= */
function playTurn() {
  const p = G.cur = (G.first + G.turn) % 2, off = G.off[p];
  theme(p);
  const secret = secretPanel(p, false);
  const order = G.order, remB = h('b',{}), pips = h('div',{class:'pips','aria-hidden':'true'}, CAST.map(() => h('i')));
  const badge = h('div',{class:'badge',role:'status',hidden:true}); let lastN = null;
  const count = () => {
    const n = remaining(p); remB.textContent = `${n} / ${TOTAL}`;
    [...pips.children].forEach((e,i) => e.classList.toggle('o', i >= n));
    badge.hidden = n > 2; pips.hidden = n <= 2; badge.className = 'badge n'+n;
    badge.textContent = n === 2 ? 'FINAL TWO' : n === 1 ? 'ONE SUSPECT LEFT!' : 'NOBODY LEFT. RESTORE SOMEONE';
    grid.classList.toggle('few', n > 0 && n <= 2); guessBtn.classList.toggle('pulse', n === 1);
    if (n === 1 && lastN !== null && lastN !== 1) sfx('last');
    lastN = n; L.refresh();
  };
  const paint = (el, c, anim) => {
    const o = off.has(c.id); el.classList.toggle('off',o); el.setAttribute('aria-pressed',o);
    el.setAttribute('aria-label',`${c.name}, ${o ? 'eliminated' : 'active'}`);
    if (anim) { el.classList.remove('hit','back'); void el.offsetWidth; el.classList.add(o ? 'hit' : 'back'); }
  };
  const cards = order.map(c => {
    const el = card(c,'button',{type:'button',onpointerenter:tickSound,onclick:() => {
      if (off.has(c.id)) { off.delete(c.id); sfx('restore'); }
      else { off.add(c.id); sfx('eliminate'); unlock('first', p); }
      paint(el,c,true); count();
    }});
    el.append(crossOut()); paint(el,c); return el;
  });
  const all = out => { order.forEach((c,i) => { const was = off.has(c.id); out ? off.add(c.id) : off.delete(c.id); paint(cards[i], c, was !== out); }); count(); };
  const elimAll = btn('ELIMINATE ALL','red sm',() => modal({title:`ELIMINATE ALL ${TOTAL}?`,body:h('p',{},'Every character on your board will be crossed out. You can bring them back with RESTORE ALL.'),
    actions:[{label:'GO BACK'},{label:'ELIMINATE ALL',cls:'red',fn:() => { all(true); sfx('eliminate'); unlock('first',p); }}]}));
  const restAll = btn('RESTORE ALL','green sm',() => { all(false); sfx('restore'); });

  const L = logPanel(p);
  const guessBtn = btn('MAKE YOUR GUESS','purple',() => guess(p),'target');
  const grid = h('div',{class:'grid',tabindex:'-1',style:`--rows:${Math.ceil(order.length/6)}`}, cards.map((el,i) => h('div',{class:'cell'}, el,
    h('button',{class:'inf',type:'button',title:`About ${order[i].name}`,'aria-label':`About ${order[i].name}`,onclick:() => { sfx('click'); inspect(order[i]); }}, icon('info')))));
  let row = -1;
  const onScroll = () => {
    G.scroll[p] = grid.scrollTop; wrap.classList.toggle('more', grid.scrollTop + grid.clientHeight < grid.scrollHeight - 8);
    const n = Math.round(grid.scrollTop / Math.max(60,(cards[0].offsetHeight + 10) / 2)); if (row !== -1 && n !== row) sfx('scroll'); row = n;
  };
  grid.addEventListener('scroll',onScroll,{passive:true});
  const wrap = h('div',{class:'gwrap'}, grid, h('div',{class:'fade','aria-hidden':'true'},'SCROLL FOR MORE'));
  const viewBtn = btn('','ghost sm',() => { S.view = S.view === 'all' ? 'large' : 'all'; applySettings(); drawView(); onScroll(); },'grid');
  const drawView = () => { viewBtn.lastChild.textContent = S.view === 'all' ? 'LARGE CARDS' : `SEE ALL ${TOTAL}`; };
  viewBtn.append(''); drawView();
  const end = btn('END TURN','me',() => {
    const go = () => { if (remaining(p) === 2) G.two[p] = true; G.turn++; handoff(1 - p, playTurn); };
    if (L.draft()) modal({title:'QUESTION NOT LOGGED',body:h('p',{},'You typed a question but did not add it to the log. End your turn anyway?'),actions:[{label:'GO BACK'},{label:'END TURN',cls:'pink',fn:go}]});
    else go();
  });
  L.onadd = () => end.classList.add('pulse');

  screenEl.replaceChildren(h('div',{class:'game'},
    h('section',{class:'main'},
      h('div',{class:'top'},
        h('div',{class:'secret panel'}, secret.slot, secret.info),
        h('div',{class:'turn panel'},
          h('div',{class:'pbadge','aria-hidden':'true'},`${p+1}P`),
          h('div',{class:'pwrap'}, h('div',{class:'pl'}, `PLAYER ${p+1} — ${names[p]}`), h('div',{class:'yt'},'YOUR TURN')),
          h('div',{class:'round'},'ROUND', h('b',{},String(round()))))),
      h('div',{class:'bar'}, h('div',{class:'rem'},'REMAINING CHARACTERS: ', remB), pips, badge, viewBtn, elimAll, restAll),
      wrap),
    h('aside',{class:'side'},
      h('div',{class:'tools'}, muteBtn(), iconBtn('gear','Settings',settings), iconBtn('help','How to play',howTo), iconBtn('door','Quit to main menu',quit)),
      L.el,
      h('div',{class:'acts'}, guessBtn, end))));
  count(); grid.scrollTop = G.scroll[p]; onScroll();
}
let lastTick = 0;
function tickSound(e) { if (e.pointerType === 'mouse' && performance.now() - lastTick > 70) { lastTick = performance.now(); sfx('hover'); } }

/* ================= CHARACTER INFO ================= */
// Public facts only. This never looks at the secrets or at either player's board.
function inspect(c) {
  const yes = allIdeas().filter(i => i[2](c) === true).map(i => i[0].replace('?',''));
  const line = (k,v) => v ? h('div',{}, h('dt',{},k), h('dd',{},v)) : null;
  modal({title:c.name.toUpperCase(),cls:'insp',body:h('div',{class:'ins'}, h('div',{class:'slot'},photo(c)), h('div',{},
    h('dl',{}, line('FULL NAME',c.full_name), line('PROFESSION',[c.profession, c.secondary].filter(Boolean).join(' / ')), line('CATEGORY',c.category),
      line('NATIONALITY',[c.nationality, c.country && c.country !== c.nationality ? `(${c.country})` : ''].filter(Boolean).join(' ')),
      line('GENDER',GENDER[c.gender]), line(c.died ? 'LIVED' : 'AGE', c.died ? `${age(c)} (historical figure)` : c.born ? `${years(c)}, born ${c.born.slice(0,4)}` : c.age_note || (c.approx_age != null ? `About ${c.approx_age}` : 'Unknown')),
      line('LANGUAGE',c.language), line('KNOWN FOR',c.known_for), line('ABOUT',c.description), line('ALSO',(c.traits || []).join(', '))),
    h('h3',{},'ANSWERS YES TO'), h('div',{class:'yes'}, yes.map(y => h('span',{},y))),
    ctry(c) === 'Puerto Rico' && h('p',{class:'tiny'},'Puerto Rico is a US territory, so "American" counts as yes here.'))),
    actions:[{label:'CLOSE',cls:'pink'}]});
}
function muteBtn() {
  const b = h('button',{class:'iconbtn',type:'button',onclick:() => { S.mute = !S.mute; applySettings(); sfx('click'); draw(); }});
  const draw = () => { const t = S.mute ? 'Turn sound on' : 'Mute all sound'; b.replaceChildren(icon(S.mute ? 'mute' : 'sound')); b.title = t; b.setAttribute('aria-label',t); };
  draw(); b.redraw = draw; b.classList.add('mutebtn'); return b;
}
function quit() {
  modal({title:'QUIT THIS MATCH?',body:h('p',{},'The match ends with no winner and is not recorded.'),
    actions:[{label:'KEEP PLAYING',cls:'green'},{label:'QUIT',cls:'red',fn:() => { G = secrets = null; wipeSecret = null; menu(); }}]});
}

/* ================= QUESTION LOG ================= */
let cat = 'GENERAL';
function logPanel(p) {
  let ans = null; const out = {onadd:null};
  const list = h('div',{class:'list'}), chips = h('div',{class:'chips','aria-label':'Question ideas'}), score = h('div',{class:'qcount'});
  const tabs = h('div',{class:'tabs',role:'tablist','aria-label':'Question categories'}, Object.keys(STATIC_IDEAS).map(k => h('button',{type:'button',role:'tab',onclick:() => { sfx('click'); cat = k; drawChips(); chips.scrollTop = 0; }},k)));
  const input = h('input',{type:'text',maxlength:'120',placeholder:'Type a question, or pick one below','aria-label':'Question',autocomplete:'off',onkeydown:e => { if (e.key === 'Enter') add(); }});
  const mk = (v,label,cls) => h('button',{class:'btn '+cls,type:'button','aria-pressed':'false',onclick:() => { sfx('click'); setAns(ans === v ? null : v); }},label);
  const yes = mk(true,'YES','green'), no = mk(false,'NO','red');
  const setAns = v => { ans = v; yes.setAttribute('aria-pressed',v === true); no.setAttribute('aria-pressed',v === false); };
  function add() {
    const q = input.value.trim();
    if (!q) { toast('Write a question first, or pick an idea.'); input.focus(); return; }
    if (ans === null) { toast('Choose YES or NO for the answer.'); yes.focus(); return; }
    G.log.push({id:G.nextId++, round:round(), p, q, a:ans});
    input.value = ''; setAns(null); sfx('question'); draw(); list.scrollTop = list.scrollHeight; out.onadd && out.onadd();
  }
  function draw() {
    const kids = []; let r = 0;
    for (const e of G.log) {
      if (e.round !== r) { r = e.round; kids.push(h('div',{class:'r'},`ROUND ${r}`)); }
      kids.push(h('div',{class:'q'+(e.p ? ' b' : '')}, h('div',{}, h('b',{},names[e.p]+': '), e.q), h('em',{class:e.a ? '' : 'n'}, e.a ? 'YES' : 'NO'),
        h('button',{type:'button','aria-label':'Delete question',title:'Delete question',onclick:() => { G.log = G.log.filter(x => x !== e); sfx('hide'); draw(); }},'×')));
    }
    list.replaceChildren(...(kids.length ? kids : [h('div',{class:'empty'},'No questions yet. Ask one out loud, then record the answer here.')]));
    score.replaceChildren(...[0,1].map(i => h('span',{class:i ? 'b' : ''}, names[i]+' ', h('b',{},String(G.log.filter(e => e.p === i).length)))));
    drawChips();
  }
  function drawChips() {
    [...tabs.children].forEach(t => t.setAttribute('aria-selected',t.textContent === cat));
    const asked = new Set(G.log.filter(e => e.p === p).map(e => e.q.toLowerCase())), left = G.order.filter(c => !G.off[p].has(c.id));
    chips.replaceChildren(...ideas()[cat].map(([s,q,test]) => {
      const used = asked.has(q.toLowerCase()), a = new Set(left.map(test)), flat = left.length > 1 && a.size === 1 && !a.has(null);
      return h('button',{type:'button',title:used ? 'You already asked this' : flat ? `${q} Everyone left on your board has the same answer.` : q,class:used ? 'used' : flat ? 'flat' : '',
        onclick:() => { sfx('click'); input.value = q; yes.focus({preventScroll:true}); }},s);
    }));
  }
  draw(); requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  out.refresh = drawChips;
  out.draft = () => input.value.trim() !== '';
  out.el = h('div',{class:'log panel'}, h('h3',{},'QUESTION LOG'), score, list, input, h('div',{class:'ans'}, yes, no, btn('ADD','cyan',add)), tabs, chips);
  return out;
}

/* ================= GUESSING ================= */
function guess(p, keep) {
  let sel = keep || null;
  const lockIn = btn('CHOOSE A CHARACTER','pink',() => confirmGuess(p, sel));
  const mark = () => { cards.forEach((el,i) => { const on = G.order[i].id === sel; el.classList.toggle('sel',on); el.setAttribute('aria-pressed',on); }); lockIn.disabled = !sel; lockIn.textContent = sel ? `GUESS ${byId[sel].name.toUpperCase()}` : 'CHOOSE A CHARACTER'; };
  const cards = G.order.map(c => { const el = card(c,'button',{type:'button','aria-label':c.name,class:G.off[p].has(c.id) ? 'off' : '',onclick:() => { sfx('click'); sel = c.id; mark(); }}); return el; });
  mark();
  modal({title:`WHO IS ${names[1-p]}'S CHARACTER?`,size:'wide',body:h('div',{class:'pick'},cards)});
  modalEl.firstChild.append(h('div',{class:'foot'}, btn('CANCEL','ghost',() => closeModal()), lockIn));
}
function confirmGuess(p, id) {
  const c = byId[id];
  modal({title:'IS THIS YOUR FINAL ANSWER?',cls:'final',body:h('div',{}, card(c), h('p',{},`If ${c.name} is wrong, you lose the game immediately.`)),
    actions:[{label:'GO BACK',fn:() => guess(p, id)},{label:'LOCK IT IN',cls:'pink',fn:() => resolveGuess(p, id)}]});
}
function resolveGuess(p, id) {
  const c = byId[id], right = secrets[1-p] === id, winner = right ? p : 1 - p;
  if (remaining(p) === 2) G.two[p] = true;
  G.live = false; closeModal(true); audio.muffle(true); sfx('suspense');
  const head = h('h2',{},`${names[p]} SAYS...`), box = h('div',{class:'sus'}, head, h('div',{class:'spot'},photo(c)), h('div',{class:'nm'},c.name));
  screenEl.replaceChildren(h('div',{class:'center'},box));
  setTimeout(() => {
    box.classList.add(right ? 'good' : 'bad'); head.className = 'verdict '+(right ? 'good' : 'bad');
    head.textContent = right ? 'CORRECT!' : 'WRONG GUESS!'; sfx(right ? 'correct' : 'wrong');
    if (right) confetti(60);
    setTimeout(() => finish(p, id, right, winner), right ? 1500 : 2100);
  }, 2650);
}

/* ================= RESULT ================= */
const ACH = [
  {id:'first',name:'FIRST BLOOD',desc:'Eliminate your first character.',ic:'bolt'},
  {id:'detective',name:'DETECTIVE',desc:'Win with a correct guess after logging fewer than 5 questions.',ic:'eye'},
  {id:'perfect',name:'PERFECT READ',desc:'Win by naming the right character.',ic:'target'},
  {id:'comeback',name:'COMEBACK',desc:'Win after your own board was down to 2 characters.',ic:'star'}
];
function unlock(id, p) {
  const got = store.get('ach',{}); if (got[id]) return;
  got[id] = {by:names[p], at:Date.now()}; store.set('ach',got);
  const a = ACH.find(x => x.id === id); sfx('achievement');
  toast(`${a.name}: ${names[p]}`,{title:'ACHIEVEMENT UNLOCKED',gold:true,icon:a.ic,ms:4200});
}
function finish(p, guessId, right, winner) {
  const rounds = round(), qs = G.log.length, mine = G.log.filter(e => e.p === winner).length, two = G.two[winner];
  const asked = [0,1].map(i => G.log.filter(e => e.p === i).length); session[winner]++;
  const hist = store.get('history',[]); hist.unshift({w:names[winner],l:names[1-winner],rounds,qs,wq:mine,secs:Math.round((Date.now()-G.at)/1000),ok:right,at:Date.now()}); store.set('history',hist.slice(0,500));
  lastPair = [...secrets]; const finalS = secrets.map(id => byId[id]); G = null; secrets = null;
  theme(winner); audio.muffle(false); sfx('victory');
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'win'},
    h('div',{class:'lbl'},'WINNER'), h('h1',{},names[winner]),
    h('p',{}, right ? `${names[p]} guessed ${byId[guessId].name}. Correct!` : `WRONG GUESS! ${names[p]} said ${byId[guessId].name}, so ${names[winner]} wins.`),
    h('div',{class:'reveal'}, finalS.map((c,i) => h('figure',{}, h('figcaption',{style:`color:${i ? '#ff86bf' : '#7db2ff'}`},`${names[i]}'S SECRET`), card(c)))),
    h('div',{class:'stats'}, [['ROUNDS',rounds],[`${names[0]} ASKED`,asked[0]],[`${names[1]} ASKED`,asked[1]],[`${names[0]} VS ${names[1]}`,`${session[0]} - ${session[1]}`]].map(([l,v]) => h('div',{class:'panel'}, h('b',{},String(v)), l))),
    h('div',{class:'row'}, btn('REMATCH','me big',newMatch), btn('NEW GAME','purple big',newGame), btn('MAIN MENU','ghost big',menu)))));
  confetti(190);
  if (right) { setTimeout(() => unlock('perfect',winner),900); if (mine > 0 && mine < 5) setTimeout(() => unlock('detective',winner),1500); }
  if (two) setTimeout(() => unlock('comeback',winner),2100);
}

/* ================= NAMES / NEW GAME ================= */
function nameInputs() {
  const ins = names.map((n,i) => h('input',{type:'text',maxlength:'12',value:n,autocomplete:'off',spellcheck:'false'}));
  return {el:h('div',{class:'names'}, ins.map((e,i) => h('label',{},`PLAYER ${i+1}`,e))),
    save() {
      const v = ins.map((e,i) => e.value.trim().toUpperCase().slice(0,12) || ['CRISTIAN','PAIGE'][i]);
      if (v[0] === v[1]) v[1] = v[1].slice(0,10) + ' 2';
      if (v.join('|') !== names.join('|')) session = [0,0];
      names = v; store.set('names',names);
    }};
}
function newGame() {
  const n = nameInputs();
  modal({title:'NEW GAME',body:h('div',{}, h('p',{},'Change the names if you like. The score between you goes back to 0 - 0.'), n.el),
    actions:[{label:'CANCEL'},{label:'START GAME',cls:'pink',fn:() => { n.save(); session = [0,0]; newMatch(); }}]});
}

/* ================= MENU ================= */
let wallTimer;
function menu() {
  closeModal(true); document.body.classList.remove('p1','p2'); audio.muffle(false); confetti.stop(); clearInterval(wallTimer);
  netStop(); setUrl(null); setCast(activeRoster());
  const nameIn = h('input',{type:'text',maxlength:'12',value:netName || 'CRISTIAN',autocomplete:'off',spellcheck:'false'});
  const myName = () => { const v = nameIn.value.trim().toUpperCase().slice(0,12) || 'CRISTIAN'; netName = v; store.set('netName',v); return v; };
  nameIn.addEventListener('change',myName);
  const resume = store.get('room',null);
  const wall = boardOrder().map(c => card(c));
  const missing = TOTAL - photoCount();
  screenEl.replaceChildren(h('div',{class:'menu'},
    h('section',{}, h('h1',{},'GUESS',h('br'),'WHO',h('span',{},'?')), h('h2',{},'ARCADE ONLINE'), h('p',{class:'tag'},`${TOTAL} ICONS. 2 PLAYERS. 1 WINNER.`),
      h('div',{class:'names one'}, h('label',{},'YOUR NAME',nameIn)),
      h('div',{class:'mbtns'},
        btn('CREATE GAME','pink big',() => netCreate(myName())),
        btn('JOIN GAME','cyan big',() => { myName(); netJoinPrompt(); }),
        typeof resume === 'string' && btn(`RESUME ROOM ${resume}`,'purple wide',() => { myName(); enterRoom(resume); }),
        btn('HOW TO PLAY','',howTo,'help'), btn('SETTINGS','',settings,'gear'),
        btn('HALL OF FAME','purple',hall,'cup'), btn('PHOTO BOOTH','purple',photoBooth,'cam'),
        btn('CHARACTER EDITOR','cyan',rosterEditor,'grid'), btn('SAME-SCREEN MODE','ghost',newGame))),
    h('section',{class:'wall',style:`--wr:${Math.ceil(TOTAL/6)}`}, wall,
      missing > 0 && h('div',{class:'wallnote panel'}, h('span',{}, h('b',{},`${TOTAL - missing} of ${TOTAL} photos added.`),' Add them in the CHARACTER EDITOR (shared) or the PHOTO BOOTH (this browser only).'), btn('ADD PHOTOS','cyan sm',rosterEditor)))));
  // when the latest roster arrives from the server, show it
  const shown = JSON.stringify(CAST.map(c => [c.id, c.name, c.photo_path, c.profession, c.country]));
  rosterHook = () => { if (!wall[0] || !wall[0].isConnected) { rosterHook = null; return; } if (JSON.stringify(activeRoster().map(c => [c.id, c.name, c.photo_path, c.profession, c.country])) !== shown && !document.activeElement.matches('input')) menu(); };
  // Two fighting-game cursors wander over the roster (before any secrets exist).
  let at = [0,5];
  const hop = () => {
    if (!wall[0].isConnected) return clearInterval(wallTimer);
    at = at.map(() => Math.floor(Math.random()*TOTAL)); if (at[0] === at[1]) at[1] = (at[1]+7) % TOTAL;
    wall.forEach((w,i) => { w.classList.toggle('c1',i === at[0]); w.classList.toggle('c2',i === at[1]); w.querySelector('.cur')?.remove(); });
    at.forEach((i,k) => wall[i].append(h('span',{class:'cur'},`${k+1}P`)));
  };
  hop(); if (!reduced) wallTimer = setInterval(hop,1100);
}
function howTo() {
  const li = (b,t) => h('li',{}, h('b',{},b+' '), t);
  modal({title:'HOW TO PLAY',size:'mid',body:h('div',{}, h('ol',{class:'how'},
    li('Create or join a room.','One player presses CREATE GAME and sends the invitation link. The other opens it. Both press I\'M READY.'),
    li('Meet your character.','Each player reveals and memorises their own secret character on their own screen, then presses HIDE & CONTINUE.'),
    li('Ask one question.','On your turn, type a YES or NO question and press ASK. Your opponent answers with YES or NO, and then it is their turn.'),
    li('Cross people out.','Click a card to eliminate it. Click again to bring it back. Your board is separate from your opponent\'s. The small i on a card shows facts about that person.'),
    li('Your board is private.','Your crossed-out characters are saved on the server and only you can see them. You can cross people out at any time.'),
    li('Make your guess.','When you are sure, press MAKE YOUR GUESS. Get it right and you win. Get it wrong and you lose on the spot.')),
    h('p',{class:'note'},'Playing on one computer instead? SAME-SCREEN MODE on the main menu is the original pass-the-controls game. If you share your screen on Discord, viewers see your secret when you reveal it.')),
    actions:[{label:'GOT IT',cls:'pink'}]});
}

/* ================= SETTINGS ================= */
function settings() {
  const toggle = (k, label, hint, inv) => {
    const b = h('button',{class:'tog',type:'button',role:'switch','aria-label':label,onclick:() => { S[k] = !S[k]; applySettings(); draw(); sfx('click'); document.querySelectorAll('.mutebtn').forEach(m => m.redraw()); }});
    const draw = () => { b.setAttribute('aria-checked',S[k]); b.textContent = S[k] ? 'ON' : 'OFF'; };
    draw(); return h('div',{class:'set'}, h('div',{},label,hint && h('small',{},hint)), b);
  };
  const slider = (k, label, test) => {
    const o = h('output',{}), r = h('input',{type:'range',min:'0',max:'100','aria-label':label,oninput:() => { S[k] = +r.value; applySettings(); draw(); },onchange:() => test && sfx('question')});
    const draw = () => { r.style.setProperty('--v',S[k]+'%'); o.textContent = S[k]; };
    r.value = S[k]; draw(); return h('div',{class:'set'}, h('div',{},label), h('div',{class:'vol'},r,o));
  };
  modal({title:'SETTINGS',body:h('div',{},
    toggle('mute','Master mute','Silences everything'),
    toggle('musicOn','Music'), slider('music','Music volume'),
    toggle('sfxOn','Sound effects'), slider('sfx','Sound effects volume',true),
    toggle('facts','Facts on cards','Job, country and age under each name'),
    toggle('crt','CRT scanlines')),
    actions:[{label:'DONE',cls:'pink'}]});
}

/* ================= HALL OF FAME ================= */
const clock = s => `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
function statsBlock(hist) {
  if (!hist.length) return null;
  const avg = l => (l.reduce((a,m) => a + m.qs,0) / l.length).toFixed(1).replace('.0','');
  const people = [...new Set(hist.flatMap(m => [m.w,m.l]))].map(n => ({n, w:hist.filter(m => m.w === n), p:hist.filter(m => m.w === n || m.l === n).length})).sort((a,b) => b.w.length - a.w.length);
  const fast = hist.filter(m => m.ok).sort((a,b) => a.rounds - b.rounds || (a.secs ?? 1e9) - (b.secs ?? 1e9))[0];
  const box = (v,l) => h('div',{class:'panel'}, h('b',{},String(v)), l);
  return h('div',{}, h('div',{class:'stats left'}, box(hist.length,'MATCHES PLAYED'), box(avg(hist),'AVG. QUESTIONS PER VICTORY'),
      box(fast ? plural(fast.rounds,'ROUND').toUpperCase() : '-', fast ? `FASTEST VICTORY: ${fast.w}${fast.secs != null ? ` IN ${clock(fast.secs)}` : ''}` : 'FASTEST VICTORY')),
    h('table',{class:'ppl'}, h('thead',{},h('tr',{},['PLAYER','WINS','PLAYED','AVG. QUESTIONS WHEN WINNING'].map(x => h('th',{},x)))),
      h('tbody',{}, people.slice(0,8).map(x => h('tr',{}, [h('b',{},x.n),x.w.length,x.p,x.w.length ? avg(x.w) : '-'].map(v => h('td',{},v instanceof Node ? v : String(v))))))));
}
function hall() {
  const got = store.get('ach',{}), hist = store.get('history',[]);
  const date = t => new Date(t).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
  modal({title:'HALL OF FAME',size:'mid',body:h('div',{}, statsBlock(hist),
    h('div',{class:'achs'}, ACH.map(a => h('div',{class:'ach'+(got[a.id] ? ' on' : '')}, icon(a.ic), h('div',{}, h('b',{},a.name), a.desc, got[a.id] && h('div',{style:'color:#ffd84a'},`Unlocked by ${got[a.id].by}`))))),
    hist.length ? h('table',{}, h('thead',{},h('tr',{}, ['WINNER','BEAT','ROUNDS','QUESTIONS','HOW','DATE'].map(x => h('th',{},x)))),
      h('tbody',{}, hist.slice(0,50).map(m => h('tr',{}, [h('b',{},m.w),m.l,m.rounds,m.qs,m.ok ? 'Correct guess' : 'Rival guessed wrong',date(m.at)].map(x => h('td',{},x instanceof Node ? x : String(x)))))))
      : h('p',{},'No matches yet. Finish a game and it will be listed here.')),
    actions:[hist.length && {label:'CLEAR HISTORY',cls:'red',fn:() => modal({title:'CLEAR MATCH HISTORY?',body:h('p',{},'This deletes every recorded match on this computer. Achievements stay.'),actions:[{label:'GO BACK',fn:hall},{label:'CLEAR',cls:'red',fn:() => { store.del('history'); hall(); }}]})},{label:'CLOSE',cls:'pink'}].filter(Boolean)});
}

/* ================= PHOTO BOOTH ================= */
const originals = {};         // full-size images from this visit, so crops can be readjusted
function photoBooth() {
  const OUT = 512; let cur = (CAST.find(c => !photos[c.id]) || CAST[0]).id, ed = null, timer, dirty = null;
  const cv = h('canvas',{width:OUT,height:OUT}), ctx = cv.getContext('2d');
  const title = h('h3',{}), zoom = h('input',{type:'range',min:'100',max:'400','aria-label':'Zoom',oninput:() => { if (!ed) return; const k = +zoom.value/100/ed.z; ed.x = OUT/2 - (OUT/2 - ed.x)*k; ed.y = OUT/2 - (OUT/2 - ed.y)*k; ed.z = +zoom.value/100; draw(true); }});
  const pick = h('input',{type:'file',accept:'image/*,.js',multiple:true,hidden:true,onchange:() => { take([...pick.files]); pick.value = ''; }});
  const over = h('div',{class:'crop'},cv), status = h('p',{});
  const slots = h('div',{class:'slots'});
  const clearB = btn('REMOVE PHOTO','red sm',() => { store.del('photo.'+cur); delete originals[cur]; resolvePhoto(cur); select(cur); });
  const base = () => Math.max(OUT/ed.img.width, OUT/ed.img.height);
  function draw(save) {
    over.querySelector('.photo')?.remove(); zoom.disabled = !ed; clearB.disabled = !booth(cur);
    if (!ed) { ctx.clearRect(0,0,OUT,OUT); over.append(photo(byId[cur])); return; }   // file photos are shown, never drawn: drawing one would lock the canvas
    const s = base()*ed.z, w = ed.img.width*s, hh = ed.img.height*s;
    ed.x = Math.min(0,Math.max(OUT-w,ed.x)); ed.y = Math.min(0,Math.max(OUT-hh,ed.y));
    zoom.style.setProperty('--v',(ed.z-1)/3*100+'%');
    ctx.fillStyle = '#131a4a'; ctx.fillRect(0,0,OUT,OUT); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(ed.img,ed.x,ed.y,w,hh);
    if (save) { dirty = cur; clearTimeout(timer); timer = setTimeout(commit,150); }
  }
  function commit() { clearTimeout(timer); if (!ed || !dirty) return; save(dirty, cv.toDataURL('image/jpeg',.86)); dirty = null; grid(); clearB.disabled = !booth(cur); }
  function save(id, url) { if (!store.set('photo.'+id,url)) toast('This browser has no room left for photos. Save a photo pack instead.'); resolvePhoto(id); }
  function fit(img) { const k = Math.max(OUT/img.width,OUT/img.height); return {img, z:1, x:(OUT-img.width*k)/2, y:(OUT-img.height*k)*.18}; }
  function select(id) {
    commit(); cur = id; const c = byId[id]; title.textContent = c.name; ed = null; zoom.value = 100;
    if (originals[id]) { ed = originals[id]; zoom.value = ed.z*100; draw(); }
    else {
      draw();
      if (photos[id] && photos[id].startsWith('data:')) { const i = new Image(); i.onload = () => { if (cur === id && !ed) { ed = fit(i); draw(); } }; i.src = photos[id]; }
    }
    grid();
  }
  function grid() {
    const n = photoCount(); status.textContent = n === TOTAL ? `All ${TOTAL} photos are in. Ready to play!` : `${n} of ${TOTAL} photos added.`;
    const keepY = slots.scrollTop;
    slots.replaceChildren(...CAST.map(c => {
      const el = card(c,'button',{type:'button','aria-label':`${c.name}${photos[c.id] ? ', photo added' : ', photo missing'}`,class:(c.id === cur ? 'sel ' : '')+(photos[c.id] ? 'has' : ''),onclick:() => { sfx('click'); select(c.id); },
        ondragover:e => { e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); }, ondragleave:() => el.classList.remove('drop'),
        ondrop:e => { e.preventDefault(); e.stopPropagation(); el.classList.remove('drop'); box.classList.remove('drop'); dropOn(e,c.id); }});
      return el;
    }));
    slots.scrollTop = keepY; const on = slots.querySelector('.sel'); if (on && (on.offsetTop < slots.scrollTop || on.offsetTop + on.offsetHeight > slots.scrollTop + slots.clientHeight)) slots.scrollTop = on.offsetTop - 60;
  }
  const readImg = f => new Promise((ok,no) => { const u = URL.createObjectURL(f), i = new Image(); i.onload = () => ok(i); i.onerror = () => { URL.revokeObjectURL(u); no(); }; i.src = u; });
  async function put(id, file) {
    let img; try { img = await readImg(file); } catch { toast(`${file.name || 'That file'} could not be opened as an image.`); return false; }
    select(id); ed = originals[id] = fit(img); zoom.value = 100; draw(true); commit(); return true;
  }
  async function take(files, id) {
    const packs = files.filter(f => /\.js$/i.test(f.name)); for (const f of packs) await importPack(f);
    files = files.filter(f => !packs.includes(f)); if (!files.length) return;
    if (files.length === 1) { if (await put(id || cur, files[0])) { sfx('reveal'); } return; }
    let lost = [];
    for (const f of files) {
      const n = f.name.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
      const hit = CAST.find(c => n.includes(c.id)) || CAST.find(c => c.key.some(k => n.includes(k)));
      if (!hit || !(await put(hit.id,f))) lost.push(f.name);
    }
    sfx('reveal'); toast(lost.length ? `Could not match: ${lost.slice(0,3).join(', ')}${lost.length > 3 ? ` and ${lost.length-3} more` : ''}. Put the person's name in the file name.` : `${plural(files.length,'photo')} added.`,{ms:5200});
  }
  function dropOn(e, id) {
    const fs = [...e.dataTransfer.files];
    if (fs.length) take(fs,id); else toast('That site only shared a link. Right-click the picture, choose Copy image, then press Ctrl+V here.',{ms:5200});
  }
  async function importPack(f) {
    try {
      const t = await f.text(), d = JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1)); let n = 0;
      for (const c of CAST) if (okImg(d[c.id])) { delete originals[c.id]; save(c.id,d[c.id]); n++; }
      if (!n) throw 0; select(cur); toast(`${plural(n,'photo')} loaded from the pack.`);
    } catch { toast('That file is not a Guess Who photo pack.'); }
  }
  function exportPack() {
    commit(); const d = {}; CAST.forEach(c => { const s = booth(c.id) || packed(c.id); if (s) d[c.id] = s; });
    if (!Object.keys(d).length) return toast('Add at least one photo first.');
    const a = h('a',{href:URL.createObjectURL(new Blob([`window.GW_PHOTO_PACK=${JSON.stringify(d)};\n`],{type:'text/javascript'})),download:'photo-pack.js'});
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href),4000); toast('Saved photo-pack.js. Put it in assets/images to keep the photos with the game folder.',{ms:6000});
  }
  const onPaste = e => {
    const f = [...e.clipboardData.items].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean)[0];
    if (f) { e.preventDefault(); take([f]); } else toast('No image on the clipboard. Right-click a picture and choose Copy image.');
  };
  // drag to reposition
  let drag = null;
  cv.addEventListener('pointerdown',e => { if (ed) { drag = {x:e.clientX,y:e.clientY,ox:ed.x,oy:ed.y}; cv.setPointerCapture(e.pointerId); } });
  cv.addEventListener('pointermove',e => { if (drag && ed) { const k = OUT/cv.clientWidth; ed.x = drag.ox+(e.clientX-drag.x)*k; ed.y = drag.oy+(e.clientY-drag.y)*k; draw(true); } });
  cv.addEventListener('pointerup',() => { drag = null; });
  cv.addEventListener('wheel',e => { if (!ed) return; e.preventDefault(); zoom.value = +zoom.value - Math.sign(e.deltaY)*8; zoom.dispatchEvent(new Event('input')); },{passive:false});

  document.addEventListener('paste',onPaste);
  const box = modal({title:'PHOTO BOOTH',size:'wide',onclose:() => { commit(); document.removeEventListener('paste',onPaste); menu(); },body:h('div',{class:'booth'},
    h('div',{}, h('p',{}, 'Pick a person, copy a photo of them from any website (right-click, Copy image), then press ', h('kbd',{},'Ctrl'),' + ',h('kbd',{},'V'),'. You can also drop image files here.'), slots),
    h('div',{class:'ed'}, title, over, h('label',{},'Zoom (drag the photo to move it)',zoom), btn('CHOOSE FILES','cyan sm',() => pick.click()), btn('NEXT MISSING','purple sm',() => { commit(); const i = CAST.indexOf(byId[cur]), n = [...CAST.slice(i+1),...CAST.slice(0,i+1)].find(c => !photos[c.id]); n ? select(n.id) : toast(`All ${TOTAL} photos are in.`); }), clearB, status, pick)),
    actions:[{label:'SAVE PHOTO PACK',keep:true,fn:exportPack},{label:'DONE',cls:'pink'}]});
  box.addEventListener('dragover',e => { e.preventDefault(); box.classList.add('drop'); });
  box.addEventListener('dragleave',e => { if (e.target === box) box.classList.remove('drop'); });
  box.addEventListener('drop',e => { e.preventDefault(); box.classList.remove('drop'); dropOn(e); });
  select(cur);
}
// A file dropped outside the booth must not navigate away from the game.
for (const t of ['dragover','drop']) addEventListener(t, e => e.preventDefault());

/* =====================================================================
   ONLINE MULTIPLAYER (Supabase)
   The server decides everything: rooms, turns, answers, guesses.
   This browser holds only the public match data and its OWN board.
   The player's secret character is fetched only when they press REVEAL
   and is dropped from memory again when they press HIDE.
   ===================================================================== */
const NET = {sb:null, cfg:undefined, cfgError:null, user:null};
const ERR = {
  NOT_CONFIGURED:'Online play is not set up yet. The README explains the two free accounts it needs.',
  ANON_DISABLED:'Anonymous sign-ins are turned off in Supabase. Turn them on under Authentication > Sign In / Providers.',
  SIGNIN_FAILED:'Could not sign in to the game server. Check your connection and try again.',
  NETWORK:'Could not reach the game server. Check your connection.',
  ROOM_NOT_FOUND:'There is no room with that code. Check it and try again.',
  ROOM_FULL:'That room already has two players.', ROOM_CLOSED:'That room has been closed.',
  ROOM_EXPIRED:'That invitation has expired. Ask for a new one.', NOT_IN_ROOM:'You are no longer in that room.',
  NOT_YOUR_TURN:'It is not your turn.', QUESTION_PENDING:'A question is still waiting for its answer.',
  NO_ACTIVE_MATCH:'There is no match running right now.', TOO_MANY_ROOMS:'Too many rooms created. Wait a while and try again.',
  NAME_REQUIRED:'Enter your name first.', OPPONENT_STILL_CONNECTED:'Your opponent was seen recently, so you cannot claim the win yet.',
  WAITING_FOR_OPPONENT:'Wait for your opponent to join first.',
  NOT_EDITOR:'Only editors can change the roster. Unlock editing with the editor code first.', NOT_OWNER:'Only an owner can do that.',
  CHANGED_ELSEWHERE:'Someone else saved this character after you opened it.', BAD_FIELD:'One of the fields is not valid.',
  BAD_PHOTO:'The photo could not be attached. Nothing was saved.', PHOTO_UPLOAD:'The photo could not be uploaded. Nothing was saved and the previous photo is unchanged.',
  ROSTER_TOO_SMALL:'The roster needs at least 2 active characters.', NO_DEFAULT:'This character has no original version to go back to.',
  WRONG_CODE:'That editor code is not right.', EDITOR_CODE_NOT_SET:'No editor code exists yet. Create one in Supabase (see the README).',
  TOO_MANY_ATTEMPTS:'Too many wrong codes. Try again in an hour.', ID_TAKEN:'A character with that name was just added. Try again.', NO_SUCH_CHARACTER:'That character no longer exists.', TRY_AGAIN:'Something went wrong. Try again.'
};
class NetError extends Error { constructor(code) { super(ERR[code] || ERR.TRY_AGAIN); this.code = code; } }
const errText = e => (e && e.message) || ERR.TRY_AGAIN;

async function netConfig() {
  if (NET.cfg !== undefined) return NET.cfg;
  const w = window.GW_CONFIG || {}; let c = null;
  if (w.supabaseUrl && w.supabaseKey) c = w;
  else if (location.protocol.startsWith('http')) {
    try { const r = await fetch('/api/config',{cache:'no-store'}); if (r.ok) { const j = await r.json(); if (j.supabaseUrl && j.supabaseKey) c = j; else if (j.error) NET.cfgError = j.error; } } catch {}
  }
  NET.cfg = c; return c;
}
async function netClient() {
  if (NET.sb && NET.user) return NET.sb;
  const c = await netConfig();
  if (!c || !window.supabase) throw new NetError('NOT_CONFIGURED');
  if (!NET.sb) NET.sb = window.supabase.createClient(c.supabaseUrl, c.supabaseKey, {auth:{persistSession:true, autoRefreshToken:true, storageKey:'gw-online-auth'}});
  let session = null;
  try { session = (await NET.sb.auth.getSession()).data.session; } catch {}
  if (!session) {
    const {data, error} = await NET.sb.auth.signInAnonymously();
    if (error) throw new NetError(/anonymous/i.test(error.message || '') ? 'ANON_DISABLED' : /fetch|network/i.test(error.message || '') ? 'NETWORK' : 'SIGNIN_FAILED');
    session = data.session;
  }
  NET.user = session.user.id;
  return NET.sb;
}
async function rpc(fn, args) {
  const sb = await netClient();
  let res;
  try { res = await sb.rpc(fn, args); } catch { throw new NetError('NETWORK'); }
  if (res.error) {
    const m = String(res.error.message || '').match(/GW:([A-Z_]+)(?::(\w+))?/);
    const e = new NetError(m ? m[1] : /fetch|network|Failed/i.test(res.error.message || '') || !res.error.code ? 'NETWORK' : 'TRY_AGAIN');
    if (m && m[2]) e.detail = m[2];
    throw e;
  }
  return res.data;
}
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const roomFromUrl = () => {
  const m = location.pathname.match(/^\/room\/([A-Za-z]{3,8}-[A-Za-z2-9]{4})\/?$/) || location.search.match(/[?&]room=([A-Za-z]{3,8}-[A-Za-z2-9]{4})/);
  return m ? m[1].toUpperCase() : null;
};
const setUrl = code => { if (location.protocol.startsWith('http')) history.replaceState(null, '', code ? `/room/${code}` : '/'); };
const inviteLink = code => location.protocol.startsWith('http') ? `${location.origin}/room/${code}` : `?room=${code}`;
let netName = store.get('netName', null);
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); sfx('coin'); toast(`${what} copied.`); }
  catch { modal({title:'COPY THIS',body:h('div',{}, h('p',{},'Your browser blocked copying. Select it and copy it yourself:'), h('input',{type:'text',value:text,readonly:true,onfocus:e => e.target.select()})),actions:[{label:'DONE',cls:'pink'}]}); }
}

/* ---------- room session ---------- */
let R = null;   // {code, id, st, v, chan, online:Set, rt, fails, view, off, seq, ...}
function seatName(st, seat) { const p = (st.players || []).find(x => x.seat === seat); return p ? p.name : `PLAYER ${seat}`; }
const oppSeat = () => 3 - R.st.me;
const mySeatIdx = () => R.st.me - 1;

async function enterRoom(code, opts = {}) {
  closeModal(true); clearInterval(wallTimer);
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'netwait'}, h('div',{class:'loader'}, [0,1,2,3].map(() => h('i'))), h('p',{class:'px'},'CONNECTING...'))));
  let st;
  try { st = await rpc('gw_get_state',{p_code:code}); }
  catch (e) { return netFail(e, code); }
  if (!st.member) return joinScreen(st.room);
  netStart(st);
}
function netFail(e, code) {
  if (e.code === 'ROOM_NOT_FOUND' || e.code === 'NOT_IN_ROOM') { if (store.get('room') === code) store.del('room'); }
  setUrl(null);
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'netmsg panel'},
    h('h2',{}, e.code === 'NOT_CONFIGURED' ? 'ONLINE NOT SET UP' : 'CANNOT OPEN ROOM'), h('p',{}, errText(e)),
    NET.cfgError && h('p',{class:'warn'}, NET.cfgError),
    h('div',{class:'row'}, code && e.code === 'NETWORK' && btn('TRY AGAIN','pink',() => enterRoom(code)), btn('MAIN MENU','ghost',menu)))));
}
function joinScreen(room) {
  setUrl(room.code);
  if (!room.open) return netFail(new NetError(room.status === 'closed' ? 'ROOM_CLOSED' : 'ROOM_FULL'), room.code);
  const input = h('input',{type:'text',maxlength:'12',value:netName || 'PAIGE',autocomplete:'off',spellcheck:'false','aria-label':'Your name'});
  const go = btn('JOIN GAME','pink big',async () => {
    go.disabled = true; netName = input.value.trim().toUpperCase().slice(0,12) || 'PAIGE'; store.set('netName',netName);
    try { await rpc('gw_join_room',{p_code:room.code, p_name:netName}); store.set('room',room.code); enterRoom(room.code); }
    catch (e) { go.disabled = false; toast(errText(e),{ms:5000}); if (['ROOM_FULL','ROOM_CLOSED','ROOM_EXPIRED','ROOM_NOT_FOUND'].includes(e.code)) netFail(e, room.code); }
  });
  input.addEventListener('keydown',e => { if (e.key === 'Enter') go.click(); });
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'netcard panel'},
    h('div',{class:'lbl'},'YOU ARE INVITED'), h('h1',{},`${room.host || 'PLAYER 1'}'S ROOM`),
    h('div',{class:'code'}, room.code),
    h('label',{class:'nl'},'YOUR NAME', input), go,
    h('div',{class:'row'}, btn('MAIN MENU','ghost sm',() => { setUrl(null); menu(); })))));
  input.focus(); input.select();
}

function netStart(st) {
  netStop();
  R = {code:st.room.code, id:st.room.id, st, v:-1, online:new Set(), rt:'CONNECTING', fails:0, failSince:0, view:null, off:new Set(), seq:0, unsent:false, intro:{}, prevPhase:null};
  store.set('room', R.code); setUrl(R.code);
  apply(st, true);
  connectRealtime();
  schedule(0);
  addEventListener('online', wake); addEventListener('focus', wake); document.addEventListener('visibilitychange', wake);
}
function netStop() {
  if (!R) return;
  clearTimeout(R.timer); clearTimeout(R.saveTimer);
  try { R.chan && NET.sb.removeChannel(R.chan); } catch {}
  removeEventListener('online', wake); removeEventListener('focus', wake); document.removeEventListener('visibilitychange', wake);
  $('#netbar')?.remove(); R = null; wipeSecret = null;
}
function wake() { if (R && !document.hidden) schedule(0); }

/* ---------- live updates ---------- */
async function connectRealtime() {
  const sb = NET.sb, me = R.st.me;
  try { await sb.realtime.setAuth(); } catch {}
  const ch = sb.channel(`gw-room:${R.id}`, {config:{private:true, presence:{key:`seat${me}`}}});
  ch.on('broadcast',{event:'changed'}, msg => { if (R && R.chan === ch && msg.payload && msg.payload.v !== R.v) schedule(0); })
    .on('presence',{event:'sync'}, () => {
      if (!R || R.chan !== ch) return;
      const was = R.online.has(3 - me);
      R.online = new Set(Object.values(ch.presenceState()).flat().map(m => m.seat));
      const now = R.online.has(3 - me);
      if (was !== now && R.st.players.length === 2) { toast(now ? `${seatName(R.st, 3 - me)} is connected.` : `${seatName(R.st, 3 - me)} lost connection.`); if (!now) schedule(4000); }
      drawConn();
    })
    .subscribe(async status => {
      if (!R || R.chan !== ch) return;
      R.rt = status;
      if (status === 'SUBSCRIBED') { try { await ch.track({seat:me}); } catch {} schedule(0); }
      drawConn();
    });
  R.chan = ch;
}
// Polling is the safety net: fast while live updates are down, slow while they work.
function schedule(ms) {
  if (!R) return; clearTimeout(R.timer);
  R.timer = setTimeout(syncNow, ms ?? (R.rt === 'SUBSCRIBED' && !R.fails ? 10000 : 2500));
}
async function syncNow() {
  if (!R) return; const r0 = R;
  try {
    const d = await rpc('gw_sync',{p_room:R.id, p_version:R.v});
    if (R !== r0) return;
    if (R.fails) toast('Connection restored.');
    R.fails = 0; R.failSince = 0;
    if (d.game) apply(d);
    else { const o = R.st.players.find(p => p.seat === oppSeat()); if (o) { o.seen_secs = d.opp_seen_secs; o.left = d.opp_left; } }
  } catch (e) {
    if (R !== r0) return;
    if (e.code === 'NOT_IN_ROOM') { netStop(); store.del('room'); return netFail(e, r0.code); }
    if (!R.fails) R.failSince = Date.now(); R.fails++;
  }
  drawConn(); schedule();
}

/* ---------- connection status ---------- */
function connOf(seat) {
  if (!R) return 'DISCONNECTED';
  if (seat === R.st.me) return !navigator.onLine || (R.fails && Date.now() - R.failSince > 20000) ? 'DISCONNECTED' : R.fails || R.rt !== 'SUBSCRIBED' ? 'RECONNECTING' : 'CONNECTED';
  const p = R.st.players.find(x => x.seat === seat);
  if (!p) return 'WAITING';
  if (p.left) return 'LEFT';
  if (R.online.has(seat)) return 'CONNECTED';
  if (R.rt !== 'SUBSCRIBED' && p.seen_secs < 30) return 'CONNECTED';
  return p.seen_secs < 40 ? 'RECONNECTING' : 'DISCONNECTED';
}
function connRow(seat, mini) {
  const s = connOf(seat), p = R.st.players.find(x => x.seat === seat);
  return h('div',{class:`conn c${seat} ${s.toLowerCase()}${mini ? ' mini' : ''}`}, h('i'), !mini && h('span',{}, `P${seat}: ${p ? p.name : '...'}${seat === R.st.me ? ' (YOU)' : ''}`), h('b',{},s));
}
function drawConn() {
  if (!R) return;
  document.querySelectorAll('[data-conn]').forEach(el => el.replaceChildren(connRow(+el.dataset.conn, el.hasAttribute('data-mini'))));
  // Banner when someone is away during a match
  const ph = R.st.game.phase, opp = R.st.players.find(x => x.seat === oppSeat()), mine = connOf(R.st.me);
  let bar = $('#netbar'), msg = null, act = null;
  if (mine !== 'CONNECTED' && mine !== 'RECONNECTING' || R.fails > 1) msg = 'CONNECTION LOST. RECONNECTING...';
  else if (opp && !opp.left && ['setup','playing'].includes(ph) && connOf(oppSeat()) === 'DISCONNECTED') {
    msg = `${opp.name} HAS DISCONNECTED. WAITING FOR RECONNECTION...`;
    if (opp.seen_secs >= 300) act = btn('CLAIM THE WIN','red sm',() => modal({title:'CLAIM THE WIN?',body:h('p',{},`${opp.name} has been gone for over 5 minutes. The match will be recorded as your win.`),
      actions:[{label:'KEEP WAITING'},{label:'CLAIM THE WIN',cls:'red',fn:() => rpc('gw_claim_win',{p_room:R.id}).then(() => schedule(0)).catch(e => toast(errText(e)))}]}));
    else msg += ` (${Math.max(0, 300 - opp.seen_secs) > 60 ? Math.ceil((300 - opp.seen_secs)/60) + ' MIN' : Math.max(0,300 - opp.seen_secs) + ' S'} UNTIL YOU CAN CLAIM THE WIN)`;
  }
  if (!msg) { bar && bar.remove(); return; }
  if (!bar) { bar = h('div',{id:'netbar',role:'alert'}); document.body.append(bar); }
  bar.replaceChildren(h('span',{class:'dot'}), h('b',{},msg), act || '');
}
setInterval(() => { if (R) { R.st.players.forEach(p => { if (p.seat !== R.st.me && !R.online.has(p.seat)) p.seen_secs += 1; }); drawConn(); } }, 1000);

/* ---------- applying server state ---------- */
function apply(st, first) {
  if (!R || (st.v != null && st.v <= R.v && !first)) return;
  const old = R.st; R.st = st; R.v = st.v;
  const g = st.game, og = first ? null : old.game, me = st.me, opp = 3 - me;
  // own board: adopt the server copy unless we have newer local changes
  const setOff = ids => { const same = ids.length === R.off.size && ids.every(x => R.off.has(x)); if (!same) { R.off.clear(); ids.forEach(x => R.off.add(x)); R.dirty = true; } };
  if (st.mine && (!R.unsent && st.mine.seq >= R.seq || (og && og.match_no !== g.match_no))) { setOff(st.mine.eliminated); R.seq = st.mine.seq; R.unsent = false; }
  if (!st.mine) { setOff([]); R.seq = 0; }
  // little live notifications
  if (og) {
    const op = old.players.find(p => p.seat === opp), np = st.players.find(p => p.seat === opp);
    if (!op && np) { sfx('coin'); toast(`${np.name} joined the room!`); }
    if (np && np.left && op && !op.left) toast(`${np.name} left the room.`,{ms:5000});
    if (g.phase === 'playing' && og.phase === 'playing') {
      if (g.pending && (!og.pending || og.pending.id !== g.pending.id) && g.pending.asker_seat === opp) { sfx('question'); toast(`"${g.pending.question}"`,{title:`${seatName(st,opp)} ASKS:`,ms:6000}); }
      const last = st.questions[st.questions.length - 1];
      if (last && (!old.questions.length || old.questions[old.questions.length-1].id !== last.id) && last.asker_seat === me) { sfx(last.answer ? 'correct' : 'hide'); toast(`${seatName(st,opp)} answered ${last.answer ? 'YES' : 'NO'}.`,{title:'ANSWER',ms:4500}); }
      if (g.current_seat === me && og.current_seat !== me) sfx('turn');
    }
  }
  render();
}
function useMatchCast() {
  const snap = R.st.game.roster;
  if (snap && snap.length) { if (R.castFor !== R.st.game.match_no || CAST !== R.cast) { R.cast = snap.map(norm); R.castFor = R.st.game.match_no; setCast(R.cast); } }
  else if (R.cast !== 'latest' || CAST.some(c => !c.active)) { R.cast = 'latest'; setCast(activeRoster()); }
}
function render() {
  useMatchCast();
  const st = R.st, g = st.game, me = st.me;
  const mePl = st.players.find(p => p.seat === me);
  let key;
  if (st.room.status === 'waiting') key = 'waiting';
  else if (g.phase === 'finished') key = `finished:${g.match_no}`;
  else if (st.room.status === 'closed') key = 'closed';
  else if (g.phase === 'lobby') key = 'lobby';
  else if (g.phase === 'setup') key = `setup:${g.match_no}:${mePl && mePl.setup_done ? 'done' : 'todo'}`;
  else key = `playing:${g.match_no}`;
  if (R.view && R.view.key === key) { R.view.update && R.view.update(); drawConn(); return; }
  const prev = R.view && R.view.key; hideSecret(); closeModal(true);
  R.view = {key};
  if (key === 'waiting') waitingView();
  else if (key === 'lobby') lobbyView();
  else if (key === 'closed') closedView();
  else if (key.startsWith('setup')) {
    if (key.endsWith('todo') && !R.intro['start' + g.match_no]) { R.intro['start' + g.match_no] = 1; startingView(() => { if (R && R.view.key === key) netSetupView(); }); }
    else if (key.endsWith('todo')) netSetupView(); else lockedView();
  }
  else if (key.startsWith('playing')) {
    if (!R.intro['vs' + g.match_no] && (!prev || prev.startsWith('setup'))) { R.intro['vs' + g.match_no] = 1; netVersus(() => { if (R && R.view.key === key) netBoard(); }); }
    else netBoard();
  }
  else if (key.startsWith('finished')) netResult(!!prev && prev.startsWith('playing'));
  drawConn();
}

/* ---------- screens: waiting, lobby, closed ---------- */
const roomTools = () => h('div',{class:'tools corner'}, muteBtn(), iconBtn('gear','Settings',settings), iconBtn('help','How to play',howTo), iconBtn('door','Leave or go to the menu',leaveMenu));
function waitingView() {
  theme(0);
  const link = inviteLink(R.code);
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}), roomTools(), h('div',{class:'setin netroom'},
    h('div',{class:'sw'},'GUESS WHO? ARCADE ONLINE'),
    h('div',{class:'lbl'},'YOUR ROOM CODE'), h('div',{class:'code big'}, R.code),
    h('div',{class:'row'}, btn('COPY INVITATION LINK','pink',() => copy(link,'Invitation link'),'cam'), btn('COPY ROOM CODE','',() => copy(R.code,'Room code'))),
    h('p',{class:'ask'},'Send the link to Player 2. The match starts when they join.'),
    h('div',{class:'netwait'}, h('div',{class:'loader'}, [0,1,2,3].map(() => h('i'))), h('h1',{},'WAITING FOR PLAYER 2...')),
    h('div',{class:'connbox panel'}, h('div',{'data-conn':'1'}), h('div',{'data-conn':'2'})))));
  drawConn();
}
function lobbyView() {
  theme(mySeatIdx());
  const rows = h('div',{class:'lobby'}), readyBtn = btn('',"me big",async () => {
    readyBtn.disabled = true; const meP = R.st.players.find(p => p.seat === R.st.me);
    try { await rpc('gw_set_ready',{p_room:R.id, p_ready:!meP.ready}); sfx('coin'); } catch (e) { toast(errText(e)); }
    readyBtn.disabled = false; schedule(0);
  });
  const update = () => {
    const st = R.st, meP = st.players.find(p => p.seat === st.me);
    readyBtn.replaceChildren(meP.ready ? "NOT READY YET" : "I'M READY"); readyBtn.classList.toggle('pulse', !meP.ready);
    rows.replaceChildren(...[1,2].map(seat => { const p = st.players.find(x => x.seat === seat);
      return h('div',{class:`lrow s${seat}`}, h('div',{class:'pbadge'},`${seat}P`), h('div',{class:'ln'}, h('b',{}, p ? p.name : '...'), h('span',{},`PLAYER ${seat}${seat === st.me ? ' (YOU)' : ''}`)),
        h('div',{'data-conn':seat,'data-mini':''}), h('div',{class:'rdy'+(p && p.ready ? ' on' : '')}, p && p.ready ? 'READY' : 'NOT READY')); }));
    drawConn();
  };
  R.view.update = update;
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}), roomTools(), h('div',{class:'setin netroom'},
    h('div',{class:'sw'},'GUESS WHO? ARCADE ONLINE'), h('div',{class:'lbl'},`ROOM ${R.code}`), h('h1',{},'PLAYER LOBBY'),
    rows, h('p',{class:'ask'},'The match starts when both players are ready.'), readyBtn)));
  update();
}
function closedView() {
  const opp = R.st.players.find(p => p.seat === oppSeat());
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'netmsg panel'},
    h('h2',{}, opp && opp.left ? `${opp.name} LEFT THE ROOM` : 'THIS ROOM IS CLOSED'), h('p',{},'Create a new room to play again.'),
    h('div',{class:'row'}, btn('MAIN MENU','pink',() => { const c = R.code; netStop(); if (store.get('room') === c) store.del('room'); setUrl(null); menu(); })))));
  drawConn();
}
function leaveMenu() {
  const inMatch = ['setup','playing'].includes(R.st.game.phase) && R.st.room.status === 'active';
  modal({title:'LEAVE THE ROOM?',body:h('div',{},
      h('p',{},'MAIN MENU keeps your seat. You can come back with RESUME ROOM or the invitation link.'),
      h('p',{}, inMatch ? 'LEAVE ROOM closes the room and counts as a loss in this match.' : 'LEAVE ROOM closes the room for both players.')),
    actions:[{label:'STAY'},{label:'MAIN MENU',fn:() => { netStop(); setUrl(null); menu(); }},
      {label:'LEAVE ROOM',cls:'red',fn:async () => { const id = R.id; netStop(); store.del('room'); setUrl(null); screenEl.inert = true; try { await rpc('gw_leave_room',{p_room:id}); } catch (e) { toast(errText(e)); } screenEl.inert = false; menu(); }}]});
}

/* ---------- setup (each player on their own screen) ---------- */
function startingView(done) {
  theme(mySeatIdx()); sfx('newgame');
  screenEl.replaceChildren(h('div',{class:'center first'}, h('div',{}, h('h2',{},`ROOM ${R.code}`), h('h1',{},'STARTING GAME'), h('div',{class:'loader'}, [0,1,2,3].map(() => h('i'))))));
  setTimeout(done, 1700);
}
function setupSteps() {
  return h('span',{class:'steps'}, [1,2].map(s => { const p = R.st.players.find(x => x.seat === s); return h('i',{class:p && p.setup_done ? 'done' : s === R.st.me ? 'now' : ''},`${s}P`); }));
}
function netSetupView() {
  const me = R.st.me; theme(me - 1);
  const slot = h('div',{class:'slot'}), info = h('div',{class:'sinfo'}), steps = h('span',{}, setupSteps());
  R.view.update = () => { steps.replaceChildren(setupSteps()); };
  function lock() {
    wipeSecret = null;
    slot.replaceChildren(h('div',{class:'lock','aria-label':'Hidden character'},'?'));
    const b = btn('REVEAL MY CHARACTER','me big',reveal,'eye');
    info.replaceChildren(h('p',{class:'ask'},`Player ${me}, reveal your secret character. Only you can see it.`), b);
  }
  async function reveal() {
    info.querySelector('button').disabled = true;
    let sec; try { sec = (await rpc('gw_reveal_secret',{p_room:R.id})).secret; } catch (e) { toast(errText(e)); return lock(); }
    if (!byId[sec] || !slot.isConnected) return lock();
    const c = byId[sec]; sec = null;
    slot.replaceChildren(photo(c));
    const go = btn('HIDE & CONTINUE','pink big',async () => {
      wipeSecret = null; slot.replaceChildren(h('div',{class:'lock'},'?')); info.replaceChildren(h('p',{class:'ask'},'Saving...'));
      sfx(me === 1 ? 'setup1' : 'setup2');
      try { await rpc('gw_finish_setup',{p_room:R.id}); } catch (e) { toast(errText(e)); return lock(); }
      schedule(0);
    },'shut');
    info.replaceChildren(h('div',{class:'who'},c.name), h('div',{class:'fct'},longFacts(c)), h('p',{class:'ask'},'Memorise it. Your opponent will ask you about it.'), go);
    wipeSecret = lock; sfx('reveal');
  }
  lock();
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}), roomTools(),
    h('div',{class:'setin'},
      h('div',{class:'sw'}, 'SECRET CHARACTER SETUP', steps),
      h('h2',{}, `PLAYER ${me} — ${seatName(R.st, me)}`),
      h('h1',{}, 'YOUR SECRET CHARACTER'),
      slot, info, h('div',{class:'connbox panel'}, h('div',{'data-conn':'1'}), h('div',{'data-conn':'2'})))));
  drawConn();
}
function lockedView() {
  const me = R.st.me, opp = 3 - me; theme(me - 1);
  const line = h('p',{class:'ask'}), steps = h('span',{}, setupSteps());
  R.view.update = () => { steps.replaceChildren(setupSteps()); };
  line.textContent = `Waiting for ${seatName(R.st, opp)} to memorise their character...`;
  screenEl.replaceChildren(h('div',{class:'setup'}, h('div',{class:'stripes'}), roomTools(), h('div',{class:'setin'},
    h('div',{class:'sw'}, 'SECRET CHARACTER SETUP', steps),
    h('div',{}, h('div',{class:'stamp',style:`--s:var(--p${me})`},'LOCKED IN')), h('h2',{},seatName(R.st, me)), line,
    h('div',{class:'netwait'}, h('div',{class:'loader'}, [0,1,2,3].map(() => h('i')))),
    h('div',{class:'connbox panel'}, h('div',{'data-conn':'1'}), h('div',{'data-conn':'2'})))));
  drawConn();
}
function netVersus(done) {
  document.body.classList.remove('p1','p2'); audio.muffle(true); sfx('vs');
  const st = R.st, mid = h('div',{class:'vsmid'},'VS'), wins = s => st.history.filter(x => x.winner_seat === s).length;
  const side = s => h('div',{class:'vsside s'+s}, h('small',{},`PLAYER ${s}`), h('b',{},seatName(st, s)), h('span',{},`WINS ${wins(s)}`));
  screenEl.replaceChildren(h('div',{class:'vs'}, side(1), mid, side(2)));
  const beat = (t, text, snd, cls) => setTimeout(() => { if (!mid.isConnected) return; mid.textContent = text; mid.className = 'vsmid '+cls; void mid.offsetWidth; sfx(snd); }, t);
  beat(1800,'3','count','num'); beat(2500,'2','count','num'); beat(3200,'1','count','num'); beat(3900,'FIGHT!','fight','fight');
  setTimeout(() => {
    if (!mid.isConnected || !R) return;
    const f = R.st.game.first_seat; theme(R.st.me - 1); sfx('turn');
    screenEl.replaceChildren(h('div',{class:'center first'}, h('div',{}, h('h2',{},'FIRST TURN'), h('h1',{},seatName(R.st, f)), h('p',{class:'ask'}, f === R.st.me ? 'You ask the first question.' : `${seatName(R.st, f)} asks the first question.`))));
    setTimeout(() => { audio.muffle(false); done(); }, 1600);
  }, 4800);
}

/* ---------- the board ---------- */
function netBoard() {
  const st0 = R.st, me = st0.me, opp = 3 - me, order = st0.game.board.map(id => byId[id]);
  theme(me - 1);
  const off = R.off;
  // secret panel: asks the server each time, forgets on hide
  const slot = h('div',{class:'slot'}), sinfo = h('div',{class:'info'});
  function lockS() { wipeSecret = null; slot.replaceChildren(h('div',{class:'lock','aria-label':'Hidden character'},'?')); sinfo.replaceChildren(h('h3',{},'YOUR SECRET CHARACTER'), btn('REVEAL MY CHARACTER','me sm',revealS,'eye')); }
  async function revealS() {
    sinfo.querySelector('button').disabled = true;
    let sec; try { sec = (await rpc('gw_reveal_secret',{p_room:R.id})).secret; } catch (e) { toast(errText(e)); return lockS(); }
    if (!byId[sec] || !slot.isConnected) return lockS();
    const c = byId[sec]; sec = null;
    slot.replaceChildren(photo(c));
    const hide = btn('HIDE CHARACTER','pink sm',() => { sfx('hide'); lockS(); },'shut');
    sinfo.replaceChildren(h('div',{class:'open'}, h('div',{}, h('h3',{},'YOUR SECRET CHARACTER'), h('div',{class:'who'},c.name), h('div',{class:'fct'},longFacts(c))), hide));
    wipeSecret = lockS; sfx('reveal');
  }
  lockS();

  const remB = h('b',{}), pips = h('div',{class:'pips','aria-hidden':'true'}, CAST.map(() => h('i')));
  const badge = h('div',{class:'badge',role:'status',hidden:true}), saveDot = h('span',{class:'save',title:'Your board is saved on the server'});
  let lastN = null;
  const count = () => {
    const n = TOTAL - off.size; remB.textContent = `${n} / ${TOTAL}`;
    [...pips.children].forEach((e,i) => e.classList.toggle('o', i >= n));
    badge.hidden = n > 2; pips.hidden = n <= 2; badge.className = 'badge n'+n;
    badge.textContent = n === 2 ? 'FINAL TWO' : n === 1 ? 'ONE SUSPECT LEFT!' : 'NOBODY LEFT. RESTORE SOMEONE';
    grid.classList.toggle('few', n > 0 && n <= 2);
    if (n === 2) store.set('two.'+R.id+'.'+R.st.game.match_no, true);
    if (n === 1 && lastN !== null && lastN !== 1) sfx('last');
    lastN = n; L.refresh();
  };
  const paint = (el, c, anim) => {
    const o = off.has(c.id); el.classList.toggle('off',o); el.setAttribute('aria-pressed',o);
    el.setAttribute('aria-label',`${c.name}, ${o ? 'eliminated' : 'active'}`);
    if (anim) { el.classList.remove('hit','back'); void el.offsetWidth; el.classList.add(o ? 'hit' : 'back'); }
  };
  const repaint = () => { order.forEach((c,i) => paint(cards[i], c)); count(); };
  // optimistic save: the board changes at once, the server copy follows
  const save = () => {
    R.seq++; R.unsent = true; saveDot.className = 'save busy'; clearTimeout(R.saveTimer);
    R.saveTimer = setTimeout(push, 250);
  };
  let tries = 0;
  async function push() {
    if (!R) return; const seq = R.seq, ids = [...off];
    try {
      const r = await rpc('gw_set_eliminated',{p_room:R.id, p_ids:ids, p_seq:seq});
      tries = 0; if (!R) return;
      if (r.stale && r.seq >= R.seq) { off.clear(); r.eliminated.forEach(x => off.add(x)); R.seq = r.seq; repaint(); toast('Your board was updated from the server.'); }
      if (seq === R.seq) { R.unsent = false; saveDot.className = 'save ok'; }
    } catch (e) {
      if (!R) return;
      if (e.code === 'NETWORK' && tries < 40) { tries++; saveDot.className = 'save err'; R.saveTimer = setTimeout(push, Math.min(8000, 600 * tries)); return; }
      // the server refused: go back to what it has stored
      R.unsent = false; R.seq = 0; R.v = -1; toast('Could not save that change. Your board was restored.'); schedule(0);
    }
  }
  const cards = order.map(c => {
    const el = card(c,'button',{type:'button',onpointerenter:tickSound,onclick:() => {
      if (off.has(c.id)) { off.delete(c.id); sfx('restore'); } else { off.add(c.id); sfx('eliminate'); netUnlock('first'); }
      paint(el,c,true); count(); save();
    }});
    el.append(crossOut()); paint(el,c); return el;
  });
  const all = out => { order.forEach((c,i) => { const was = off.has(c.id); out ? off.add(c.id) : off.delete(c.id); paint(cards[i], c, was !== out); }); count(); save(); };
  const elimAll = btn('ELIMINATE ALL','red sm',() => modal({title:`ELIMINATE ALL ${TOTAL}?`,body:h('p',{},'Every character on your board will be crossed out. You can bring them back with RESTORE ALL.'),
    actions:[{label:'GO BACK'},{label:'ELIMINATE ALL',cls:'red',fn:() => { all(true); sfx('eliminate'); netUnlock('first'); }}]}));
  const restAll = btn('RESTORE ALL','green sm',() => { all(false); sfx('restore'); });
  const guessBtn = btn('MAKE YOUR GUESS','purple',() => netGuess(order),'target');
  const grid = h('div',{class:'grid',tabindex:'-1',style:`--rows:${Math.ceil(order.length/6)}`}, cards.map((el,i) => h('div',{class:'cell'}, el,
    h('button',{class:'inf',type:'button',title:`About ${order[i].name}`,'aria-label':`About ${order[i].name}`,onclick:() => { sfx('click'); inspect(order[i]); }}, icon('info')))));
  let row = -1;
  const onScroll = () => {
    R && (R.scroll = grid.scrollTop); wrap.classList.toggle('more', grid.scrollTop + grid.clientHeight < grid.scrollHeight - 8);
    const n = Math.round(grid.scrollTop / Math.max(60,(cards[0].offsetHeight + 10) / 2)); if (row !== -1 && n !== row) sfx('scroll'); row = n;
  };
  grid.addEventListener('scroll',onScroll,{passive:true});
  const wrap = h('div',{class:'gwrap'}, grid, h('div',{class:'fade','aria-hidden':'true'},'SCROLL FOR MORE'));
  const viewBtn = btn('','ghost sm',() => { S.view = S.view === 'all' ? 'large' : 'all'; applySettings(); drawView(); onScroll(); },'grid');
  const drawView = () => { viewBtn.lastChild.textContent = S.view === 'all' ? 'LARGE CARDS' : `SEE ALL ${TOTAL}`; };
  viewBtn.append(''); drawView();

  const turnBox = h('div',{class:'pwrap'}), roundB = h('b',{});
  const L = netLog(order);
  const update = () => {
    const st = R.st, g = st.game, mine = g.current_seat === me;
    turnBox.replaceChildren(h('div',{class:'pl'}, `PLAYER ${me} — ${seatName(st, me)}`),
      h('div',{class:'yt'+(mine ? '' : ' wait')}, mine ? 'YOUR TURN' : `WAITING FOR ${seatName(st, opp)}`));
    roundB.textContent = String(g.round);
    guessBtn.disabled = !mine || !!g.pending;
    guessBtn.classList.toggle('pulse', mine && !g.pending && TOTAL - off.size === 1);
    // server copy of my board may have changed (another tab, a restore)
    if (R.dirty) { R.dirty = false; repaint(); }
    L.update(); drawConn();
  };
  R.view.update = update;
  screenEl.replaceChildren(h('div',{class:'game online'},
    h('section',{class:'main'},
      h('div',{class:'top'},
        h('div',{class:'secret panel'}, slot, sinfo),
        h('div',{class:'turn panel'}, h('div',{class:'pbadge','aria-hidden':'true'},`${me}P`), turnBox, h('div',{class:'round'},'ROUND', roundB))),
      h('div',{class:'bar'}, h('div',{class:'rem'},'REMAINING CHARACTERS: ', remB, saveDot), pips, badge, viewBtn, elimAll, restAll),
      wrap),
    h('aside',{class:'side'},
      h('div',{class:'tools'}, muteBtn(), iconBtn('gear','Settings',settings), iconBtn('help','How to play',howTo), iconBtn('door','Leave or go to the menu',leaveMenu)),
      h('div',{class:'connbox panel'}, h('div',{class:'rc'},'ONLINE ROOM: ', h('b',{},R.code)), h('div',{'data-conn':'1'}), h('div',{'data-conn':'2'})),
      L.el,
      h('div',{class:'acts'}, guessBtn))));
  repaint(); update(); grid.scrollTop = R.scroll || 0; onScroll();
}

/* ---------- shared question log + ask / answer ---------- */
function netLog(order) {
  const me = R.st.me, opp = 3 - me;
  const list = h('div',{class:'list'}), chips = h('div',{class:'chips','aria-label':'Question ideas'}), score = h('div',{class:'qcount'});
  const tabs = h('div',{class:'tabs',role:'tablist','aria-label':'Question categories'}, Object.keys(STATIC_IDEAS).map(k => h('button',{type:'button',role:'tab',onclick:() => { sfx('click'); cat = k; drawChips(); chips.scrollTop = 0; }},k)));
  const input = h('input',{type:'text',maxlength:'120',placeholder:'Type a YES or NO question','aria-label':'Question',autocomplete:'off',onkeydown:e => { if (e.key === 'Enter') ask(); }});
  const askBtn = btn('ASK','cyan',() => ask());
  const box = h('div',{class:'qbox'});
  let busy = false, key = null, lastLen = -1;
  async function ask() {
    const q = input.value.trim();
    if (!q) { toast('Write a question first, or pick an idea.'); input.focus(); return; }
    if (busy) return; busy = true; askBtn.disabled = true; key = key || uuid();   // same key on retry = no duplicate
    try { await rpc('gw_ask',{p_room:R.id, p_question:q, p_client_key:key}); input.value = ''; key = null; sfx('question'); }
    catch (e) { toast(errText(e)); if (e.code !== 'NETWORK') key = null; }
    busy = false; askBtn.disabled = false; schedule(0);
  }
  async function answer(qid, a, b1, b2) {
    if (busy) return; busy = true; b1.disabled = b2.disabled = true;
    try { await rpc('gw_answer',{p_room:R.id, p_question:qid, p_answer:a}); sfx('coin'); toast(`Answer sent: ${a ? 'YES' : 'NO'}.`); }
    catch (e) { toast(errText(e)); b1.disabled = b2.disabled = false; }
    busy = false; schedule(0);
  }
  function drawChips() {
    [...tabs.children].forEach(t => t.setAttribute('aria-selected',t.textContent === cat));
    const asked = new Set(R.st.questions.filter(e => e.asker_seat === me).map(e => e.question.toLowerCase())), left = order.filter(c => !R.off.has(c.id));
    chips.replaceChildren(...ideas()[cat].map(([s,q,test]) => {
      const used = asked.has(q.toLowerCase()), a = new Set(left.map(test)), flat = left.length > 1 && a.size === 1 && !a.has(null);
      return h('button',{type:'button',title:used ? 'You already asked this' : flat ? `${q} Everyone left on your board has the same answer.` : q,class:used ? 'used' : flat ? 'flat' : '',
        onclick:() => { sfx('click'); input.value = q; askBtn.focus({preventScroll:true}); }},s);
    }));
  }
  function update() {
    const st = R.st, g = st.game, P = g.pending;
    const kids = []; let r = 0;
    for (const e of st.questions) {
      if (e.round !== r) { r = e.round; kids.push(h('div',{class:'r'},`ROUND ${r}`)); }
      kids.push(h('div',{class:'q'+(e.asker_seat === 2 ? ' b' : '')}, h('div',{}, h('b',{},seatName(st, e.asker_seat)+': '), e.question), h('em',{class:e.answer ? '' : 'n'}, e.answer ? 'YES' : 'NO')));
    }
    if (P) kids.push(h('div',{class:'q wait'+(P.asker_seat === 2 ? ' b' : '')}, h('div',{}, h('b',{},seatName(st, P.asker_seat)+': '), P.question), h('em',{class:'w'},'...')));
    list.replaceChildren(...(kids.length ? kids : [h('div',{class:'empty'},'No questions yet. Questions and answers appear here for both players.')]));
    if (st.questions.length + (P ? 1 : 0) !== lastLen) { lastLen = st.questions.length + (P ? 1 : 0); list.scrollTop = list.scrollHeight; }
    score.replaceChildren(...[1,2].map(s => h('span',{class:s === 2 ? 'b' : ''}, seatName(st, s)+' ', h('b',{},String(st.questions.filter(e => e.asker_seat === s).length)))));
    // the bottom box depends on whose move it is
    let mode = P ? (P.asker_seat === me ? 'asked' : 'answer:' + P.id) : g.current_seat === me ? 'ask' : 'wait';
    if (box.dataset.mode !== mode) {
      box.dataset.mode = mode;
      if (mode === 'ask') box.replaceChildren(h('div',{class:'qhint'},'YOUR TURN: ASK A QUESTION'), h('div',{class:'askrow'}, input, askBtn), tabs, chips);
      else if (mode === 'asked') box.replaceChildren(h('div',{class:'pending'}, h('div',{class:'loader sm'}, [0,1,2,3].map(() => h('i'))), h('span',{},`Waiting for ${seatName(st, opp)} to answer...`)));
      else if (mode === 'wait') box.replaceChildren(h('div',{class:'pending'}, h('div',{class:'loader sm'}, [0,1,2,3].map(() => h('i'))), h('span',{},`Waiting for ${seatName(st, opp)} to ask a question.`)));
      else {
        const y = btn('YES','green big',() => answer(P.id, true, y, n)), n = btn('NO','red big',() => answer(P.id, false, y, n));
        box.replaceChildren(h('div',{class:'incoming'}, h('div',{class:'who'},`${seatName(st, opp)} ASKS:`), h('p',{},`"${P.question}"`),
          h('small',{},'Check your secret character above if you need to.'), h('div',{class:'ans2'}, y, n)));
      }
    }
    if (mode === 'ask') drawChips();
  }
  return {el:h('div',{class:'log panel'}, h('h3',{},'QUESTION LOG'), score, list, box), update, refresh:() => { if (box.dataset.mode === 'ask') drawChips(); }};
}

/* ---------- guessing ---------- */
function netGuess(order, keep) {
  const g = R.st.game; if (g.current_seat !== R.st.me || g.pending) return toast(ERR.NOT_YOUR_TURN);
  let sel = keep || null;
  const lockIn = btn('CHOOSE A CHARACTER','pink',() => confirmNetGuess(order, sel));
  const mark = () => { cards.forEach((el,i) => { const on = order[i].id === sel; el.classList.toggle('sel',on); el.setAttribute('aria-pressed',on); }); lockIn.disabled = !sel; lockIn.textContent = sel ? `GUESS ${byId[sel].name.toUpperCase()}` : 'CHOOSE A CHARACTER'; };
  const cards = order.map(c => card(c,'button',{type:'button','aria-label':c.name,class:R.off.has(c.id) ? 'off' : '',onclick:() => { sfx('click'); sel = c.id; mark(); }}));
  mark();
  modal({title:`WHO IS ${seatName(R.st, 3 - R.st.me)}'S CHARACTER?`,size:'wide',body:h('div',{class:'pick'},cards)});
  modalEl.firstChild.append(h('div',{class:'foot'}, btn('CANCEL','ghost',() => closeModal()), lockIn));
}
function confirmNetGuess(order, id) {
  const c = byId[id];
  modal({title:'IS THIS YOUR FINAL ANSWER?',cls:'final',body:h('div',{}, card(c), h('p',{},`If ${c.name} is wrong, you lose the game immediately.`)),
    actions:[{label:'GO BACK',fn:() => netGuess(order, id)},{label:'LOCK IT IN',cls:'pink',fn:async () => {
      screenEl.inert = true;
      try { await rpc('gw_guess',{p_room:R.id, p_character:id}); } catch (e) { toast(errText(e)); }
      screenEl.inert = false; schedule(0);
    }}]});
}

/* ---------- result (same for both players) ---------- */
function netResult(animate) {
  const st = R.st, g = st.game, res = g.result || {}, me = st.me, opp = 3 - me, w = g.winner_seat;
  const guesser = res.guesser, gc = res.guessed && byId[res.guessed];
  const showFinal = () => {
    if (!R || !R.view.key.startsWith('finished')) return;
    netRecord(); theme(w - 1); audio.muffle(false); if (w === me) sfx('victory');
    const rematch = h('div',{class:'row'}), status = h('p',{class:'ask'});
    const asked = s => st.questions.filter(q => q.asker_seat === s).length, wins = s => R.st.history.filter(x => x.winner_seat === s).length;
    const why = res.ending === 'correct_guess' ? `${seatName(st, guesser)} guessed ${gc.name}. Correct!`
      : res.ending === 'wrong_guess' ? `WRONG GUESS! ${seatName(st, guesser)} said ${gc.name}, so ${seatName(st, w)} wins.`
      : res.ending === 'left' ? `${seatName(st, 3 - w)} left the match.` : `${seatName(st, 3 - w)} disconnected for too long.`;
    const update = () => {
      const s = R.st, meP = s.players.find(p => p.seat === me), oP = s.players.find(p => p.seat === opp), closed = s.room.status === 'closed';
      status.textContent = closed ? (oP && oP.left ? `${oP.name} left the room.` : 'This room is closed.') : meP.ready ? `Waiting for ${oP.name} to accept the rematch...` : oP && oP.ready ? `${oP.name} wants a rematch!` : '';
      rematch.replaceChildren(...[!closed && (meP.ready ? btn('CANCEL REMATCH','ghost big',() => setReady(false)) : btn(oP && oP.ready ? 'ACCEPT REMATCH' : 'REMATCH','me big'+(oP && oP.ready ? ' pulse' : ''),() => setReady(true))),
        btn('MAIN MENU','ghost big',() => { netStop(); setUrl(null); menu(); }), !closed && btn('LEAVE ROOM','red big',leaveMenu)].filter(Boolean));
      drawConn();
    };
    const setReady = async v => { try { await rpc('gw_set_ready',{p_room:R.id, p_ready:v}); sfx('coin'); } catch (e) { toast(errText(e)); } schedule(0); };
    R.view.update = update;
    const secrets = res.secrets || {};
    screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'win'},
      h('div',{class:'lbl'}, w === me ? 'YOU WIN' : 'WINNER'), h('h1',{}, seatName(st, w)), h('p',{}, why),
      h('div',{class:'reveal'}, [1,2].map(s => h('figure',{}, h('figcaption',{style:`color:${s === 2 ? '#ff86bf' : '#7db2ff'}`},`${seatName(st, s)}'S SECRET`), byId[secrets[s]] ? card(byId[secrets[s]]) : h('div',{class:'card'})))),
      h('div',{class:'stats'}, [['ROUNDS',g.round],[`${seatName(st,1)} ASKED`,asked(1)],[`${seatName(st,2)} ASKED`,asked(2)],[`${seatName(st,1)} VS ${seatName(st,2)}`,`${wins(1)} - ${wins(2)}`]].map(([l,v]) => h('div',{class:'panel'}, h('b',{},String(v)), l))),
      status, rematch, h('div',{class:'connbox panel inline'}, h('div',{'data-conn':'1'}), h('div',{'data-conn':'2'})))));
    update();
    if (w === me) confetti(190);
  };
  if (!animate || !gc) return showFinal();
  closeModal(true); audio.muffle(true); sfx('suspense');
  const head = h('h2',{},`${seatName(st, guesser)} SAYS...`), right = res.ending === 'correct_guess';
  const box = h('div',{class:'sus'}, head, h('div',{class:'spot'},photo(gc)), h('div',{class:'nm'},gc.name));
  screenEl.replaceChildren(h('div',{class:'center'},box));
  setTimeout(() => { if (!box.isConnected) return; box.classList.add(right ? 'good' : 'bad'); head.className = 'verdict '+(right ? 'good' : 'bad'); head.textContent = right ? 'CORRECT!' : 'WRONG GUESS!'; sfx(right ? 'correct' : 'wrong'); if (right) confetti(60); }, 2650);
  setTimeout(() => { if (box.isConnected) showFinal(); }, right ? 4100 : 4750);
}
// Copies a finished online match into this browser's Hall of Fame (once).
function netRecord() {
  const st = R.st, g = st.game, id = `${R.id}:${g.match_no}`, me = st.me, w = g.winner_seat, res = g.result || {};
  const done = store.get('netDone',[]); if (done.includes(id)) return;
  store.set('netDone',[id, ...done].slice(0,300));
  const wq = st.questions.filter(q => q.asker_seat === w).length;
  const hist = store.get('history',[]);
  hist.unshift({w:seatName(st,w), l:seatName(st,3-w), rounds:g.round, qs:st.questions.length, wq, secs:g.started_at && g.ended_at ? Math.round((new Date(g.ended_at) - new Date(g.started_at))/1000) : null, ok:res.ending === 'correct_guess', at:Date.now(), online:true});
  store.set('history',hist.slice(0,500));
  if (w === me && res.ending === 'correct_guess') {
    setTimeout(() => netUnlock('perfect'),900);
    if (wq > 0 && wq < 5) setTimeout(() => netUnlock('detective'),1500);
    if (store.get('two.'+R.id+'.'+g.match_no)) setTimeout(() => netUnlock('comeback'),2100);
  }
  store.del('two.'+R.id+'.'+g.match_no);
}
function netUnlock(id) {
  const got = store.get('ach',{}); if (got[id] || !R) return;
  const nm = seatName(R.st, R.st.me); got[id] = {by:nm, at:Date.now()}; store.set('ach',got);
  const a = ACH.find(x => x.id === id); sfx('achievement');
  toast(`${a.name}: ${nm}`,{title:'ACHIEVEMENT UNLOCKED',gold:true,icon:a.ic,ms:4200});
}

/* ---------- menu entry points ---------- */
async function netCreate(name) {
  netName = name; store.set('netName',name);
  screenEl.inert = true;
  try { const r = await rpc('gw_create_room',{p_name:name}); screenEl.inert = false; store.set('room', r.code); sfx('newgame'); enterRoom(r.code); }
  catch (e) { screenEl.inert = false; netFail(e, null); }
}
function netJoinPrompt() {
  const code = h('input',{type:'text',maxlength:'13',placeholder:'PIXEL-K7Q3',autocomplete:'off',spellcheck:'false','aria-label':'Room code',style:'text-transform:uppercase'});
  const go = () => { const c = code.value.trim().toUpperCase().replace(/\s+/g,''); if (!/^[A-Z]{3,8}-[A-Z2-9]{4}$/.test(c)) { toast('Room codes look like PIXEL-K7Q3.'); code.focus(); return; } closeModal(); enterRoom(c); };
  code.addEventListener('keydown',e => { if (e.key === 'Enter') go(); });
  modal({title:'JOIN GAME',body:h('div',{}, h('p',{},'Type the room code you were sent, or just open the invitation link.'), h('label',{class:'nl'},'ROOM CODE',code)),
    actions:[{label:'CANCEL'},{label:'FIND ROOM',cls:'pink',keep:true,fn:go}]});
  code.focus();
}

/* =====================================================================
   CHARACTER EDITOR
   Reads and writes the shared roster in Supabase. The server checks that the
   caller is an editor on every change; hiding buttons here is only for comfort.
   ===================================================================== */
const CATEGORIES = ['Sports','Music','Film & TV','Politics','Internet','Royalty','Business','Other'];
const REGIONS = ['Europe','North America','Latin America','Caribbean','Africa','Asia','Middle East','Oceania'];
const REGION_OF = {Spain:'Europe',France:'Europe',UK:'Europe',Portugal:'Europe',Italy:'Europe',Germany:'Europe',Ireland:'Europe',Netherlands:'Europe',Belgium:'Europe',
  Sweden:'Europe',Norway:'Europe',Denmark:'Europe',Poland:'Europe',Croatia:'Europe',Serbia:'Europe',Greece:'Europe',Switzerland:'Europe',Austria:'Europe',
  USA:'North America',Canada:'North America',Mexico:'Latin America',Argentina:'Latin America',Colombia:'Latin America',Brazil:'Latin America',Chile:'Latin America',
  Peru:'Latin America',Venezuela:'Latin America',Uruguay:'Latin America','Puerto Rico':'Latin America',Cuba:'Latin America','Dominican Republic':'Latin America',
  Barbados:'Caribbean',Jamaica:'Caribbean',Japan:'Asia','South Korea':'Asia',China:'Asia',India:'Asia',Australia:'Oceania','New Zealand':'Oceania',
  Nigeria:'Africa','South Africa':'Africa',Egypt:'Africa',Morocco:'Africa',Israel:'Middle East','Saudi Arabia':'Middle East',Turkey:'Middle East'};
const EDIT_FIELDS = ['name','full_name','profession','secondary','category','gender','nationality','country','region','language','born','died',
  'approx_age','age_note','known_for','description','stage_name','led_country','athlete','hair_color','hair_length','facial_hair','traits'];
const FIELD_LABEL = {name:'Display name',full_name:'Full name',profession:'Profession',secondary:'Secondary profession',category:'Category',gender:'Gender',
  nationality:'Nationality',country:'Country of origin',region:'Region',language:'Language',born:'Date of birth',died:'Date of death',approx_age:'Approximate age',
  age_note:'Age note',known_for:'Known for',description:'Short description',stage_name:'Stage name',led_country:'Has led a country',athlete:'Professional athlete',
  hair_color:'Hair colour',hair_length:'Hair length',facial_hair:'Facial hair',traits:'Other characteristics',photo_path:'Photograph',active:'Active',created:'Created',id:'ID'};
const storageUrl = path => NET.cfg && NET.cfg.supabaseUrl && path ? `${NET.cfg.supabaseUrl}/storage/v1/object/public/gw-photos/${path}` : null;
let rosterChan = null, rosterHook = null;

async function rosterLoad() {
  const d = await rpc('gw_get_roster', {});
  ROSTER = d.characters.map(norm); rosterInfo = {version:d.version, me:d.me || {}, live:true};
  if (!(G && G.live) && !(R && R.st.game.roster)) setCast(activeRoster()); else byId = {...Object.fromEntries(ROSTER.map(c => [c.id, c])), ...Object.fromEntries(CAST.map(c => [c.id, c]))};
  rosterListen();
  return d;
}
async function rosterListen() {
  if (rosterChan || !NET.sb) return;
  try { await NET.sb.realtime.setAuth(); } catch {}
  rosterChan = NET.sb.channel('gw-roster', {config:{private:true}});
  rosterChan.on('broadcast', {event:'roster'}, msg => { if (msg.payload && msg.payload.v !== rosterInfo.version) rosterRefresh(); }).subscribe();
}
async function rosterRefresh() { try { await rosterLoad(); } catch { return; } if (rosterHook) rosterHook(); }
// Called once at start-up: the menu shows the latest roster as soon as it arrives.
async function rosterBoot() {
  if (!(await netConfig())) return;
  try { await netClient(); await rosterLoad(); if (rosterHook) rosterHook(); } catch {}
}
function uniqueSlug(name) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40) || 'character';
  let id = base, n = 2; while (ROSTER.some(c => c.id === id)) id = `${base}-${n++}`; return id;
}
const editErr = e => e.code === 'BAD_FIELD' ? `Check "${FIELD_LABEL[e.detail] || e.detail}". It is missing or not valid.` : errText(e);

/* ---------- the roster screen ---------- */
const ED = {q:'', gender:'', job:'', country:'', cat:'', status:'all', sort:'name'};
async function rosterEditor() {
  closeModal(true); clearInterval(wallTimer); netStop(); setUrl(null); document.body.classList.remove('p1','p2'); confetti.stop();
  screenEl.replaceChildren(h('div',{class:'center'}, h('div',{class:'netwait'}, h('div',{class:'loader'}, [0,1,2,3].map(() => h('i'))), h('p',{class:'px'},'LOADING ROSTER...'))));
  if (!(await netConfig())) return netFail(new NetError('NOT_CONFIGURED'), null);
  try { await netClient(); await rosterLoad(); } catch (e) { return netFail(e, null); }
  setCast(ROSTER);
  const grid = h('div',{class:'rgrid'}), count = h('div',{class:'rcount'}), access = h('div',{class:'access'}), tools = h('div',{class:'rtools'}), filters = h('div',{class:'rfilters'});
  const search = h('input',{type:'search',placeholder:'Search name, profession or nationality','aria-label':'Search characters',value:ED.q,oninput:() => { ED.q = search.value; draw(); }});
  const sel = (key, label, opts) => { const s = h('select',{'aria-label':label,onchange:() => { ED[key] = s.value; draw(); }}, opts.map(([v,t]) => h('option',{value:v},t))); s.value = ED[key]; if (s.value !== ED[key]) { ED[key] = ''; s.value = ''; } return s; };
  function buildFilters() {
    const uniq = f => [...new Set(ROSTER.map(f).filter(Boolean))].sort((a,b) => a.localeCompare(b));
    filters.replaceChildren(search,
      sel('gender','Gender',[['','All genders'],['m','Men'],['f','Women'],['x','Other']]),
      sel('job','Profession',[['','All professions'], ...uniq(c => c.profession).map(x => [x,x])]),
      sel('country','Nationality',[['','All countries'], ...uniq(c => c.from).map(x => [x,x])]),
      sel('cat','Category',[['','All categories'], ...CATEGORIES.map(x => [x,x])]),
      sel('status','Status',[['all','Active and inactive'],['active','Active only'],['inactive','Inactive only']]),
      sel('sort','Sort',[['name','Sort: name'],['profession','Sort: profession'],['country','Sort: nationality'],['recent','Sort: recently edited']]));
  }
  function draw() {
    const q = ED.q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const flat = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    let list = ROSTER.filter(c => (!q || [c.name, c.full_name, c.profession, c.secondary, c.nationality, c.country].some(x => flat(x).includes(q)))
      && (!ED.gender || c.gender === ED.gender) && (!ED.job || c.profession === ED.job) && (!ED.country || c.from === ED.country)
      && (!ED.cat || c.category === ED.cat) && (ED.status === 'all' || (ED.status === 'active') === c.active));
    const by = {name:c => c.name, profession:c => c.profession + ' ' + c.name, country:c => c.from + ' ' + c.name};
    list = ED.sort === 'recent' ? list.sort((a,b) => String(b.updated_at).localeCompare(String(a.updated_at))) : list.sort((a,b) => by[ED.sort](a).localeCompare(by[ED.sort](b)));
    const act = ROSTER.filter(c => c.active).length;
    count.textContent = `${act} ACTIVE · ${ROSTER.length - act} INACTIVE · SHOWING ${list.length}`;
    grid.replaceChildren(...(list.length ? list.map(c => h('button',{type:'button',class:'rcard'+(c.active ? '' : ' inactive'),'data-id':c.id,onclick:() => { sfx('click'); editCharacter(c.id, draw); }},
      h('div',{class:'rph'}, photo(c), !c.active && h('em',{},'INACTIVE')),
      h('div',{class:'ri'}, h('b',{},c.name), h('span',{},`${c.profession} · ${c.from || '?'}`), h('span',{},`${GENDER[c.gender]} · ${age(c)}`),
        h('span',{class:'tagrow'}, h('i',{},c.category), c.died && h('i',{class:'hist'},'HISTORICAL'), c.photo_path && h('i',{class:'ok'},'PHOTO'))))) : [h('p',{class:'empty'},'No characters match these filters.')]));
  }
  function drawAccess() {
    const me = rosterInfo.me;
    access.replaceChildren(me.editor ? h('span',{class:'badge2 on'}, `${me.owner ? 'OWNER' : 'EDITOR'}: ${me.name}`) : h('span',{class:'badge2'},'VIEW ONLY'));
    const boothIds = ROSTER.filter(c => !c.photo_path && /^data:/.test(photos[c.id] || '')).map(c => c.id);
    tools.replaceChildren(...[
      me.editor ? btn('+ ADD NEW CHARACTER','pink',() => editCharacter(null, draw)) : btn('UNLOCK EDITING','pink',() => unlockEditing(() => { drawAccess(); draw(); }),'eye'),
      me.editor && btn('CHANGE HISTORY','',() => historyModal(null)),
      me.owner && btn('EDITOR ACCESS','',editorAccess),
      me.editor && boothIds.length > 0 && btn(`UPLOAD ${boothIds.length} PHOTO BOOTH PHOTOS`,'cyan',() => uploadBooth(boothIds, () => { drawAccess(); draw(); }),'cam'),
      btn('MAIN MENU','ghost',() => { rosterHook = null; menu(); })].filter(Boolean));
  }
  rosterHook = () => { if (!grid.isConnected) { rosterHook = null; return; } setCast(ROSTER); buildFilters(); drawAccess(); draw(); if (edPanel) edPanel.notify(); };
  screenEl.replaceChildren(h('div',{class:'roster'},
    h('header',{class:'rhead'}, h('div',{}, h('h1',{},'CHARACTER EDITOR'), h('p',{class:'note2'},'ROSTER CHANGES WILL APPLY TO NEW MATCHES ONLY.')), access, tools),
    filters, count, grid));
  buildFilters(); drawAccess(); draw();
}

/* ---------- unlocking and sharing edit access ---------- */
function unlockEditing(done) {
  const code = h('input',{type:'text',placeholder:'XXXXX-XXXXX-XXXXX',autocomplete:'off',spellcheck:'false','aria-label':'Editor code',style:'text-transform:uppercase'});
  const nm = h('input',{type:'text',maxlength:'12',value:netName || 'CRISTIAN',autocomplete:'off','aria-label':'Your name'});
  const go = async () => {
    try { const r = await rpc('gw_claim_editor',{p_code:code.value.trim(), p_name:nm.value}); if (r && r.error) throw new NetError(r.error); await rosterLoad(); closeModal(); sfx('achievement'); toast('You can now edit the roster.',{title:'EDITING UNLOCKED',gold:true,icon:'star'}); done && done(); }
    catch (e) { toast(errText(e),{ms:5000}); code.focus(); }
  };
  code.addEventListener('keydown',e => { if (e.key === 'Enter') go(); });
  modal({title:'UNLOCK EDITING',body:h('div',{},
    h('p',{},'Enter the editor code. Whoever manages the Supabase project creates it by running this in the Supabase SQL Editor:'),
    h('pre',{class:'sql'},'select gw_private.new_editor_code();'),
    h('label',{class:'nl'},'EDITOR CODE',code), h('label',{class:'nl'},'YOUR NAME (SHOWN IN THE CHANGE HISTORY)',nm)),
    actions:[{label:'CANCEL'},{label:'UNLOCK',cls:'pink',keep:true,fn:go}]});
  code.focus();
}
async function editorAccess() {
  let list = [];
  try { list = await rpc('gw_list_editors',{}); } catch (e) { return toast(errText(e)); }
  const room = store.get('room', null);
  const rows = list.map(x => h('div',{class:'edrow'}, h('b',{},x.name), h('span',{},x.role === 'owner' ? 'OWNER' : 'EDITOR'), h('small',{},new Date(x.added_at).toLocaleDateString()),
    x.role === 'editor' ? btn('REMOVE','red sm',async () => { try { await rpc('gw_revoke_editor',{p_ref:x.ref}); toast(`${x.name} can no longer edit.`); editorAccess(); } catch (e) { toast(errText(e)); } }) : h('span')));
  modal({title:'EDITOR ACCESS',size:'mid',body:h('div',{},
    h('p',{},'Editors can change the shared roster. Owners also manage who else can edit.'), h('div',{class:'edlist'}, rows),
    h('p',{class:'note'}, room ? `Give edit access to the other player in your room ${room}.` : 'To give someone edit access, be in a room with them first (create or join one), then come back here.'),
    room && h('div',{class:'row',style:'justify-content:flex-start'}, btn(`GIVE ACCESS TO MY OPPONENT IN ${room}`,'cyan',async () => {
      try { const r = await rpc('gw_grant_editor',{p_code:room}); toast(`${r.name} can now edit the roster.`,{gold:true,icon:'star'}); editorAccess(); } catch (e) { toast(errText(e),{ms:5000}); } }))),
    actions:[{label:'CLOSE',cls:'pink'}]});
}
async function historyModal(id) {
  let list;
  try { list = await rpc('gw_character_history',{p_id:id, p_limit:150}); } catch (e) { return toast(errText(e)); }
  modal({title: id ? `CHANGES: ${(byId[id] || {name:id}).name.toUpperCase()}` : 'CHANGE HISTORY',size:'mid',body: list.length ? historyTable(list) : h('p',{},'No changes recorded yet.'),actions:[{label:'CLOSE',cls:'pink'}]});
}
const historyTable = list => h('table',{class:'hist'}, h('thead',{}, h('tr',{}, ['WHEN','CHARACTER','FIELD','BEFORE','AFTER','BY'].map(x => h('th',{},x)))),
  h('tbody',{}, list.map(x => h('tr',{}, [new Date(x.at).toLocaleString(undefined,{dateStyle:'short',timeStyle:'short'}), x.character_name, FIELD_LABEL[x.field] || x.field,
    shortVal(x.old), shortVal(x.new), x.by || '?'].map(v => h('td',{},v))))));
const shortVal = v => v == null || v === '' ? '—' : v.length > 40 ? v.slice(0,38) + '…' : v;

/* ---------- photos: the Photo Booth's crop tool, saved to Supabase Storage ---------- */
function cropper() {
  const OUT = 512, cv = h('canvas',{width:OUT,height:OUT}), ctx = cv.getContext('2d'), box = h('div',{class:'crop big'}, cv);
  const zoom = h('input',{type:'range',min:'100',max:'400',value:'100','aria-label':'Zoom'});
  let ed = null, drag = null;
  const fit = img => { const k = Math.max(OUT/img.width, OUT/img.height); return {img, z:1, x:(OUT-img.width*k)/2, y:(OUT-img.height*k)*.18}; };
  function draw() {
    if (!ed) return;
    const s = Math.max(OUT/ed.img.width, OUT/ed.img.height)*ed.z, w = ed.img.width*s, hh = ed.img.height*s;
    ed.x = Math.min(0, Math.max(OUT-w, ed.x)); ed.y = Math.min(0, Math.max(OUT-hh, ed.y));
    zoom.style.setProperty('--v',(ed.z-1)/3*100+'%');
    ctx.fillStyle = '#131a4a'; ctx.fillRect(0,0,OUT,OUT); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(ed.img, ed.x, ed.y, w, hh);
  }
  zoom.addEventListener('input',() => { if (!ed) return; const k = +zoom.value/100/ed.z; ed.x = OUT/2-(OUT/2-ed.x)*k; ed.y = OUT/2-(OUT/2-ed.y)*k; ed.z = +zoom.value/100; draw(); });
  cv.addEventListener('pointerdown',e => { if (ed) { drag = {x:e.clientX, y:e.clientY, ox:ed.x, oy:ed.y}; cv.setPointerCapture(e.pointerId); } });
  cv.addEventListener('pointermove',e => { if (drag && ed) { const k = OUT/cv.clientWidth; ed.x = drag.ox+(e.clientX-drag.x)*k; ed.y = drag.oy+(e.clientY-drag.y)*k; draw(); } });
  cv.addEventListener('pointerup',() => { drag = null; });
  cv.addEventListener('wheel',e => { if (!ed) return; e.preventDefault(); zoom.value = +zoom.value - Math.sign(e.deltaY)*8; zoom.dispatchEvent(new Event('input')); },{passive:false});
  return {
    box, zoom,
    show(c) { ed = null; box.querySelector('.photo')?.remove(); ctx.clearRect(0,0,OUT,OUT); box.classList.remove('live'); box.append(photo(c)); zoom.disabled = true; },
    load(img) { ed = fit(img); zoom.value = 100; zoom.disabled = false; box.querySelector('.photo')?.remove(); box.classList.add('live'); draw(); },
    has: () => !!ed,
    blob: () => new Promise(res => cv.toBlob(res, 'image/jpeg', .86))
  };
}
const imgFrom = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
async function uploadPhoto(id, blob) {
  const path = `${id}/${Date.now()}.jpg`;
  const r = await NET.sb.storage.from('gw-photos').upload(path, await blob.arrayBuffer(), {contentType:'image/jpeg', upsert:false, cacheControl:'31536000'});
  if (r.error) throw new NetError(/row-level|unauthori|403/i.test(r.error.message || '') ? 'NOT_EDITOR' : 'PHOTO_UPLOAD');
  return path;
}
async function uploadBooth(ids, done) {
  modal({title:'UPLOAD PHOTO BOOTH PHOTOS?',body:h('p',{},`${plural(ids.length,'photo')} saved in this browser's Photo Booth will be added to the shared roster, so both players see them in new matches.`),
    actions:[{label:'CANCEL'},{label:'UPLOAD',cls:'pink',fn:async () => {
      let ok = 0, fail = 0;
      for (const id of ids) {
        try {
          const c = byId[id], cr = cropper(); cr.load(await imgFrom(photos[id])); const path = await uploadPhoto(id, await cr.blob());
          const data = Object.fromEntries(EDIT_FIELDS.map(k => [k, c[k] ?? null])); data.photo_path = path;
          await rpc('gw_save_character',{p_id:id, p_data:data, p_version:c.version}); ok++;
          toast(`${ok} of ${ids.length} uploaded...`,{ms:1500});
        } catch { fail++; }
      }
      await rosterRefresh(); sfx('achievement');
      toast(fail ? `${ok} uploaded, ${fail} failed. Nothing else changed.` : `${ok} photos added to the roster.`,{title:'PHOTOS UPLOADED',gold:!fail,icon:'cam',ms:5000}); done && done();
    }}]});
}

/* ---------- the edit panel ---------- */
let edPanel = null;
function editCharacter(id, redraw) {
  const orig = id ? byId[id] : null, can = !!rosterInfo.me.editor, creating = !orig;
  const blank = {name:'',full_name:'',profession:'',secondary:'',category:'',gender:'',nationality:'',country:'',region:'',language:'',born:null,died:null,approx_age:null,
    age_note:'',known_for:'',description:'',stage_name:false,led_country:false,athlete:false,hair_color:'unknown',hair_length:'unknown',facial_hair:'unknown',traits:[]};
  const start = orig ? Object.fromEntries(EDIT_FIELDS.map(k => [k, orig[k] ?? blank[k]])) : blank;
  const els = {}, err = h('p',{class:'ferr',role:'alert'}), banner = h('p',{class:'fnote',hidden:true});
  // form controls
  const opt = (l) => l.map(([v,t]) => h('option',{value:v},t));
  function ctl(k, type, extra = {}) {
    let el;
    if (type === 'select') el = h('select',{}, opt(extra.opts));
    else if (type === 'area') el = h('textarea',{rows:'2',maxlength:String(extra.max || 160)});
    else if (type === 'check') el = h('input',{type:'checkbox'});
    else el = h('input',{type, maxlength: extra.max ? String(extra.max) : null, min:extra.min, max:extra.maxv, placeholder:extra.ph || ''});
    if (type === 'check') el.checked = !!start[k]; else el.value = k === 'traits' ? (start.traits || []).join(', ') : start[k] ?? '';
    el.disabled = !can; el.dataset.k = k; el.addEventListener('input', changed); el.addEventListener('change', changed);
    els[k] = el;
    return type === 'check' ? h('label',{class:'chk'}, el, h('span',{}, FIELD_LABEL[k])) : h('label',{class:'fld'+(extra.req ? ' req' : '')}, h('span',{}, FIELD_LABEL[k] + (extra.req ? ' *' : '')), el, extra.hint && h('small',{},extra.hint));
  }
  function read() {
    const v = {};
    for (const k of EDIT_FIELDS) {
      const el = els[k]; if (!el) continue;
      if (el.type === 'checkbox') v[k] = el.checked;
      else if (k === 'traits') v[k] = el.value.split(',').map(s => s.trim()).filter(Boolean).slice(0,12);
      else if (k === 'approx_age') v[k] = el.value === '' ? null : Math.round(+el.value);
      else if (k === 'born' || k === 'died') v[k] = el.value || null;
      else v[k] = el.value.trim();
    }
    return v;
  }
  function check(v) {
    if (!v.name) return ['name','Enter a display name.'];
    if (!v.profession) return ['profession','Enter a profession.'];
    if (!v.category) return ['category','Choose a category.'];
    if (!v.gender) return ['gender','Choose a gender.'];
    const today = new Date().toISOString().slice(0,10);
    if (v.born && v.born > today) return ['born','The date of birth is in the future.'];
    if (v.died && v.died > today) return ['died','The date of death is in the future.'];
    if (v.born && v.died && v.died < v.born) return ['died','The date of death is before the date of birth.'];
    if (v.approx_age != null && (v.approx_age < 0 || v.approx_age > 130)) return ['approx_age','Approximate age must be between 0 and 130.'];
    return null;
  }
  // photo
  const crop = cropper(); let mode = 'keep';
  const file = h('input',{type:'file',accept:'image/*',hidden:true,onchange:async () => { const f = file.files[0]; file.value = ''; if (f) takeFile(f); }});
  async function takeFile(f) { try { const u = URL.createObjectURL(f); crop.load(await imgFrom(u)); mode = 'new'; changed(); sfx('reveal'); } catch { toast('That file could not be opened as an image.'); } }
  const onPaste = e => { const f = [...e.clipboardData.items].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean)[0]; if (f && can) { e.preventDefault(); takeFile(f); } };
  const preview = () => { const v = read(); return norm({...(orig || {id:'new'}), ...v, photo_path: mode === 'remove' ? null : orig && orig.photo_path}); };
  const photoBtns = h('div',{class:'pbtns'});
  function drawPhoto() {
    if (mode !== 'new') crop.show(preview());
    const local = orig && photos[orig.id];
    photoBtns.replaceChildren(...(can ? [
      btn(orig && (orig.photo_path || photos[orig.id]) || mode === 'new' ? 'REPLACE PHOTO' : 'UPLOAD PHOTO','cyan sm',() => file.click(),'cam'),
      local && mode !== 'new' && btn('USE PHOTO BOOTH PHOTO','sm',async () => { try { crop.load(await imgFrom(local)); mode = 'new'; changed(); } catch { toast('Could not open that photo.'); } }),
      orig && orig.photo_path && mode === 'keep' && btn('REMOVE PHOTO','red sm',() => { mode = 'remove'; changed(); }),
      mode !== 'keep' && btn('CANCEL PHOTO CHANGE','ghost sm',() => { mode = 'keep'; changed(); })] : []).filter(Boolean));
  }
  // live preview of question answers
  const yesBox = h('div',{class:'yes'}), qhint = h('small',{class:'qh'});
  function drawYes() {
    const c = preview(); const yes = allIdeas().filter(i => i[2](c) === true).map(i => i[0].replace('?',''));
    yesBox.replaceChildren(...(yes.length ? yes.map(y => h('span',{},y)) : [h('span',{class:'none'},'Nothing yet')]));
  }
  let startJson, lastPk = null, autoRegion = REGION_OF[normCountry(start.country)] || '';
  const dirty = () => mode !== 'keep' || JSON.stringify(read()) !== startJson;
  function changed(e) {
    if (e && e.target === els.country && els.region) {   // follow the country unless the region was chosen by hand
      const r = REGION_OF[normCountry(els.country.value)];
      if (r && (!els.region.value || els.region.value === autoRegion)) els.region.value = autoRegion = r;
    }
    for (const el of Object.values(els)) el.closest('label').classList.remove('bad');
    err.textContent = ''; const pk = `${mode}|${els.name ? els.name.value : ''}`; if (pk !== lastPk) { lastPk = pk; drawPhoto(); } drawYes();
    title.textContent = (read().name || (creating ? 'NEW CHARACTER' : '')).toUpperCase();
  }
  const title = h('h2',{});
  const age2 = h('div',{class:'fgrid'}, ctl('born','date',{hint:'Age is worked out from this.'}), ctl('died','date',{hint:'Only for historical figures.'}),
    ctl('approx_age','number',{min:'0',maxv:'130',hint:'Only if the date of birth is unknown.'}), ctl('age_note','text',{max:20,ph:'e.g. 20s'}));
  const form = h('div',{class:'form'},
    h('h3',{},'BASIC INFORMATION'),
    h('div',{class:'fgrid'}, ctl('name','text',{max:40,req:true}), ctl('full_name','text',{max:80}),
      ctl('profession','text',{max:30,req:true,ph:'e.g. Singer'}), ctl('category','select',{req:true,opts:[['','Choose...'], ...CATEGORIES.map(x => [x,x])]}),
      ctl('gender','select',{req:true,opts:[['','Choose...'],['m','Man'],['f','Woman'],['x','Other']]}), ctl('nationality','text',{max:40,ph:'e.g. Portuguese'}),
      ctl('country','text',{max:40,ph:'e.g. Portugal'}), ctl('region','select',{opts:[['','Unknown'], ...REGIONS.map(x => [x,x])]})),
    age2,
    h('div',{class:'fgrid one'}, ctl('description','area',{max:160})),
    h('h3',{},'ADDITIONAL ATTRIBUTES'),
    h('div',{class:'fgrid'}, ctl('secondary','text',{max:40,ph:'e.g. Songwriter'}), ctl('language','text',{max:60,ph:'e.g. Spanish, English'}),
      ctl('known_for','text',{max:120,ph:'e.g. Football, Real Madrid, Portugal'}), ctl('traits','text',{max:400,ph:'Comma separated',hint:'Up to 12, each up to 30 letters.'}),
      ctl('hair_color','select',{opts:[['unknown','Unknown'],['dark','Dark'],['blonde','Blonde'],['red','Red'],['grey','Grey'],['other','Other']]}),
      ctl('hair_length','select',{opts:[['unknown','Unknown'],['short','Short'],['long','Long']]}),
      ctl('facial_hair','select',{opts:[['unknown','Unknown'],['yes','Yes'],['no','No']]})),
    h('div',{class:'checks'}, ctl('stage_name','check'), ctl('led_country','check'), ctl('athlete','check')));
  startJson = JSON.stringify(read());
  const histBox = h('div',{class:'hbox',hidden:true});
  const side = h('div',{class:'eside'}, crop.box, h('label',{class:'zl'},'Zoom (drag the photo to move it)', crop.zoom), photoBtns, file,
    can && h('small',{class:'qh'},'You can also paste a copied image with Ctrl+V.'),
    h('h3',{},'ANSWERS YES TO'), yesBox, h('small',{class:'qh'},'Suggested questions use these fields. Unknown values never count as yes or no.'));
  // footer
  const saveB = btn(creating ? 'ADD CHARACTER' : 'SAVE CHANGES','pink',save), cancelB = btn(can ? 'CANCEL' : 'CLOSE','ghost',tryClose);
  const left = h('div',{class:'fl'}, ...(can && orig ? [
    orig.has_default && btn('RESET TO DEFAULT','sm',() => ask('RESET TO DEFAULT?',`All of ${orig.name}'s fields and photo go back to the original version. This is recorded in the change history.`,'RESET',resetIt)),
    orig.active ? btn('REMOVE FROM ROSTER','red sm',() => ask('ARE YOU SURE YOU WANT TO REMOVE THIS CHARACTER?',`${orig.name} will not appear in new matches. Matches in progress and match history keep them. You can bring them back at any time.${dirty() ? ' Your unsaved edits will be lost.' : ''}`,'REMOVE',() => setActive(false)))
      : btn('BRING BACK TO ROSTER','green sm',() => setActive(true)),
    btn('HISTORY','sm',async () => { if (!histBox.hidden) { histBox.hidden = true; return; } try { const l = await rpc('gw_character_history',{p_id:orig.id, p_limit:30}); histBox.replaceChildren(l.length ? historyTable(l) : h('p',{},'No changes yet.')); histBox.hidden = false; } catch (e) { toast(errText(e)); } })] : []).filter(Boolean));
  const box = modal({title:'',size:'wide',cls:'editor',locked:true,onclose:() => { document.removeEventListener('paste',onPaste); edPanel = null; },
    body:h('div',{}, title, !can && h('p',{class:'fnote'},'VIEW ONLY. Unlock editing with the editor code to change characters.'),
      orig && !orig.active && h('p',{class:'fnote'},'This character is inactive: it is not used in new matches.'), banner,
      h('div',{class:'egrid'}, side, form), histBox,
      h('div',{class:'foot efoot'}, left, err, h('div',{class:'fr'}, cancelB, can && saveB)))});
  box.addEventListener('keydown',e => { if (e.key === 'Escape') { e.stopPropagation(); tryClose(); } });
  document.addEventListener('paste',onPaste);
  changed(); (els.name || cancelB).focus();

  // inline confirm, so the panel (and its unsaved edits) stays open underneath
  function ask(t, text, yes, fn) {
    const o = h('div',{class:'ask2',role:'alertdialog'}, h('div',{class:'panel'}, h('h2',{},t), h('p',{},text),
      h('div',{class:'row'}, btn('GO BACK','ghost',() => o.remove()), btn(yes,'red',() => { o.remove(); fn(); }))));
    box.append(o); o.querySelector('.btn').focus();
  }
  function tryClose() { if (can && dirty()) ask('DISCARD YOUR CHANGES?','Your edits to this character have not been saved.','DISCARD',() => closeModal()); else closeModal(); }
  function busy(on) { box.querySelectorAll('.efoot .btn, .pbtns .btn').forEach(b => b.disabled = on); saveB.textContent = on ? 'SAVING...' : creating ? 'ADD CHARACTER' : 'SAVE CHANGES'; }
  function fail(e) {
    busy(false); sfx('wrong');
    err.textContent = e.code === 'CHANGED_ELSEWHERE' ? 'Someone else saved this character after you opened it. Your edits are still here: note anything you need, then close and reopen it.' : editErr(e);
    if (e.code === 'BAD_FIELD' && els[e.detail]) { els[e.detail].closest('label').classList.add('bad'); els[e.detail].focus(); }
  }
  async function done(saved, msg) {
    const n = norm(saved), i = ROSTER.findIndex(c => c.id === n.id);
    if (i >= 0) ROSTER[i] = n; else ROSTER.push(n);
    setCast(ROSTER); closeModal(); sfx('achievement'); toast('Changes apply to new matches.',{title:msg,gold:true,icon:'star',ms:3500});
    redraw && redraw();
    const el = document.querySelector(`.rcard[data-id="${n.id}"]`); if (el) { el.classList.add('saved'); el.scrollIntoView({block:'nearest'}); }
  }
  async function save() {
    const v = read(), bad = check(v);
    if (bad) { els[bad[0]].closest('label').classList.add('bad'); els[bad[0]].focus(); err.textContent = bad[1]; sfx('wrong'); return; }
    busy(true);
    const cid = orig ? orig.id : uniqueSlug(v.name), data = {...v, photo_path: orig ? orig.photo_path ?? null : null};
    try {
      if (mode === 'new') data.photo_path = await uploadPhoto(cid, await crop.blob());   // a failed upload stops here: nothing saved
      if (mode === 'remove') data.photo_path = null;
      const saved = await rpc('gw_save_character',{p_id:cid, p_data:data, p_version: orig ? orig.version : null});
      done(saved, creating ? 'CHARACTER ADDED SUCCESSFULLY!' : 'CHARACTER UPDATED SUCCESSFULLY!');
    } catch (e) { fail(e); }
  }
  async function setActive(on) {
    busy(true);
    try { done(await rpc('gw_set_character_active',{p_id:orig.id, p_active:on, p_version:orig.version}), on ? 'CHARACTER BACK IN THE ROSTER!' : 'CHARACTER REMOVED FROM THE ROSTER'); }
    catch (e) { fail(e); }
  }
  async function resetIt() {
    busy(true);
    try { done(await rpc('gw_reset_character',{p_id:orig.id, p_version:orig.version}), 'CHARACTER RESET TO DEFAULT!'); } catch (e) { fail(e); }
  }
  edPanel = {notify() {
    if (!orig) return; const now = ROSTER.find(c => c.id === orig.id);
    if (now && now.version !== orig.version) { banner.hidden = false; banner.textContent = `${now.updated_by_name || 'Someone'} just changed this character. Close and reopen it to see their version.`; }
  }};
}

/* ================= PARTICLES + CONFETTI ================= */
(() => {
  const c = $('#bg'), x = c.getContext('2d'), col = ['#3d7bff','#9d5cff','#ff3d9a','#4be8ff']; let w, hh, ps;
  const size = () => { w = c.width = innerWidth; hh = c.height = innerHeight; ps = Array.from({length:46},(_,i) => ({x:Math.random()*w,y:Math.random()*hh,s:2+(i%3)*2,v:.15+Math.random()*.4,c:col[i%4],o:.15+Math.random()*.35})); };
  size(); addEventListener('resize',size); let last = 0;
  const tick = t => {
    if (t - last > 32) { last = t; x.clearRect(0,0,w,hh); for (const p of ps) { p.y -= p.v*2; if (p.y < -8) { p.y = hh+8; p.x = Math.random()*w; } x.globalAlpha = p.o; x.fillStyle = p.c; x.fillRect(p.x|0,p.y|0,p.s,p.s); } }
    if (!reduced) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();
function confetti(n) {
  if (reduced) return;
  const c = $('#fx'), x = c.getContext('2d'), col = ['#3d7bff','#9d5cff','#ff3d9a','#4be8ff','#fff','#ffd84a']; c.width = innerWidth; c.height = innerHeight;
  const ps = Array.from({length:n},(_,i) => { const side = i%2, a = (side ? Math.PI*1.25 : Math.PI*1.75)+(Math.random()-.5)*.8, v = 11+Math.random()*13; return {x:side ? c.width : 0,y:c.height*.85,vx:Math.cos(a)*v*c.width/1400,vy:Math.sin(a)*v,s:6+(i%3)*4,c:col[i%6],d:Math.random()*25}; });
  const run = confetti.run = {}; let f = 0;
  const tick = () => {
    if (confetti.run !== run) return; f++; x.clearRect(0,0,c.width,c.height); let live = false;
    for (const p of ps) { if (f < p.d) { live = true; continue; } p.x += p.vx; p.y += p.vy; p.vy += .3; p.vx *= .99; if (p.y < c.height+20) { live = true; x.fillStyle = p.c; x.fillRect(p.x|0,p.y|0,p.s,Math.abs(Math.sin((f+p.d)/7))*p.s+2); } }
    if (live && f < 420) requestAnimationFrame(tick); else x.clearRect(0,0,c.width,c.height);
  };
  tick();
}

confetti.stop = () => { confetti.run = null; const c = $('#fx'); c.getContext('2d').clearRect(0,0,c.width,c.height); };

/* ================= BOOT ================= */
function boot() {
  const box = h('div',{class:'boot'}); screenEl.replaceChildren(box);
  const lines = ['GW-ARCADE SYSTEM  REV 3.0 ONLINE','VIDEO RAM ......... <OK','SOUND CHIP ........ <OK','SECRET VAULT ...... <LOCKED','LOADING 30 ICONS .. <OK'];
  let i = 0, done = false, t;
  const go = () => { if (done) return; done = true; clearInterval(t); removeEventListener('keydown',key); audio.start(); const code = roomFromUrl(); code ? enterRoom(code) : menu(); };
  const key = e => { if (!['Control','Shift','Alt','Meta','F5','F11','F12','Tab'].includes(e.key)) go(); };
  t = setInterval(() => {
    if (i < lines.length) { const [a,b] = lines[i].split('<'); box.append(h('p',{},a,b && h('span',{class:'ok'},b))); }
    else if (i === lines.length) box.append(h('button',{class:'go',type:'button',style:'text-align:left'},'PRESS ANY KEY TO START'));
    else clearInterval(t);
    i++;
  }, reduced ? 10 : 260);
  box.addEventListener('click',go); addEventListener('keydown',key);
}
applySettings(); loadPhotos(); boot(); rosterBoot();
})();
