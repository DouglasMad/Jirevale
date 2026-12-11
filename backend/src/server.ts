import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { agendamentosRoutes } from "./modules/agendamentos/agendamentos.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { clientesRoutes } from "./modules/clientes/clientes.routes.js";
import { dashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { produtosRoutes } from "./modules/estoque/estoque.routes.js";
import { cuponsRoutes, fidelidadeRoutes } from "./modules/fidelidade/fidelidade.routes.js";
import { financeiroRoutes } from "./modules/financeiro/financeiro.routes.js";
import { publicoRoutes } from "./modules/publico/publico.routes.js";
import { servicosRoutes } from "./modules/servicos/servicos.routes.js";
import { comissoesRoutes, vendasRoutes } from "./modules/vendas/vendas.routes.js";
import { whatsappRoutes, whatsappWebhookRoutes } from "./modules/whatsapp/whatsapp.routes.js";
import { encerrarFilas, iniciarFilas } from "./queues/index.js";

async function main(): Promise<void> {
  const app = await buildApp();

  // --- Rotas dos módulos ---
  await app.register(authRoutes, { prefix: "/auth" });
  await app.register(clientesRoutes, { prefix: "/clientes" });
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

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Encerrando o servidor...");

    try {
      await app.close();
      await encerrarFilas();
      await prisma.$disconnect();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "Falha ao encerrar o servidor");
      process.exit(1);
    }
  };

  process.on("SIGINT", (signal) => void shutdown(signal));
  process.on("SIGTERM", (signal) => void shutdown(signal));

  await app.listen({ host: env.HOST, port: env.PORT });

  // Filas/workers/agendadores só após o servidor estar no ar
  await iniciarFilas(app.log);
}

main().catch((error: unknown) => {
  console.error("Falha ao iniciar o Jirevale backend:", error);
  process.exit(1);
});
