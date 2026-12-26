// Stateless proxy: forwards the caller's OpenCode API key to OpenCode and
// returns the usage export. Stores nothing, logs nothing.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Use POST.' });
  }
  let key = '';
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    key = typeof body.key === 'string' ? body.key.trim() : '';
  } catch {
    return res.status(400).json({ error: 'Bad request.' });
  }
  if (!key) {
    return res.status(400).json({ error: 'Missing API key.' });
  }
  try {
    const upstream = await fetch('https://opencode.ai/console/api/v2/usage/export?range=7d', {
      headers: {
        Authorization: `Bearer ${key}`,
        'User-Agent': 'opencode-usage-pwa/1.0',
        Accept: 'text/csv',
      },
      redirect: 'manual',
    });
    const text = await upstream.text();
    if (!upstream.ok) {
      return res.status(upstream.status === 401 || upstream.status === 403 ? 401 : 502).json({
        error: upstream.status === 401 || upstream.status === 403
          ? 'OpenCode rejected the key. Check it has Usage Read and belongs to a workspace owner/admin.'
          : 'OpenCode usage export failed. Try again in a minute.',
      });
    }
    return res.status(200).json({ csv: text, fetchedAt: new Date().toISOString() });
  } catch {
    return res.status(502).json({ error: 'Could not reach OpenCode. Try again.' });
  }
}
