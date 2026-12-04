# ZAMP — Planejamento de Lojas (Vercel + Supabase)

Todos os arquivos ficam na raiz do repositório (sem subpastas):

| Arquivo | Função |
|---|---|
| `index.html`, `styles.css`, `app.js`, `cloud.js` | O site |
| `config.js` | Gerado no build com as variáveis de ambiente (o arquivo do ZIP é só um espaço reservado) |
| `build.js` | Gera `config.js` e monta a pasta `dist/` que o Vercel publica |
| `schema.sql` | Banco do Supabase (cole no SQL Editor e rode) |
| `package.json`, `vercel.json` | Configuração do build e do Vercel |
| `.env.example` | Modelo das variáveis de ambiente |

## Publicar

1. **Supabase:** crie o projeto, abra SQL Editor, cole todo o `schema.sql` e clique em Run.
2. Copie em Project Settings > API: **Project URL** e **anon public key**.
3. **GitHub:** envie estes arquivos para a raiz do repositório (`index.html` e `build.js` no primeiro nível).
4. **Vercel:** Add New > Project > importe o repositório. Framework Preset: `Other`. Deixe Build Command e Output Directory em branco (o `vercel.json` já define: `node build.js` e `dist`).
5. Em Environment Variables, cadastre:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `REQUIRE_AUTH` = `false` (acesso por link) ou `true` (login obrigatório)
   - `ANON_READONLY` = `false`
6. Clique em Deploy. O endereço `https://seu-projeto.vercel.app` é o link para compartilhar.

## Acesso

- Padrão: qualquer pessoa com o link lê e edita, sem login.
- Com login: rode `select public.set_modo_acesso('autenticado');` no Supabase e coloque `REQUIRE_AUTH=true` no Vercel (Redeploy). A primeira conta criada vira Administrador; as demais entram como Consulta. Mude o perfil na tabela `usuarios`.
- Em Authentication > URL Configuration, coloque o endereço do Vercel em Site URL e Redirect URLs.

## Problemas comuns

- **Build falha com "SUPABASE_URL ... não definidos":** cadastre as variáveis e faça Redeploy.
- **"Banco não configurado" no site:** mesma causa.
- **Permissão negada ao carregar:** rode o `schema.sql` inteiro de novo.

Sem localStorage e sem IndexedDB: tudo fica no Supabase, com autosave e tempo real.
