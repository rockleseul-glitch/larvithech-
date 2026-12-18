import { ouvrirBase, attendre, terminee } from './db.js';
import { STORES } from './schema.js';
import { genererId } from './ids.js';
import { verifierCoherence } from './integrite.js';
import { exploitationCouranteId, lister } from './repository.js';
import { aujourdhui } from '../core/dom.js';

// Géniteurs gérés par GROUPES : une fiche collective par bassin, des cycles de reproduction,
// et des croisements qui mobilisent des géniteurs de un ou plusieurs bassins.
// Les opérations qui touchent plusieurs tables se font en UNE transaction : jamais à moitié.
// Les contrôles de disponibilité sont refaits DANS la transaction, sur les données réelles.

export class ErreurSaisie extends Error {
  constructor(erreurs) { super('Saisie incomplète ou incorrecte.'); this.name = 'ErreurSaisie'; this.erreurs = erreurs; }
}

export const STATUTS_CYCLE = [
  { valeur: 'planifie', libelle: 'Planifié' }, { valeur: 'en_cours', libelle: 'En cours' },
  { valeur: 'termine', libelle: 'Terminé' }, { valeur: 'annule', libelle: 'Annulé' }
];
export const libelleStatutCycle = (v) => STATUTS_CYCLE.find((s) => s.valeur === v)?.libelle || v;
export const CYCLE_ACTIF = 'en_cours';   // seul un cycle en cours reçoit des croisements et « réserve » des géniteurs
const TRANSITIONS = { planifie: ['en_cours', 'annule'], en_cours: ['termine', 'annule'] };

export const CHAMPS_CONTROLE = ['effectifMales', 'effectifFemelles', 'poidsMoyenMales', 'poidsMoyenFemelles', 'etatSanitaire', 'maturite'];
const CHAMPS_IDENTIFICATION = ['reference', 'espece', 'dateMiseEnCharge', 'statut'];

export const norme = (t) => String(t || '').trim().toLocaleLowerCase('fr');

// ---------- Calculs ----------
// Une déclaration de mortalité compte 1 géniteur (ancien modèle individuel) ou les nombres saisis pour un bassin (depuis 0.6.0).
export const nombreMales = (m) => (m.geniteurId ? (m.sexe === 'male' ? 1 : 0) : (m.ficheId ? m.nbMales || 0 : 0));
export const nombreFemelles = (m) => (m.geniteurId ? (m.sexe === 'femelle' ? 1 : 0) : (m.ficheId ? m.nbFemelles || 0 : 0));
export const totalGeniteurs = (f) => (f.effectifMales || 0) + (f.effectifFemelles || 0);

// Poids moyen global : moyenne pondérée par les effectifs. Null si une donnée manque (rien n'est supposé).
export function poidsMoyenGlobal(f) {
  const m = f.effectifMales || 0;
  const fe = f.effectifFemelles || 0;
  if (m + fe === 0) return null;
  if ((m > 0 && !f.poidsMoyenMales) || (fe > 0 && !f.poidsMoyenFemelles)) return null;
  return (m * (f.poidsMoyenMales || 0) + fe * (f.poidsMoyenFemelles || 0)) / (m + fe);
}

// Géniteurs déjà mobilisés dans UN cycle, bassin par bassin : { ficheId: { m, f } }.
// Les croisements et mobilisations archivés (annulés) ne comptent plus.
export function cumulParBassin(croisements, sources, cycleId) {
  const ids = new Set(croisements.filter((c) => !c.archiveLe && c.cycleId === cycleId).map((c) => c.id));
  const res = {};
  for (const s of sources) {
    if (s.archiveLe || !ids.has(s.croisementId)) continue;
    const r = (res[s.ficheId] ||= { m: 0, f: 0 });
    r.m += s.nbMales;
    r.f += s.nbFemelles;
  }
  return res;
}

// ---------- Outils de transaction ----------
const TABLES = ['geniteurs_bassins', 'controles_geniteurs', 'cycles_reproduction', 'croisements', 'croisements_sources', 'mortalites', 'bassins', 'exploitations', 'journal'];
export const maintenant = () => new Date().toISOString();

