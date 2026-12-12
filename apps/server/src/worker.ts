import { Marketplace } from "./marketplace.js";

export { Marketplace };

/** One marketplace, one Durable Object: it owns the database, the deploy queue and the jobs. */
export default {
  fetch(req, _env, ctx) {
    return ctx.exports.Marketplace.getByName("main").fetch(req);
  },
} satisfies ExportedHandler<Env>;
