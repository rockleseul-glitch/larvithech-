import { ouvrirBase, attendre, terminee, ecrireMeta } from './db.js';
import { STORES } from './schema.js';
import { genererId } from './ids.js';
import { exporterSauvegarde } from './sauvegarde.js';
import { exploitationCouranteId } from './repository.js';
import { ErreurSaisie, nouveau, photo } from './geniteurs-collectifs.js';
import { aujourdhui } from '../core/dom.js';

// Reprise des anciennes fiches individuelles (0.3.0 / 0.4.0) vers des fiches collectives par bassin.
// Principes : rien n'est inventé, rien n'est supprimé, une sauvegarde est faite AVANT, et la reprise
// est atomique (tout ou rien). Les anciennes fiches sont archivées, et leurs données individuelles
// sont recopiées dans l'historique des contrôles de la fiche collective.
const arrondi = (x) => Math.round(x * 10) / 10;

function moyenne(liste) {
  const pesees = liste.filter((g) => g.poids > 0);
  return { valeur: pesees.length ? arrondi(pesees.reduce((s, g) => s + g.poids, 0) / pesees.length) : null, pesees: pesees.length, sur: liste.length };
}
// Valeur commune à tout le groupe, sinon vide : on ne tranche pas à la place du technicien.
const unanime = (liste, champ) => { const v = new Set(liste.map((g) => g[champ] || '')); return v.size === 1 ? [...v][0] : ''; };
const copie = (g) => ({ id: g.id, identifiant: g.identifiant, sexe: g.sexe, poids: g.poids ?? null, taille: g.taille ?? null,
  dateEntree: g.dateEntree ?? null, origine: g.origine || '', etatSanitaire: g.etatSanitaire || '', maturite: g.maturite || '', notes: g.notes || '' });

// Fonction pure : regroupe les anciennes fiches (non archivées) par bassin.
export function regrouperAnciennes(anciennes, bassins, fichesActives) {
  const noms = new Map(bassins.map((b) => [b.id, b.nom]));
  const parBassin = new Map();
  const nonRepris = [];
  for (const g of anciennes) {
    if (!g.bassinId || !noms.has(g.bassinId) || (g.sexe !== 'male' && g.sexe !== 'femelle')) { nonRepris.push(g); continue; }
    if (!parBassin.has(g.bassinId)) parBassin.set(g.bassinId, []);
    parBassin.get(g.bassinId).push(g);
  }
  const dotes = new Set(fichesActives.map((f) => f.bassinId));
  const groupes = [...parBassin].map(([bassinId, liste]) => {
    const males = liste.filter((g) => g.sexe === 'male');
    const femelles = liste.filter((g) => g.sexe === 'femelle');
    return { bassinId, nom: noms.get(bassinId), anciennes: liste, males: males.length, femelles: femelles.length,
      poidsMales: moyenne(males), poidsFemelles: moyenne(femelles),
      etatSanitaire: unanime(liste, 'etatSanitaire'), maturite: unanime(liste, 'maturite'), bloque: dotes.has(bassinId) };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }));
  return { groupes, nonRepris };
}

export async function analyserReprise() {
  const base = await ouvrirBase();
  const tx = base.transaction(['geniteurs', 'bassins', 'geniteurs_bassins']);
  const lire = async (n) => (await attendre(tx.objectStore(n).getAll())).filter((l) => !l.archiveLe);
  return regrouperAnciennes(await lire('geniteurs'), await lire('bassins'), await lire('geniteurs_bassins'));
}

// choix : { [bassinId]: { espece } }. L'espèce n'existait pas dans l'ancien modèle : elle est saisie ici, ou laissée vide.
export async function appliquerReprise(choix, { telecharger = null } = {}) {
  const ids = Object.keys(choix);
  if (!ids.length) throw new ErreurSaisie({ general: 'Choisissez au moins un bassin à reprendre.' });

  // 1. Sauvegarde de sécurité : téléchargée si possible, et gardée aussi sur l'appareil.
  const sauv = await exporterSauvegarde();
  if (telecharger) await telecharger(sauv.blob, sauv.nomFichier);
  await ecrireMeta('sauvegardeAvantReprise', { creeLe: sauv.creeLe, nomFichier: sauv.nomFichier, contenu: await sauv.blob.text() });

  // 2. Reprise atomique, recalculée sur les données réelles au moment de l'écriture.
  const exploitationId = await exploitationCouranteId();
  const base = await ouvrirBase();
  const tx = base.transaction(['geniteurs', 'geniteurs_bassins', 'controles_geniteurs', 'bassins', 'journal'], 'readwrite');
  const fin = terminee(tx);
  fin.catch(() => {});
  const tout = async (n) => (await attendre(tx.objectStore(n).getAll())).filter((l) => !l.archiveLe);
  const jnl = (store, recordId, action, details) => tx.objectStore('journal').add(
    { id: genererId(STORES.journal.prefixe), exploitationId, store, recordId, action, details: details || null, a: new Date().toISOString() });

  const { groupes } = regrouperAnciennes(await tout('geniteurs'), await tout('bassins'), await tout('geniteurs_bassins'));
  const retenus = groupes.filter((g) => ids.includes(g.bassinId));
  const bloque = retenus.find((g) => g.bloque);
  if (bloque) { tx.abort(); throw new ErreurSaisie({ general: `Le bassin « ${bloque.nom} » a déjà une fiche collective : reprise refusée pour éviter un double comptage.` }); }
  if (!retenus.length) { tx.abort(); throw new ErreurSaisie({ general: "Aucune ancienne fiche à reprendre dans les bassins choisis." }); }

  const maintenant = new Date().toISOString();
  const reprises = [];
  for (const g of retenus) {
    const note = `Reprise de ${g.anciennes.length} ancienne(s) fiche(s) individuelle(s). Poids moyens calculés sur les seuls géniteurs pesés `
      + `(mâles : ${g.poidsMales.pesees} sur ${g.poidsMales.sur} ; femelles : ${g.poidsFemelles.pesees} sur ${g.poidsFemelles.sur}). Détail individuel conservé dans l'historique des contrôles.`;
    const fiche = nouveau('geniteurs_bassins', exploitationId, {
      bassinId: g.bassinId, reference: g.nom, espece: (choix[g.bassinId]?.espece || '').trim(), dateMiseEnCharge: null, statut: '',
      effectifMales: g.males, effectifFemelles: g.femelles, poidsMoyenMales: g.poidsMales.valeur, poidsMoyenFemelles: g.poidsFemelles.valeur,
      etatSanitaire: g.etatSanitaire, maturite: g.maturite, dateDernierControle: null, observations: note
    });
    const controle = photo(exploitationId, fiche, 'reprise', { dateControle: aujourdhui(), anciennesFiches: g.anciennes.map(copie) });
    tx.objectStore('geniteurs_bassins').add(fiche);
    tx.objectStore('controles_geniteurs').add(controle);
    jnl('geniteurs_bassins', fiche.id, 'creation');
    jnl('geniteurs_bassins', fiche.id, 'reprise', { anciennesFiches: g.anciennes.length });
    for (const a of g.anciennes) {
      tx.objectStore('geniteurs').put({ ...a, archiveLe: maintenant, modifieLe: maintenant, revision: a.revision + 1 });
      jnl('geniteurs', a.id, 'archivage', { motif: 'Reprise en fiche collective', ficheCollectiveId: fiche.id });
    }
    reprises.push({ bassin: g.nom, ficheId: fiche.id, males: g.males, femelles: g.femelles, anciennes: g.anciennes.length });
  }
  await fin;
  return { reprises, sauvegarde: sauv.nomFichier };
}
