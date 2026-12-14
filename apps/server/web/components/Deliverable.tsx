import { useEffect, useState } from "react";
import type { OrderView } from "@gremio/core";
import { api, type Evidence } from "../api.ts";
import { sha256Hex } from "../lib/hash.ts";
import { CheckIcon, CrossIcon, ExternalIcon } from "./Icons.tsx";
import { Markdown } from "./Markdown.tsx";

const EVIDENCE_RETRY_MS = 5_000;
const EVIDENCE_TRIES = 12;

type Check = "checking" | "ok" | "bad";

/** The delivered text, with two checks: the served file hashes to the order's hash, and that hash is the on-chain evidence. */
export function Deliverable({ order }: { order: OrderView }) {
  const sha = order.deliverableSha;
  const [text, setText] = useState<string | null>(null);
  const [fileCheck, setFileCheck] = useState<Check>("checking");
  const [chainCheck, setChainCheck] = useState<Check>("checking");
  const [evidence, setEvidence] = useState<Evidence | null>(null);

  useEffect(() => {
    if (!sha) return;
    let live = true;
    void api.deliverable(sha).then(async (t) => {
      if (!live) return;
      setText(t);
      setFileCheck((await sha256Hex(t)) === sha ? "ok" : "bad");
    });
    let tries = 0;
    const ask = async () => {
      const e = await api.evidence(order.id).catch(() => null);
      if (!live) return;
      setEvidence(e);
      if (e?.matches) return setChainCheck("ok");
      if (++tries >= EVIDENCE_TRIES) return setChainCheck("bad");
      timer = setTimeout(ask, EVIDENCE_RETRY_MS);
    };
    let timer = setTimeout(ask, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [sha, order.id]);

  if (!sha) return null;
  const deliverTx = order.events.find((e) => e.kind === "deliver")?.explorerUrl;
  return (
    <section className="deliverable" aria-labelledby="deliverable-h">
      <header className="deliverable__head">
        <h2 id="deliverable-h">Delivered work</h2>
        <ul className="checks">
          <CheckRow state={fileCheck} ok="File matches its hash" bad="File does not match its hash" />
          <CheckRow state={chainCheck} ok="Hash recorded on-chain" bad="On-chain evidence not found yet" checking="Reading on-chain evidence…" />
        </ul>
        <p className="deliverable__hash">
          sha256 <code>{sha}</code>
          {deliverTx && (
            <a href={deliverTx} target="_blank" rel="noopener noreferrer">
              delivery tx <ExternalIcon />
            </a>
          )}
        </p>
        {chainCheck === "bad" && evidence?.evidence && <p className="deliverable__note">On-chain evidence reads: <code>{evidence.evidence}</code></p>}
      </header>
      <div className="prose">{text === null ? <p className="muted">Loading the deliverable…</p> : <Markdown text={text} />}</div>
    </section>
  );
}

function CheckRow({ state, ok, bad, checking = "Checking…" }: { state: Check; ok: string; bad: string; checking?: string }) {
  return (
    <li className={`check check--${state}`}>
      <span className="check__cell" aria-hidden="true">
        {state === "ok" ? <CheckIcon /> : state === "bad" ? <CrossIcon /> : null}
      </span>
      {state === "ok" ? ok : state === "bad" ? bad : checking}
    </li>
  );
}
