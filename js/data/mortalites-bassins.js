import { verifierCoherence } from './integrite.js';
import { lire, lister } from './repository.js';
import { aujourdhui } from '../core/dom.js';
import { ouvrirTransaction, nouveau, jnl, difference, photo, maintenant, erreursEffectifsMobilises, norme } from './geniteurs-collectifs.js';

// Mortalités de géniteurs, par bassin (depuis 0.6.0) : on déclare combien de mâles et de femelles ont été perdus.
// Chaque opération touche plusieurs tables (la mortalité, la fiche du bassin, l'historique des contrôles, le journal)
// et se fait en UNE transaction : jamais à moitié. Les contrôles sont refaits dans la transaction, sur les données réelles.
//
// Principe d'ordre : l'effectif d'une fiche est le résultat d'opérations successives. Une mortalité est une opération
// RELATIVE (« moins 2 mâles ») ; un contrôle est une opération ABSOLUE (« on a compté 18 mâles »). On peut donc corriger
// ou annuler une mortalité tant qu'aucun contrôle n'a été fait depuis : après un contrôle, l'effectif compté sur place
// l'emporte, et changer la mortalité fausserait le décompte. Les informations descriptives restent toujours modifiables.
export const CHAMPS_TEXTE_PERTE = ['cause', 'symptomes', 'mesures', 'notes'];
export const CHAMPS_PERTE = ['dateMort', 'nbMales', 'nbFemelles', ...CHAMPS_TEXTE_PERTE];
const entierPositifOuNul = (v) => Number.isInteger(v) && v >= 0;
const estDate = (j) => /^\d{4}-\d{2}-\d{2}$/.test(j || '') && !Number.isNaN(new Date(j).getTime());

// Un contrôle (comptage sur place) a-t-il été enregistré après cette mortalité ?
function controleDepuis(controles, mort) {
  return controles.some((c) => c.ficheId === mort.ficheId && c.type === 'controle' && (c.revisionFiche || 0) > (mort.revisionFiche || 0));
}
const RAISON_CONTROLE = "Un contrôle du bassin a été enregistré depuis cette déclaration : l'effectif compté sur place en tient déjà compte. Pour corriger l'effectif, faites un nouveau contrôle.";

// Règles communes (date, nombres, disponibilité). `dejaMales` / `dejaFemelles` : pertes de cette même déclaration déjà retirées de l'effectif.
function erreursPerte(f, d, e, { dejaMales = 0, dejaFemelles = 0, verifierDate = true } = {}) {
  if (verifierDate) {
    if (!estDate(d.dateMort)) e.dateMort = 'Indiquez la date de la mortalité.';
    else if (d.dateMort > aujourdhui()) e.dateMort = 'La date ne peut pas être dans le futur.';
    else if (f.dateMiseEnCharge && d.dateMort < f.dateMiseEnCharge) e.dateMort = 'La date précède la mise en charge du bassin.';
    else if (f.dateDernierControle && d.dateMort < f.dateDernierControle) e.dateMort = `La date précède le dernier contrôle du bassin (${f.dateDernierControle}) : ses effectifs en tiennent déjà compte. Si l'effectif est faux, faites un nouveau contrôle.`;
  }
  if (!entierPositifOuNul(d.nbMales)) e.nbMales = 'Saisissez un nombre entier, 0 ou plus.';
  if (!entierPositifOuNul(d.nbFemelles)) e.nbFemelles = 'Saisissez un nombre entier, 0 ou plus.';
  if (!e.nbMales && !e.nbFemelles && d.nbMales + d.nbFemelles === 0) e.nbMales = 'Indiquez au moins un mâle ou une femelle perdu.';
  if (!e.nbMales && d.nbMales > f.effectifMales + dejaMales) e.nbMales = `Le bassin ne compte que ${f.effectifMales + dejaMales} mâle(s) : impossible d'en déclarer ${d.nbMales} de perdus.`;
  if (!e.nbFemelles && d.nbFemelles > f.effectifFemelles + dejaFemelles) e.nbFemelles = `Le bassin ne compte que ${f.effectifFemelles + dejaFemelles} femelle(s) : impossible d'en déclarer ${d.nbFemelles} de perdues.`;
}
async function erreursMobilisation(t, f, males, femelles, e) {
  const b = await erreursEffectifsMobilises(t, f.id, males, femelles);
  if (b.effectifMales && !e.nbMales) e.nbMales = b.effectifMales;
  if (b.effectifFemelles && !e.nbFemelles) e.nbFemelles = b.effectifFemelles;
}