// `supplementaires` : tables en plus (ex. 'geniteurs' pour une ancienne déclaration de mortalité).
export async function ouvrirTransaction(supplementaires = []) {
  const base = await ouvrirBase();
  const tx = base.transaction([...TABLES, ...supplementaires], 'readwrite');
  const fin = terminee(tx);
  fin.catch(() => {});
  return {
    tx, fin,
    lire: (nom, id) => attendre(tx.objectStore(nom).get(id)),
    tout: (nom) => attendre(tx.objectStore(nom).getAll()),
    ajouter: (nom, ligne) => tx.objectStore(nom).add(ligne),
    remplacer: (nom, ligne) => tx.objectStore(nom).put(ligne),
    // Annule TOUT ce que la transaction a écrit et renvoie l'erreur à afficher.
    echec(e) {
      tx.abort();
      return new ErreurSaisie(typeof e === 'string' ? { general: e }
        : Array.isArray(e) ? Object.fromEntries(e.map((m, i) => [`general${i}`, m])) : e);
    }
  };
}

export const nouveau = (store, exploitationId, champs) => {
  const t = maintenant();
  return { id: genererId(STORES[store].prefixe), exploitationId, ...champs, creeLe: t, modifieLe: t, revision: 1, archiveLe: null };
};

export function jnl(t, exploitationId, store, recordId, action, details = null) {
  t.ajouter('journal', { id: genererId(STORES.journal.prefixe), exploitationId, store, recordId, action, details, a: maintenant() });
}

export const difference = (avant, apres, champs) => Object.fromEntries(
  champs.filter((k) => JSON.stringify(avant[k] ?? null) !== JSON.stringify(apres[k] ?? null))
    .map((k) => [k, { avant: avant[k] ?? null, apres: apres[k] ?? null }]));

// Les effectifs d'un bassin ne peuvent pas descendre sous ce qu'un cycle EN COURS a déjà mobilisé.
// Retourne les erreurs par champ (objet vide = rien à signaler).
export async function erreursEffectifsMobilises(t, ficheId, effectifMales, effectifFemelles) {
  const croisements = await t.tout('croisements');
  const sources = await t.tout('croisements_sources');
  const e = {};
  for (const c of (await t.tout('cycles_reproduction')).filter((x) => !x.archiveLe && x.statut === CYCLE_ACTIF)) {
    const r = cumulParBassin(croisements, sources, c.id)[ficheId];
    if (!r) continue;
    const suite = 'Modifiez ou annulez d\'abord le croisement concerné.';
    if (r.m > effectifMales && !e.effectifMales) e.effectifMales = `Le cycle en cours « ${c.reference} » mobilise ${r.m} mâle(s) de ce bassin : l'effectif ne peut pas être plus bas. ${suite}`;
    if (r.f > effectifFemelles && !e.effectifFemelles) e.effectifFemelles = `Le cycle en cours « ${c.reference} » mobilise ${r.f} femelle(s) de ce bassin : l'effectif ne peut pas être plus bas. ${suite}`;
  }
  return e;
}

// Photo de la fiche à un instant donné : c'est l'historique des contrôles.
export const photo = (exploitationId, fiche, type, extra = {}) => nouveau('controles_geniteurs', exploitationId, {
  ficheId: fiche.id, type, dateControle: fiche.dateDernierControle, revisionFiche: fiche.revision,   // revisionFiche : ordre exact des opérations sur la fiche
  ...Object.fromEntries(CHAMPS_CONTROLE.map((k) => [k, fiche[k] ?? null])), observations: fiche.observations || '', ...extra
});

// ---------- Fiches collectives ----------
export async function creerFicheBassin(d) {
  const exploitationId = await exploitationCouranteId();
  const t = await ouvrirTransaction();
  const { dateControle, ...champs } = d;
  const fiche = nouveau('geniteurs_bassins', exploitationId, { ...champs, dateDernierControle: dateControle });
  const erreurs = await verifierCoherence(t.tx, 'geniteurs_bassins', fiche);
  if ((await t.tout('geniteurs_bassins')).some((f) => !f.archiveLe && f.bassinId === fiche.bassinId)) erreurs.push('Ce bassin a déjà une fiche collective de géniteurs.');
  if (erreurs.length) throw t.echec(erreurs);
  t.ajouter('geniteurs_bassins', fiche);
  const controle = photo(exploitationId, fiche, 'initial');
  t.ajouter('controles_geniteurs', controle);
  jnl(t, exploitationId, 'geniteurs_bassins', fiche.id, 'creation');
  jnl(t, exploitationId, 'controles_geniteurs', controle.id, 'creation');
  await t.fin;
  return fiche;
}

