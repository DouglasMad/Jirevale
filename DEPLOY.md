# Deploy do Jirevale

Guia para publicar o Jirevale em produção, e para preparar um ambiente local ou de homologação com dados de demonstração.

## 1. Componentes

| Componente | Origem | Porta | Observações |
|---|---|---|---|
| API + workers | `backend/Dockerfile` (alvo `runtime`) | 3333 | Fastify, BullMQ e Prisma. Liveness em `GET /health`, readiness em `GET /ready`. |
| Migrator | `backend/Dockerfile` (alvo `migrator`) | — | Roda `prisma migrate deploy` e, opcionalmente, o seed. Executa e termina. |
| Frontend | `frontend/Dockerfile` | 3000 | Next.js standalone. |
| PostgreSQL 16 | gerenciado ou contêiner | 5432 | Guarda todos os dados. Faça backup diário. |
| Redis 7 | gerenciado ou contêiner | 6379 | Filas BullMQ. Configure com `maxmemory-policy noeviction` e AOF ativo. |

O frontend fala com a API pelo navegador, usando a URL definida em `NEXT_PUBLIC_API_URL`. Por isso a API precisa de uma URL pública com HTTPS e com o CORS liberado para o domínio do frontend.

## 2. Pré-requisitos

- Docker 24+ com BuildKit. Fora de contêiner, Node.js 22.12+.
- PostgreSQL 16 e Redis 7 acessíveis pela rede da API.
- Dois domínios com TLS, por exemplo `app.seudominio.com` (frontend) e `api.seudominio.com` (API). Um proxy reverso (Nginx, Traefik, Caddy ou o balanceador da nuvem) termina o HTTPS.

## 3. Variáveis de ambiente

A referência completa, com comentários, está no [`.env.example`](.env.example) da raiz. Em produção, defina as variáveis no contêiner ou na plataforma. A imagem não lê arquivos `.env`.

### 3.1. Obrigatórias na API (e no migrator)

| Variável | Valor em produção |
|---|---|
| `NODE_ENV` | `production` (a imagem já define) |
| `DATABASE_URL` | `postgresql://USUARIO:SENHA@HOST:5432/BANCO?schema=public`, com `&sslmode=require` se o provedor exigir |
| `REDIS_URL` | `redis://:SENHA@HOST:6379/0`, ou `rediss://` com TLS |
| `JWT_ACCESS_SECRET` | segredo aleatório com 32+ caracteres |
| `JWT_REFRESH_SECRET` | outro segredo aleatório com 32+ caracteres, diferente do access |
| `CREDENTIALS_ENCRYPTION_KEY` | base64 de exatamente 32 bytes |
| `CORS_ORIGINS` | `https://app.seudominio.com` (aceita vários, separados por vírgula) |
| `APP_PUBLIC_URL` | `https://app.seudominio.com` (base do link `/agendar/[slug]`) |
| `API_PUBLIC_URL` | `https://api.seudominio.com` (base dos webhooks do WhatsApp) |

Gere os segredos com:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"     # JWT_ACCESS_SECRET
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"     # JWT_REFRESH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"  # CREDENTIALS_ENCRYPTION_KEY
```

> A `CREDENTIALS_ENCRYPTION_KEY` cifra os tokens do WhatsApp gravados no banco. Se ela mudar, esses tokens ficam ilegíveis e cada empresa precisa reconfigurar o WhatsApp. Guarde a chave num cofre de segredos.

### 3.2. Opcionais na API

| Variável | Padrão | Uso |
|---|---|---|
| `LOG_LEVEL` | `info` | Nível dos logs JSON |
| `READINESS_TIMEOUT_MS` | `2000` | Tempo máximo de cada verificação do `/ready` |
| `SHUTDOWN_TIMEOUT_MS` | `25000` | Prazo do encerramento gracioso. Deve ser menor que o prazo de parada do orquestrador. |
| `WORKERS_ENABLED` | `true` | Workers BullMQ neste processo |
| `SCHEDULERS_ENABLED` | `true` | Agendadores (lembretes, aniversários, reativação) |
| `QUEUE_PREFIX` | `jirevale` | Separa ambientes que usam o mesmo Redis |
| `WHATSAPP_*` | ver `.env.example` | Concorrência, limite por segundo, tentativas e timeouts |
| `EVOLUTION_API_BASE_URL`, `EVOLUTION_API_GLOBAL_KEY` | — | Provider Evolution API |
| `META_GRAPH_API_BASE_URL`, `META_GRAPH_API_VERSION`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` | — | Provider Meta Cloud API. Sem `META_APP_SECRET`, os webhooks da Meta são recusados. |

