// État partagé de l'application (réseau, installation, stockage, mises à jour).
// Les écrans s'abonnent pour se rafraîchir quand l'état change.
const etat = {
  enLigne: navigator.onLine,
  installable: false,
  installee: window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  horsLigneePret: false,      // le service worker a mis l'application en cache
  miseAJourPrete: false,      // une nouvelle version attend d'être activée
  stockagePret: false,
  erreurStockage: null
};
const abonnes = new Set();

export function lireEtat() { return etat; }
export function majEtat(changements) {
  Object.assign(etat, changements);
  abonnes.forEach((fn) => fn(etat));
}
export function abonner(fn) {
  abonnes.add(fn);
  return () => abonnes.delete(fn);
}

window.addEventListener('online', () => majEtat({ enLigne: true }));
window.addEventListener('offline', () => majEtat({ enLigne: false }));