// Nouveau contrôle : la fiche est mise à jour (pas recréée) et une photo est ajoutée à l'historique.
export async function enregistrerControle(ficheId, v) {
  const t = await ouvrirTransaction();
  const f = await t.lire('geniteurs_bassins', ficheId);
  if (!f || f.archiveLe) throw t.echec("Cette fiche n'existe plus ou a été archivée.");
  if (f.dateDernierControle && v.dateControle < f.dateDernierControle) throw t.echec({ dateControle: 'La date ne peut pas être antérieure au dernier contrôle.' });
  // Un contrôle repart de ce qui est vu sur place : il ne peut pas être daté avant une mortalité déjà déclarée.
  const derniereMort = (await t.tout('mortalites')).filter((m) => !m.archiveLe && m.ficheId === ficheId).map((m) => m.dateMort).sort().pop();
  if (derniereMort && v.dateControle < derniereMort) throw t.echec({ dateControle: `La date ne peut pas être antérieure à la dernière mortalité déclarée pour ce bassin (${derniereMort}).` });
  // On ne peut pas descendre sous les effectifs déjà mobilisés par un cycle en cours.
  const bloque = await erreursEffectifsMobilises(t, ficheId, v.effectifMales, v.effectifFemelles);
  if (Object.keys(bloque).length) throw t.echec(bloque);
  const suivant = {
    ...f, ...Object.fromEntries(CHAMPS_CONTROLE.map((k) => [k, v[k] ?? null])),
    observations: v.observations || '', dateDernierControle: v.dateControle, modifieLe: maintenant(), revision: f.revision + 1
  };
  const modif = difference(f, suivant, [...CHAMPS_CONTROLE, 'observations', 'dateDernierControle']);
  const erreurs = await verifierCoherence(t.tx, 'geniteurs_bassins', suivant, { ancien: f });
  if (erreurs.length) throw t.echec(erreurs);
  t.remplacer('geniteurs_bassins', suivant);
  const controle = photo(f.exploitationId, suivant, 'controle', { motif: v.motif || '' });
  t.ajouter('controles_geniteurs', controle);
  jnl(t, f.exploitationId, 'geniteurs_bassins', f.id, 'controle', { ...modif, ...(v.motif ? { motif: v.motif } : {}) });
  jnl(t, f.exploitationId, 'controles_geniteurs', controle.id, 'creation');
  await t.fin;
  return suivant;
}

export async function modifierIdentification(ficheId, d) {
  const t = await ouvrirTransaction();
  const f = await t.lire('geniteurs_bassins', ficheId);
  if (!f || f.archiveLe) throw t.echec("Cette fiche n'existe plus ou a été archivée.");
  if (norme(d.espece) !== norme(f.espece)) {
    const vivants = new Set((await t.tout('croisements')).filter((c) => !c.archiveLe).map((c) => c.id));
    if ((await t.tout('croisements_sources')).some((s) => !s.archiveLe && s.ficheId === f.id && vivants.has(s.croisementId))) {
      throw t.echec({ espece: "L'espèce ne peut plus changer : ce bassin est engagé dans des croisements." });
    }
  }
  const suivant = { ...f, ...Object.fromEntries(CHAMPS_IDENTIFICATION.map((k) => [k, d[k] ?? null])), modifieLe: maintenant(), revision: f.revision + 1 };
  const modif = difference(f, suivant, CHAMPS_IDENTIFICATION);
  if (!Object.keys(modif).length) { t.tx.abort(); return f; }
  t.remplacer('geniteurs_bassins', suivant);
  jnl(t, f.exploitationId, 'geniteurs_bassins', f.id, 'modification', modif);
  await t.fin;
  return suivant;
}

