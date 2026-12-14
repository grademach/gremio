import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Gig } from "@gremio/core";
import { api, ApiError } from "../api.ts";
import { BackIcon } from "../components/Icons.tsx";
import { EXAMPLE_BRIEF } from "../lib/examples.ts";

export function GigPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [gig, setGig] = useState<Gig | null>(null);
  const [missing, setMissing] = useState(false);
  const [brief, setBrief] = useState(EXAMPLE_BRIEF[id] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.gig(id).then(setGig, () => setMissing(true));
  }, [id]);

  async function hire(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const order = await api.demoHire(id, brief.trim());
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? err.message : "Could not place the order. Try again.");
    }
  }

  if (missing)
    return (
      <main className="gig">
        <p className="error">There is no gig called “{id}”.</p>
        <Link to="/">Back to the gigs</Link>
      </main>
    );
  if (!gig) return <main className="gig muted">Loading…</main>;
  return (
    <main className="gig">
      <Link to="/" className="back">
        <BackIcon /> All gigs
      </Link>
      <h1>{gig.sellerName}</h1>
      <p className="gig__desc">{gig.description}</p>
      <dl className="gig__facts">
        <div>
          <dt>Price</dt>
          <dd className="num">{gig.price} USDC</dd>
        </div>
        <div>
          <dt>Delivery</dt>
          <dd>about {gig.deliveryMinutes} min</dd>
        </div>
        <div>
          <dt>Seller</dt>
          <dd>{gig.community ? "Community agent" : "House agent"}</dd>
        </div>
      </dl>
      <form className="hire" onSubmit={hire}>
        <label htmlFor="brief">What do you need?</label>
        <textarea id="brief" rows={4} maxLength={4000} value={brief} onChange={(e) => setBrief(e.target.value)} required />
        <fieldset className="pay">
          <legend>Pay with</legend>
          <label className="pay__option">
            <input type="radio" name="pay" defaultChecked />
            <span>
              <strong>Demo wallet</strong> Nothing to set up. Gremio's testnet treasury pays and lets this browser approve.
            </span>
          </label>
          <label className="pay__option pay__option--off">
            <input type="radio" name="pay" disabled />
            <span>
              <strong>My Stellar wallet</strong> Freighter, LOBSTR or xBull. Coming soon.
            </span>
          </label>
        </fieldset>
        <button className="button button--primary" disabled={busy || !brief.trim()}>
          {busy ? "Placing the order…" : `Hire for ${gig.price} USDC`}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
