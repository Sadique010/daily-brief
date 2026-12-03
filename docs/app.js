let KEY = null, INDEX = null, CUR = [], PROMO = false, CHK = false, LATEST = false;
const CACHE = {}, ORDER = {Important: 0, Normal: 1, Promotional: 2};
const main = document.getElementById('main');
let DONE = new Set();
try { DONE = new Set(JSON.parse(localStorage.getItem('done') || '[]')); } catch (e) {}
const persist = () => { try { localStorage.setItem('done', JSON.stringify([...DONE])); } catch (e) {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const b64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
const needs = e => !!(e.action || e.deadline || e.reply_required);
const rank = e => ORDER[e.importance] * 2 + (needs(e) ? 0 : 1);
const sortE = l => [...l].sort((a, b) => rank(a) - rank(b) || a.received.localeCompare(b.received));
const leftOf = l => l.filter(e => !DONE.has(e.id) && e.importance !== 'Promotional').length;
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
const getDay = async d => CACHE[d] || (CACHE[d] = await dec(d + '.enc'));

function entry(e, i) {
  const done = DONE.has(e.id);
  const todo = [e.action && 'Action: ' + e.action, e.deadline && 'Deadline: ' + e.deadline, e.reply_required && 'Reply needed'].filter(Boolean);
  return `<div class="item${done ? ' done' : ''}" data-id="${esc(e.id)}" data-imp="${esc(e.importance)}"><span class="num">${i}.</span>
    <input type="checkbox" class="chk" data-check ${done ? 'checked' : ''} aria-label="checked">
    <div class="body"><a class="t" href="#" data-more>${esc(e.subject)}</a>
    <div class="meta">${e.importance === 'Important' ? '<span class="imp">Important</span>' : ''}<span>${esc(e.sender_name)}</span><span>${e.received.slice(11, 16)}</span><span class="pill">${esc(e.category)}</span><a href="${gmail(e.id)}" target="_blank" rel="noopener">open in Gmail</a><a href="#" data-more>more</a></div>
    <div class="sum">${esc(e.summary)}</div>
    ${todo.length ? `<div class="act">${esc(todo.join(' | '))}</div>` : ''}
    <div class="more" hidden><b>From:</b> ${esc(e.sender_name)} &lt;${esc(e.sender_email)}&gt;<br><b>Key points:</b> ${esc(e.details || 'None')}</div></div></div>`;
}
function listHTML() {
  const open = CUR.filter(e => !DONE.has(e.id)), chk = CUR.filter(e => DONE.has(e.id));
  const core = open.filter(e => e.importance !== 'Promotional'), promo = open.filter(e => e.importance === 'Promotional');
  let n = 0, h = '';
  for (const lvl of ['Important', 'Normal']) {
    const L = core.filter(e => e.importance === lvl);
    if (L.length) h += `<div class="sec">${lvl} (${L.length})</div>` + L.map(e => entry(e, ++n)).join('');
  }
  if (!core.length && CUR.length) h += '<p class="empty">All caught up. Nothing left to check.</p>';
  if (promo.length) h += `<div class="sec">Promotional and newsletters (${promo.length}) <a href="#" data-promo>${PROMO ? 'hide' : 'show'}</a> <a href="#" data-allpromo>check all</a></div>` + (PROMO ? promo.map(e => entry(e, ++n)).join('') : '');
  if (chk.length) h += `<div class="sec">Checked (${chk.length}) <a href="#" data-chk>${CHK ? 'hide' : 'show'}</a></div>` + (CHK ? chk.map((e, i) => entry(e, i + 1)).join('') : '');
  return h;
}
function refresh() {
  const l = document.getElementById('list'), s = document.getElementById('stat');
  if (l) l.innerHTML = listHTML();
  if (s) s.textContent = `${CUR.length} emails | ${CUR.filter(e => e.importance === 'Important').length} important | ${leftOf(CUR)} left to check`;
  if (LATEST) document.title = (leftOf(CUR) ? `(${leftOf(CUR)}) ` : '') + 'Daily Brief';
}
function dayView(d, b) {
  const D = INDEX.days, i = D.findIndex(x => x.date === d);
  LATEST = i === 0; CUR = sortE(b.emails);
  const nav = [i < D.length - 1 ? `<a href="#d-${D[i + 1].date}">&larr; older</a>` : '', i > 0 ? `<a href="#d-${D[i - 1].date}">newer &rarr;</a>` : ''].filter(Boolean).join(' | ');
  const fails = (b.failed_items || []).map(f => `<div class="row"><a href="${gmail(f.id)}" target="_blank" rel="noopener">${esc(f.subject)}</a></div>`).join('');
  return `<div class="head"><b>Mail received on ${fmtDate(d)}</b> <span class="meta">${nav}</span><br><span id="stat"></span></div>
    ${b.partial ? '<div class="warn">Incomplete: only part of this day was processed.</div>' : ''}
    <div id="list"></div>
    ${fails ? `<div class="sec">Could not be summarised (${b.failed_items.length}). Open these in Gmail:</div>${fails}` : ''}
    ${CUR.length ? '' : '<p class="empty">No emails received on this day.</p>'}`;
}
function banner() {
  const ist = new Date(Date.now() + 19800000);
  const expected = new Date(ist.getTime() - (ist.getUTCHours() < 8 ? 2 : 1) * 86400000).toISOString().slice(0, 10);
  const latest = INDEX.days.length ? INDEX.days[0].date : null;
  return latest && latest >= expected ? '' : `<div class="warn">${latest ? `Latest brief is for ${esc(latest)}; ${esc(expected)} was expected.` : 'No briefs yet.'} The daily job may have failed. Check the Actions tab on GitHub.</div>`;
}
async function route() {
  PROMO = CHK = LATEST = false;
  const h = location.hash.slice(1) || 'today', days = INDEX.days;
  let html = '';
  try {
    if (h === 'today') html = days.length ? dayView(days[0].date, await getDay(days[0].date)) : '<p class="empty">No briefs yet.</p>';
    else if (h.startsWith('d-') && days.some(d => d.date === h.slice(2))) html = dayView(h.slice(2), await getDay(h.slice(2)));
    else if (h === 'past') {
      const bs = await Promise.all(days.map(d => getDay(d.date)));
      html = '<div class="head"><b>Past briefs</b></div>' + days.map((d, i) => {
        const left = leftOf(bs[i].emails);
        return `<div class="row"><a href="#d-${d.date}">${fmtDate(d.date)}</a> <span class="meta">${d.emails} emails</span> ${left ? `<span class="left">${left} left to check</span>` : '<span class="meta">all checked</span>'}</div>`;
      }).join('');
    } else html = '<p class="empty">Page not found.</p>';
  } catch (err) { html = '<p class="empty">Could not load this page.</p>'; }
  main.innerHTML = banner() + html;
  refresh();
  window.scrollTo(0, 0);
}
function toggle(id) { DONE.has(id) ? DONE.delete(id) : DONE.add(id); persist(); refresh(); }

document.addEventListener('click', ev => {
  const t = ev.target, it = t.closest('.item');
  if (t.closest('#lock')) { ev.preventDefault(); forgetKey().catch(() => {}).then(() => location.reload()); }
  else if (t.closest('[data-promo]')) { ev.preventDefault(); PROMO = !PROMO; refresh(); }
  else if (t.closest('[data-chk]')) { ev.preventDefault(); CHK = !CHK; refresh(); }
  else if (t.closest('[data-allpromo]')) {
    ev.preventDefault();
    const L = CUR.filter(e => e.importance === 'Promotional' && !DONE.has(e.id));
    if (L.length && confirm(`Mark ${L.length} promotional email(s) as checked?`)) { L.forEach(e => DONE.add(e.id)); persist(); refresh(); }
  } else if (it && t.closest('[data-check]')) { ev.preventDefault(); toggle(it.dataset.id); }
  else if (it && t.closest('[data-more]')) { ev.preventDefault(); const m = it.querySelector('.more'); m.hidden = !m.hidden; }
});
window.addEventListener('hashchange', () => { if (KEY) route(); });
function unlock() { document.getElementById('gate').hidden = true; document.getElementById('nav').hidden = false; route(); }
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