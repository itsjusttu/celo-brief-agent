// Browser entry (bundled to public/app.js by `npm run build`).
import { startApp } from "./app.js";
import { startCheckout } from "./checkout.js";

const page = document.body.dataset.page;
if (page === "app") startApp();
else if (page === "checkout") void startCheckout();
