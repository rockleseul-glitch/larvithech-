// Icônes en tracé simple (style trait), utilisables partout via icone('nom').
const TRACES = {
  tableau: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/>',
  geniteurs: '<path d="M2 12c3-6 10-6 14-2l5-4v12l-5-4c-4 4-11 4-14-2z"/><circle cx="7.5" cy="11" r=".9" fill="currentColor"/>',
  reproduction: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>',
  collecte: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9.5 14.5a2.6 2.6 0 0 0 2.5 2.5"/>',
  larviculture: '<path d="M3 10h18v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z"/><path d="M5 6.5c1.4-1.3 2.8-1.3 4.2 0s2.8 1.3 4.2 0 2.8-1.3 4.2 0"/>',
  alimentation: '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M8.5 7.5v.5M12 5.5v1.5M15.5 7.5v.5"/>',
  croissance: '<path d="M4 4v16h16"/><path d="m7.5 15 4-4 3 3 5-6"/>',
  rapports: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  parametres: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  plus: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/>',
  accueil: '<path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
  telecharger: '<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M5 20h14"/>',
  importer: '<path d="M12 16V5m0 0L8 9m4-4 4 4"/><path d="M5 20h14"/>',
  coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  hors: '<path d="M3 3l18 18"/><path d="M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 3.3-2M10.7 6.1A15 15 0 0 1 19 9.5M12 20h.01"/>',
  fermer: '<path d="M6 6l12 12M18 6 6 18"/>',
  fleche: '<path d="M5 12h14m-5-5 5 5-5 5"/>'
};

export function icone(nom, taille = 24) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', taille);
  svg.setAttribute('height', taille);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  // Les tracés ci-dessus sont des constantes du code, jamais des données saisies.
  svg.innerHTML = TRACES[nom] || '';
  return svg;
}