### 3.3. Frontend

| Variável | Quando | Valor |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | no **build** (`--build-arg`) | `https://api.seudominio.com` |

`NEXT_PUBLIC_*` fica embutida no JavaScript durante o build. Para trocar a URL da API, gere a imagem do frontend de novo.

## 4. Build das imagens

Execute na raiz do repositório:

```bash
# API (alvo runtime): instala as dependências, gera o Prisma Client, roda o typecheck e compila
docker build -t registry.seudominio.com/jirevale-backend:1.0.0 ./backend

# Migrator: mesma base do build, com Prisma CLI e tsx
docker build -t registry.seudominio.com/jirevale-backend-migrator:1.0.0 --target migrator ./backend

# Frontend (Next.js standalone): roda o lint e depois o build
docker build -t registry.seudominio.com/jirevale-frontend:1.0.0 \
  --build-arg NEXT_PUBLIC_API_URL=https://api.seudominio.com ./frontend

# Publica no seu registry
docker push registry.seudominio.com/jirevale-backend:1.0.0
docker push registry.seudominio.com/jirevale-backend-migrator:1.0.0
docker push registry.seudominio.com/jirevale-frontend:1.0.0
```

Use tags imutáveis (versão ou SHA do commit) em vez de `latest`. Assim o rollback consiste em reapontar para a tag anterior.

## 5. Migrations do banco

As migrations versionadas ficam em `backend/prisma/migrations`. Em produção, use sempre `prisma migrate deploy`. Esse comando aplica somente as migrations pendentes, não gera migrations novas e não apaga dados. Nunca rode `prisma migrate dev` nem `prisma migrate reset` em produção.

Rode as migrations antes de subir a nova versão da API, como um job único do pipeline:

```bash
docker run --rm \
  -e DATABASE_URL="postgresql://USUARIO:SENHA@HOST:5432/BANCO?schema=public" \
  registry.seudominio.com/jirevale-backend-migrator:1.0.0
# saída esperada: "All migrations have been successfully applied." ou "No pending migrations to apply."
```

Sem Docker, rode na pasta `backend` com o `DATABASE_URL` definido:

```bash
npm ci
npx prisma migrate deploy
```

Recomendações:

- Faça um backup ou snapshot do PostgreSQL antes de cada release que traga migrations.
- Mantenha as migrations retrocompatíveis com a versão anterior da API (expandir, migrar, contrair). Assim é possível voltar a imagem sem reverter o schema.
- Para ver o estado do banco, rode `npx prisma migrate status`.

## 6. Seed de demonstração (opcional)

O arquivo `backend/prisma/seed.ts` cria duas empresas completas, uma no Brasil e outra em Portugal:

