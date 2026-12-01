# Exclusão de conta — homologação isolada

Escopo: versão de apresentação (build:presentation), que é a configuração atual do vercel.json. Não é uma implementação de exclusão do Supabase Auth. Contas fixas de demonstração são protegidas para preservar os exemplos acadêmicos. Contas cadastradas no navegador podem excluir a própria conta mediante senha e confirmação EXCLUIR. Nenhuma conta real ou infraestrutura de produção deve ser usada para testar.

## Gate de liberação
- npm ci; npm run check; npm test; npm run build:presentation
- Chromium: testar cadastro, cancelamento, senha incorreta, exclusão, bloqueio de login posterior, outro usuário preservado e novo cadastro; conferir 320/390/768/1440 px.
- Testar fotos locais (IndexedDB), tentativa de limpeza após falha, contas comerciais e exclusão com alertas relacionados.
- Sem merge ou deploy oficial até os resultados estarem verdes e a revisão das dependências concluída.

## Versão conectada ao Supabase (fora do escopo deste patch)
As FKs de denúncias usam ON DELETE RESTRICT e o Storage possui arquivos independentes. A exclusão real requer fluxo no servidor, reautenticação, controle de concorrência, política de retenção de denúncias, limpeza via Storage API, revogação de sessões e teste com duas contas e banco isolado. Não expor service_role no cliente nem aplicar migrações no banco oficial antes da homologação.