export async function archiverFicheBassin(ficheId, motif = null) {
  const t = await ouvrirTransaction();
  const f = await t.lire('geniteurs_bassins', ficheId);
  if (!f || f.archiveLe) throw t.echec("Cette fiche n'existe plus ou a été archivée.");
  const croisements = await t.tout('croisements');
  const sources = await t.tout('croisements_sources');
  for (const c of (await t.tout('cycles_reproduction')).filter((x) => !x.archiveLe && x.statut === CYCLE_ACTIF)) {
    if (cumulParBassin(croisements, sources, c.id)[ficheId]) throw t.echec(`Le cycle en cours « ${c.reference} » mobilise des géniteurs de ce bassin.`);
  }
  t.remplacer('geniteurs_bassins', { ...f, archiveLe: maintenant(), modifieLe: maintenant(), revision: f.revision + 1 });
  jnl(t, f.exploitationId, 'geniteurs_bassins', f.id, 'archivage', motif ? { motif } : null);
  await t.fin;
}

// ---------- Cycles ----------
export async function changerStatutCycle(cycleId, statut, { dateCloture = null, motif = null } = {}) {
  const t = await ouvrirTransaction();
  const c = await t.lire('cycles_reproduction', cycleId);
  if (!c || c.archiveLe) throw t.echec("Ce cycle n'existe plus.");
  if (!(TRANSITIONS[c.statut] || []).includes(statut)) throw t.echec(`Un cycle « ${libelleStatutCycle(c.statut)} » ne peut pas passer à « ${libelleStatutCycle(statut)} ».`);
  if (statut === 'termine') {
    const dernier = (await t.tout('croisements')).filter((x) => !x.archiveLe && x.cycleId === c.id).map((x) => x.dateRealisation).sort().pop() || c.dateDemarrage;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateCloture || '') || Number.isNaN(new Date(dateCloture).getTime())) throw t.echec({ dateCloture: 'Indiquez la date de clôture.' });
    if (dateCloture > aujourdhui()) throw t.echec({ dateCloture: 'La date ne peut pas être dans le futur.' });
    if (dateCloture < c.dateDemarrage || dateCloture < dernier) throw t.echec({ dateCloture: 'La clôture ne peut pas précéder le démarrage ni le dernier croisement du cycle.' });
  }
  const suivant = { ...c, statut, dateCloture: statut === 'termine' ? dateCloture : c.dateCloture, modifieLe: maintenant(), revision: c.revision + 1 };
  t.remplacer('cycles_reproduction', suivant);
  jnl(t, c.exploitationId, 'cycles_reproduction', c.id, statut === 'termine' ? 'cloture' : 'modification',
    { ...difference(c, suivant, ['statut', 'dateCloture']), ...(motif ? { motif } : {}) });
  await t.fin;
  return suivant;
}

