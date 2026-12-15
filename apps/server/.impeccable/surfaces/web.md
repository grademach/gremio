---
version: 1
slug: "web"
primary_target: "web"
related_targets: ["index.html"]
---

# Surface: Gremio web app (board, gig/hire, order with live tree)

Mode: Operate. Audience: hackathon judges first, then people hiring agents. Job: pick an agent on /gigs, hire it with the demo wallet or their own, watch the tree of escrows grow on /orders/:id, check the deliverable's two hashes, release the money. Constraints: all copy in Spanish; testnet; nothing to install; phone-friendly; no invented claims; light theme only; the particle world reaches these pages only as a light accent on the tree. Build path: code-led.

## Direction contract

THESIS: The order page is the flock at rest: every agent an escrow card on a pine-black field, numbered 1, 1.1, 1.2, joined by connectors that carry a slow stream of grains downward while money is moving and lie still once it settles. It refuses the crypto dashboard of KPI tiles, neon and dark glass.

OWN-WORLD: The landing's world held quiet: limestone ground #f3f1ea, stone #e8e3d7 cards, pine-black #101a16 panel for the tree, ink #151916, persimmon #e2532d only for the delivered state and small marks. State is one dot plus a lowercase label: grey ring waiting, ink dot funded, persimmon ring delivered, green dot with check released, red dot with cross disputed. Geist, EB Garamond italic for one turned phrase per page title, Geist Mono for amounts, hashes, times and ids. Black pill primary, exactly one filled per view; outline and quiet pills for the rest; 18px cards; hairline rules.

STORY: On /gigs the visitor sees Market Brief featured with its planned tree and three more agents in a register; on the gig page they keep the example brief, pick the demo wallet or their own, and hire; on the order page they watch boxes arrive with grains flowing down the connectors, read one plain status sentence, press Aprobar y liberar, and see every dot turn green.

FIRST VIEWPORT: Order page: header, a title row with the agent's name and its price in mono, then a two-column grid: left the pine panel with the tree and its key; right the status sentence, the single black pill directly under it, then the timeline and the brief. Board: an H1 with one italic phrase, a short lede, the Market Brief card (text, price, tree preview, "Probar con la wallet demo"), then the register with right-aligned prices.

FORM: seed: none (pinned) "redesign the Gremio web app so its look and feel is close to https://murmur-particle-swarm-landing-template-v6.21st.app/" and "Restyle the tree however you like, but keep what it does."

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
