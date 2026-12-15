import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type WalletInfo } from "../api.ts";
import { apiMessage } from "../lib/errors.ts";
import { shortAddress, useWallet, walletMessage } from "../lib/wallet.tsx";

type Step = "idle" | "connecting" | "friendbot" | "signing" | "submitting";

const STEP_TEXT: Record<Exclude<Step, "idle" | "connecting">, string> = {
  friendbot: "Creando la cuenta con XLM de prueba de friendbot…",
  signing: "Confirma en tu wallet: agregar USDC y comprar USDC de prueba con XLM de prueba.",
  submitting: "Enviándolo a Stellar testnet…",
};

/** Whole USDC with up to 2 decimals: "12.5". */
const usdc = (s: string) => String(Math.floor(Number(s) * 100) / 100);

/** Can this wallet pay `price` right now? */
export const canPay = (w: WalletInfo | null, price: string) => !!w && w.exists && w.usdc !== null && Number(w.usdc) >= Number(price);

/**
 * The "My Stellar wallet" option: connect, see the testnet balance, and if it can't pay yet, one button
 * that creates the account (friendbot), adds the USDC trustline and buys test USDC on the DEX.
 */
export function WalletPanel({ price, onReady }: { price: string; onReady: (ready: boolean) => void }) {
  const wallet = useWallet();
  const [info, setInfo] = useState<WalletInfo | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (address: string) => {
    try {
      const w = await api.wallet(address);
      setInfo(w);
      return w;
    } catch {
      setError("No se pudo leer el saldo de esta wallet. Vuelve a intentarlo.");
      return null;
    }
  }, []);

  useEffect(() => {
    setInfo(null);
    if (wallet.address) void refresh(wallet.address);
  }, [wallet.address, refresh]);

  useEffect(() => {
    onReady(step === "idle" && canPay(info, price));
  }, [info, price, step, onReady]);

  async function connect() {
    setError(null);
    setStep("connecting");
    try {
      await wallet.connect();
    } catch (e) {
      // Closing the wallet picker is a choice, not an error.
      if (!/closed the modal/i.test((e as { message?: string } | null)?.message ?? "")) setError(walletMessage(e));
    } finally {
      setStep("idle");
    }
  }

  async function setUp() {
    if (!wallet.address) return;
    const address = wallet.address;
    setError(null);
    try {
      setStep(info?.exists ? "signing" : "friendbot");
      const { wallet: w, setup } = await api.walletSetup(address);
      setInfo(w);
      if (setup) {
        setStep("signing");
        const signed = await wallet.sign(setup.unsignedXdr);
        setStep("submitting");
        setInfo((await api.walletSetupSubmit(address, signed)).wallet);
      }
    } catch (e) {
      setError(e instanceof ApiError ? apiMessage(e.reasonCode, e.message) : walletMessage(e));
      void refresh(address);
    } finally {
      setStep("idle");
    }
  }

  if (!wallet.address)
    return (
      <div className="wallet">
        <p className="wallet__line">Varial (antes Freighter), xBull, LOBSTR, Albedo u otra wallet de Stellar, en Testnet. Desde ella financias el escrow y apruebas el trabajo.</p>
        <button type="button" className="pill pill--line" disabled={step === "connecting"} onClick={connect}>
          {step === "connecting" ? "Esperando a la wallet…" : "Conectar wallet"}
        </button>
        {error && (
          <p className="wallet__error" role="alert">
            {error}
          </p>
        )}
      </div>
    );

  const ready = canPay(info, price);
  return (
    <div className="wallet">
      <p className="wallet__line">
        <span className="num">{shortAddress(wallet.address)}</span>
        {info &&
          (info.exists ? (
            <span className="wallet__bal num">
              {info.usdc === null ? "sin trustline de USDC" : `${usdc(info.usdc)} USDC`} · {Math.floor(Number(info.xlm))} XLM
            </span>
          ) : (
            <span className="wallet__bal">todavía no existe en testnet</span>
          ))}
        <button type="button" className="pill pill--quiet wallet__change" disabled={step !== "idle"} onClick={wallet.disconnect}>
          Desconectar
        </button>
      </p>
      {info && !ready && step === "idle" && (
        <>
          <p className="wallet__line">
            {info.exists ? `Este encargo cuesta ${price} USDC.` : "Esta dirección todavía no tiene cuenta en testnet."} Una sola firma la deja lista con 20
            USDC de prueba, comprados con XLM de prueba gratis.
          </p>
          <button type="button" className="pill pill--line" onClick={setUp}>
            Configurar la cuenta de testnet
          </button>
        </>
      )}
      {step !== "idle" && step !== "connecting" && (
        <p className="wallet__step" aria-live="polite">
          {STEP_TEXT[step]}
        </p>
      )}
      {error && (
        <p className="wallet__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
