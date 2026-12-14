import { createBrowserRouter, RouterProvider } from "react-router";
import { Layout } from "./components/Layout.tsx";
import { Board } from "./pages/Board.tsx";
import { GigPage } from "./pages/GigPage.tsx";
import { OrderPage } from "./pages/OrderPage.tsx";

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Board /> },
      { path: "/gigs/:id", element: <GigPage /> },
      { path: "/orders/:id", element: <OrderPage /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