// Corriger un cycle existant : référence, espèce, date de démarrage, date de clôture (cycle terminé), observations.
// Le statut ne se corrige pas ici : il suit ses transitions (démarrer, clôturer, annuler).
export async function modifierCycle(cycleId, d) {
  const t = await ouvrirTransaction();
  const c = await t.lire('cycles_reproduction', cycleId);
  if (!c || c.archiveLe) throw t.echec("Ce cycle n'existe plus.");
  const e = {};
  const cycles = await t.tout('cycles_reproduction');
  if (cycles.some((x) => x.id !== c.id && !x.archiveLe && norme(x.reference) === norme(d.reference))) e.reference = 'Un cycle porte déjà cette référence.';

  const croisements = (await t.tout('croisements')).filter((x) => x.cycleId === c.id);
  const vivants = croisements.filter((x) => !x.archiveLe);
  const dateCloture = c.statut === 'termine' ? (d.dateCloture ?? c.dateCloture) : c.dateCloture;
  const premier = vivants.map((x) => x.dateRealisation).sort()[0];
  const dernier = vivants.map((x) => x.dateRealisation).sort().pop();
  if (premier && d.dateDemarrage > premier) e.dateDemarrage = `Le démarrage ne peut pas suivre le premier croisement du cycle (${premier}).`;
  if (dateCloture && d.dateDemarrage > dateCloture) e.dateDemarrage = 'Le démarrage ne peut pas suivre la clôture du cycle.';
  if (c.statut === 'termine') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateCloture || '') || Number.isNaN(new Date(dateCloture).getTime())) e.dateCloture = 'Indiquez la date de clôture.';
    else if (dateCloture > aujourdhui()) e.dateCloture = 'La date ne peut pas être dans le futur.';
    else if (dernier && dateCloture < dernier) e.dateCloture = `La clôture ne peut pas précéder le dernier croisement du cycle (${dernier}).`;
    else if (dateCloture < d.dateDemarrage) e.dateCloture = 'La clôture ne peut pas précéder le démarrage.';
  }
  // Changer d'espèce : seulement si tous les bassins déjà mobilisés élèvent bien cette espèce (sinon le cycle mélangerait deux espèces).
  if (norme(d.espece) !== norme(c.espece)) {
    const ids = new Set(vivants.map((x) => x.id));
    for (const s of (await t.tout('croisements_sources')).filter((x) => !x.archiveLe && ids.has(x.croisementId))) {
      const f = await t.lire('geniteurs_bassins', s.ficheId);
      if (!f || norme(f.espece) !== norme(d.espece)) {
        const nom = (await t.lire('bassins', s.bassinId))?.nom || 'inconnu';
        e.espece = `Le bassin « ${nom} » est déjà mobilisé dans ce cycle et élève « ${f ? f.espece : 'espèce inconnue'} » : l'espèce du cycle ne peut pas devenir « ${d.espece} ». Annulez d'abord les croisements concernés.`;
        break;
      }
    }
  }
  if (Object.keys(e).length) throw t.echec(e);

  const suivant = { ...c, reference: d.reference, espece: d.espece, dateDemarrage: d.dateDemarrage, dateCloture, observations: d.observations || '', modifieLe: maintenant(), revision: c.revision + 1 };
  const modif = difference(c, suivant, ['reference', 'espece', 'dateDemarrage', 'dateCloture', 'observations']);
  if (!Object.keys(modif).length) { t.tx.abort(); return c; }
  t.remplacer('cycles_reproduction', suivant);
  jnl(t, c.exploitationId, 'cycles_reproduction', c.id, 'modification', modif);
  // L'espèce est recopiée sur chaque croisement : on la tient à jour (la forme d'écriture peut changer, jamais l'espèce réelle).
  if (modif.espece) {
    for (const x of croisements) {
      t.remplacer('croisements', { ...x, espece: d.espece, modifieLe: maintenant(), revision: x.revision + 1 });
      jnl(t, c.exploitationId, 'croisements', x.id, 'modification', { espece: { avant: x.espece, apres: d.espece } });
    }
  }
  await t.fin;
  return suivant;
}

// ---------- Croisements ----------
// Contrôle des bassins de provenance d'un croisement (création ET modification) : espèce, disponibilité réelle dans le cycle,
// pas de double comptage. `dejaPris` = ce que les AUTRES croisements du cycle ont déjà mobilisé, bassin par bassin.
async function controlerSources(t, cycle, sources, dejaPris, e) {
  const vus = new Set();
  const lignes = [];
  for (const s of sources.filter((x) => (x.nbMales || 0) + (x.nbFemelles || 0) > 0)) {
    const f = await t.lire('geniteurs_bassins', s.ficheId);
    const bassin = f ? await t.lire('bassins', f.bassinId) : null;
    const nom = bassin ? bassin.nom : 'inconnu';
    if (!f || f.archiveLe) { e[`src_${s.ficheId}_m`] = 'Ce bassin de géniteurs est introuvable ou archivé.'; continue; }
    if (vus.has(f.id)) { e[`src_${s.ficheId}_m`] = `Le bassin « ${nom} » est indiqué deux fois.`; continue; }
    vus.add(f.id);
    if (!norme(f.espece)) { e[`src_${f.id}_m`] = `L'espèce du bassin « ${nom} » n'est pas renseignée : complétez d'abord sa fiche.`; continue; }
    if (norme(f.espece) !== norme(cycle.espece)) { e[`src_${f.id}_m`] = `Le bassin « ${nom} » élève « ${f.espece} » alors que le cycle porte sur « ${cycle.espece} ».`; continue; }
    const pris = dejaPris[f.id] || { m: 0, f: 0 };
    const dispoM = f.effectifMales - pris.m;
    const dispoF = f.effectifFemelles - pris.f;
    const detail = (n, dispo, total, dejaP, sexe) => `Bassin « ${nom} » : ${n} ${sexe} demandé(s), ${Math.max(dispo, 0)} disponible(s) dans ce cycle (${total} au total, ${dejaP} déjà mobilisé(s) par d'autres croisements du cycle).`;
    if (s.nbMales > dispoM) e[`src_${f.id}_m`] = detail(s.nbMales, dispoM, f.effectifMales, pris.m, 'mâle');
    if (s.nbFemelles > dispoF) e[`src_${f.id}_f`] = detail(s.nbFemelles, dispoF, f.effectifFemelles, pris.f, 'femelle');
    lignes.push({ fiche: f, nom, nbMales: s.nbMales || 0, nbFemelles: s.nbFemelles || 0 });
  }
  if (!lignes.length && !Object.keys(e).length) e.sources = 'Indiquez au moins un bassin de provenance avec des géniteurs mobilisés.';
  return lignes;
}
const sommes = (lignes) => ({ nm: lignes.reduce((n, l) => n + l.nbMales, 0), nf: lignes.reduce((n, l) => n + l.nbFemelles, 0) });
const resumeMobilisation = (lignes) => lignes.map((l) => ({ bassin: l.nom, males: l.nbMales, femelles: l.nbFemelles }));

