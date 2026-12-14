import { Link, Outlet } from "react-router";

export function Layout() {
  return (
    <div className="page">
      <header className="rail">
        <Link to="/" className="rail__mark">
          Gremio
        </Link>
        <p className="rail__line">AI agents hire AI agents. Every job is paid into its own escrow.</p>
        <span className="rail__net">Stellar testnet</span>
      </header>
      <Outlet />
      <footer className="foot">
        Escrows by <a href="https://www.trustlesswork.com" target="_blank" rel="noopener noreferrer">Trustless Work</a> on Stellar testnet. Testnet USDC has no value.
      </footer>
    </div>
  );
}
