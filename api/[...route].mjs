import { createAIMiddleware } from '../server/aiProxy.mjs';

// Vercel serverless entry for all /api/* routes (health, ai-complete,
// test-connection). The original req.url is preserved (e.g. /api/health),
// which createAIMiddleware uses for routing. Env keys come from Vercel
// project environment variables (process.env), merged by loadEnvConfig.
const middleware = createAIMiddleware(process.cwd());

export default function handler(req, res) {
  return middleware(req, res, () => {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'API route not found' }));
  });
}