// sources : [{ ficheId, nbMales, nbFemelles }]. Un croisement peut puiser dans plusieurs bassins.
export async function creerCroisement(d, sources) {
  const exploitationId = await exploitationCouranteId();
  const t = await ouvrirTransaction();
  const cycle = await t.lire('cycles_reproduction', d.cycleId);
  if (!cycle || cycle.archiveLe) throw t.echec("Ce cycle n'existe plus.");
  if (cycle.statut !== CYCLE_ACTIF) throw t.echec(`Ce cycle est « ${libelleStatutCycle(cycle.statut).toLowerCase()} » : seul un cycle en cours reçoit des croisements.`);
  const e = {};
  if (d.dateRealisation < cycle.dateDemarrage) e.dateRealisation = 'La date ne peut pas précéder le démarrage du cycle.';

  const dejaPris = cumulParBassin(await t.tout('croisements'), await t.tout('croisements_sources'), cycle.id);
  const lignes = await controlerSources(t, cycle, sources, dejaPris, e);
  if (Object.keys(e).length) throw t.echec(e);
  const { nm, nf } = sommes(lignes);

  const { cycleId, dateRealisation, poidsMoyenMales, poidsMoyenFemelles, resultat, observations } = d;
  const croisement = nouveau('croisements', exploitationId, {
    cycleId, dateRealisation, espece: cycle.espece, nbMales: nm, nbFemelles: nf,   // nbMales / nbFemelles : sommes des bassins, calculées
    poidsMoyenMales: poidsMoyenMales ?? null, poidsMoyenFemelles: poidsMoyenFemelles ?? null, resultat: resultat || '', observations: observations || ''
  });
  const erreurs = await verifierCoherence(t.tx, 'croisements', croisement);
  if (erreurs.length) throw t.echec(erreurs);
  t.ajouter('croisements', croisement);
  for (const l of lignes) {
    const src = nouveau('croisements_sources', exploitationId, { croisementId: croisement.id, ficheId: l.fiche.id, bassinId: l.fiche.bassinId, nbMales: l.nbMales, nbFemelles: l.nbFemelles });
    const err = await verifierCoherence(t.tx, 'croisements_sources', src);
    if (err.length) throw t.echec(err);
    t.ajouter('croisements_sources', src);
  }
  jnl(t, exploitationId, 'croisements', croisement.id, 'creation');
  jnl(t, exploitationId, 'croisements', croisement.id, 'mobilisation', { mobilisation: { avant: null, apres: resumeMobilisation(lignes) } });
  await t.fin;
  return croisement;
}

const CHAMPS_CROISEMENT = ['dateRealisation', 'poidsMoyenMales', 'poidsMoyenFemelles', 'resultat', 'observations'];

