import { ouvrirBase, attendre, terminee } from './db.js';
import { STORES } from './schema.js';
import { genererId } from './ids.js';
import { verifierCoherence } from './integrite.js';
import { ErreurDonnees } from './repository.js';

// Opérations qui touchent DEUX tables à la fois (la mortalité et le géniteur) :
// elles se font dans une seule transaction, donc jamais à moitié.
const TABLES = ['mortalites', 'geniteurs', 'bassins', 'exploitations', 'journal'];

function journaliser(tx, g, store, recordId, action, details) {
  tx.objectStore('journal').add({
    id: genererId(STORES.journal.prefixe), exploitationId: g.exploitationId, store, recordId,
    action, details: details || null, a: new Date().toISOString()
  });
}

// Déclare la mort d'un géniteur : crée la mortalité ET sort le géniteur du cheptel.
export async function declarerMortGeniteur(geniteurId, details) {
  const base = await ouvrirBase();
  const tx = base.transaction(TABLES, 'readwrite');
  const fin = terminee(tx);
  fin.catch(() => {});
  const g = await attendre(tx.objectStore('geniteurs').get(geniteurId));
  if (!g || g.archiveLe) { tx.abort(); throw new ErreurDonnees(["Ce géniteur n'est plus dans le cheptel."]); }
  const maintenant = new Date().toISOString();
  const mort = {
    ...details,
    id: genererId(STORES.mortalites.prefixe), exploitationId: g.exploitationId,
    geniteurId, identifiant: g.identifiant, sexe: g.sexe, bassinId: g.bassinId || null,   // copie : la fiche du géniteur est archivée ensuite
    creeLe: maintenant, modifieLe: maintenant, revision: 1, archiveLe: null
  };
  const erreurs = await verifierCoherence(tx, 'mortalites', mort);
  if (erreurs.length) { tx.abort(); throw new ErreurDonnees(erreurs); }
  tx.objectStore('mortalites').add(mort);
  tx.objectStore('geniteurs').put({ ...g, archiveLe: maintenant, modifieLe: maintenant, revision: g.revision + 1 });
  journaliser(tx, g, 'mortalites', mort.id, 'creation');
  journaliser(tx, g, 'geniteurs', g.id, 'archivage', { motif: 'Mort déclarée', mortaliteId: mort.id });
  await fin;
  return mort;
}

// L'annulation d'une ancienne déclaration est dans mortalites-bassins.js (annulerAncienneMortalite) : elle tient compte
// de la fiche collective du bassin, ce que l'ancienne version ne pouvait pas faire.
