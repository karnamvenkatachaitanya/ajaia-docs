/**
 * Vercel entry point.
 *
 * A Vercel Function is handed a plain Node (req, res), which is exactly what an
 * Express app is, so the whole app mounts here unchanged. `vercel.json` rewrites
 * every path to this function, and the store backend is chosen at boot: with
 * KV_REST_API_URL + KV_REST_API_TOKEN present (a Redis store attached to the
 * project) it talks to Upstash over REST, otherwise it falls back to the JSON
 * file, which only makes sense outside a serverless host.
 */
import { createApp } from '../server.js';

const { app } = createApp();

export default app;