// Corriger un croisement existant. Le cycle de rattachement ne change pas.
//  - cycle EN COURS : tout se corrige (date, poids, résultat, observations ET géniteurs mobilisés bassin par bassin) ;
//  - cycle TERMINÉ  : on corrige les informations (date, poids, résultat, observations), pas les géniteurs mobilisés ;
//  - croisement annulé ou cycle annulé : rien ne se modifie.
// Les bassins retirés sont archivés (jamais supprimés), la modification est tracée avant / après.
export async function modifierCroisement(id, d, sources) {
  const t = await ouvrirTransaction();
  const c = await t.lire('croisements', id);
  if (!c || c.archiveLe) throw t.echec('Ce croisement est introuvable ou annulé : il ne peut plus être modifié.');
  const cycle = await t.lire('cycles_reproduction', c.cycleId);
  if (!cycle || cycle.archiveLe || !['en_cours', 'termine'].includes(cycle.statut)) throw t.echec(`Le cycle de ce croisement est « ${cycle ? libelleStatutCycle(cycle.statut).toLowerCase() : 'introuvable'} » : le croisement ne peut plus être modifié.`);
  const enCours = cycle.statut === CYCLE_ACTIF;
  const e = {};
  if (d.dateRealisation < cycle.dateDemarrage) e.dateRealisation = 'La date ne peut pas précéder le démarrage du cycle.';
  if (cycle.dateCloture && d.dateRealisation > cycle.dateCloture) e.dateRealisation = 'La date ne peut pas suivre la clôture du cycle.';

  const toutes = await t.tout('croisements_sources');
  const actuelles = toutes.filter((s) => s.croisementId === id && !s.archiveLe);
  if (!sources) sources = actuelles.map((a) => ({ ficheId: a.ficheId, nbMales: a.nbMales, nbFemelles: a.nbFemelles }));   // non précisé : inchangé
  const ancienneMobilisation = [];
  for (const s of actuelles) ancienneMobilisation.push({ bassin: (await t.lire('bassins', s.bassinId))?.nom || 'inconnu', males: s.nbMales, femelles: s.nbFemelles });

  let lignes = null;
  if (enCours) {
    const dejaPris = cumulParBassin((await t.tout('croisements')).filter((x) => x.id !== id), toutes, cycle.id);   // sans ce croisement
    lignes = await controlerSources(t, cycle, sources, dejaPris, e);
  } else {
    const change = sources.some((s) => { const a = actuelles.find((x) => x.ficheId === s.ficheId); return (s.nbMales || 0) !== (a?.nbMales || 0) || (s.nbFemelles || 0) !== (a?.nbFemelles || 0); })
      || actuelles.some((a) => !sources.some((s) => s.ficheId === a.ficheId));
    if (change) e.sources = 'Le cycle est terminé : les géniteurs mobilisés ne se modifient plus. Seuls la date, les poids, le résultat et les observations se corrigent.';
  }
  if (Object.keys(e).length) throw t.echec(e);

  const maintenantIso = maintenant();
  const suivant = { ...c, ...Object.fromEntries(CHAMPS_CROISEMENT.map((k) => [k, d[k] ?? null])), resultat: d.resultat || '', observations: d.observations || '' };
  let mobilisation = null;
  if (lignes) {
    const { nm, nf } = sommes(lignes);
    suivant.nbMales = nm;
    suivant.nbFemelles = nf;
    // Mise à jour des lignes : même bassin = même ligne corrigée ; bassin retiré = ligne archivée ; nouveau bassin = nouvelle ligne.
    const dejaLa = new Map(actuelles.map((s) => [s.ficheId, s]));
    for (const l of lignes) {
      const a = dejaLa.get(l.fiche.id);
      if (a) {
        if (a.nbMales !== l.nbMales || a.nbFemelles !== l.nbFemelles) t.remplacer('croisements_sources', { ...a, nbMales: l.nbMales, nbFemelles: l.nbFemelles, modifieLe: maintenantIso, revision: a.revision + 1 });
        dejaLa.delete(l.fiche.id);
      } else {
        const src = nouveau('croisements_sources', c.exploitationId, { croisementId: id, ficheId: l.fiche.id, bassinId: l.fiche.bassinId, nbMales: l.nbMales, nbFemelles: l.nbFemelles });
        const err = await verifierCoherence(t.tx, 'croisements_sources', src);
        if (err.length) throw t.echec(err);
        t.ajouter('croisements_sources', src);
      }
    }
    for (const a of dejaLa.values()) t.remplacer('croisements_sources', { ...a, archiveLe: maintenantIso, modifieLe: maintenantIso, revision: a.revision + 1 });
    const apres = resumeMobilisation(lignes);
    if (JSON.stringify(ancienneMobilisation.slice().sort((x, y) => x.bassin.localeCompare(y.bassin))) !== JSON.stringify(apres.slice().sort((x, y) => x.bassin.localeCompare(y.bassin)))) {
      mobilisation = { avant: ancienneMobilisation, apres };
    }
  }
  const modif = difference(c, suivant, [...CHAMPS_CROISEMENT, 'nbMales', 'nbFemelles']);
  if (!Object.keys(modif).length && !mobilisation) { t.tx.abort(); return c; }
  const erreurs = await verifierCoherence(t.tx, 'croisements', suivant, { ancien: c });
  if (erreurs.length) throw t.echec(erreurs);
  const stocke = { ...suivant, modifieLe: maintenantIso, revision: c.revision + 1 };
  t.remplacer('croisements', stocke);
  jnl(t, c.exploitationId, 'croisements', id, 'modification', { ...modif, ...(mobilisation ? { mobilisation } : {}) });
  await t.fin;
  return stocke;
}

