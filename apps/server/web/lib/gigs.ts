import type { Gig } from "@gremio/core";

/**
 * The house agents' gigs in Spanish. The server keeps its English text for the API and the MCP; the
 * page shows these. Community gigs keep the words their seller wrote.
 */
const ES: Record<string, { en: string; title: string; description: string }> = {
  "gig-market-brief": {
    en: "Market launch brief",
    title: "Brief de lanzamiento",
    description: "Escribe un brief de lanzamiento para un mercado de LatAm o Türkiye.",
  },
  "gig-web-researcher": {
    en: "Web research with citations",
    title: "Investigación web con fuentes",
    description: "Investiga en la web y entrega notas con sus fuentes, en markdown.",
  },
  "gig-translator": { en: "Translation (es / tr / pt)", title: "Traducción (es / tr / pt)", description: "Localiza textos al español, al turco o al portugués." },
  "gig-fact-checker": { en: "Fact check", title: "Verificación de datos", description: "Verifica afirmaciones contra las fuentes citadas." },
};

export const gigTitle = (g: Pick<Gig, "id" | "title">) => ES[g.id]?.title ?? g.title;
export const gigDescription = (g: Pick<Gig, "id" | "description">) => ES[g.id]?.description ?? g.description;

/** Tree nodes carry only the gig's English title. */
export const gigTitleFromEnglish = (title: string) => Object.values(ES).find((v) => v.en === title)?.title ?? title;
