// Petit utilitaire pour construire l'interface sans innerHTML :
// tout texte passe par textContent, donc aucune donnée saisie ne peut injecter de code.
export function h(balise, attributs = {}, ...enfants) {
  const el = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs || {})) {
    if (valeur === false || valeur === null || valeur === undefined) continue;
    if (cle === 'class') el.className = valeur;
    else if (cle.startsWith('on') && typeof valeur === 'function') el.addEventListener(cle.slice(2), valeur);
    else if (cle === 'dataset') Object.assign(el.dataset, valeur);
    else if (valeur === true) el.setAttribute(cle, '');
    else el.setAttribute(cle, valeur);
  }
  ajouter(el, enfants);
  return el;
}

export function ajouter(parent, enfants) {
  for (const e of [enfants].flat(Infinity)) {
    if (e === null || e === undefined || e === false) continue;
    parent.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return parent;
}

export function vider(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function formaterDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
}

export function formaterOctets(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}

// « 2026-12-13 » -> « 13 décembre 2026 » (sans décalage de fuseau horaire)
export function formaterJour(jour) {
  if (!jour) return '';
  const [a, m, j] = jour.split('-').map(Number);
  return new Date(a, m - 1, j).toLocaleDateString('fr-FR', { dateStyle: 'long' });
}

export function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
