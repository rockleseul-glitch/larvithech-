import { ouvrirBase, attendre, terminee, lireMeta } from './db.js';
import { STORES, CHAMPS_FIGES } from './schema.js';
import { genererId } from './ids.js';
import { verifierCoherence } from './integrite.js';

export class ErreurDonnees extends Error {
  constructor(messages) {
    super(messages.join(' '));
    this.name = 'ErreurDonnees';
    this.messages = messages;
  }
}

const maintenant = () => new Date().toISOString();

// Tables à ouvrir dans la transaction : la table visée, le journal, et les tables liées.
function tablesConcernees(nomStore) {
  const liees = Object.values(STORES[nomStore].relations).map((r) => r.store);
  return [...new Set([nomStore, 'journal', ...liees])];
}

function ecrireJournal(tx, exploitationId, store, recordId, action, details) {
  tx.objectStore('journal').add({
    id: genererId(STORES.journal.prefixe),
    exploitationId, store, recordId, action, details: details || null, a: maintenant()
  });
}

export async function exploitationCouranteId() {
  return lireMeta('exploitationCouranteId');
}

// Création : id unique, dates et révision automatiques, cohérence vérifiée.
export async function creer(nomStore, donnees) {
  if (!STORES[nomStore]) throw new Error(`Table inconnue : ${nomStore}`);
  const base = await ouvrirBase();
  const exploitationId = donnees.exploitationId || (nomStore === 'exploitations' ? null : await exploitationCouranteId());

  for (let essai = 0; essai < 3; essai++) {
    const tx = base.transaction(tablesConcernees(nomStore), 'readwrite');
    const fin = terminee(tx);
    fin.catch(() => {}); // évite un avertissement si on annule volontairement
    const enregistrement = {
      ...donnees,
      id: genererId(STORES[nomStore].prefixe),
      ...(exploitationId ? { exploitationId } : {}),
      creeLe: maintenant(), modifieLe: maintenant(), revision: 1, archiveLe: null
    };
    const erreurs = await verifierCoherence(tx, nomStore, enregistrement);
    if (erreurs.length) { tx.abort(); throw new ErreurDonnees(erreurs); }
    try {
      tx.objectStore(nomStore).add(enregistrement);
      if (nomStore !== 'journal') ecrireJournal(tx, enregistrement.exploitationId || enregistrement.id, nomStore, enregistrement.id, 'creation');
      await fin;
      return enregistrement;
    } catch (e) {
      if (e && e.name === 'ConstraintError') continue;   // collision d'identifiant : on retente
      throw e;
    }
  }
  throw new Error("Impossible de générer un identifiant unique.");
}

export async function lire(nomStore, id) {
  const base = await ouvrirBase();
  return (await attendre(base.transaction(nomStore).objectStore(nomStore).get(id))) || null;
}

// Modification : on garde la trace de ce qui a changé (avant / après).
export async function modifier(nomStore, id, changements) {
  const base = await ouvrirBase();
  const tx = base.transaction(tablesConcernees(nomStore), 'readwrite');
  const fin = terminee(tx);
  fin.catch(() => {});
  const actuel = await attendre(tx.objectStore(nomStore).get(id));
  if (!actuel) { tx.abort(); throw new ErreurDonnees(['Élément introuvable.']); }
  const interdits = ['id', 'exploitationId', 'creeLe', 'revision', 'archiveLe'];
  const propre = Object.fromEntries(Object.entries(changements).filter(([k]) => !interdits.includes(k)));
  const figes = (CHAMPS_FIGES[nomStore] || []).filter((k) => k in propre && propre[k] !== actuel[k]);
  if (figes.length) { tx.abort(); throw new ErreurDonnees([`Ce champ ne peut plus être modifié après la création : ${figes.join(', ')}.`]); }
  const modif = {};
  for (const [k, v] of Object.entries(propre)) {
    if (JSON.stringify(actuel[k]) !== JSON.stringify(v)) modif[k] = { avant: actuel[k] ?? null, apres: v };
  }
  if (!Object.keys(modif).length) { tx.abort(); return actuel; }
  const suivant = { ...actuel, ...propre, modifieLe: maintenant(), revision: actuel.revision + 1 };
  const erreurs = await verifierCoherence(tx, nomStore, suivant, { ancien: actuel });
  if (erreurs.length) { tx.abort(); throw new ErreurDonnees(erreurs); }
  tx.objectStore(nomStore).put(suivant);
  ecrireJournal(tx, suivant.exploitationId || suivant.id, nomStore, id, 'modification', modif);
  await fin;
  return suivant;
}

// Pas de suppression définitive : on archive, l'historique reste complet.
export async function archiver(nomStore, id, motif = null) {
  const base = await ouvrirBase();
  const tx = base.transaction([nomStore, 'journal'], 'readwrite');
  const fin = terminee(tx);
  fin.catch(() => {});
  const actuel = await attendre(tx.objectStore(nomStore).get(id));
  if (!actuel) { tx.abort(); throw new ErreurDonnees(['Élément introuvable.']); }
  const suivant = { ...actuel, archiveLe: maintenant(), modifieLe: maintenant(), revision: actuel.revision + 1 };
  tx.objectStore(nomStore).put(suivant);
  ecrireJournal(tx, suivant.exploitationId || suivant.id, nomStore, id, 'archivage', motif ? { motif } : null);
  await fin;
  return suivant;
}

// Liste filtrée par index (ex. tous les lots d'un bassin). Les archivés sont exclus par défaut.
export async function lister(nomStore, { index = null, valeur = null, inclureArchives = false } = {}) {
  const base = await ouvrirBase();
  const magasin = base.transaction(nomStore).objectStore(nomStore);
  const source = index ? magasin.index(index) : magasin;
  const lignes = await attendre(index ? source.getAll(valeur) : source.getAll());
  return inclureArchives ? lignes : lignes.filter((l) => !l.archiveLe);
}

export async function compter(nomStore) {
  return (await lister(nomStore)).length;
}

export async function compterTout(noms) {
  const resultats = await Promise.all(noms.map((n) => compter(n)));
  return Object.fromEntries(noms.map((n, i) => [n, resultats[i]]));
}