| | Brasil | Portugal |
|---|---|---|
| Empresa | Studio Bela Vista (CNPJ, CEP, BRL, `America/Sao_Paulo`) | Atelier Lisboa (NIF, CP `0000-000`, EUR, `Europe/Lisbon`) |
| Equipe | 1 DONO e 1 PROFISSIONAL | 1 DONO e 1 PROFISSIONAL |
| Catálogo | serviços; produtos com 1 abaixo do estoque mínimo | serviços; produtos com 1 abaixo do estoque mínimo |
| Fidelidade | regra de visitas e cupons ativos, utilizados, expirados e de fidelidade | regra de visitas e cupons ativos, utilizados, expirados e de fidelidade |
| Clientes | telefones `+55`; aniversariante hoje; inativos há mais de 45 dias | telefones `+351`; aniversariante hoje; inativos há mais de 45 dias |
| Histórico | cerca de 6 meses de vendas, itens, comissões, saídas de estoque e receitas; agendamentos passados e futuros; despesas e receitas manuais | o mesmo, com pagamentos em MBWAY, MULTIBANCO, CARTAO_CREDITO e DINHEIRO |

O seed é **idempotente**:

- Grava tudo com `upsert`, usando chaves naturais ou UUIDs determinísticos.
- Pode ser executado várias vezes sem duplicar registros.
- As datas são recalculadas em relação a "hoje", no fuso de cada empresa.
- Cada execução restaura os dados de demonstração ao estado padrão.

```bash
# Local (pasta backend, com backend/.env configurado)
npm run seed            # ou: npx prisma db seed

# Homologação, via imagem migrator
docker run --rm -e DATABASE_URL="..." -e NODE_ENV=development \
  registry.seudominio.com/jirevale-backend-migrator:1.0.0 npm run seed
```

Logins criados (senha em `SEED_SENHA_PADRAO`; o padrão é `Jirevale2026`):

| País | DONO | PROFISSIONAL |
|---|---|---|
| BR | `dono@studio-bela-vista.example` | `ana.souza@studio-bela-vista.example` |
| PT | `dono@atelier-lisboa.example` | `joana.ferreira@atelier-lisboa.example` |

> O seed recusa `NODE_ENV=production`. Para rodá-lo de propósito num banco de produção, por exemplo numa demonstração comercial, defina `SEED_ALLOW_PRODUCTION=true` e troque `SEED_SENHA_PADRAO`.

## 7. Subindo a API

```bash
docker run -d --name jirevale-api --restart unless-stopped \
  -p 3333:3333 \
  --stop-timeout 30 \
  -e DATABASE_URL="..." \
  -e REDIS_URL="..." \
  -e JWT_ACCESS_SECRET="..." \
  -e JWT_REFRESH_SECRET="..." \
  -e CREDENTIALS_ENCRYPTION_KEY="..." \
  -e CORS_ORIGINS="https://app.seudominio.com" \
  -e APP_PUBLIC_URL="https://app.seudominio.com" \
  -e API_PUBLIC_URL="https://api.seudominio.com" \
  registry.seudominio.com/jirevale-backend:1.0.0
```

Características da imagem:

- Roda como usuário `node`, sem privilégios de root.
- Contém só as dependências de produção.
- Executa `node dist/server.js`.

**Escalando:** a API não guarda estado e pode ter várias réplicas atrás do balanceador. Para separar o processamento das filas:

- **Réplicas HTTP:** `WORKERS_ENABLED=false`, para servirem só a API.
- **Réplicas worker:** `WORKERS_ENABLED=true`. São a mesma imagem e não precisam receber tráfego HTTP.
- **Agendadores:** podem ficar ligados em todas as réplicas, porque o registro é idempotente. Também é possível ligá-los apenas nos workers com `SCHEDULERS_ENABLED`.

## 8. Subindo o frontend

```bash
docker run -d --name jirevale-web --restart unless-stopped \
  -p 3000:3000 \
  registry.seudominio.com/jirevale-frontend:1.0.0
```

O link público de agendamento fica em `https://app.seudominio.com/agendar/<slug-da-empresa>`.

## 9. Health checks e encerramento gracioso

| Rota | Tipo | Responde 200 quando | Uso |
|---|---|---|---|
| `GET /health` | liveness | o processo está vivo; não consulta dependências | `HEALTHCHECK` do Docker e `livenessProbe`. Uma queda do banco não reinicia o contêiner. |
| `GET /ready` | readiness | PostgreSQL e Redis respondem dentro de `READINESS_TIMEOUT_MS` e o processo não está encerrando | balanceador e `readinessProbe`. Retorna 503 com o detalhe de cada dependência. |

