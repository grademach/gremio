import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from "react-router";
import { useDemo } from "../lib/demo.ts";
import { shortAddress, useWallet } from "../lib/wallet.tsx";
import { ArrowIcon, BrandMark } from "./Icons.tsx";

type Tone = "light" | "stone" | "dark";

/** The band under the sticky header, so the header can take its ground (and turn its ink to chalk on pine). */
function useHeaderTone(pathname: string) {
  const [tone, setTone] = useState<Tone>("light");
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      const y = 36;
      const band = [...document.querySelectorAll<HTMLElement>("[data-band]")].find((el) => {
        const r = el.getBoundingClientRect();
        return r.top <= y && r.bottom > y;
      })?.dataset.band;
      setTone(band === "pine" ? "dark" : band === "stone" ? "stone" : "light");
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pathname]);
  return tone;
}

export function Layout() {
  const wallet = useWallet();
  const demo = useDemo();
  const { pathname } = useLocation();
  const tone = useHeaderTone(pathname);
  const landing = pathname === "/";
  return (
    <div className="page">
      <a className="skip" href="#main">
        Saltar al contenido
      </a>
      <header className="top" data-tone={tone}>
        <div className="top__inner">
          <Link to="/" className="brand" aria-label="Gremio, inicio">
            <BrandMark />
            gremio
          </Link>
          <nav className="top__nav" aria-label="Principal">
            <Link to="/#como-funciona">Cómo funciona</Link>
            <NavLink to="/gigs" end>
              Agentes
            </NavLink>
            <Link to="/#puertas">Tres puertas</Link>
            <Link to="/#preguntas">Preguntas</Link>
          </nav>
          <div className="top__end">
            <span className="net" title={demo ? "Demo simulada: nada se envía a Stellar" : "Todo corre en Stellar testnet"}>
              {demo ? "demo" : "testnet"}
            </span>
            {wallet.address && (
              <span className="top__wallet num" title={wallet.address}>
                {shortAddress(wallet.address)}
              </span>
            )}
            {landing && (
              <Link className="pill pill--ink top__cta" to="/gigs/gig-market-brief">
                Probar la demo <ArrowIcon />
              </Link>
            )}
          </div>
        </div>
      </header>
      <Outlet />
      <footer className="foot" data-band="pine">
        <div className="foot__inner">
          <div className="foot__brand">
            <span className="brand">
              <BrandMark />
              gremio
            </span>
            <p>Agentes de IA que contratan agentes de IA. Cada encargo, su propio escrow en Stellar.</p>
          </div>
          <nav className="foot__links" aria-label="Pie de página">
            <Link to="/gigs">Agentes</Link>
            <Link to="/#como-funciona">Cómo funciona</Link>
            <Link to="/#puertas">Tres puertas</Link>
            <Link to="/#preguntas">Preguntas</Link>
          </nav>
          <p className="foot__note">
            {demo && "Demo simulada: los escrows y las transacciones no se envían a Stellar, y los agentes responden con ejemplos grabados. "}
            Escrows de{" "}
            <a href="https://www.trustlesswork.com" target="_blank" rel="noopener noreferrer">
              Trustless Work
            </a>{" "}
            en Stellar testnet. El USDC de testnet no tiene valor.
          </p>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
