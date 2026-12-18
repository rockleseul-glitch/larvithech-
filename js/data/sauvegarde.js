import { ouvrirBase, attendre, terminee, ecrireMeta, lireMeta } from './db.js';
import { STORES, STORES_SAUVEGARDE, VERSION_SCHEMA } from './schema.js';
import { VERSION_APP } from '../core/version.js';
import { genererId } from './ids.js';

const FORMAT = 1;

async function empreinte(texte) {
  if (!crypto.subtle) return null;
  const tampon = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
  return Array.from(new Uint8Array(tampon), (o) => o.toString(16).padStart(2, '0')).join('');
}

export async function exporterSauvegarde() {
  const base = await ouvrirBase();
  const tx = base.transaction(STORES_SAUVEGARDE, 'readonly');
  const donnees = {};
  for (const nom of STORES_SAUVEGARDE) donnees[nom] = await attendre(tx.objectStore(nom).getAll());
  const comptes = Object.fromEntries(STORES_SAUVEGARDE.map((n) => [n, donnees[n].length]));
  const maintenant = new Date().toISOString();
  const contenu = {
    application: 'LARVITECH',
    formatSauvegarde: FORMAT,
    versionSchema: VERSION_SCHEMA,
    versionApp: VERSION_APP,
    creeLe: maintenant,
    comptes,
    donnees,
    empreinteSha256: await empreinte(JSON.stringify(donnees))
  };
  const texte = JSON.stringify(contenu);
  const horodatage = maintenant.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  await ecrireMeta('derniereSauvegarde', maintenant);
  return {
    blob: new Blob([texte], { type: 'application/json' }),
    nomFichier: `larvitech-sauvegarde-${horodatage}.json`,
    comptes, creeLe: maintenant
  };
}

// Contrôle complet d'un fichier de sauvegarde, sans rien modifier.
export async function verifierSauvegarde(texte) {
  const erreurs = [];
  let contenu;
  try { contenu = JSON.parse(texte); } catch { return { ok: false, erreurs: ["Ce fichier n'est pas une sauvegarde LARVITECH lisible."] }; }
  if (!contenu || contenu.application !== 'LARVITECH') return { ok: false, erreurs: ["Ce fichier ne vient pas de LARVITECH."] };
  if (contenu.formatSauvegarde !== FORMAT) erreurs.push('Format de sauvegarde non reconnu.');
  if (typeof contenu.versionSchema !== 'number' || contenu.versionSchema > VERSION_SCHEMA) {
    erreurs.push("Cette sauvegarde vient d'une version plus récente de LARVITECH. Mettez l'application à jour d'abord.");
  }
  if (!contenu.donnees || typeof contenu.donnees !== 'object') return { ok: false, erreurs: [...erreurs, 'Aucune donnée dans le fichier.'] };

  for (const [nom, lignes] of Object.entries(contenu.donnees)) {
    if (!STORES[nom]) { erreurs.push(`Table inconnue dans le fichier : ${nom}.`); continue; }
    if (!Array.isArray(lignes)) { erreurs.push(`Table « ${nom} » invalide.`); continue; }
    const ids = new Set();
    for (const l of lignes) {
      if (!l || typeof l.id !== 'string') { erreurs.push(`Une ligne de « ${nom} » n'a pas d'identifiant.`); break; }
      if (ids.has(l.id)) { erreurs.push(`Identifiant en double dans « ${nom} » : ${l.id}.`); break; }
      ids.add(l.id);
    }
    if (contenu.comptes && contenu.comptes[nom] !== lignes.length) erreurs.push(`Le nombre de lignes de « ${nom} » ne correspond pas.`);
  }
  // Liens entre tables : chaque référence doit exister dans le fichier.
  for (const [nom, def] of Object.entries(STORES)) {
    for (const ligne of contenu.donnees[nom] || []) {
      for (const [champ, rel] of Object.entries(def.relations)) {
        const v = ligne[champ];
        if (v && !(contenu.donnees[rel.store] || []).some((c) => c.id === v)) {
          erreurs.push(`Dans « ${nom} », « ${champ} » pointe vers un élément absent (${v}).`);
          break;
        }
      }
    }
  }
  if (contenu.empreinteSha256) {
    const calculee = await empreinte(JSON.stringify(contenu.donnees));
    if (calculee && calculee !== contenu.empreinteSha256) erreurs.push('Le fichier a été modifié ou est abîmé (contrôle d\'intégrité échoué).');
  }
  const comptes = Object.fromEntries(Object.entries(contenu.donnees).map(([n, l]) => [n, l.length]));
  return { ok: erreurs.length === 0, erreurs: erreurs.slice(0, 8), contenu, comptes, creeLe: contenu.creeLe };
}

// Remplace toutes les données par celles de la sauvegarde, en une seule transaction :
// si quelque chose échoue, rien n'est changé.
export async function restaurerSauvegarde(contenu) {
  const base = await ouvrirBase();
  const tx = base.transaction(STORES_SAUVEGARDE, 'readwrite');
  const fin = terminee(tx);
  for (const nom of STORES_SAUVEGARDE) {
    const magasin = tx.objectStore(nom);
    magasin.clear();
    for (const ligne of contenu.donnees[nom] || []) magasin.put(ligne);
  }
  await fin;
  // Trace de la restauration dans le journal, puis exploitation courante re-vérifiée.
  const { initialiserDonnees } = await import('./init.js');
  const exploitation = await initialiserDonnees();
  const tx2 = base.transaction('journal', 'readwrite');
  tx2.objectStore('journal').add({
    id: genererId(STORES.journal.prefixe), exploitationId: exploitation.id,
    store: 'sauvegarde', recordId: null, action: 'restauration',
    details: { creeLe: contenu.creeLe || null }, a: new Date().toISOString()
  });
  await terminee(tx2);
}

export async function dateDerniereSauvegarde() {
  return (await lireMeta('derniereSauvegarde')) || null;
}
