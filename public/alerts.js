// Alerts on the page: a list, a pop-up for new ones, and desktop notifications
// for as long as the page is open. The server decides what counts as an alert.
import { esc, clock, dayName } from '/charts.js';

const $ = (id) => document.getElementById(id), HOUR = 3_600_000;
const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const day = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const ago = (t) => { const m = Math.max(0, (Date.now() - t) / 60_000); return m < 2 ? 'Just now' : m < 60 ? `${Math.round(m)} minutes ago` : day(t) === day(Date.now()) ? clock(t) : `${dayName(t)}, ${clock(t)}`; };
const row = (a) => `<li class="alert ${a.level}"><b>${esc(a.title)}</b><p>${esc(a.text)}</p><p class="quiet">${ago(a.issued)}${a.hex && Date.now() - a.issued < 2 * HOUR ? ` <a href="/?plane=${esc(a.hex)}" data-plane="${esc(a.hex)}">Show it</a>` : ''}</p></li>`;

export function setupAlerts({ open } = {}) {
  const pop = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'pop' })), button = $('alerts-on'), canNotify = 'Notification' in window && isSecureContext;
  pop.setAttribute('role', 'status');
  let seen = Number(keep.get('alerts-seen')) || null, wanted = keep.get('alerts-desktop') === '1', drawn = '';
  const on = () => wanted && canNotify && Notification.permission === 'granted';
  const label = () => { if (!button) return; button.hidden = !canNotify; button.textContent = on() ? 'Stop notifying me' : 'Notify me here'; button.setAttribute('aria-pressed', on()); };
  if (button) button.onclick = async () => {
    if (on()) wanted = false;
    else {
      wanted = (await Notification.requestPermission()) === 'granted';
      $('alerts-note').textContent = wanted ? 'You will be told here while this page is open.' : 'Your browser is blocking notifications from this page. You can change that in its site settings.';
    }
    keep.set('alerts-desktop', wanted ? '1' : '0'); label();
  };
  label();
  if (open) $('alerts').addEventListener('click', (e) => { const hex = e.target.dataset?.plane; if (hex && open(hex)) e.preventDefault(); });

  function announce(a) {
    const el = document.createElement('div');
    el.className = `alert ${a.level}`;
    el.innerHTML = `<b>${esc(a.title)}</b><p>${esc(a.text)}</p><button type="button" aria-label="Dismiss">×</button>`;
    el.querySelector('button').onclick = () => el.remove();
    pop.append(el);
    setTimeout(() => el.remove(), 30_000);
    if (on()) { const n = new Notification(a.title, { body: a.text, tag: a.id, icon: '/icon.svg' }); n.onclick = () => { window.focus(); n.close(); }; }
  }
  return function render(alerts) {
    if (!alerts) return;
    // On a first visit nothing is new; after that, announce whatever has arrived since.
    const newest = Math.max(0, ...alerts.list.map((a) => a.issued));
    if (seen !== null) alerts.list.filter((a) => a.issued > seen && Date.now() - a.issued < HOUR).slice(0, 3).reverse().forEach(announce);
    if (seen === null || newest > seen) { seen = Math.max(newest, 1); keep.set('alerts-seen', seen); }
    if (!$('alerts-list')) return;
    const html = alerts.list.length ? alerts.list.slice(0, 3).map(row).join('') : '<li class="quiet">Nothing unusual so far. Emergency codes and new records will show here.</li>', rest = alerts.list.slice(3).map(row).join('');
    if (html + rest === drawn) return;
    drawn = html + rest;
    $('alerts-list').innerHTML = html; $('alerts-rest').hidden = !rest; $('alerts-older').innerHTML = rest;
  };
}
