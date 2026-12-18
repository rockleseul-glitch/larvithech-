import { h } from './dom.js';
import { icone } from './icons.js';
import { lireEtat, abonner } from './etat.js';
import { appliquerMiseAJour } from './pwa.js';
import { MODULES } from '../modules/registry.js';

const LOGO = 'assets/img/logo-320.webp';

// Construit une seule fois la structure de l'espace de travail :
// barre du haut, menu latéral (ordinateur), barre du bas (téléphone), zone de contenu.
export function construireShell(racine) {
  const titre = h('p', { class: 'barre-titre', id: 'barre-titre' }, 'LARVITECH');
  const indicateur = h('span', { class: 'reseau', role: 'status' });
  const bandeaux = h('div', { class: 'bandeaux' });
  const contenu = h('main', { class: 'contenu', id: 'contenu', tabindex: '-1' });

  const lienNav = (m, classe) => h('a', { class: classe, href: `#${m.route}`, dataset: { route: m.route } },
    icone(m.icone, 22), h('span', {}, classe === 'nav-bas-lien' ? m.court : m.libelle));

  const laterale = h('nav', { class: 'laterale', 'aria-label': 'Espaces de travail' },
    h('a', { class: 'laterale-marque', href: '#/', 'aria-label': 'Page d\'accueil LARVITECH' },
      h('img', { src: LOGO, alt: '', width: 160, height: 165 })),
    h('div', { class: 'laterale-liens' }, MODULES.map((m) => lienNav(m, 'nav-lien'))),
    h('a', { class: 'nav-lien nav-lien--discret', href: '#/' }, icone('accueil', 22), h('span', {}, "Page d'accueil")));

  // Menu « Plus » pour les espaces qui ne tiennent pas dans la barre du bas
  const menuPlus = h('dialog', { class: 'feuille', 'aria-label': 'Autres espaces' });
  const fermerPlus = () => menuPlus.close();
  menuPlus.append(
    h('div', { class: 'feuille-tete' },
      h('h2', {}, 'Autres espaces'),
      h('button', { class: 'bouton-icone', type: 'button', 'aria-label': 'Fermer', onclick: fermerPlus }, icone('fermer', 22))),
    h('ul', { class: 'feuille-liste' },
      MODULES.filter((m) => !m.barre).map((m) =>
        h('li', {}, h('a', { href: `#${m.route}`, onclick: fermerPlus }, icone(m.icone, 22), h('span', {}, m.libelle)))),
      h('li', {}, h('a', { href: '#/', onclick: fermerPlus }, icone('accueil', 22), h('span', {}, "Page d'accueil")))));
  menuPlus.addEventListener('click', (e) => { if (e.target === menuPlus) fermerPlus(); });

  const boutonPlus = h('button', { class: 'nav-bas-lien', type: 'button', id: 'bouton-plus', 'aria-haspopup': 'dialog',
    onclick: () => menuPlus.showModal() }, icone('plus', 22), h('span', {}, 'Plus'));

  const barreBas = h('nav', { class: 'barre-bas', 'aria-label': 'Navigation principale' },
    MODULES.filter((m) => m.barre).map((m) => lienNav(m, 'nav-bas-lien')), boutonPlus);

  const haut = h('header', { class: 'barre-haut' },
    h('a', { class: 'barre-logo', href: '#/', 'aria-label': 'Page d\'accueil LARVITECH' }, h('img', { src: LOGO, alt: '', width: 44, height: 45 })),
    titre, indicateur);

  racine.append(haut, laterale, h('div', { class: 'zone' }, bandeaux, contenu), barreBas, menuPlus);

  // --- bandeaux d'état (hors connexion, stockage, mise à jour) ---
  function majBandeaux(e) {
    indicateur.className = `reseau ${e.enLigne ? 'reseau--ok' : 'reseau--hors'}`;
    indicateur.replaceChildren(e.enLigne ? '' : icone('hors', 18), h('span', {}, e.enLigne ? 'En ligne' : 'Hors connexion'));
    bandeaux.replaceChildren();
    if (!e.stockagePret) {
      bandeaux.append(h('div', { class: 'bandeau bandeau--erreur', role: 'alert' },
        h('strong', {}, 'Stockage indisponible. '),
        e.erreurStockage || "Impossible d'enregistrer des données sur cet appareil. Ouvrez LARVITECH dans un onglet normal (pas en navigation privée)."));
    }
    if (e.miseAJourPrete) {
      bandeaux.append(h('div', { class: 'bandeau bandeau--info' },
        h('span', {}, 'Une nouvelle version de LARVITECH est prête.'),
        h('button', { class: 'bouton bouton--petit', type: 'button', onclick: appliquerMiseAJour }, 'Mettre à jour')));
    }
  }
  majBandeaux(lireEtat());
  abonner(majBandeaux);

  return {
    contenu,
    marquerActif(route, libelle) {
      document.querySelectorAll('[data-route]').forEach((a) => {
        const actif = a.dataset.route === route;
        a.classList.toggle('est-actif', actif);
        if (actif) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      });
      const dansBarre = MODULES.some((m) => m.barre && m.route === route);
      boutonPlus.classList.toggle('est-actif', !dansBarre);
      titre.textContent = libelle;
      document.title = `${libelle} - LARVITECH`;
    }
  };
}
