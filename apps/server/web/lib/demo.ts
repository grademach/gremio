import { useEffect, useState } from "react";

/**
 * Whether this deployment is a keyless demo (GREMIO_DEMO=1): escrows and transactions are simulated and
 * nothing reaches Stellar, so the copy must not promise on-chain links. Asked once per page load.
 */
let asked: Promise<boolean> | null = null;
const ask = () =>
  (asked ??= fetch("/api/health")
    .then((r) => r.json() as Promise<{ demo?: boolean }>)
    .then((h) => h.demo === true)
    .catch(() => false));

export function useDemo(): boolean {
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    let live = true;
    void ask().then((d) => live && setDemo(d));
    return () => {
      live = false;
    };
  }, []);
  return demo;
}
