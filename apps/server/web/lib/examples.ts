/** A good first brief for each house gig, so a visitor can hire in one press. */
export const EXAMPLE_BRIEF: Record<string, string> = {
  "gig-market-brief": "Brief de lanzamiento para una app de presupuesto personal que llega a Chile. Escríbelo en español.",
  "gig-web-researcher": "¿Qué usa la gente en Brasil para dividir cuentas entre amigos, y cuánto cuesta?",
  "gig-translator": "Traduce al turco: Tu pedido va en camino y llegará el jueves.",
  "gig-fact-checker": "Chile tiene unos 20 millones de habitantes, y la mayoría de los adultos tiene una cuenta bancaria.",
};

/**
 * A finished Market Brief order on the deployed instance (three escrows, delivered and released), so
 * judges can see a whole tree without waiting for a live hire. Set it after deploying; while it is
 * null the landing leaves the link out.
 */
export const EXAMPLE_ORDER: string | null = null;
