let KEY = null, INDEX = null, CUR = [], PROMO = false, CHK = false, LATEST = false, SELID = null, TOAST_T, CURD = null, LASTCHK = 0, Q = '';
const CACHE = {}, ORDER = {Important: 0, Normal: 1, Promotional: 2};
const main = document.getElementById('main');
let DONE = new Set();
try { DONE = new Set(JSON.parse(localStorage.getItem('done') || '[]')); } catch (e) {}
const persist = () => { try { localStorage.setItem('done', JSON.stringify([...DONE])); } catch (e) {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const relDay = d => { const a = new Date(d + 'T00:00:00'), n = new Date(); n.setHours(0, 0, 0, 0); const k = Math.round((n - a) / 864e5); return k === 0 ? 'Today' : k === 1 ? 'Yesterday' : k > 1 && k < 7 ? a.toLocaleDateString('en-IN', {weekday: 'long'}) : a.toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'}); };
const shortDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', {day: 'numeric', month: 'short'});
const b64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
const needs = e => !!(e.action || e.deadline || e.reply_required);
const rank = e => ORDER[e.importance] * 2 + (needs(e) ? 0 : 1);
const sortE = l => [...l].sort((a, b) => rank(a) - rank(b) || a.received.localeCompare(b.received));
const leftOf = l => l.filter(e => !DONE.has(e.id) && e.importance !== 'Promotional').length;
function toast(msg, undo) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button type="button">Undo</button>' : '') + '<i></i>';
  const close = () => { t.classList.remove('show'); setTimeout(() => t.remove(), 260); };
  if (undo) t.querySelector('button').onclick = () => { undo(); close(); };
  box.appendChild(t); requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(close, 6000);
  while (box.children.length > 3) box.firstChild.remove();
}
const gmail = id => 'https://mail.google.com/mail/u/0/#all/' + encodeURIComponent(id);

// remember on this device: stores the non-extractable derived key, never the passphrase
const idb = (mode, fn) => new Promise((res, rej) => {
  const r = indexedDB.open('brief', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k');
  r.onerror = () => rej(r.error);
  r.onsuccess = () => { const tx = r.result.transaction('k', mode), out = fn(tx.objectStore('k')); tx.oncomplete = () => res(out && out.result); tx.onerror = () => rej(tx.error); };
});
const saveKey = k => idb('readwrite', s => s.put(k, 'key'));
const loadKey = () => idb('readonly', s => s.get('key'));
const forgetKey = () => idb('readwrite', s => s.delete('key'));

async function deriveKey(pass) {
  const r = await fetch('data/salt.txt', {cache: 'no-store'});
  if (!r.ok) throw new Error('no salt');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(await r.text()), iterations: 600000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
}
async function dec(file) {
  const r = await fetch('data/' + file, {cache: 'no-store'});
  if (!r.ok) throw new Error('missing ' + file);
  const raw = b64(await r.text());
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: raw.slice(0, 12)}, KEY, raw.slice(12))));
}
let MUTED = new Set();
try { MUTED = new Set(JSON.parse(localStorage.getItem('muted') || '[]')); } catch (e) {}
const saveMuted = () => { try { localStorage.setItem('muted', JSON.stringify([...MUTED])); } catch (e) {} };
const muteDay = b => { (b.emails || []).forEach(e => { e.orig = e.orig || e.importance; e.importance = MUTED.has(e.sender_email) ? 'Promotional' : e.orig; }); return b; };
const getDay = async d => CACHE[d] || (CACHE[d] = muteDay(await dec(d + '.enc')));
const loadAll = () => Promise.all(INDEX.days.map(d => getDay(d.date).catch(() => {}))).then(refresh);
function markDone(id) { if (DONE.has(id)) return; DONE.add(id); persist(); refresh(); toast('Checked', () => toggle(id)); }

