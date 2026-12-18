import { majEtat } from './etat.js';

let evenementInstallation = null;

export function surveillerInstallation() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    evenementInstallation = e;
    majEtat({ installable: true });
  });
  window.addEventListener('appinstalled', () => {
    evenementInstallation = null;
    majEtat({ installable: false, installee: true });
  });
}

export async function proposerInstallation() {
  if (!evenementInstallation) return false;
  evenementInstallation.prompt();
  const choix = await evenementInstallation.userChoice;
  evenementInstallation = null;
  majEtat({ installable: false });
  return choix.outcome === 'accepted';
}

let enregistrement = null;

export async function enregistrerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    enregistrement = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    const actif = () => majEtat({ horsLigneePret: true });
    if (enregistrement.active) actif();
    enregistrement.addEventListener('updatefound', () => {
      const nouveau = enregistrement.installing;
      if (!nouveau) return;
      nouveau.addEventListener('statechange', () => {
        if (nouveau.state === 'installed') {
          // Première installation : tout est en cache. Sinon : une mise à jour attend.
          if (navigator.serviceWorker.controller) majEtat({ miseAJourPrete: true });
          else actif();
        }
      });
    });
    if (enregistrement.waiting && navigator.serviceWorker.controller) majEtat({ miseAJourPrete: true });
    navigator.serviceWorker.ready.then(actif);

    let rechargement = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (rechargement) return;
      rechargement = true;
      location.reload();
    });
  } catch (e) {
    console.warn('Service worker non enregistré :', e);
  }
}

export function appliquerMiseAJour() {
  if (enregistrement && enregistrement.waiting) enregistrement.waiting.postMessage('SKIP_WAITING');
}

export async function verifierMiseAJour() {
  if (!enregistrement) return false;
  await enregistrement.update();
  return !!(enregistrement.waiting || enregistrement.installing);
}
