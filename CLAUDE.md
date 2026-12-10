# CLAUDE.md — Jirevale (Diretrizes de Arquitetura e Desenvolvimento)

## 1. Identidade e Visão Geral do Produto
- **Nome do Sistema:** **Jirevale**
- **Conceito:** Plataforma **SaaS Multi-Empresa (Multi-Tenant)** e **Multi-País (Brasil `BR` e Portugal `PT`)** para gestão completa de comércios (salões, barbearias, clínicas, estúdios, oficinas, pet shops e lojas com agendamento e/ou balcão).

Módulos principais do **Jirevale**:
- **Agendamentos:** agenda por profissional, cálculo de disponibilidade de horários, link público de agendamento (`jirevale.com/agendar/[slug]`), lista de espera e fluxo de status (`PENDENTE`, `CONFIRMADO`, `EM_ATENDIMENTO`, `CONCLUIDO`, `CANCELADO`, `FALTOU`).
- **CRM & Fidelidade:** cadastro de clientes, alertas de aniversário (hoje/semana/mês), ficha técnica/observações, reativação de clientes inativos, pesquisa NPS e regras de fidelidade por visitas (`a cada X visitas = brinde/desconto/serviço`) com geração e validação automática de cupons.
- **WhatsApp & Automação:** integração via provider plugável (`Evolution API` e `Meta Cloud API`), lembretes automáticos de agendamento, mensagens de aniversário, notificação de cupom ganho, reativação e logs de envio.
- **Estoque & Vendas (PDV):** produtos, SKU/código de barras, movimentações de estoque (`ENTRADA`, `SAIDA`, `AJUSTE`, `PERDA`), venda mista de produtos e serviços, aplicação de cupom e cálculo automático de comissões.
- **Financeiro & Evolução de Vendas:** lançamentos a pagar/receber, métodos de pagamento por país, fechamento de caixa, lucro líquido real e séries temporais de evolução de vendas.

---

## 2. Stack Tecnológica Padrão
- **Estrutura de pastas:**
  - `/backend`: Node.js + TypeScript + Fastify + Prisma ORM + Zod + BullMQ.
  - `/frontend`: Next.js (App Router) + TypeScript + Tailwind CSS + Shadcn/UI + Recharts + Lucide Icons.
  - Raiz: `CLAUDE.md`, `docker-compose.yml`, `.env.example`.
- **Infraestrutura:** PostgreSQL 16 + Redis 7.
- **Autenticação & Autorização:** JWT (Access + Refresh Token) + RBAC (`ADMIN_GERAL`, `DONO`, `GERENTE`, `PROFISSIONAL`, `ATENDENTE`).

---

## 3. Regras Arquiteturais Obrigatórias

### 3.1. Multi-Tenant Estrito
- Toda tabela pertencente a um comércio **DEVE** possuir `empresa_id` (foreign key para `Empresa.id`).
- Toda query de leitura, atualização ou exclusão de dados de negócio **DEVE** filtrar por `empresa_id` derivado do token autenticado ou do `slug` público validado. Nunca confie em `empresa_id` solto no corpo da requisição sem validar permissão.

### 3.2. Suporte Multi-País (`BR` e `PT`)
- A entidade `Empresa` define o contexto regional:
  - `pais`: `'BR' | 'PT'`
  - `moeda`: `'BRL' | 'EUR'`
  - `fuso_horario`: `'America/Sao_Paulo'` (ou outro fuso válido do Brasil) em `BR`; `'Europe/Lisbon'` (ou `'Atlantic/Madeira'` / `'Atlantic/Azores'`) em `PT`.
  - `idioma`: `'pt-BR' | 'pt-PT'`
- **Valores monetários:** sempre armazene como `Int` ou `BigInt` em **centavos** no banco e no backend. Nunca use `Float` para dinheiro.
- **Telefones:** sempre armazene e valide no formato internacional **E.164** (ex: `+5511999999999` para Brasil, `+351912345678` para Portugal).
- **Documentos e endereços:**
  - Brasil (`BR`): CPF/CNPJ, CEP (`00000-000`), métodos de pagamento como `PIX`, `BOLETO`, `CARTAO_CREDITO`, `CARTAO_DEBITO`, `DINHEIRO`, `TRANSFERENCIA`.
  - Portugal (`PT`): NIF (com validação de dígito de controle), Código Postal (`0000-000`), métodos de pagamento como `MBWAY`, `MULTIBANCO`, `CARTAO_CREDITO`, `CARTAO_DEBITO`, `DINHEIRO`, `TRANSFERENCIA`.
- **Padrão Strategy:** isole validações de documento, código postal, formatação e regras regionais em classes/serviços por país (`CountryStrategy` -> `BrazilStrategy` e `PortugalStrategy`). Evite `if/else` de país espalhados pelos controllers.

### 3.3. Integridade Transacional e Regras de Negócio
- Operações que alteram estoque, geram venda, aplicam cupom, calculam comissão e registram lançamento financeiro **DEVEM** rodar dentro de `prisma.$transaction`.
- Quando um agendamento muda para `CONCLUIDO`:
  1. Contabiliza visita no motor de fidelidade (`visitas_ciclo_atual` e `total_visitas_acumuladas`).
  2. Se atingir `visitas_necessarias` da regra ativa, gera `Cupom` único, zera `visitas_ciclo_atual` e dispara notificação de cupom no WhatsApp.
  3. Agenda/dispara fluxo de pós-atendimento (ex: pesquisa de satisfação) via fila quando aplicável.

---

## 4. Padrões de Código e Entrega
- **Código completo:** sempre entregue arquivos completos, tipados e funcionais. Nunca omita trechos críticos com `// ... resto do código`, `// TODO` ou placeholders vazios quando um módulo estiver sendo implementado.
- **Validação de entrada:** valide todos os payloads de API com `Zod` antes de acessar o banco ou serviços.
- **Tratamento de erros:** retorne respostas HTTP consistentes com status code adequado (`400`, `401`, `403`, `404`, `409`, `500`) e mensagens claras sem expor stack traces internos em produção.
- **Variáveis de ambiente:** toda credencial, URL de banco/Redis, segredo JWT e chave de API externa deve vir de variáveis de ambiente documentadas no `.env.example`.
- **Escopo por etapa:** execute apenas o solicitado na etapa atual, mantendo compatibilidade com as etapas anteriores já criadas.
