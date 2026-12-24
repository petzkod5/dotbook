import "@fontsource-variable/dm-sans";
import "./home.css";

import { createRoot } from "react-dom/client";

import { Home } from "./Home";
import { LENGTH } from "./story";

const root = document.getElementById("root");
if (!root) {
  throw new Error("index.html needs a #root element.");
}
// Set before React renders, because a reload restores the scroll position early.
root.style.height = `calc(${LENGTH} * 100svh + 100lvh)`;
createRoot(root).render(<Home />);
