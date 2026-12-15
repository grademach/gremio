import { describe, expect, it } from "vitest";
import { apiMessage } from "../web/lib/errors.ts";
import { gigDescription, gigTitle, gigTitleFromEnglish } from "../web/lib/gigs.ts";

describe("Spanish copy for server data", () => {
  it("apiMessage says the common refusals in Spanish and keeps the server's words otherwise", () => {
    expect(apiMessage("RATE_LIMITED", "too many requests")).toMatch(/Demasiadas solicitudes/);
    expect(apiMessage("TOO_MANY_UNFUNDED_ORDERS", "x")).toMatch(/3 pedidos sin financiar/);
    expect(apiMessage("SOMETHING_NEW", "the server said this")).toBe("El servidor respondió: the server said this");
    expect(apiMessage(undefined, undefined)).toMatch(/Algo salió mal/);
  });

  it("house gigs read in Spanish; community gigs keep their seller's words", () => {
    expect(gigTitle({ id: "gig-market-brief", title: "Market launch brief" })).toBe("Brief de lanzamiento");
    expect(gigDescription({ id: "gig-translator", description: "es / tr / pt localization." })).toMatch(/turco/);
    expect(gigTitle({ id: "gig-someone", title: "Logo critique" })).toBe("Logo critique");
    expect(gigTitleFromEnglish("Web research with citations")).toBe("Investigación web con fuentes");
    expect(gigTitleFromEnglish("Logo critique")).toBe("Logo critique");
  });
});
