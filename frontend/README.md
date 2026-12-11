# Jirevale — Frontend

Painel administrativo e link público de agendamento do Jirevale.

**Stack:** Next.js 16 (App Router, Turbopack, Cache Components), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (Radix), Lucide e Recharts.

## Como rodar

```bash
cp .env.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:3333
npm install
npm run dev                  # http://localhost:3000
```

A API (`/backend`) precisa estar no ar e liberar `http://localhost:3000` em `CORS_ORIGINS`.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Checagem de tipos |

## Estrutura

```
src/
  app/
    (auth)/login, (auth)/cadastro      Login e onboarding BR/PT
    (painel)/dashboard, agenda, pdv,   Telas do painel (AppShell + RBAC)
      clientes, fidelidade, estoque,
      financeiro, whatsapp
    agendar/[slug]                     Link público de agendamento (mobile-first)
  components/
    layout/AppShell.tsx                Menu lateral responsivo e controle de acesso por papel
    shared/                            Inputs regionais, feedback, badges, busca de cliente, período
    ui/                                Componentes shadcn/ui
  contexts/AuthContext.tsx             Sessão, empresa e formatadores no fuso/moeda da empresa
  hooks/                               useApiQuery, useDebounce, useCatalogo
  lib/
    api.ts                             Cliente HTTP com JWT, refresh single-flight e erros da API
    formatters.ts                      Moeda (centavos), datas no fuso, telefone E.164, CPF/CNPJ/NIF, CEP/CP
    regional.ts                        Strategy regional do frontend (Brasil x Portugal)
    navegacao.ts, constants.ts         Menu por papel e rótulos
  types/api.ts                         Contratos da API
```

## Convenções

- **Dinheiro** sempre em centavos (inteiros); a exibição usa a moeda e o idioma da empresa.
- **Telefones** são enviados em E.164 (`+55…` / `+351…`).
- **Datas civis** usam `AAAA-MM-DD`. **Instantes** são ISO 8601 com o offset do fuso da empresa.
- **Diferenças entre países** ficam em `lib/regional.ts` (`REGIOES[pais]`), sem if/else espalhado pelas telas.
- **Acesso por papel:** o menu e as telas espelham o RBAC da API. O backend continua sendo a fonte da verdade.
