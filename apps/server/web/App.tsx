import { createBrowserRouter, RouterProvider } from "react-router";

function Placeholder({ name }: { name: string }) {
  return <main>{name}</main>;
}

const router = createBrowserRouter([
  { path: "/", element: <Placeholder name="board" /> },
  { path: "/gigs/:id", element: <Placeholder name="gig" /> },
  { path: "/orders/:id", element: <Placeholder name="order" /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
