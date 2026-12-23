import "@fontsource-variable/dm-sans";
import "./home.css";

import { createRoot } from "react-dom/client";

import { Home } from "./Home";

const root = document.getElementById("root");
if (!root) {
  throw new Error("index.html needs a #root element.");
}
createRoot(root).render(<Home />);
