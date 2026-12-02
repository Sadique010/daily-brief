let KEY = null, INDEX = null, CUR = [], F = {f: 'all', q: ''}, LATEST = false, PROMO_OPEN = false, CHK_OPEN = false;
const CACHE = {};
const ORDER = {Important: 0, Normal: 1, Promotional: 2};
const main = document.getElementById('main');
let DONE = new Set();
try { DONE = new Set(JSON.parse(localStorage.getItem('done') || '[]')); } catch (e) {}
const saveDone = () => { try { localStorage.setItem('done', JSON.stringify([...DONE])); } catch (e) {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const sortE = l => [...l].sort((a, b) =>
  ORDER[a.importance] - ORDER[b.importance] ||
  (a.category === 'Newsletters') - (b.category === 'Newsletters') ||
  b.received.localeCompare(a.received));
const b64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
const isAct = e => !!(e.action || e.deadline || e.reply_required);

// remember-on-device: stores the non-extractable derived key (never the passphrase)
const idb = (mode, fn) => new Promise((res, rej) => {
  const r = indexedDB.open('brief', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k');
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const tx = r.result.transaction('k', mode), out = fn(tx.objectStore('k'));
    tx.oncomplete = () => res(out && out.result);
    tx.onerror = () => rej(tx.error);
  };
});
const saveKey = k => idb('readwrite', s => s.put(k, 'key'));
const loadKey = () => idb('readonly', s => s.get('key'));
const forgetKey = () => idb('readwrite', s => s.delete('key'));

async function deriveKey(pass) {
  const r = await fetch('data/salt.txt', {cache: 'no-store'});
  if (!r.ok) throw new Error('no salt');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(await r.text()), iterations: 600000, hash: 'SHA-256'},
    base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
}
async function dec(file) {
  const r = await fetch('data/' + file, {cache: 'no-store'});
  if (!r.ok) throw new Error('missing ' + file);
  const raw = b64(await r.text());
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: raw.slice(0, 12)}, KEY, raw.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function getDay(d) { return CACHE[d] || (CACHE[d] = await dec(d + '.enc')); }
async function allEmails() {
  const out = [];
  for (const x of INDEX.days) (await getDay(x.date)).emails.forEach(e => out.push({...e, _d: x.date}));
  return out;
}

const CHIPS = [['all', 'All'], ['important', 'Important'], ['action', 'Needs action'], ['promo', 'Promotional']];
const match = (e, f) => f === 'all' || (f === 'important' && e.importance === 'Important') ||
  (f === 'action' && isAct(e)) || (f === 'promo' && e.importance === 'Promotional');
const tools = () => `<div class="tools">${CHIPS.map(([k, l]) =>
  `<a href="#" class="chip${F.f === k ? ' on' : ''}" data-f="${k}">${l} (${CUR.filter(e => !DONE.has(e.id) && match(e, k)).length})</a>`).join('')}
  <input id="q" placeholder="search ( / )" value="${esc(F.q)}"> <a href="#" class="chip" data-all>check all shown</a></div>`;
function visible() {
  const q = F.q.toLowerCase();
  return CUR.filter(e => match(e, F.f) && (!q || (e.subject + e.summary + e.sender_name + e.category).toLowerCase().includes(q)));
}
function listHTML() {
  const L = visible(), open = L.filter(e => !DONE.has(e.id)), chk = L.filter(e => DONE.has(e.id));
  const sec = (a, n = 0) => a.map((e, i) => entry(e, n + i + 1, e._d)).join('');
  const promo = open.filter(e => e.importance === 'Promotional'), core = open.filter(e => e.importance !== 'Promotional');
  const forced = F.f === 'promo' || !!F.q, showPromo = PROMO_OPEN || forced;
  let h = core.length ? sec(core) : `<p class="empty">${!L.length ? 'Nothing matches.' : promo.length ? 'Nothing important or normal left.' : 'All checked. Nothing left here.'}</p>`;
  if (promo.length) h += `<div class="sechead">Promotional and newsletters (${promo.length}) ${forced ? '' : `<a href="#" data-promo>${showPromo ? 'hide' : 'show'}</a>`}</div>` + (showPromo ? sec(promo, core.length) : '');
  if (chk.length) h += `<div class="sechead">Checked (${chk.length}) <a href="#" data-chk>${CHK_OPEN ? 'hide' : 'show'}</a></div>` + (CHK_OPEN ? sec(chk) : '');
  return h;
}
function listView(head, E) {
  CUR = E;
  return head + tools() + '<div class="keys">keys: j/k move | o open | x check | g Gmail | / search</div><div id="list">' + listHTML() + '</div>';
}
const relist = () => { document.querySelector('.tools').outerHTML = tools(); document.getElementById('list').innerHTML = listHTML(); };

function entry(e, i, date) {
  const act = [e.action && 'Action: ' + e.action, e.deadline && 'Deadline: ' + e.deadline, e.reply_required && 'Reply required'].filter(Boolean);
  const done = DONE.has(e.id);
  return `<div class="item${e.importance === 'Important' ? ' imp' : ''}${done ? ' done' : ''}" data-id="${esc(e.id)}"><span class="num">${i}.</span><input type="checkbox" class="chk" data-done ${done ? 'checked' : ''} aria-label="check this email"><div class="body">
    <a class="t" href="#" data-toggle>${esc(e.subject)}</a>
    <div class="meta">${esc(e.sender_name)} | ${date ? esc(date) + ' ' : ''}${e.received.slice(11, 16)} IST | ${esc(e.category)} |
      <span class="${e.importance === 'Important' ? 'imp' : ''}">${esc(e.importance)}</span> | <a href="#" data-toggle>details</a></div>
    <div class="sum">${esc(e.summary)}</div>
    ${act.length ? `<div class="act">${esc(act.join(' | '))}</div>` : ''}
    <div class="more" hidden>
      <p><b>From:</b> ${esc(e.sender_name)} &lt;${esc(e.sender_email)}&gt;</p>
      <p><b>Key points:</b> ${esc(e.details || 'None')}</p>
      <p><a href="https://mail.google.com/mail/u/0/#all/${encodeURIComponent(e.id)}" target="_blank" rel="noopener">open in Gmail</a></p>
    </div></div></div>`;
}

function dayView(d, b) {
  const E = sortE(b.emails), D = INDEX.days, i = D.findIndex(x => x.date === d);
  const imp = E.filter(e => e.importance === 'Important').length;
  const act = E.filter(isAct).length;
  const cats = new Set(E.map(e => e.category)).size;
  LATEST = i === 0;
  const nav = [i < D.length - 1 ? `<a href="#d-${D[i + 1].date}">&larr; older</a>` : '', i > 0 ? `<a href="#d-${D[i - 1].date}">newer &rarr;</a>` : ''].filter(Boolean).join(' | ');
  const head = `<div class="head"><b>Briefing for ${fmtDate(d)}</b> <span class="meta">${nav}</span><br>${E.length} emails | ${imp} important | ${act} need action | ${cats} categories | <span id="left">${E.filter(e => !DONE.has(e.id)).length}</span> unchecked
    ${b.failed ? `<br><span class="imp">${b.failed} email(s) could not be processed.</span>` : ''}
    ${b.partial ? `<br><span class="imp">Incomplete: only part of this day was processed.</span>` : ''}</div>`;
  if (!E.length) CUR = [];
  return E.length ? listView(head, E) : head + '<p class="empty">No emails received on this day.</p>';
}

function banner() {
  const ist = new Date(Date.now() + 19800000);
  const expected = new Date(ist.getTime() - (ist.getUTCHours() < 9 ? 2 : 1) * 86400000).toISOString().slice(0, 10);
  const latest = INDEX.days.length ? INDEX.days[0].date : null;
  if (latest && latest >= expected) return '';
  return `<div class="warn">${latest ? `Latest brief is for ${esc(latest)}, but ${esc(expected)} was expected.` : 'No briefs yet.'} The daily job may have failed. Check the Actions tab on GitHub.</div>`;
}

async function route() {
  F = {f: 'all', q: ''}; LATEST = false; PROMO_OPEN = CHK_OPEN = false;
  const h = location.hash.slice(1) || 'today', days = INDEX.days;
  let html;
  try {
    if (h === 'today') html = days.length ? dayView(days[0].date, await getDay(days[0].date)) : '<p class="empty">No briefings yet.</p>';
    else if (h === 'past') html = '<div class="head"><b>Past briefings</b></div>' +
      days.map(d => `<div class="row"><a href="#d-${d.date}">${fmtDate(d.date)}</a> <span class="meta">${d.emails} emails</span></div>`).join('');
    else if (h.startsWith('d-') && days.some(d => d.date === h.slice(2))) html = dayView(h.slice(2), await getDay(h.slice(2)));
    else if (h === 'categories') {
      const c = {};
      (await allEmails()).forEach(e => c[e.category] = (c[e.category] || 0) + 1);
      html = '<div class="head"><b>Categories</b> (all days)</div>' +
        Object.keys(c).sort().map(k => `<div class="row"><a href="#c-${slug(k)}">${esc(k)}</a> <span class="meta">${c[k]}</span></div>`).join('');
    } else if (h.startsWith('c-')) {
      const list = sortE((await allEmails()).filter(e => slug(e.category) === h.slice(2)));
      html = listView(`<div class="head"><b>${esc(list[0]?.category || 'Unknown category')}</b></div>`, list);
    } else if (h === 'about') html = '<div class="head"><b>About</b></div><p>Daily Brief shows AI-generated summaries of yesterday\'s email. Summaries can be wrong; open the original in Gmail before acting on anything important.</p>';
    else html = '<p class="empty">Page not found.</p>';
  } catch (err) { html = '<p class="empty">Could not load this page.</p>'; }
  main.innerHTML = banner() + html;
  refreshStats();
  window.scrollTo(0, 0);
}

function toggleMore(it) { const m = it.querySelector('.more'); m.hidden = !m.hidden; }
const getItems = () => [...document.querySelectorAll('#list .item')];
function selectAt(i) {
  const it = getItems();
  if (!it.length) return;
  it.forEach(x => x.classList.remove('sel'));
  const t = it[Math.max(0, Math.min(it.length - 1, i))];
  t.classList.add('sel'); t.scrollIntoView({block: 'nearest'});
}
function refreshStats() {
  const l = document.getElementById('left');
  if (l) l.textContent = CUR.filter(e => !DONE.has(e.id)).length;
  if (LATEST) {
    const n = CUR.filter(e => e.importance === 'Important' && !DONE.has(e.id)).length;
    document.title = (n ? `(${n}) ` : '') + 'Daily Brief';
  }
}
function toggleDone(it, keepSel) {
  const id = it.dataset.id, idx = getItems().indexOf(it);
  DONE.has(id) ? DONE.delete(id) : DONE.add(id);
  saveDone(); relist(); refreshStats();
  if (keepSel) selectAt(idx);
}

document.addEventListener('click', ev => {
  const t = ev.target, it = t.closest('.item');
  const chip = t.closest('[data-f]');
  if (chip) { ev.preventDefault(); F.f = chip.dataset.f; relist(); return; }
  if (t.closest('[data-all]')) {
    ev.preventDefault();
    const L = visible().filter(e => !DONE.has(e.id));
    if (L.length && confirm(`Mark ${L.length} email(s) as checked?`)) { L.forEach(e => DONE.add(e.id)); saveDone(); relist(); refreshStats(); }
    return;
  }
  if (t.closest('[data-promo]')) { ev.preventDefault(); PROMO_OPEN = !PROMO_OPEN; relist(); return; }
  if (t.closest('[data-chk]')) { ev.preventDefault(); CHK_OPEN = !CHK_OPEN; relist(); return; }
  if (t.closest('#lock')) { ev.preventDefault(); forgetKey().catch(() => {}).then(() => location.reload()); return; }
  if (!it) return;
  if (t.closest('[data-toggle]')) { ev.preventDefault(); toggleMore(it); }
  else if (t.closest('[data-done]')) { ev.preventDefault(); toggleDone(it, false); }
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'q') { F.q = ev.target.value; document.getElementById('list').innerHTML = listHTML(); }
});
document.addEventListener('keydown', ev => {
  if (!KEY || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.target.tagName === 'INPUT') { if (ev.key === 'Escape') ev.target.blur(); return; }
  const k = ev.key;
  if (k === '/') { const q = document.getElementById('q'); if (q) { ev.preventDefault(); q.focus(); } return; }
  const items = getItems();
  if (!items.length) return;
  const cur = items.findIndex(x => x.classList.contains('sel'));
  if (k === 'j') selectAt(cur + 1);
  else if (k === 'k') selectAt(cur < 0 ? 0 : cur - 1);
  else if (cur >= 0) {
    const it = items[cur];
    if (k === 'o' || k === 'Enter') toggleMore(it);
    else if (k === 'x') toggleDone(it, true);
    else if (k === 'g') { const a = it.querySelector('.more a[href^="https"]'); if (a) window.open(a.href, '_blank', 'noopener'); }
  }
});
window.addEventListener('hashchange', () => { if (KEY) route(); });

function unlock() {
  document.getElementById('gate').hidden = true;
  document.getElementById('nav').hidden = false;
  route();
}
document.getElementById('gate').addEventListener('submit', async ev => {
  ev.preventDefault();
  const msg = document.getElementById('msg'), input = document.getElementById('pass');
  msg.textContent = 'Decrypting...';
  try {
    KEY = await deriveKey(input.value);
    INDEX = await dec('index.enc');
    input.value = '';
    if (document.getElementById('remember').checked) { try { await saveKey(KEY); } catch (e) {} }
    unlock();
  } catch (err) { KEY = null; msg.textContent = 'Wrong passphrase, or data not available.'; }
});
(async () => {
  try {
    const k = await loadKey();
    if (!k) return;
    KEY = k; INDEX = await dec('index.enc'); unlock();
  } catch (err) {
    KEY = null;
    if (err && err.name === 'OperationError') forgetKey().catch(() => {});
  }
})();