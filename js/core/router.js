// Navigation par l'adresse après le « # » : fonctionne partout (GitHub Pages, Cloudflare,
// hors connexion) sans configuration serveur.
export function routeCourante() {
  const brut = decodeURIComponent(location.hash.replace(/^#/, '')).split('?')[0];
  return brut === '' ? '/' : brut;
}

export function demarrerRoutage(surChangement) {
  const lancer = () => surChangement(routeCourante());
  window.addEventListener('hashchange', lancer);
  lancer();
}