Exemplo de `/ready`:

```json
{ "status": "ready", "estado": "pronto", "services": { "database": "up", "redis": "up" }, "timestamp": "..." }
```

O encerramento gracioso começa com `SIGTERM` (enviado por `docker stop` ou pelo Kubernetes) ou com `SIGINT`:

1. `/ready` passa a responder 503, e o balanceador tira a instância de rotação.
2. O Fastify para de aceitar conexões e espera as requisições em andamento terminarem.
3. Os workers BullMQ concluem os jobs em curso. Em seguida fecham as filas e a conexão Redis.
4. O Prisma fecha o pool do PostgreSQL.
5. O processo sai com código 0. Se `SHUTDOWN_TIMEOUT_MS` estourar, a saída é forçada com código 1.

Configure o prazo de parada do orquestrador maior que `SHUTDOWN_TIMEOUT_MS`:

- Docker: `--stop-timeout 30`.
- Kubernetes: `terminationGracePeriodSeconds: 30`.

Exemplo de probes no Kubernetes:

```yaml
livenessProbe:
  httpGet: { path: /health, port: 3333 }
  periodSeconds: 15
  failureThreshold: 3
readinessProbe:
  httpGet: { path: /ready, port: 3333 }
  periodSeconds: 5
  failureThreshold: 2
```

## 10. Proxy reverso, HTTPS e webhooks

- Termine o TLS no proxy e encaminhe para `:3333` (API) e `:3000` (frontend). A API usa `trustProxy`, então o IP real do cliente vem de `X-Forwarded-For` e o rate limit funciona corretamente.
- Os webhooks do WhatsApp precisam ser acessíveis publicamente em:
  - `https://api.seudominio.com/webhooks/whatsapp/evolution`
  - `https://api.seudominio.com/webhooks/whatsapp/meta`
- Na Meta, cadastre o webhook com o mesmo `META_WEBHOOK_VERIFY_TOKEN` definido na API.

## 11. Checklist de publicação

1. [ ] Segredos gerados e guardados no cofre: JWT access e refresh, `CREDENTIALS_ENCRYPTION_KEY`, senhas do banco e do Redis.
2. [ ] Backup ou snapshot do PostgreSQL feito.
3. [ ] Imagens geradas com tag imutável e enviadas ao registry.
4. [ ] Migrator executado (`prisma migrate deploy`) e saída conferida.
5. [ ] Nova versão da API publicada e `GET /ready` retornando 200 em todas as réplicas.
6. [ ] Frontend publicado com o `NEXT_PUBLIC_API_URL` correto. Login e `/agendar/<slug>` testados.
7. [ ] CORS, `APP_PUBLIC_URL` e `API_PUBLIC_URL` apontando para os domínios finais.
8. [ ] Webhooks do WhatsApp verificados (painel da Meta ou instância da Evolution).
9. [ ] Logs sem erros nos primeiros minutos. Para os jobs, confira a aba de logs da tela WhatsApp no painel.

**Rollback:** volte as imagens da API e do frontend para a tag anterior. Se a release incluiu migrations retrocompatíveis, o schema pode continuar como está. Caso contrário, restaure o backup feito no passo 2.

## 12. Ambiente local (desenvolvimento)

```bash
cp .env.example .env                    # variáveis do docker compose (bloco [compose])
docker compose up -d                    # PostgreSQL 16 + Redis 7

cd backend
cp .env.example .env                    # ajuste os valores se necessário
npm install                             # roda prisma generate no postinstall
npx prisma migrate deploy               # ou npm run prisma:migrate para criar migrations novas
npm run seed                            # dados de demonstração BR + PT (idempotente)
npm run dev                             # API em http://localhost:3333

cd ../frontend
cp .env.example .env.local
npm install
npm run dev                             # painel em http://localhost:3000
```
