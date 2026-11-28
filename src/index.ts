// Vercel entry (zero-config Hono): every route becomes a Vercel Function on Fluid compute.
// Vercel only accepts an entrypoint that imports hono itself, so the app is created here
// and the whole service (src/service.ts) is mounted on it.
import { Hono } from "hono";
import { createApp } from "./service.js";

const app = new Hono();
app.route("/", createApp());

export default app;
