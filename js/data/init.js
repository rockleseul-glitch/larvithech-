import { ouvrirBase, attendre, terminee, lireMeta, ecrireMeta } from './db.js';
import { genererId } from './ids.js';
import { STORES } from './schema.js';

// À appeler au démarrage et après une restauration : garantit qu'une exploitation courante existe.
// Ce n'est pas une donnée de production : c'est le rattachement de base (ferme locale).
export async function initialiserDonnees() {
  const base = await ouvrirBase();
  if (!(await lireMeta('installationId'))) {
    await ecrireMeta('installationId', genererId('ins'));
    await ecrireMeta('creeLe', new Date().toISOString());
  }
  const courante = await lireMeta('exploitationCouranteId');
  const tx = base.transaction(['exploitations', 'journal'], 'readwrite');
  const fin = terminee(tx);
  const toutes = await attendre(tx.objectStore('exploitations').getAll());
  let choisie = toutes.find((e) => e.id === courante && !e.archiveLe)
    || toutes.find((e) => e.parDefaut && !e.archiveLe)
    || toutes.find((e) => !e.archiveLe);
  if (!choisie) {
    const maintenant = new Date().toISOString();
    choisie = {
      id: genererId(STORES.exploitations.prefixe),
      nom: 'Mon exploitation', parDefaut: true,
      creeLe: maintenant, modifieLe: maintenant, revision: 1, archiveLe: null
    };
    tx.objectStore('exploitations').add(choisie);
    tx.objectStore('journal').add({
      id: genererId(STORES.journal.prefixe), exploitationId: choisie.id,
      store: 'exploitations', recordId: choisie.id, action: 'creation', details: null, a: maintenant
    });
  }
  await fin;
  if (choisie.id !== courante) await ecrireMeta('exploitationCouranteId', choisie.id);
  return choisie;
}
