import { fetchIncidents, ack } from './api.js';

const REFRESH_MS = 2000; // R4

const board = document.querySelector('[data-testid="board"]');
const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const status = document.querySelector('.status');
const panel = document.querySelector('[data-testid="incident-panel"]');
const panelAck = panel.querySelector('[data-testid="panel-ack"]');
const panelAcked = panel.querySelector('.panel-acked');

const incidents = new Map(); // incident id -> incident
let openId = null; // the incident the panel names; refreshes never change it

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

// Product's decision (step 2): Ack leaves the row. A row opens its incident panel; Ack lives there and acks
// the incident the panel names, so a row moving under the pointer can no longer ack the wrong incident.
function openPanel(id) {
  const i = incidents.get(id);
  if (!i) return;
  openId = id;
  panel.dataset.id = id;
  panel.querySelector('.panel-id').textContent = id;
  panel.querySelector('.panel-sev').textContent = i.severity;
  panel.querySelector('.panel-sev').className = `panel-sev ${i.severity}`;
  panel.querySelector('.panel-service').textContent = i.service;
  panel.querySelector('.panel-region').textContent = i.region;
  panel.querySelector('.panel-summary').textContent = i.summary;
  const opened = panel.querySelector('.panel-opened');
  opened.innerHTML = `<time datetime="${esc(i.openedAt)}" title="${esc(i.openedAt)}">${esc(localTime(i.openedAt))}</time>`;
  const done = acked.has(id);
  panelAck.hidden = done;
  panelAck.disabled = false;
  panelAck.textContent = `Ack ${id}`;
  panelAcked.hidden = !done;
  panel.hidden = false;
  for (const [rid, li] of rows) li.classList.toggle('is-open', rid === id);
}

function closePanel() {
  openId = null;
  panel.hidden = true;
  for (const li of rows.values()) li.classList.remove('is-open');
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
    <span class="act"></span>`;
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  li.setAttribute('aria-label', `Open ${i.id}`);
  if (acked.has(i.id)) markAcked(li, acked.get(i.id));
  return li;
}

// A row opens its panel (by click, Enter or Space).
list.addEventListener('click', (e) => {
  const li = e.target.closest('[data-testid="incident-row"]');
  if (li) openPanel(li.dataset.id);
});
list.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const li = e.target.closest('[data-testid="incident-row"]');
  if (!li) return;
  e.preventDefault();
  openPanel(li.dataset.id);
});
panel.querySelector('.panel-close').addEventListener('click', closePanel);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) closePanel(); });

// R2 (changed): the panel's Ack sends api.ack(id) for the incident the panel names, and marks that row acked.
panelAck.addEventListener('click', async () => {
  const id = openId;
  if (!id || acked.has(id)) return;
  panelAck.disabled = true;
  panelAck.textContent = `Acking ${id}…`;
  try {
    const reply = await ack(id);
    acked.set(reply.id, reply.ackedAt);
    const li = rows.get(reply.id);
    if (li) markAcked(li, reply.ackedAt);
    if (openId === reply.id) openPanel(reply.id);
  } catch (err) {
    console.error(err);
    status.textContent = '· ack failed, try again';
    if (openId === id) openPanel(id);
  }
});

// R1: keyed update — new incidents go in at the top, newest first; existing rows keep their DOM (and ack state).
function render(incidents) {
  const sorted = [...incidents].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt));
  const seen = new Set();
  let prev = null;
  for (const i of sorted) {
    seen.add(i.id);
    incidents.set(i.id, i);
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
      incidents.delete(id);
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
