import { lister, creer, modifier } from './repository.js';

// Listes de choix gérées par l'utilisateur (types de bassins, états d'un lot...).
// Elles démarrent VIDES : aucune valeur n'est imposée, chaque ferme utilise son propre vocabulaire.
// Stockées dans la table « parametres » : { cle: 'listes.xxx', valeurs: [...] }.
export const LISTES = {
  typesBassin: { cle: 'listes.typesBassin', libelle: 'Types de bassins' },
  etatsLot: { cle: 'listes.etatsLot', libelle: 'États d\'un lot' },
  etatsSanitaires: { cle: 'listes.etatsSanitaires', libelle: 'États sanitaires des géniteurs' },
  maturites: { cle: 'listes.maturites', libelle: 'Niveaux de maturité sexuelle' },
  motifsMortalite: { cle: 'listes.motifsMortalite', libelle: 'Motifs de mortalité présumés' },
  statutsBassinGeniteurs: { cle: 'listes.statutsBassinGeniteurs', libelle: 'Statuts des bassins de géniteurs' },
  resultatsCroisement: { cle: 'listes.resultatsCroisement', libelle: 'Résultats des croisements' }
};

const norme = (t) => t.trim().toLocaleLowerCase('fr');

async function enregistrement(cle) {
  return (await lister('parametres')).find((p) => p.cle === cle) || null;
}

export async function lireListe(liste) {
  const e = await enregistrement(liste.cle);
  return e ? e.valeurs : [];
}

export async function ajouterValeur(liste, valeur) {
  const propre = valeur.trim().replace(/\s+/g, ' ');
  if (!propre) return;
  const e = await enregistrement(liste.cle);
  if (!e) { await creer('parametres', { cle: liste.cle, valeurs: [propre] }); return; }
  if (e.valeurs.some((v) => norme(v) === norme(propre))) return;
  await modifier('parametres', e.id, { valeurs: [...e.valeurs, propre] });
}

// Retirer une valeur de la liste ne touche pas aux enregistrements qui l'utilisent déjà.
export async function retirerValeur(liste, valeur) {
  const e = await enregistrement(liste.cle);
  if (!e) return;
  await modifier('parametres', e.id, { valeurs: e.valeurs.filter((v) => v !== valeur) });
}
