import { h } from './dom.js';

let zone;
export function notifier(message, type = 'info') {
  if (!zone) {
    zone = h('div', { class: 'notifications', role: 'status', 'aria-live': 'polite' });
    document.body.append(zone);
  }
  const el = h('div', { class: `notification notification--${type}` }, message);
  zone.append(el);
  setTimeout(() => el.remove(), type === 'erreur' ? 7000 : 4000);
}
