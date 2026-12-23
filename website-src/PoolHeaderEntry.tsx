// SPDX-License-Identifier: AGPL-3.0-only
// Mounts the Pool header on the static GitHub Pages site (website/).
import { createRoot } from "react-dom/client";
import PoolHeaderPlouf from "./PoolHeaderPlouf";

const rootElement = document.getElementById("pool-header-root");
if (rootElement) {
  createRoot(rootElement).render(<PoolHeaderPlouf />);
}
