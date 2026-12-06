import { fetchIncidents, ack } from './api.js';

const REFRESH_MS = 2000; // R4

const board = document.querySelector('[data-testid="board"]');
const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const status = document.querySelector('.status');

const rows = new Map(); // incident id -> <li>
const acked = new Map(); // incident id -> ackedAt

// R5: viewer's local time zone; day/month order from the viewer's locale (dd/mm for EU locales).
const locale = navigator.language || undefined;
const dateFmt = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' });
const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
const dayFirst = (() => {
  const order = dateFmt.formatToParts(new Date(Date.UTC(2026, 10, 12))).map((p) => p.type);
  return order.indexOf('day') < order.indexOf('month');
})();
export function localTime(iso) {
  const d = new Date(iso);
  const parts = Object.fromEntries(dateFmt.formatToParts(d).map((p) => [p.type, p.value]));
  const date = dayFirst ? `${parts.day}/${parts.month}` : `${parts.month}/${parts.day}`;
  return `${date} ${timeFmt.format(d)}`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function markAcked(li, ackedAt) {
  const cell = li.querySelector('.act');
  cell.innerHTML = `<span data-testid="acked" class="acked" title="acked ${esc(ackedAt)}">✓ acked</span>`;
  li.classList.add('is-acked');
}

function buildRow(i) {
  const li = document.createElement('li');
  li.setAttribute('data-testid', 'incident-row');
  li.dataset.id = i.id;
  li.className = `row ${i.severity}`;
  li.innerHTML = `
    <span class="id">${esc(i.id)}</span>
    <span class="sev">${esc(i.severity)}</span>
    <span class="what">${esc(i.service)} · ${esc(i.region)} · ${esc(i.summary)}</span>
    <time datetime="${esc(i.openedAt)}" title="${esc(i.openedAt)}">${esc(localTime(i.openedAt))}</time>
    <span class="act"><button type="button" data-testid="ack">Ack</button></span>`;
  if (acked.has(i.id)) markAcked(li, acked.get(i.id));
  return li;
}

// R2: Ack sends api.ack(id) for the row it sits in and marks that row acked.
list.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-testid="ack"]');
  if (!btn) return;
  const li = btn.closest('[data-testid="incident-row"]');
  const id = li.dataset.id;
  btn.disabled = true;
  btn.textContent = 'Acking…';
  try {
    const reply = await ack(id);
    acked.set(reply.id, reply.ackedAt);
    markAcked(rows.get(reply.id) || li, reply.ackedAt);
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    btn.textContent = 'Ack';
    status.textContent = '· ack failed, try again';
  }
});

// R1: keyed update — new incidents go in at the top, newest first; existing rows keep their DOM (and ack state).
function render(incidents) {
  const sorted = [...incidents].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
  const seen = new Set();
  let prev = null;
  for (const i of sorted) {
    seen.add(i.id);
    let li = rows.get(i.id);
    if (!li) {
      li = buildRow(i);
      rows.set(i.id, li);
    }
    const want = prev ? prev.nextSibling : list.firstChild;
    if (li !== want) list.insertBefore(li, want);
    prev = li;
  }
  for (const [id, li] of rows) {
    if (!seen.has(id)) {
      li.remove();
      rows.delete(id);
    }
  }
  empty.hidden = sorted.length > 0;
}

async function refresh() {
  try {
    const page = await fetchIncidents();
    render(page.incidents);
    loader.remove(); // R3: gone once incidents load
    board.setAttribute('aria-busy', 'false');
    status.textContent = `· updated ${timeFmt.format(new Date(page.updatedAt))}`;
  } catch (err) {
    console.error(err);
    status.textContent = '· refresh failed, retrying';
  } finally {
    setTimeout(refresh, REFRESH_MS); // R4: every 2 s while open
  }
}

board.setAttribute('aria-busy', 'true');
refresh();
