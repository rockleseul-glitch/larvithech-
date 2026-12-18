// Identifiants uniques : préfixe de la table + horodatage + hasard.
// Exemple : bas_lq3k9x2a7f4c  (bassin). Lisible, triable par date de création.
export function genererId(prefixe) {
  const octets = new Uint8Array(5);
  crypto.getRandomValues(octets);
  const hasard = Array.from(octets, (o) => o.toString(36).padStart(2, '0')).join('').slice(0, 8);
  return `${prefixe}_${Date.now().toString(36)}${hasard}`;
}
