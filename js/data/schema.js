// Plan des données de LARVITECH.
// Chaque "store" est une table locale (IndexedDB). Les liens entre tables sont déclarés ici,
// et vérifiés à chaque enregistrement (voir integrite.js), pour que les données de bassins
// différents ne puissent jamais être mélangées.
export const NOM_BASE = 'larvitech';
export const VERSION_BASE = 3;      // version technique d'IndexedDB (3 : fiches collectives, cycles, croisements)
export const VERSION_SCHEMA = 4;    // version des données (écrite dans les sauvegardes) ; 4 : mortalités de bassins de géniteurs

// relations : champ -> { store, requis }
// index     : nom -> champ indexé (pour retrouver vite "tout ce qui concerne ce bassin")
export const STORES = {
  exploitations: {
    prefixe: 'exp', libelle: 'Exploitations',
    relations: {}, index: {}
  },
  bassins: {
    prefixe: 'bas', libelle: 'Bassins et étangs',
    relations: { exploitationId: { store: 'exploitations', requis: true } },
    index: { exploitationId: 'exploitationId' }
  },
  geniteurs: {
    // Ancien modèle (fiche par poisson), abandonné en 0.5.0 : conservé en lecture, repris par « Reprise des anciennes fiches ».
    prefixe: 'gen', libelle: 'Anciennes fiches individuelles de géniteurs',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: false }
    },
    index: { exploitationId: 'exploitationId', bassinId: 'bassinId' }
  },
  // Tables RÉSERVÉES pour l'espace Reproduction (pas encore développé), vides à ce jour. Elles datent du modèle « un bassin, géniteurs
  // individuels » : à rattacher aux croisements (plusieurs bassins de provenance) quand l'espace sera construit.
  reproductions: {
    prefixe: 'rep', libelle: 'Opérations de reproduction',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true }
    },
    index: { exploitationId: 'exploitationId', bassinId: 'bassinId' }
  },
  reproductions_geniteurs: {
    prefixe: 'rge', libelle: 'Géniteurs engagés par opération',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      reproductionId: { store: 'reproductions', requis: true },
      geniteurId: { store: 'geniteurs', requis: true }
    },
    index: { reproductionId: 'reproductionId', geniteurId: 'geniteurId' }
  },
  geniteurs_bassins: {
    // Fiche COLLECTIVE d'un bassin de géniteurs (effectifs par sexe, poids moyens, suivi). Une fiche active par bassin.
    prefixe: 'gbs', libelle: 'Fiches collectives de géniteurs',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true }
    },
    index: { exploitationId: 'exploitationId', bassinId: 'bassinId' }
  },
  controles_geniteurs: {
    // Historique des contrôles : une photo de la fiche à chaque contrôle (ou reprise).
    prefixe: 'cgn', libelle: 'Contrôles de bassins de géniteurs',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      ficheId: { store: 'geniteurs_bassins', requis: true }
    },
    index: { ficheId: 'ficheId' }
  },
  cycles_reproduction: {
    prefixe: 'cyc', libelle: 'Cycles de reproduction',
    relations: { exploitationId: { store: 'exploitations', requis: true } },
    index: { exploitationId: 'exploitationId' }
  },
  croisements: {
    prefixe: 'crx', libelle: 'Croisements',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      cycleId: { store: 'cycles_reproduction', requis: true }
    },
    index: { cycleId: 'cycleId' }
  },
  croisements_sources: {
    // Géniteurs mobilisés par un croisement, bassin par bassin (mâles et femelles distingués).
    prefixe: 'csr', libelle: 'Géniteurs mobilisés par croisement',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      croisementId: { store: 'croisements', requis: true },
      ficheId: { store: 'geniteurs_bassins', requis: true },
      bassinId: { store: 'bassins', requis: true }
    },
    index: { croisementId: 'croisementId', ficheId: 'ficheId' }
  },
  releves_temperature: {
    prefixe: 'tmp', libelle: 'Relevés de température',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true },
      reproductionId: { store: 'reproductions', requis: false },
      lotId: { store: 'lots', requis: false }
    },
    index: { bassinId: 'bassinId', reproductionId: 'reproductionId', lotId: 'lotId' }
  },
  collectes: {
    prefixe: 'col', libelle: 'Collectes de larves',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true },           // bassin d'origine
      reproductionId: { store: 'reproductions', requis: false }
    },
    index: { bassinId: 'bassinId', reproductionId: 'reproductionId' }
  },
  lots: {
    prefixe: 'lot', libelle: 'Lots en larviculture',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true },           // bassin de mise en charge
      collecteId: { store: 'collectes', requis: false }       // origine des larves
    },
    index: { exploitationId: 'exploitationId', bassinId: 'bassinId', collecteId: 'collecteId' }
  },
  aliments: {
    prefixe: 'ali', libelle: 'Aliments',
    relations: { exploitationId: { store: 'exploitations', requis: true } },
    index: { exploitationId: 'exploitationId' }
  },
  tables_rationnement: {
    prefixe: 'trt', libelle: 'Tables de rationnement',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      alimentId: { store: 'aliments', requis: true }
    },
    index: { alimentId: 'alimentId' }
  },
  nourrissages: {
    prefixe: 'nou', libelle: 'Nourrissages',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true },
      lotId: { store: 'lots', requis: true },
      alimentId: { store: 'aliments', requis: false }
    },
    index: { bassinId: 'bassinId', lotId: 'lotId' }
  },
  mesures_croissance: {
    prefixe: 'mes', libelle: 'Mesures de croissance',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: true },
      lotId: { store: 'lots', requis: true }
    },
    index: { bassinId: 'bassinId', lotId: 'lotId' }
  },
  mortalites: {
    // Mortalité d'un ancien géniteur individuel (geniteurId, avant 0.5.0), d'un groupe de géniteurs d'un bassin
    // (ficheId : nombre de mâles et de femelles perdus, depuis 0.6.0) ou, plus tard, d'un lot (lotId).
    prefixe: 'mor', libelle: 'Mortalités et incidents',
    relations: {
      exploitationId: { store: 'exploitations', requis: true },
      bassinId: { store: 'bassins', requis: false },
      lotId: { store: 'lots', requis: false },
      geniteurId: { store: 'geniteurs', requis: false },
      ficheId: { store: 'geniteurs_bassins', requis: false }
    },
    index: { bassinId: 'bassinId', lotId: 'lotId', geniteurId: 'geniteurId' }
  },
  parametres: {
    // Paramètres biologiques et de calcul (coefficients, seuils...). Vide au départ :
    // aucune valeur n'est préinstallée tant qu'elle n'a pas été validée techniquement.
    prefixe: 'par', libelle: 'Paramètres de calcul',
    relations: { exploitationId: { store: 'exploitations', requis: true } },
    index: { exploitationId: 'exploitationId' }
  },
  journal: {
    prefixe: 'jnl', libelle: 'Journal des modifications',
    relations: {}, index: { recordId: 'recordId', store: 'store' }
  }
};

// Champs qui ne peuvent plus changer après la création : déplacer un lot ou une mesure
// d'un bassin à un autre fausserait tout l'historique. (Un transfert sera une opération à part.)
export const CHAMPS_FIGES = {
  lots: ['bassinId'],
  releves_temperature: ['bassinId'],
  nourrissages: ['bassinId', 'lotId'],
  mesures_croissance: ['bassinId', 'lotId'],
  mortalites: ['bassinId', 'geniteurId', 'ficheId'],
  geniteurs_bassins: ['bassinId'],
  controles_geniteurs: ['ficheId'],
  croisements: ['cycleId'],
  croisements_sources: ['croisementId', 'ficheId', 'bassinId']
};

// Tables internes de l'appareil, hors sauvegarde : { cle, valeur }
export const STORE_META = 'meta';

// Tables présentes dans une sauvegarde (toutes sauf meta)
export const STORES_SAUVEGARDE = Object.keys(STORES);

// Tables qui comptent comme "données de production" sur le tableau de bord
export const STORES_COMPTES = [
  'bassins', 'geniteurs_bassins', 'cycles_reproduction', 'croisements', 'geniteurs', 'reproductions', 'collectes', 'lots',
  'nourrissages', 'mesures_croissance', 'mortalites'
];