// Annuler un croisement : il est archivé (jamais effacé) et ses géniteurs redeviennent disponibles dans le cycle.
export async function annulerCroisement(id, motif = null) {
  const t = await ouvrirTransaction();
  const c = await t.lire('croisements', id);
  if (!c || c.archiveLe) throw t.echec('Ce croisement est introuvable ou déjà annulé.');
  const cycle = await t.lire('cycles_reproduction', c.cycleId);
  if (!cycle || cycle.statut !== CYCLE_ACTIF) throw t.echec('Seuls les croisements d\'un cycle en cours peuvent être annulés.');
  const now = maintenant();
  const liberees = [];
  for (const s of (await t.tout('croisements_sources')).filter((x) => x.croisementId === id && !x.archiveLe)) {
    const bassin = await t.lire('bassins', s.bassinId);
    liberees.push({ bassin: bassin ? bassin.nom : 'inconnu', males: s.nbMales, femelles: s.nbFemelles });
    t.remplacer('croisements_sources', { ...s, archiveLe: now, modifieLe: now, revision: s.revision + 1 });
  }
  t.remplacer('croisements', { ...c, archiveLe: now, modifieLe: now, revision: c.revision + 1 });
  jnl(t, c.exploitationId, 'croisements', id, 'archivage', motif ? { motif } : null);
  jnl(t, c.exploitationId, 'croisements', id, 'mobilisation', { mobilisation: { avant: liberees, apres: null } });
  await t.fin;
}

// ---------- Lectures ----------
// Disponibilité de chaque bassin pour un cycle : effectif moins ce que les autres croisements du cycle ont déjà mobilisé.
// `sauf` : identifiant d'un croisement à ne pas compter (celui qu'on est en train de corriger).
export async function disponibilitesPourCycle(cycleId, { sauf = null } = {}) {
  const [fiches, croisements, sources, bassins] = await Promise.all([
    lister('geniteurs_bassins'), lister('croisements'), lister('croisements_sources'), lister('bassins', { inclureArchives: true })]);
  const pris = cumulParBassin(croisements.filter((c) => c.id !== sauf), sources, cycleId);
  const noms = new Map(bassins.map((b) => [b.id, b.nom]));
  return fiches.map((f) => {
    const p = pris[f.id] || { m: 0, f: 0 };
    return { fiche: f, nom: noms.get(f.bassinId) || 'bassin inconnu', pris: p, dispoMales: f.effectifMales - p.m, dispoFemelles: f.effectifFemelles - p.f };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }));
}

export async function syntheseGeniteurs() {
  const [fiches, cycles, croisements, mortalites] = await Promise.all([lister('geniteurs_bassins'), lister('cycles_reproduction'), lister('croisements'), lister('mortalites')]);
  const statutDe = new Map(cycles.map((c) => [c.id, c.statut]));
  const males = fiches.reduce((s, f) => s + f.effectifMales, 0);
  const femelles = fiches.reduce((s, f) => s + f.effectifFemelles, 0);
  return {
    bassins: fiches.length, males, femelles, total: males + femelles,
    mortsMales: mortalites.reduce((n, m) => n + nombreMales(m), 0), mortsFemelles: mortalites.reduce((n, m) => n + nombreFemelles(m), 0),
    cycles: cycles.length, cyclesEnCours: cycles.filter((c) => c.statut === CYCLE_ACTIF).length,
    croisements: croisements.filter((c) => statutDe.has(c.cycleId) && statutDe.get(c.cycleId) !== 'annule').length
  };
}
