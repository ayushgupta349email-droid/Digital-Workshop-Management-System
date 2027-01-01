// Optional serverless HTTP ping endpoint for external uptime monitors (e.g., UptimeRobot / cron-job.org).
// Endpoint: GET https://<your-vercel-domain>/api/keepalive
export default async function handler(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  if (!url || !key) {
    res.status(500).json({ ok: false, error: 'Missing Supabase environment variables on Vercel.' });
    return;
  }

  try {
    const resp = await fetch(`${url}/rest/v1/business_settings?select=id&limit=1`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });
    const ok = resp.ok;
    res.status(ok ? 200 : 502).json({
      ok,
      status: resp.status,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ping failed',
      timestamp: new Date().toISOString(),
    });
  }
}