// ---------- Déclarer une mortalité ----------
export async function declarerPerte(ficheId, d) {
  const t = await ouvrirTransaction();
  const f = await t.lire('geniteurs_bassins', ficheId);
  if (!f || f.archiveLe) throw t.echec("Cette fiche n'existe plus ou a été archivée.");
  const e = {};
  erreursPerte(f, d, e);
  if (!Object.keys(e).length) await erreursMobilisation(t, f, f.effectifMales - d.nbMales, f.effectifFemelles - d.nbFemelles, e);
  if (Object.keys(e).length) throw t.echec(e);

  const suivant = { ...f, effectifMales: f.effectifMales - d.nbMales, effectifFemelles: f.effectifFemelles - d.nbFemelles, modifieLe: maintenant(), revision: f.revision + 1 };
  const mort = nouveau('mortalites', f.exploitationId, {
    ficheId: f.id, bassinId: f.bassinId, dateMort: d.dateMort, nbMales: d.nbMales, nbFemelles: d.nbFemelles,
    cause: d.cause || '', symptomes: d.symptomes || '', mesures: d.mesures || '', notes: d.notes || '', revisionFiche: suivant.revision
  });
  const erreurs = await verifierCoherence(t.tx, 'mortalites', mort);
  if (erreurs.length) throw t.echec(erreurs);
  t.remplacer('geniteurs_bassins', suivant);
  t.ajouter('mortalites', mort);
  const controle = photo(f.exploitationId, suivant, 'mortalite', {
    dateControle: d.dateMort, motif: d.cause ? `Mortalité : ${d.cause}` : 'Mortalité', mortaliteId: mort.id, perteMales: d.nbMales, perteFemelles: d.nbFemelles });
  t.ajouter('controles_geniteurs', controle);
  jnl(t, f.exploitationId, 'mortalites', mort.id, 'creation');
  jnl(t, f.exploitationId, 'geniteurs_bassins', f.id, 'mortalite', { ...difference(f, suivant, ['effectifMales', 'effectifFemelles']), motif: controle.motif, mortaliteId: mort.id });
  jnl(t, f.exploitationId, 'controles_geniteurs', controle.id, 'creation');
  await t.fin;
  return mort;
}

// Ce qui peut encore se corriger sur une déclaration : { fiche, comptes, raison }.
//   comptes = true  : les nombres (et donc l'effectif du bassin) peuvent changer, la déclaration peut être annulée ;
//   comptes = false : seules les informations descriptives se modifient (raison = pourquoi).
export async function etatCorrectionPerte(mortaliteId) {
  const m = await lire('mortalites', mortaliteId);
  if (!m || !m.ficheId || m.archiveLe) return { fiche: null, comptes: false, raison: 'Cette déclaration est annulée.' };
  const fiche = await lire('geniteurs_bassins', m.ficheId);
  if (!fiche || fiche.archiveLe) return { fiche: null, comptes: false, raison: "La fiche collective de ce bassin est archivée : les nombres ne peuvent plus changer." };
  const controles = await lister('controles_geniteurs', { index: 'ficheId', valeur: fiche.id });
  if (controleDepuis(controles, m)) return { fiche, comptes: false, raison: RAISON_CONTROLE };
  return { fiche, comptes: true, raison: null };
}

// ---------- Corriger une déclaration ----------
export async function modifierPerte(id, d) {
  const t = await ouvrirTransaction();
  const m = await t.lire('mortalites', id);
  if (!m || !m.ficheId || m.archiveLe) throw t.echec('Cette déclaration est introuvable ou annulée.');
  const f = await t.lire('geniteurs_bassins', m.ficheId);
  const comptesChangent = d.nbMales !== m.nbMales || d.nbFemelles !== m.nbFemelles;
  const e = {};
  if (comptesChangent) {
    if (!f || f.archiveLe) throw t.echec({ nbMales: 'La fiche collective de ce bassin est archivée : les nombres ne peuvent plus changer.' });
    if (controleDepuis(await t.tout('controles_geniteurs'), m)) throw t.echec({ nbMales: RAISON_CONTROLE });
  }
  if (!f || f.archiveLe) {
    if (d.dateMort !== m.dateMort) e.dateMort = "La date ne peut plus changer : la fiche collective de ce bassin est archivée.";
  } else {
    erreursPerte(f, d, e, { dejaMales: m.nbMales, dejaFemelles: m.nbFemelles, verifierDate: d.dateMort !== m.dateMort });
    if (!Object.keys(e).length && comptesChangent) await erreursMobilisation(t, f, f.effectifMales + m.nbMales - d.nbMales, f.effectifFemelles + m.nbFemelles - d.nbFemelles, e);
  }
  if (Object.keys(e).length) throw t.echec(e);

  const maintenantIso = maintenant();
  let suivantFiche = null;
  if (comptesChangent) {
    suivantFiche = { ...f, effectifMales: f.effectifMales + m.nbMales - d.nbMales, effectifFemelles: f.effectifFemelles + m.nbFemelles - d.nbFemelles, modifieLe: maintenantIso, revision: f.revision + 1 };
  }
  const suivant = { ...m, ...Object.fromEntries(CHAMPS_PERTE.map((k) => [k, d[k] ?? (CHAMPS_TEXTE_PERTE.includes(k) ? '' : null)])),
    revisionFiche: suivantFiche ? suivantFiche.revision : m.revisionFiche, modifieLe: maintenantIso, revision: m.revision + 1 };
  const modif = difference(m, suivant, CHAMPS_PERTE);
  if (!Object.keys(modif).length) { t.tx.abort(); return m; }
  const erreurs = await verifierCoherence(t.tx, 'mortalites', suivant, { ancien: m });
  if (erreurs.length) throw t.echec(erreurs);
  t.remplacer('mortalites', suivant);
  jnl(t, m.exploitationId, 'mortalites', m.id, 'modification', modif);
  if (suivantFiche) {
    t.remplacer('geniteurs_bassins', suivantFiche);
    const controle = photo(m.exploitationId, suivantFiche, 'mortalite_corrigee', {
      dateControle: suivant.dateMort, motif: 'Mortalité corrigée', mortaliteId: m.id, perteMales: suivant.nbMales, perteFemelles: suivant.nbFemelles });
    t.ajouter('controles_geniteurs', controle);
    jnl(t, m.exploitationId, 'geniteurs_bassins', f.id, 'mortalite_corrigee', { ...difference(f, suivantFiche, ['effectifMales', 'effectifFemelles']), motif: 'Mortalité corrigée', mortaliteId: m.id });
    jnl(t, m.exploitationId, 'controles_geniteurs', controle.id, 'creation');
  }
  await t.fin;
  return suivant;
}

