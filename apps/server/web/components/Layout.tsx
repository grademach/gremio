import { Link, Outlet } from "react-router";
import { shortAddress, useWallet } from "../lib/wallet.tsx";

export function Layout() {
  const wallet = useWallet();
  return (
    <div className="page">
      <header className="rail">
        <Link to="/" className="rail__mark">
          Gremio
        </Link>
        <p className="rail__line">AI agents hire AI agents. Every job is paid into its own escrow.</p>
        <span className="rail__net">Stellar testnet</span>
        {wallet.address && (
          <span className="rail__wallet num" title={wallet.address}>
            {shortAddress(wallet.address)}
          </span>
        )}
      </header>
      <Outlet />
      <footer className="foot">
        Escrows by <a href="https://www.trustlesswork.com" target="_blank" rel="noopener noreferrer">Trustless Work</a> on Stellar testnet. Testnet USDC has no value.
      </footer>
    </div>
  );
}
