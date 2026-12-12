import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { agendamentosRoutes } from "./modules/agendamentos/agendamentos.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { clientesRoutes } from "./modules/clientes/clientes.routes.js";
import { dashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { equipeRoutes } from "./modules/equipe/equipe.routes.js";
import { produtosRoutes } from "./modules/estoque/estoque.routes.js";
import { cuponsRoutes, fidelidadeRoutes } from "./modules/fidelidade/fidelidade.routes.js";
import { financeiroRoutes } from "./modules/financeiro/financeiro.routes.js";
import { publicoRoutes } from "./modules/publico/publico.routes.js";
import { servicosRoutes } from "./modules/servicos/servicos.routes.js";
import { comissoesRoutes, vendasRoutes } from "./modules/vendas/vendas.routes.js";
import { whatsappRoutes, whatsappWebhookRoutes } from "./modules/whatsapp/whatsapp.routes.js";
import { marcarProcessoEncerrando, marcarProcessoPronto } from "./modules/health/health.state.js";
import { encerrarFilas, iniciarFilas } from "./queues/index.js";

async function main(): Promise<void> {
  const app = await buildApp();

  // --- Rotas dos módulos ---
  await app.register(authRoutes, { prefix: "/auth" });
  await app.register(clientesRoutes, { prefix: "/clientes" });
  await app.register(equipeRoutes, { prefix: "/equipe" });
  await app.register(fidelidadeRoutes, { prefix: "/fidelidade" });
  await app.register(cuponsRoutes, { prefix: "/cupons" });
  await app.register(servicosRoutes, { prefix: "/servicos" });
  await app.register(agendamentosRoutes, { prefix: "/agendamentos" });
  await app.register(produtosRoutes, { prefix: "/produtos" });
  await app.register(vendasRoutes, { prefix: "/vendas" });
  await app.register(comissoesRoutes, { prefix: "/comissoes" });
  await app.register(financeiroRoutes, { prefix: "/financeiro" });
  await app.register(dashboardRoutes, { prefix: "/dashboard" });

  // --- Rotas públicas (link de agendamento, sem autenticação) ---
  await app.register(publicoRoutes, { prefix: "/public" });

  // --- WhatsApp: configuração/logs (autenticado) e webhooks dos provedores (públicos, validados por segredo/assinatura) ---
  await app.register(whatsappRoutes, { prefix: "/whatsapp" });
  await app.register(whatsappWebhookRoutes, { prefix: "/webhooks/whatsapp" });

  // --- Encerramento gracioso (SIGTERM do orquestrador / SIGINT do terminal) ---
  let encerrando = false;
  const encerrar = async (signal: NodeJS.Signals): Promise<void> => {
    if (encerrando) {
      app.log.warn({ signal }, "Encerramento já em andamento");
      return;
    }
    encerrando = true;
    // /ready passa a responder 503: o balanceador para de enviar tráfego novo
    marcarProcessoEncerrando();
    app.log.info({ signal, timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, "Encerrando o servidor...");

    // Prazo máximo: se algo travar (job longo, conexão presa), o processo sai à força
    const forcar = setTimeout(() => {
      app.log.error({ timeoutMs: env.SHUTDOWN_TIMEOUT_MS }, "Prazo de encerramento excedido; finalizando à força");
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS);
    forcar.unref();

    let falhou = false;
    const etapa = async (nome: string, acao: () => Promise<unknown>): Promise<void> => {
      try {
        await acao();
        app.log.info(`Encerrado: ${nome}`);
      } catch (error) {
        falhou = true;
        app.log.error({ err: error }, `Falha ao encerrar: ${nome}`);
      }
    };

    // 1) HTTP: para de aceitar conexões e aguarda as requisições em andamento
    await etapa("servidor HTTP (Fastify)", () => app.close());
    // 2) Workers terminam os jobs em curso; depois fecham as filas BullMQ e a conexão Redis
    await etapa("workers, filas BullMQ e Redis", () => encerrarFilas());
    // 3) Pool do PostgreSQL
    await etapa("Prisma / PostgreSQL", () => prisma.$disconnect());

    clearTimeout(forcar);
    app.log.info(falhou ? "Encerramento concluído com falhas" : "Encerramento concluído");
    process.exit(falhou ? 1 : 0);
  };

  process.once("SIGINT", (signal) => void encerrar(signal));
  process.once("SIGTERM", (signal) => void encerrar(signal));

  await app.listen({ host: env.HOST, port: env.PORT });

  // Filas/workers/agendadores só após o servidor estar no ar
  await iniciarFilas(app.log);
  marcarProcessoPronto();
  app.log.info("Jirevale backend pronto para receber tráfego (GET /ready)");
}

main().catch((error: unknown) => {
  console.error("Falha ao iniciar o Jirevale backend:", error);
  process.exit(1);
});