// ---------- Annuler une déclaration ----------
// Les géniteurs déclarés perdus redeviennent comptés dans la fiche du bassin. La déclaration est archivée, jamais effacée.
export async function annulerPerte(id, motif = null) {
  const t = await ouvrirTransaction();
  const m = await t.lire('mortalites', id);
  if (!m || !m.ficheId || m.archiveLe) throw t.echec('Cette déclaration est introuvable ou déjà annulée.');
  const f = await t.lire('geniteurs_bassins', m.ficheId);
  if (!f || f.archiveLe) throw t.echec("La fiche collective de ce bassin est archivée : l'annulation n'est plus possible.");
  if (controleDepuis(await t.tout('controles_geniteurs'), m)) throw t.echec(RAISON_CONTROLE);
  const maintenantIso = maintenant();
  const suivant = { ...f, effectifMales: f.effectifMales + m.nbMales, effectifFemelles: f.effectifFemelles + m.nbFemelles, modifieLe: maintenantIso, revision: f.revision + 1 };
  t.remplacer('geniteurs_bassins', suivant);
  t.remplacer('mortalites', { ...m, archiveLe: maintenantIso, modifieLe: maintenantIso, revision: m.revision + 1 });
  const controle = photo(f.exploitationId, suivant, 'mortalite_annulee', {
    dateControle: aujourdhui(), motif: motif ? `Mortalité annulée : ${motif}` : 'Mortalité annulée', mortaliteId: m.id, perteMales: m.nbMales, perteFemelles: m.nbFemelles });
  t.ajouter('controles_geniteurs', controle);
  jnl(t, f.exploitationId, 'mortalites', m.id, 'archivage', { motif: motif || 'Déclaration annulée' });
  jnl(t, f.exploitationId, 'geniteurs_bassins', f.id, 'mortalite_annulee', { ...difference(f, suivant, ['effectifMales', 'effectifFemelles']), ...(motif ? { motif } : {}), mortaliteId: m.id });
  jnl(t, f.exploitationId, 'controles_geniteurs', controle.id, 'creation');
  await t.fin;
  return suivant;
}

// ---------- Anciennes déclarations (un géniteur individuel, avant 0.5.0) ----------
// Annuler une ancienne déclaration remettait autrefois le géniteur dans l'ancien registre. Si son bassin a depuis une fiche
// collective, ce serait faux : l'ancien registre n'est plus la référence, et le géniteur serait compté à part (ou deux fois).
// Deux cas :
//  - le bassin n'a PAS de fiche collective : le géniteur revient dans l'ancien registre (comme avant), la reprise le comptera ;
//  - le bassin a une fiche collective : la déclaration est annulée, l'ancienne fiche reste archivée, et c'est la fiche collective
//    qui change SI l'utilisateur le demande (`compterDansFiche`) : le système ne peut pas savoir si l'animal a déjà été compté.
export async function situationAncienneMort(mortaliteId) {
  const m = await lire('mortalites', mortaliteId);
  if (!m || !m.geniteurId) return null;
  const fiches = m.bassinId ? await lister('geniteurs_bassins', { index: 'bassinId', valeur: m.bassinId }) : [];
  const fiche = fiches[0] || null;
  if (!fiche) return { mort: m, cas: 'registre', fiche: null, suggere: false };
  const controles = await lister('controles_geniteurs', { index: 'ficheId', valeur: fiche.id });
  const sansControle = !controles.some((c) => c.type === 'controle');
  const issueDeLaReprise = controles.some((c) => c.type === 'reprise');
  // Sûr de proposer « compter » seulement si la fiche vient de la reprise (qui ne comptait pas les géniteurs morts) et n'a pas été recomptée depuis.
  return { mort: m, cas: 'fiche', fiche, suggere: sansControle && issueDeLaReprise, issueDeLaReprise, sansControle };
}

