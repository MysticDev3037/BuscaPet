# BuscaPet — versão 1.0.1

Projeto Integrador de Análise e Desenvolvimento de Sistemas. Esta é a versão **do grupo**, com Express e PostgreSQL, independente da branch de Pedro.

## Executar

Node.js 22 ou superior. Configure o banco PostgreSQL já utilizado pelo grupo. Copie `.env.example` para `.env` apenas no desenvolvimento local e forneça a senha por variável de ambiente, nunca pelo Git.

```bash
npm ci
npm run check
npm test
npm start
```

Abra http://localhost:3000. Em hospedagem, use `DATABASE_URL` e `PORT` fornecidos pelo provedor. `DB_SSL_VERIFY=true` habilita verificação do certificado do PostgreSQL remoto quando o provedor e a cadeia de confiança permitem. Não altere o banco de produção para executar os testes: a suíte utiliza um adaptador simulado e não faz conexão com o PostgreSQL.

## Ajustes da versão 1.0.1

- Sessão de servidor com cookie HttpOnly/SameSite, oito horas de validade e encerramento no logout. O ID de identidade de operações privadas vem da sessão, não do corpo enviado pelo cliente.
- Senhas novas derivadas com scrypt e salt. Contas antigas são atualizadas no primeiro login válido, sem alterar suas senhas. A coluna `usuarios.senha` precisa comportar pelo menos 59 caracteres; consulte a estrutura antes de publicar. Se a coluna for menor, ajuste para TEXT com aprovação do mantenedor. Nenhuma migração é executada automaticamente.
- Perfis privados e favoritos isolados por identidade; exclusão de alerta condicionada ao proprietário. O telefone do perfil não é retornado na consulta pública de pets; o telefone específico informado no alerta permanece disponível.
- Busca por nome, raça, cidade, bairro e região sem distinção de acentos, filtros de região dinâmicos, datas de publicação reais quando disponíveis.
- Proteção contra injeção de HTML nos dados exibidos em cards, detalhes, favoritos e mapas; checagem de erros HTTP e feedback.
- Mapa não inventa coordenadas quando uma busca não retorna resultados; geocodificação limitada, sequencial, com cache durante a página. O mapa mostra até 30 alertas filtrados para reduzir consultas ao serviço externo.
- Credencial local removida do código e arquivo de ambiente excluído do checkout. **O histórico Git ainda pode conter a credencial antiga; o responsável deve trocá-la.**

## Limitações e manutenção

- Sessões em memória: um reinício do processo ou uma atualização exigirá novo login. Para múltiplas instâncias, adotar um armazenamento compartilhado de sessão.
- A migração de senhas antigas é progressiva; não significa que todas as senhas antigas já foram migradas. A capacidade da coluna deve ser verificada no banco hospedado.
- Testes locais não validam o schema remoto, regras reais de chaves estrangeiras, integridade dos cadastros nem o deploy em produção.
- O diretório `node_modules` já estava rastreado; foi mantido nesta revisão para evitar mudar a estratégia de instalação do serviço hospedado sem verificar sua configuração. Recomenda-se retirá-lo em revisão separada.
- Serviços, mapas e endereços dependem de terceiros. Não há verificação de parceiros, disponibilidade ou localização exata. Evite cadastrar dados residenciais em alertas públicos.

## Documentação anterior

Os documentos originais em `docs/` descrevem etapas do protótipo local anterior. Consulte o histórico de commits para detalhes dessas versões; não confunda módulos locais antigos com as rotas Express efetivamente utilizadas.


## Banco novo independente (Render)

Configure DATABASE_URL com a URL interna do PostgreSQL exclusivo, DB_SSL_MODE=disable (somente rede privada Render), BUSCAPET_INIT_DB=true, BUSCAPET_INIT_DATABASE_NAME com o nome lógico do banco e BUSCAPET_SMOKE_TEST=true para validar as rotas no primeiro deploy. A inicialização verifica o nome do banco, cria as tabelas de forma idempotente e o smoke test faz rollback integral dos dados temporários. Não configure esses flags no banco antigo do grupo. A rota /api/health verifica a conectividade e as tabelas principais. Os testes CI usam PostgreSQL 16 descartável.
