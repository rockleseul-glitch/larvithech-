import { STORES } from './schema.js';
import { attendre } from './db.js';

// Vérifie qu'un enregistrement est cohérent AVANT de l'écrire.
// `tx` est la transaction en cours : les lectures se font dans la même transaction.
// Retourne une liste d'erreurs en français (vide = tout est bon).
export async function verifierCoherence(tx, nomStore, enregistrement, { ancien = null } = {}) {
  const erreurs = [];
  const def = STORES[nomStore];
  const liens = {};

  for (const [champ, rel] of Object.entries(def.relations)) {
    const valeur = enregistrement[champ];
    if (valeur === undefined || valeur === null || valeur === '') {
      if (rel.requis) erreurs.push(`Le champ « ${champ} » est obligatoire.`);
      continue;
    }
    const cible = await attendre(tx.objectStore(rel.store).get(valeur));
    if (!cible) { erreurs.push(`« ${champ} » pointe vers un élément introuvable (${valeur}).`); continue; }
    // Un nouveau lien vers un élément archivé est refusé ; un lien déjà établi (non modifié) reste valable.
    if (cible.archiveLe && !(ancien && ancien[champ] === valeur)) erreurs.push(`« ${champ} » pointe vers un élément archivé (${valeur}).`);
    liens[champ] = cible;
    // Même exploitation partout : on ne mélange pas les fermes.
    if (rel.store !== 'exploitations' && cible.exploitationId && enregistrement.exploitationId
        && cible.exploitationId !== enregistrement.exploitationId) {
      erreurs.push(`« ${champ} » appartient à une autre exploitation.`);
    }
  }

  // Règle bassin / lot : un enregistrement rattaché à un lot doit porter le bassin de ce lot.
  if (liens.lotId && enregistrement.bassinId && liens.lotId.bassinId !== enregistrement.bassinId) {
    erreurs.push('Le lot choisi n\'est pas dans ce bassin : les données de bassins différents ne peuvent pas être mélangées.');
  }
  // Règle géniteur / bassin : une mortalité porte le bassin où se trouvait le géniteur.
  if (liens.geniteurId && ((liens.geniteurId.bassinId || null) !== (enregistrement.bassinId || null))) {
    erreurs.push('Le bassin de la mortalité doit être celui du géniteur.');
  }
  // Règle fiche collective / bassin : un enregistrement rattaché à une fiche collective porte le bassin de cette fiche.
  if (liens.ficheId && enregistrement.bassinId && liens.ficheId.bassinId !== enregistrement.bassinId) {
    erreurs.push('Le bassin ne correspond pas à celui de la fiche collective de géniteurs.');
  }
  // Règle bassin / opération de reproduction.
  if (nomStore !== 'reproductions' && liens.reproductionId && liens.bassinId
      && liens.reproductionId.bassinId && liens.reproductionId.bassinId !== enregistrement.bassinId
      && nomStore !== 'collectes') {
    erreurs.push('L\'opération de reproduction n\'est pas dans ce bassin.');
  }
  // Règle collecte / opération : le bassin d'origine de la collecte est celui de l'opération.
  if (nomStore === 'collectes' && liens.reproductionId && liens.reproductionId.bassinId !== enregistrement.bassinId) {
    erreurs.push('La collecte doit venir du même bassin que l\'opération de reproduction.');
  }
  // Règle lot / collecte : la collecte d'origine doit exister (déjà vérifié) ; pas de contrainte de bassin,
  // car les larves collectées sont transférées dans un autre bassin de larviculture.
  return erreurs;
}