const sh = x => { x = String(x); return x.length > 20 ? x.slice(0, 19) + '…' : x; };
const allE = () => Object.values(CACHE).flatMap(b => b.emails || []);
const hue = x => { let h = 0; for (const c of String(x ?? '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function entry(e, i, day) {
  const done = DONE.has(e.id), promo = e.importance === 'Promotional';
  const todo = [e.action && 'Action: ' + e.action, e.deadline && 'Deadline: ' + e.deadline, e.reply_required && 'Reply needed'].filter(Boolean);
  const tags = [e.action && 'Action', e.deadline && 'Due ' + sh(e.deadline), e.reply_required && 'Reply'].filter(Boolean).join(' · ');
  const ini = (String(e.sender_name || '?').match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase();
  return `<div class="item${done ? ' done' : ''}${promo ? ' promo' : ''}${e.id === SELID ? ' sel' : ''}" data-id="${esc(e.id)}" data-imp="${esc(e.importance)}" style="--ch:${hue(e.category)}"><input type="checkbox" class="chk" data-check ${done ? 'checked' : ''} aria-label="checked">
    <span class="av" style="--h:${hue(e.sender_email || e.sender_name)}" aria-hidden="true">${esc(ini)}</span>
    <div class="body"><div class="from">${e.importance === 'Important' ? '<span class="imp">Important</span>' : ''}<b>${esc(e.sender_name)}</b><span class="time">${day ? shortDate(day) + ' · ' : ''}${e.received.slice(11, 16)}</span>${tags ? `<span class="act">${esc(tags)}</span>` : ''}</div>
    <a class="t" href="#" data-more>${esc(e.subject)}</a>
    <div class="sum">${esc(e.summary)}</div>
    <div class="meta"><a class="gm" href="${gmail(e.id)}" target="_blank" rel="noopener" title="Open in Gmail" aria-label="Open in Gmail"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z"/><path fill="#1e88e5" d="M3 16.2l3.614 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z"/><path fill="#e53935" d="M35 11.2L24 19.45 13 11.2 12 17l1 6.7 11 8.25 11-8.25 1-6.7z"/><path fill="#c62828" d="M3 12.298V16.2l10 7.5V11.2L9.876 8.859A4.298 4.298 0 0 0 3 12.298z"/><path fill="#fbc02d" d="M45 12.298V16.2l-10 7.5V11.2l3.124-2.341A4.298 4.298 0 0 1 45 12.298z"/></svg></a><a href="#" data-more>more</a></div>
    <div class="more" hidden>${promo ? esc(e.summary) + '<br>' : ''}<b>From:</b> ${esc(e.sender_name)} &lt;${esc(e.sender_email)}&gt;<br><b>Category:</b> ${esc(e.category)}${todo.length ? `<br><b>To do:</b> ${esc(todo.join(' | '))}` : ''}<br><b>Key points:</b> ${esc(e.details || 'None')}<br><a href="#" data-mute>${MUTED.has(e.sender_email) ? 'Unmute sender' : 'Mute sender'}</a></div></div></div>`;
}
function listHTML() {
  const q = Q.trim().toLowerCase(), hit = e => !q || [e.sender_name, e.subject, e.summary, e.category].join(' ').toLowerCase().includes(q), src = CUR.filter(hit);
  const open = src.filter(e => !DONE.has(e.id)), chk = src.filter(e => DONE.has(e.id));
  const core = open.filter(e => e.importance !== 'Promotional'), promo = open.filter(e => e.importance === 'Promotional');
  let n = 0, h = '';
  const act = core.filter(needs), rest = core.filter(e => !needs(e));
  if (act.length) h += `<div class="sec">Needs action (${act.length})</div>` + act.map(e => entry(e, ++n)).join('');
  for (const lvl of ['Important', 'Normal']) {
    const L = rest.filter(e => e.importance === lvl);
    if (L.length) h += `<div class="sec">${lvl} (${L.length})${lvl === 'Normal' ? ' <a href="#" data-allnormal>check all</a>' : ''}</div>` + L.map(e => entry(e, ++n)).join('');
  }
  if (LATEST) {
    const old = [];
    for (const d of INDEX.days) if (d.date !== CURD && CACHE[d.date]) for (const e of sortE(CACHE[d.date].emails)) if (!DONE.has(e.id) && e.importance !== 'Promotional' && needs(e) && hit(e)) old.push([e, d.date]);
    if (old.length) h += `<div class="sec">Still open from earlier (${old.length})</div>` + old.slice(0, 15).map(([e, d]) => entry(e, ++n, d)).join('');
  }
  if (q && !src.length) h += '<p class="empty">No matches.</p>';
  else if (!core.length && CUR.length) h += '<div class="empty ok"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/><path d="m15 25 6 6 12-13"/></svg><b>All caught up</b><span>Nothing left to check.</span></div>';
  if (promo.length) h += `<div class="sec">Promotional and newsletters (${promo.length}) <a href="#" data-promo>${PROMO ? 'hide' : 'show'}</a> <a href="#" data-allpromo>check all</a></div>` + (PROMO || q ? promo.map(e => entry(e, ++n)).join('') : '');
  if (chk.length) h += `<div class="sec">Checked (${chk.length}) <a href="#" data-chk>${CHK ? 'hide' : 'show'}</a></div>` + (CHK ? chk.map((e, i) => entry(e, i + 1)).join('') : '');
  return h;
}
function refresh() {
  const l = document.getElementById('list'), s = document.getElementById('stat'), y = window.scrollY;
  const open = l ? [...l.querySelectorAll('.item')].filter(x => !x.querySelector('.more').hidden).map(x => x.dataset.id) : [];
  if (l) { l.innerHTML = listHTML(); open.forEach(id => { const m = l.querySelector(`.item[data-id="${CSS.escape(id)}"] .more`); if (m) m.hidden = false; }); window.scrollTo(0, y); }
  const nd = document.getElementById('nextday');
  if (nd) { const n = leftOf(CUR) === 0 && INDEX.days.find(x => x.date !== CURD && CACHE[x.date] && leftOf(CACHE[x.date].emails) > 0); nd.innerHTML = n ? `<a class="next" href="#d-${n.date}">Next day with unchecked mail &rarr;</a>` : ''; }
  if (s) s.textContent = `${CUR.length} emails | ${CUR.filter(e => e.importance === 'Important').length} important | ${leftOf(CUR)} left to check`;
  badges();
}
let FAV = -1;
function favicon(n) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#161616'; x.beginPath(); x.moveTo(16, 0); x.arcTo(64, 0, 64, 64, 16); x.arcTo(64, 64, 0, 64, 16); x.arcTo(0, 64, 0, 0, 16); x.arcTo(0, 0, 64, 0, 16); x.fill();
  x.fillStyle = '#FFB59C'; x.font = '600 38px sans-serif'; x.textAlign = 'center'; x.fillText('D', 30, 47);
  if (n > 0) { x.fillStyle = '#E8795A'; x.beginPath(); x.arc(46, 18, 16, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = '700 ' + (n > 9 ? 18 : 22) + 'px sans-serif'; x.fillText(n > 99 ? '99+' : n, 46, n > 9 ? 24 : 26); }
  const l = document.querySelector('link[rel=icon]'); if (l) l.href = c.toDataURL();
}
function badges() {
  const D = INDEX ? INDEX.days : []; if (!D.length) return;
  const lf = d => CACHE[d.date] ? leftOf(CACHE[d.date].emails) : 0, l0 = lf(D[0]), tot = D.reduce((a, d) => a + lf(d), 0);
  const set = (h, n) => { const b = document.querySelector(`#nav a[href="${h}"] .bd`); if (b) { b.textContent = n; b.hidden = !n; } };
  set('#today', l0); set('#past', tot - l0);
  document.title = (tot ? `(${tot}) ` : '') + 'Daily Brief';
  if (tot !== FAV) { FAV = tot; favicon(tot); if (navigator.setAppBadge) (tot ? navigator.setAppBadge(tot) : navigator.clearAppBadge()).catch(() => {}); }
}
function dayView(d, b) {
  const D = INDEX.days, i = D.findIndex(x => x.date === d);
  LATEST = i === 0; CURD = d; CUR = sortE(b.emails);
  const L = '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>', R = '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
  const nav = (i < D.length - 1 ? `<a data-nav="older" href="#d-${D[i + 1].date}" title="Older day ( [ )" aria-label="Older day">${L}</a>` : `<span class="off">${L}</span>`) + (i > 0 ? `<a data-nav="newer" href="#d-${D[i - 1].date}" title="Newer day ( ] )" aria-label="Newer day">${R}</a>` : `<span class="off">${R}</span>`);
  const fails = (b.failed_items || []).map(f => `<div class="row"><a href="${gmail(f.id)}" target="_blank" rel="noopener">${esc(f.subject)}</a></div>`).join('');
  const lab = relDay(d), sub = /\d/.test(lab) ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', {weekday: 'long'}) : fmtDate(d);
  return `<div class="head"><div class="title"><b>${lab}</b><span class="nav">${nav}</span></div><span class="dt">${sub}</span><span id="stat"></span></div>
    ${b.partial ? '<div class="warn">Incomplete: only part of this day was processed.</div>' : ''}
    <div id="list"></div>
    <div id="nextday"></div>
    ${fails ? `<div class="sec">Could not be summarised (${b.failed_items.length}). Open these in Gmail:</div>${fails}` : ''}
    ${CUR.length ? '' : '<p class="empty">No emails received on this day.</p>'}`;
}
function banner() {
  const ist = new Date(Date.now() + 19800000);
  const expected = new Date(ist.getTime() - (ist.getUTCHours() < 8 ? 2 : 1) * 86400000).toISOString().slice(0, 10);
  const latest = INDEX.days.length ? INDEX.days[0].date : null;
  return latest && latest >= expected ? '' : `<div class="warn">${latest ? `Latest brief is for ${esc(latest)}; ${esc(expected)} was expected.` : 'No briefs yet.'} The daily job may have failed. <a href="https://github.com/Sadique010/daily-brief/actions" target="_blank" rel="noopener">Open GitHub Actions</a></div>`;
}
async function route() {
  PROMO = CHK = LATEST = false; Q = '';
  const h = location.hash.slice(1) || 'today', days = INDEX.days;
  let html = '';
  try {
    if (h === 'today') html = days.length ? dayView(days[0].date, await getDay(days[0].date)) : '<p class="empty">No briefs yet.</p>';
    else if (h.startsWith('d-') && days.some(d => d.date === h.slice(2))) html = dayView(h.slice(2), await getDay(h.slice(2)));
    else if (h === 'past') {
      const bs = await Promise.all(days.map(d => getDay(d.date)));
      html = '<div class="head"><b>Past briefs</b></div>' + days.map((d, i) => ({d, left: leftOf(bs[i].emails)})).sort((a, b) => (b.left > 0) - (a.left > 0)).map(({d, left}) => {
        const tot = bs[days.indexOf(d)].emails.filter(e => e.importance !== 'Promotional').length, pct = tot ? Math.round((tot - left) / tot * 100) : 100;
        return `<div class="row"><a href="#d-${d.date}"><b>${relDay(d.date)}</b><span class="rd">${/\d/.test(relDay(d.date)) ? new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', {weekday: 'long'}) : shortDate(d.date)}</span></a><span class="meta">${d.emails} emails</span>${left ? `<span class="left">${left} left</span>` : '<span class="ok">all checked</span>'}<i class="bar" style="--p:${pct}"></i></div>`;
      }).join('');
    } else html = '<p class="empty">Page not found.</p>';
  } catch (err) { html = '<p class="empty">Could not load this page.</p>'; }
  main.innerHTML = banner() + html; main.classList.add('fresh'); setTimeout(() => main.classList.remove('fresh'), 700);
  refresh();
  window.scrollTo(0, 0);
}
function toggle(id) {
  const el = document.querySelector(`.item[data-id="${CSS.escape(id)}"]`);
  const go = () => { DONE.has(id) ? DONE.delete(id) : DONE.add(id); persist(); refresh(); if (navigator.vibrate) navigator.vibrate(8); };
  if (el && !DONE.has(id) && !CHK && !matchMedia('(prefers-reduced-motion:reduce)').matches) { el.style.height = el.offsetHeight + 'px'; void el.offsetHeight; el.classList.add('leaving'); setTimeout(go, 240); } else go();
}

document.addEventListener('click', ev => {
  const t = ev.target, it = t.closest('.item');
  if (t.closest('#lock')) { ev.preventDefault(); forgetKey().catch(() => {}).then(() => location.reload()); }
  else if (t.closest('[data-promo]')) { ev.preventDefault(); PROMO = !PROMO; refresh(); }
  else if (t.closest('[data-chk]')) { ev.preventDefault(); CHK = !CHK; refresh(); }
  else if (t.closest('[data-markall]')) {
    ev.preventDefault();
    const L = CUR.filter(e => !DONE.has(e.id));
    if (L.length) { L.forEach(e => DONE.add(e.id)); persist(); refresh(); toast(`${L.length} email(s) checked`, () => { L.forEach(e => DONE.delete(e.id)); persist(); refresh(); }); }
  } else if (t.closest('[data-allnormal]')) {
    ev.preventDefault();
    const L = CUR.filter(e => e.importance === 'Normal' && !needs(e) && !DONE.has(e.id));
    if (L.length) { L.forEach(e => DONE.add(e.id)); persist(); refresh(); toast(`${L.length} email(s) checked`, () => { L.forEach(e => DONE.delete(e.id)); persist(); refresh(); }); }
  } else if (t.closest('[data-allpromo]')) {
    ev.preventDefault();
    const L = CUR.filter(e => e.importance === 'Promotional' && !DONE.has(e.id));
    if (L.length) { L.forEach(e => DONE.add(e.id)); persist(); refresh(); toast(`${L.length} promotional email(s) checked`, () => { L.forEach(e => DONE.delete(e.id)); persist(); refresh(); }); }
  } else if (it && t.closest('[data-check]')) { ev.preventDefault(); const id = it.dataset.id, was = DONE.has(id); toggle(id); toast(was ? 'Unchecked' : 'Checked', () => toggle(id)); }
  else if (it && t.closest('[data-mute]')) {
    ev.preventDefault();
    const e = allE().find(x => x.id === it.dataset.id); if (!e || !e.sender_email) return;
    const em = e.sender_email, was = MUTED.has(em), flip = () => { MUTED.has(em) ? MUTED.delete(em) : MUTED.add(em); saveMuted(); Object.values(CACHE).forEach(muteDay); CUR = sortE(CUR); refresh(); };
    flip(); toast(was ? `Unmuted ${e.sender_name}` : `Muted ${e.sender_name}. Their mail now goes to promotional.`, flip);
  }
  else if (it && t.closest('a.gm')) { const id = it.dataset.id; setTimeout(() => markDone(id), 250); }
  else if (it && t.closest('[data-more]')) { ev.preventDefault(); const m = it.querySelector('.more'); m.hidden = !m.hidden; }
  else if (it && !t.closest('a,button,input,.more') && !String(getSelection())) { const m = it.querySelector('.more'); m.hidden = !m.hidden; }
});
document.addEventListener('keydown', ev => {
  const t = ev.target;
  if (!KEY || ev.metaKey || ev.ctrlKey || ev.altKey || (t.tagName === 'INPUT' && t.type !== 'checkbox') || t.isContentEditable) return;
  const k = ev.key, items = [...document.querySelectorAll('#list .item')], cur = items.findIndex(x => x.dataset.id === SELID);
  const pick = n => {
    const el = items[Math.max(0, Math.min(items.length - 1, n))];
    if (!el) return;
    items.forEach(x => x.classList.toggle('sel', x === el)); SELID = el.dataset.id;
    el.scrollIntoView({block: 'center', behavior: 'smooth'});
  };
  if (k === 'j') pick(cur + 1);
  else if (k === 'k') pick(cur < 0 ? 0 : cur - 1);
  else if (k === 'x' && cur >= 0) {
    const id = SELID, was = DONE.has(id), nxt = items[cur + 1] || items[cur - 1];
    SELID = nxt ? nxt.dataset.id : null; toggle(id);
    toast(was ? 'Unchecked' : 'Checked', () => toggle(id));
    const s = document.querySelector('#list .item.sel'); if (s) s.scrollIntoView({block: 'center', behavior: 'smooth'});
  }
  else if (k === 'o' && cur >= 0) { const id = SELID; window.open(gmail(id), '_blank', 'noopener'); markDone(id); }
  else if (k === 'e' && cur >= 0) { const m = items[cur].querySelector('.more'); m.hidden = !m.hidden; }
  else if (k === '[' || k === ']') { const a = document.querySelector(`.head a[data-nav=${k === '[' ? 'older' : 'newer'}]`); if (a) a.click(); }
  else if (k === 'r') reload(true);
  else if (k === '/') { const q = document.getElementById('q'); if (q) q.focus(); }
  else return;
  ev.preventDefault();
});
let TX = null;
document.addEventListener('touchstart', ev => {
  const it = ev.target.closest('.item');
  TX = it && ev.touches.length === 1 ? {it, x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, go: false} : null;
}, {passive: true});
document.addEventListener('touchmove', ev => {
  if (!TX) return;
  const dx = ev.touches[0].clientX - TX.x, dy = ev.touches[0].clientY - TX.y;
  if (!TX.go && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { TX = null; return; }
  if (dx > 12) TX.go = true;
  if (TX.go) { TX.dx = Math.max(0, Math.min(dx, 140)); TX.it.classList.add('swiping'); TX.it.style.setProperty('--dx', TX.dx + 'px'); TX.it.classList.toggle('arm', TX.dx > 90); }
}, {passive: true});
const endSwipe = act => {
  if (!TX) return;
  const {it, dx} = TX; TX = null; it.classList.remove('swiping', 'arm'); it.style.removeProperty('--dx');
  if (act && dx > 90) { const id = it.dataset.id, was = DONE.has(id); toggle(id); toast(was ? 'Unchecked' : 'Checked', () => toggle(id)); }
};
document.addEventListener('touchend', () => endSwipe(true), {passive: true});
document.addEventListener('touchcancel', () => endSwipe(false), {passive: true});
async function reload(force) {
  if (!KEY || (!force && Date.now() - LASTCHK < 60000)) return;
  LASTCHK = Date.now();
  try {
    const idx = await dec('index.enc');
    if (force || JSON.stringify(idx) !== JSON.stringify(INDEX)) { INDEX = idx; Object.keys(CACHE).forEach(k => delete CACHE[k]); await route(); loadAll(); if (force) toast('Refreshed'); }
  } catch (e) { if (force) toast('Could not refresh'); }
}
let PT = null;
document.addEventListener('touchstart', ev => { PT = window.scrollY === 0 && ev.touches.length === 1 ? {x: ev.touches[0].clientX, y: ev.touches[0].clientY} : null; }, {passive: true});
document.addEventListener('touchend', ev => {
  if (!PT) return;
  const t = ev.changedTouches[0], dy = t.clientY - PT.y, dx = t.clientX - PT.x; PT = null;
  if (dy > 110 && Math.abs(dx) < 60 && window.scrollY === 0) reload(true);
}, {passive: true});
document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
window.addEventListener('hashchange', () => { if (KEY) route(); });
function unlock() { document.getElementById('gate').hidden = true; document.getElementById('nav').hidden = false; route(); loadAll(); }
document.getElementById('gate').addEventListener('submit', async ev => {
  ev.preventDefault();
  const msg = document.getElementById('msg'), input = document.getElementById('pass');
  msg.textContent = 'Decrypting...';
  try {
    KEY = await deriveKey(input.value); INDEX = await dec('index.enc'); input.value = '';
    if (document.getElementById('remember').checked) { try { await saveKey(KEY); } catch (e) {} }
    unlock();
  } catch (err) { KEY = null; msg.textContent = 'Wrong passphrase, or data not available.'; }
});
(async () => {
  try { const k = await loadKey(); if (!k) return; KEY = k; INDEX = await dec('index.enc'); unlock(); }
  catch (err) { KEY = null; if (err && err.name === 'OperationError') forgetKey().catch(() => {}); }
})();