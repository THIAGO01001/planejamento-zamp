// Gera config.js a partir das variáveis de ambiente (Vercel) ou do arquivo .env (desenvolvimento local)
// e monta a pasta "dist", que é a publicada pelo Vercel.
// A chave "anon" do Supabase é pública por design; a segurança vem das políticas RLS do banco.
const fs = require('fs'), path = require('path');
const root = __dirname;
const env = { ...process.env };
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  fs.readFileSync(envFile, 'utf8').split(/\r?\n/).forEach(l => {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
}
const url = env.SUPABASE_URL || '', key = env.SUPABASE_ANON_KEY || '';
if (!url || !key) {
  const msg = 'ATENÇÃO: SUPABASE_URL e/ou SUPABASE_ANON_KEY não definidos. Cadastre em Vercel > Settings > Environment Variables.';
  if (env.VERCEL) { console.error(msg); process.exit(1); } else console.warn(msg);
}
const cfg = {
  SUPABASE_URL: url,
  SUPABASE_ANON_KEY: key,
  REQUIRE_AUTH: /^(1|true|sim)$/i.test(env.REQUIRE_AUTH || ''),
  ANON_READONLY: /^(1|true|sim)$/i.test(env.ANON_READONLY || '')
};
fs.writeFileSync(path.join(root, 'config.js'), 'window.APP_CONFIG = ' + JSON.stringify(cfg, null, 2) + ';\n');

const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
['index.html', 'styles.css', 'app.js', 'cloud.js', 'config.js', 'senha.html'].forEach(f => fs.copyFileSync(path.join(root, f), path.join(dist, f)));
console.log('Build ok: dist/ gerado (REQUIRE_AUTH=' + cfg.REQUIRE_AUTH + ', ANON_READONLY=' + cfg.ANON_READONLY + ')');
