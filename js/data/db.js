import { NOM_BASE, VERSION_BASE, STORES, STORE_META } from './schema.js';

let promesseBase = null;

export function ouvrirBase() {
  if (promesseBase) return promesseBase;
  promesseBase = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error("Le stockage local (IndexedDB) n'est pas disponible sur ce navigateur."));
      return;
    }
    const requete = indexedDB.open(NOM_BASE, VERSION_BASE);

    requete.onupgradeneeded = () => {
      const base = requete.result;
      const tx = requete.transaction;
      // Création des tables manquantes et de leurs index (sans jamais effacer de données).
      for (const [nom, def] of Object.entries(STORES)) {
        const magasin = base.objectStoreNames.contains(nom)
          ? tx.objectStore(nom)
          : base.createObjectStore(nom, { keyPath: 'id' });
        for (const [index, champ] of Object.entries(def.index)) {
          if (!magasin.indexNames.contains(index)) magasin.createIndex(index, champ);
        }
      }
      if (!base.objectStoreNames.contains(STORE_META)) base.createObjectStore(STORE_META, { keyPath: 'cle' });
    };
    requete.onsuccess = () => {
      const base = requete.result;
      base.onversionchange = () => base.close();
      resolve(base);
    };
    requete.onerror = () => reject(requete.error);
    requete.onblocked = () => reject(new Error('Ouverture bloquée : fermez les autres onglets LARVITECH.'));
  }).catch((e) => { promesseBase = null; throw e; });
  return promesseBase;
}

// Transforme une requête IndexedDB en promesse.
export function attendre(requete) {
  return new Promise((resolve, reject) => {
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => reject(requete.error);
  });
}

// Promesse qui se résout quand la transaction est entièrement validée sur le disque.
export function terminee(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction annulée'));
  });
}

export async function lireMeta(cle) {
  const base = await ouvrirBase();
  const ligne = await attendre(base.transaction(STORE_META).objectStore(STORE_META).get(cle));
  return ligne ? ligne.valeur : undefined;
}

export async function ecrireMeta(cle, valeur) {
  const base = await ouvrirBase();
  const tx = base.transaction(STORE_META, 'readwrite');
  tx.objectStore(STORE_META).put({ cle, valeur });
  await terminee(tx);
}
