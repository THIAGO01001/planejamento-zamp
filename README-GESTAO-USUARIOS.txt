PLANEJAMENTO ZAMP — TELA GESTÃO DE USUÁRIOS

O que foi incluído:
- Botão “Gestão de Usuários” visível somente para uma conta Administrador ativa.
- Lista de usuários da tabela public.usuarios.
- Busca por nome/e-mail.
- Alteração entre Consulta e Planejamento.
- Exibição do status ativo/inativo cadastrado no banco.
- Proteção na interface para não alterar o próprio usuário nem conceder outro Administrador.

Como publicar:
1. Faça backup do repositório atual no GitHub.
2. Substitua os arquivos da raiz do repositório pelos arquivos deste pacote (mantenha todos na raiz).
3. Faça commit/push para o branch conectado à Vercel.
4. Aguarde o deploy automático.

Não execute schema.sql nem scripts antigos de abertura de acesso. Esta atualização não exige alteração no banco, desde que as políticas RLS existentes permitam ao Administrador consultar e atualizar public.usuarios.

Como usar:
1. Entre no Planejamento ZAMP com a conta Administrador.
2. Clique em “Gestão de Usuários” no cabeçalho.
3. Escolha Consulta ou Planejamento.
4. Clique em Salvar na linha da pessoa.

Importante:
- O colaborador precisa entrar com seu e-mail corporativo pelo menos uma vez para ser criado na tabela usuarios.
- Consulta: visualização.
- Planejamento: edição.
- Administrador: acesso total e gestão de usuários.
- A segurança efetiva depende das políticas RLS do Supabase; a tela não substitui essas políticas.
- O arquivo config.js é apenas placeholder. A Vercel deve gerar a configuração real pelo build.js usando as variáveis de ambiente já configuradas.
