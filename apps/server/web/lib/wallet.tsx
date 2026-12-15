import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/** Testnet only: every transaction the wallet signs is for this network. */
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const STORE_KEY = "gremio_wallet";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
interface Saved {
  address: string;
  walletId: string;
}

let kitPromise: Promise<Kit> | null = null;

/**
 * Stellar Wallets Kit, loaded on first use so visitors who stay on the demo wallet never download it.
 * Its modal uses the page's own colors and type.
 */
function loadKit(): Promise<Kit> {
  kitPromise ??= (async () => {
    const [{ StellarWalletsKit }, { defaultModules }, types] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
      import("@creit.tech/stellar-wallets-kit/types"),
    ]);
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: types.Networks.TESTNET,
      theme: {
        ...types.SwkAppLightTheme,
        background: "#fafcf9",
        "background-secondary": "#eef3ef",
        foreground: "#16201c",
        "foreground-strong": "#16201c",
        "foreground-secondary": "#44524c",
        primary: "#2440c4",
        "primary-foreground": "#ffffff",
        border: "#b8cdc2",
        shadow: "none",
        "border-radius": "2px",
        "font-family": '"Archivo", system-ui, sans-serif',
      },
    });
    return StellarWalletsKit;
  })().catch((e: unknown) => {
    kitPromise = null;
    throw e;
  });
  return kitPromise;
}

function readSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Saved | null;
    return s && typeof s.address === "string" && typeof s.walletId === "string" ? s : null;
  } catch {
    return null;
  }
}

/** Wallets reject with `{code, message}` objects, not Errors. Turn them into one sentence for the page. */
export function walletMessage(e: unknown): string {
  const any = e as { message?: unknown; error?: { message?: unknown } } | string | null;
  const raw =
    typeof any === "string" ? any : typeof any?.message === "string" ? any.message : typeof any?.error?.message === "string" ? any.error.message : "";
  if (/network|passphrase/i.test(raw)) return "Your wallet is on a different network. Switch it to Testnet and try again.";
  if (/reject|denied|declin|cancel|closed/i.test(raw)) return "The wallet did not sign. Nothing was sent.";
  return raw ? `The wallet said: ${raw}` : "The wallet did not respond. Try again.";
}

export interface Wallet {
  /** The connected address, remembered across visits; null until the visitor connects. */
  address: string | null;
  connect(): Promise<string | null>;
  disconnect(): void;
  /** Sign a testnet transaction with the connected wallet; resolves with the signed XDR. */
  sign(unsignedXdr: string): Promise<string>;
}

const WalletContext = createContext<Wallet | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved | null>(readSaved);

  const connect = useCallback(async () => {
    const kit = await loadKit();
    const { address } = await kit.authModal();
    const next = { address, walletId: kit.selectedModule.productId };
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
    setSaved(next);
    return address;
  }, []);

  const disconnect = useCallback(() => {
    localStorage.removeItem(STORE_KEY);
    setSaved(null);
    if (kitPromise) void kitPromise.then((k) => k.disconnect()).catch(() => {});
  }, []);

  const sign = useCallback(
    async (unsignedXdr: string) => {
      if (!saved) throw new Error("Connect a wallet first.");
      const kit = await loadKit();
      kit.setWallet(saved.walletId);
      const { signedTxXdr } = await kit.signTransaction(unsignedXdr, { networkPassphrase: TESTNET_PASSPHRASE, address: saved.address });
      return signedTxXdr;
    },
    [saved],
  );

  const value = useMemo<Wallet>(() => ({ address: saved?.address ?? null, connect, disconnect, sign }), [saved, connect, disconnect, sign]);
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(WalletContext);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}

/** G…ABCD: enough to recognise your own address. */
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
