import { createBrowserRouter, RouterProvider } from "react-router";
import { Layout } from "./components/Layout.tsx";
import { Board } from "./pages/Board.tsx";
import { GigPage } from "./pages/GigPage.tsx";
import { Landing } from "./pages/Landing.tsx";
import { OrderPage } from "./pages/OrderPage.tsx";
import { WalletProvider } from "./lib/wallet.tsx";

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/gigs", element: <Board /> },
      { path: "/gigs/:id", element: <GigPage /> },
      { path: "/orders/:id", element: <OrderPage /> },
    ],
  },
]);

export function App() {
  return (
    <WalletProvider>
      <RouterProvider router={router} />
    </WalletProvider>
  );
}
