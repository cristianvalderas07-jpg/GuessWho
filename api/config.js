// Gives the browser the two PUBLIC Supabase settings, read from Vercel environment variables.
// The publishable (anon) key is designed to be public: Row Level Security and the
// gw_* database functions protect the data. A secret/service-role key is refused.
module.exports = (req, res) => {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  let role = '';
  try { role = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString()).role || ''; } catch { role = ''; }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    res.end(JSON.stringify({ error: 'A secret key was put in SUPABASE_PUBLISHABLE_KEY. Use the publishable (anon) key instead.' }));
    return;
  }
  res.end(JSON.stringify({ supabaseUrl: url, supabaseKey: key }));
};