export async function annulerAncienneMortalite(mortaliteId, { motif = null, compterDansFiche = null } = {}) {
  const t = await ouvrirTransaction(['geniteurs']);
  const m = await t.lire('mortalites', mortaliteId);
  if (!m || m.archiveLe || !m.geniteurId) throw t.echec('Cette déclaration est introuvable ou déjà annulée.');
  const g = await t.lire('geniteurs', m.geniteurId);
  if (!g) throw t.echec('La fiche du géniteur est introuvable.');
  const maintenantIso = maintenant();
  const bassin = m.bassinId ? await t.lire('bassins', m.bassinId) : null;
  const fiche = m.bassinId ? (await t.tout('geniteurs_bassins')).find((x) => !x.archiveLe && x.bassinId === m.bassinId) : null;

  if (!fiche) {
    // Cas 1 : retour dans l'ancien registre, comme avant la 0.5.0.
    if ((await t.tout('geniteurs')).some((x) => x.id !== g.id && !x.archiveLe && norme(x.identifiant) === norme(g.identifiant))) {
      throw t.echec(`L'identifiant « ${g.identifiant} » est maintenant utilisé par un autre géniteur. Modifiez-le d'abord.`);
    }
    const bassinAbsent = !!m.bassinId && (!bassin || bassin.archiveLe);
    t.remplacer('geniteurs', { ...g, bassinId: bassinAbsent ? null : (g.bassinId || null), archiveLe: null, modifieLe: maintenantIso, revision: g.revision + 1 });
    t.remplacer('mortalites', { ...m, archiveLe: maintenantIso, modifieLe: maintenantIso, revision: m.revision + 1 });
    jnl(t, m.exploitationId, 'geniteurs', g.id, 'reintegration', { mortaliteId, ...(motif ? { motif } : {}), ...(bassinAbsent ? { bassinArchive: true } : {}) });
    jnl(t, m.exploitationId, 'mortalites', m.id, 'archivage', { motif: motif || 'Déclaration annulée' });
    await t.fin;
    return { cas: 'registre', geniteurId: g.id, bassinAbsent };
  }

  // Cas 2 : le bassin a une fiche collective.
  if (compterDansFiche !== true && compterDansFiche !== false) throw t.echec({ general: "Indiquez si ce géniteur doit être ajouté à l'effectif de la fiche collective du bassin." });
  t.remplacer('mortalites', { ...m, archiveLe: maintenantIso, modifieLe: maintenantIso, revision: m.revision + 1 });
  jnl(t, m.exploitationId, 'mortalites', m.id, 'archivage', { motif: motif || 'Déclaration annulée', ficheCollectiveId: fiche.id, ajouteALaFiche: compterDansFiche });
  if (compterDansFiche) {
    const champ = g.sexe === 'male' ? 'effectifMales' : 'effectifFemelles';
    const suivant = { ...fiche, [champ]: fiche[champ] + 1, modifieLe: maintenantIso, revision: fiche.revision + 1 };
    t.remplacer('geniteurs_bassins', suivant);
    const controle = photo(m.exploitationId, suivant, 'mortalite_annulee', {
      dateControle: aujourdhui(), motif: `Ancienne déclaration annulée (${g.identifiant})${motif ? ` : ${motif}` : ''}`,
      mortaliteId: m.id, perteMales: g.sexe === 'male' ? 1 : 0, perteFemelles: g.sexe === 'male' ? 0 : 1 });
    t.ajouter('controles_geniteurs', controle);
    jnl(t, m.exploitationId, 'geniteurs_bassins', fiche.id, 'mortalite_annulee', { ...difference(fiche, suivant, [champ]), motif: controle.motif, mortaliteId: m.id });
    jnl(t, m.exploitationId, 'controles_geniteurs', controle.id, 'creation');
  }
  await t.fin;
  return { cas: 'fiche', ficheId: fiche.id, compte: compterDansFiche };
}

// ---------- Lecture ----------
export const listerPertes = async () => (await lister('mortalites', { inclureArchives: true })).filter((m) => m.ficheId);
