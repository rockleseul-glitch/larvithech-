// Catalogue des espaces de travail. Pour ajouter un module :
//   1. créer son dossier dans js/modules/<id>/index.js (exporte `rendre`),
//   2. ajouter une ligne ici,
//   3. ajouter ses fichiers à la liste de sw.js.
// Les autres modules ne sont pas touchés.
export const MODULES = [
  { id: 'tableau-de-bord', route: '/tableau-de-bord', libelle: 'Tableau de bord', court: 'Tableau', icone: 'tableau',
    resume: "Vue d'ensemble de l'exploitation.", statut: 'disponible', barre: true,
    charger: () => import('./tableau-de-bord/index.js') },
  { id: 'geniteurs', route: '/geniteurs', libelle: 'Géniteurs', court: 'Géniteurs', icone: 'geniteurs',
    resume: 'Bassins de géniteurs, cycles de reproduction et croisements.', statut: 'disponible', barre: false,
    charger: () => import('./geniteurs/index.js') },
  { id: 'reproduction', route: '/reproduction', libelle: 'Reproduction', court: 'Reproduction', icone: 'reproduction',
    resume: 'Opérations de reproduction et suivi thermique.', statut: 'prepare', barre: false,
    charger: () => import('./reproduction/index.js') },
  { id: 'collecte-larvaire', route: '/collecte-larvaire', libelle: 'Collecte larvaire', court: 'Collecte', icone: 'collecte',
    resume: 'Collectes de larves, échantillons et effectifs estimés.', statut: 'prepare', barre: true,
    charger: () => import('./collecte-larvaire/index.js') },
  { id: 'larviculture', route: '/larviculture', libelle: 'Larviculture', court: 'Larviculture', icone: 'larviculture',
    resume: 'Bassins et lots. Mortalités et incidents à venir.', statut: 'disponible', barre: true,
    charger: () => import('./larviculture/index.js') },
  { id: 'alimentation', route: '/alimentation', libelle: 'Alimentation', court: 'Aliments', icone: 'alimentation',
    resume: 'Aliments, tables de rationnement, rations et nourrissages.', statut: 'prepare', barre: true,
    charger: () => import('./alimentation/index.js') },
  { id: 'croissance', route: '/croissance', libelle: 'Croissance', court: 'Croissance', icone: 'croissance',
    resume: 'Poids, biomasse, objectifs et prévision de sortie.', statut: 'prepare', barre: false,
    charger: () => import('./croissance/index.js') },
  { id: 'rapports', route: '/rapports', libelle: 'Rapports', court: 'Rapports', icone: 'rapports',
    resume: 'Rapports journaliers et hebdomadaires en PDF.', statut: 'prepare', barre: false,
    charger: () => import('./rapports/index.js') },
  { id: 'parametres', route: '/parametres', libelle: 'Paramètres', court: 'Paramètres', icone: 'parametres',
    resume: 'Sauvegarde, restauration, stockage et application.', statut: 'disponible', barre: false,
    charger: () => import('./parametres/index.js') }
];

// Une route peut avoir des sous-pages : /larviculture/bassin/bas_xxx appartient au module /larviculture.
export function moduleParRoute(route) {
  return MODULES.find((m) => route === m.route || route.startsWith(m.route + '/')) || null;
}

export function sousRoute(route, module) {
  return route.slice(module.route.length).split('/').filter(Boolean);
}
