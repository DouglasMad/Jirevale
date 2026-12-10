-- CreateEnum
CREATE TYPE "pais" AS ENUM ('BR', 'PT');

-- CreateEnum
CREATE TYPE "moeda" AS ENUM ('BRL', 'EUR');

-- CreateEnum
CREATE TYPE "idioma" AS ENUM ('pt-BR', 'pt-PT');

-- CreateEnum
CREATE TYPE "tipo_documento" AS ENUM ('CPF', 'CNPJ', 'NIF');

-- CreateEnum
CREATE TYPE "metodo_pagamento" AS ENUM ('PIX', 'BOLETO', 'MBWAY', 'MULTIBANCO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'DINHEIRO', 'TRANSFERENCIA');

-- CreateEnum
CREATE TYPE "papel_usuario" AS ENUM ('ADMIN_GERAL', 'DONO', 'GERENTE', 'PROFISSIONAL', 'ATENDENTE');

-- CreateEnum
CREATE TYPE "status_agendamento" AS ENUM ('PENDENTE', 'CONFIRMADO', 'EM_ATENDIMENTO', 'CONCLUIDO', 'CANCELADO', 'FALTOU');

-- CreateEnum
CREATE TYPE "origem_agendamento" AS ENUM ('PAINEL', 'LINK_PUBLICO', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "tipo_movimentacao_estoque" AS ENUM ('ENTRADA', 'SAIDA', 'AJUSTE', 'PERDA');

-- CreateEnum
CREATE TYPE "status_venda" AS ENUM ('ABERTA', 'CONCLUIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "tipo_item_venda" AS ENUM ('PRODUTO', 'SERVICO');

-- CreateEnum
CREATE TYPE "tipo_lancamento" AS ENUM ('RECEITA', 'DESPESA');

-- CreateEnum
CREATE TYPE "status_lancamento" AS ENUM ('PENDENTE', 'PAGO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "origem_lancamento" AS ENUM ('MANUAL', 'VENDA', 'COMISSAO', 'ESTORNO');

-- CreateEnum
CREATE TYPE "tipo_recompensa" AS ENUM ('BRINDE', 'DESCONTO_PERCENTUAL', 'DESCONTO_VALOR', 'SERVICO_GRATIS');

-- CreateEnum
CREATE TYPE "origem_cupom" AS ENUM ('FIDELIDADE', 'MANUAL', 'CAMPANHA');

-- CreateEnum
CREATE TYPE "status_cupom" AS ENUM ('ATIVO', 'UTILIZADO', 'EXPIRADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "whatsapp_provider" AS ENUM ('EVOLUTION_API', 'META_CLOUD_API');

-- CreateEnum
CREATE TYPE "tipo_mensagem_whatsapp" AS ENUM ('CONFIRMACAO_AGENDAMENTO', 'LEMBRETE_AGENDAMENTO', 'CANCELAMENTO_AGENDAMENTO', 'ANIVERSARIO', 'CUPOM_GANHO', 'REATIVACAO', 'PESQUISA_SATISFACAO', 'MANUAL');

-- CreateEnum
CREATE TYPE "status_mensagem_whatsapp" AS ENUM ('PENDENTE', 'ENVIADO', 'ENTREGUE', 'LIDO', 'FALHOU');

-- CreateTable
CREATE TABLE "empresas" (
    "id" UUID NOT NULL,
    "razao_social" VARCHAR(200) NOT NULL,
    "nome_fantasia" VARCHAR(200) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "pais" "pais" NOT NULL,
    "moeda" "moeda" NOT NULL,
    "fuso_horario" VARCHAR(64) NOT NULL,
    "idioma" "idioma" NOT NULL,
    "tipo_documento" "tipo_documento" NOT NULL,
    "documento" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254),
    "telefone" VARCHAR(16),
    "codigo_postal" VARCHAR(9),
    "logradouro" VARCHAR(200),
    "numero" VARCHAR(20),
    "complemento" VARCHAR(120),
    "bairro" VARCHAR(120),
    "cidade" VARCHAR(120),
    "regiao" VARCHAR(120),
    "horario_funcionamento" JSONB,
    "intervalo_slot_minutos" INTEGER NOT NULL DEFAULT 15,
    "antecedencia_minima_minutos" INTEGER NOT NULL DEFAULT 60,
    "agendamento_online_ativo" BOOLEAN NOT NULL DEFAULT true,
    "confirmacao_automatica" BOOLEAN NOT NULL DEFAULT false,
    "dias_inatividade_cliente" INTEGER NOT NULL DEFAULT 60,
    "logo_url" VARCHAR(500),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "empresas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "empresa_id" UUID,
    "nome" VARCHAR(150) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "senha_hash" VARCHAR(255) NOT NULL,
    "papel" "papel_usuario" NOT NULL,
    "telefone" VARCHAR(16),
    "atende_clientes" BOOLEAN NOT NULL DEFAULT false,
    "comissao_servico_bp" INTEGER NOT NULL DEFAULT 0,
    "comissao_produto_bp" INTEGER NOT NULL DEFAULT 0,
    "horario_trabalho" JSONB,
    "cor_agenda" VARCHAR(7),
    "refresh_token_hash" VARCHAR(255),
    "ultimo_login_em" TIMESTAMPTZ(3),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clientes" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "telefone" VARCHAR(16) NOT NULL,
    "email" VARCHAR(254),
    "data_nascimento" DATE,
    "tipo_documento" "tipo_documento",
    "documento" VARCHAR(20),
    "codigo_postal" VARCHAR(9),
    "logradouro" VARCHAR(200),
    "numero" VARCHAR(20),
    "complemento" VARCHAR(120),
    "bairro" VARCHAR(120),
    "cidade" VARCHAR(120),
    "regiao" VARCHAR(120),
    "observacoes" TEXT,
    "ficha_tecnica" JSONB,
    "visitas_ciclo_atual" INTEGER NOT NULL DEFAULT 0,
    "total_visitas_acumuladas" INTEGER NOT NULL DEFAULT 0,
    "ultima_visita_em" TIMESTAMPTZ(3),
    "ultima_nota_nps" INTEGER,
    "ultimo_nps_em" TIMESTAMPTZ(3),
    "aceita_whatsapp" BOOLEAN NOT NULL DEFAULT true,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clientes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "servicos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "descricao" TEXT,
    "categoria" VARCHAR(80),
    "duracao_minutos" INTEGER NOT NULL,
    "preco_centavos" INTEGER NOT NULL,
    "comissao_bp" INTEGER,
    "disponivel_online" BOOLEAN NOT NULL DEFAULT true,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "servicos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agendamentos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "profissional_id" UUID NOT NULL,
    "servico_id" UUID NOT NULL,
    "inicio" TIMESTAMPTZ(3) NOT NULL,
    "fim" TIMESTAMPTZ(3) NOT NULL,
    "status" "status_agendamento" NOT NULL DEFAULT 'PENDENTE',
    "origem" "origem_agendamento" NOT NULL DEFAULT 'PAINEL',
    "preco_centavos" INTEGER NOT NULL,
    "duracao_minutos" INTEGER NOT NULL,
    "observacoes" TEXT,
    "confirmado_em" TIMESTAMPTZ(3),
    "iniciado_em" TIMESTAMPTZ(3),
    "concluido_em" TIMESTAMPTZ(3),
    "cancelado_em" TIMESTAMPTZ(3),
    "motivo_cancelamento" VARCHAR(500),
    "fidelidade_contabilizada" BOOLEAN NOT NULL DEFAULT false,
    "lembrete_enviado_em" TIMESTAMPTZ(3),
    "pesquisa_enviada_em" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agendamentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "produtos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nome" VARCHAR(150) NOT NULL,
    "descricao" TEXT,
    "categoria" VARCHAR(80),
    "sku" VARCHAR(60),
    "codigo_barras" VARCHAR(32),
    "unidade" VARCHAR(10) NOT NULL DEFAULT 'UN',
    "preco_venda_centavos" INTEGER NOT NULL,
    "preco_custo_centavos" INTEGER NOT NULL DEFAULT 0,
    "comissao_bp" INTEGER,
    "estoque_atual" INTEGER NOT NULL DEFAULT 0,
    "estoque_minimo" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "produtos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimentacoes_estoque" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "produto_id" UUID NOT NULL,
    "tipo" "tipo_movimentacao_estoque" NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "estoque_anterior" INTEGER NOT NULL,
    "estoque_posterior" INTEGER NOT NULL,
    "custo_unitario_centavos" INTEGER,
    "motivo" VARCHAR(500),
    "usuario_id" UUID,
    "venda_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimentacoes_estoque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendas" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "status" "status_venda" NOT NULL DEFAULT 'ABERTA',
    "cliente_id" UUID,
    "operador_id" UUID NOT NULL,
    "cupom_id" UUID,
    "subtotal_centavos" INTEGER NOT NULL,
    "desconto_centavos" INTEGER NOT NULL DEFAULT 0,
    "total_centavos" INTEGER NOT NULL,
    "metodo_pagamento" "metodo_pagamento",
    "observacoes" TEXT,
    "concluida_em" TIMESTAMPTZ(3),
    "cancelada_em" TIMESTAMPTZ(3),
    "motivo_cancelamento" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vendas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venda_itens" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "venda_id" UUID NOT NULL,
    "tipo" "tipo_item_venda" NOT NULL,
    "produto_id" UUID,
    "servico_id" UUID,
    "agendamento_id" UUID,
    "profissional_id" UUID,
    "descricao" VARCHAR(200) NOT NULL,
    "quantidade" INTEGER NOT NULL DEFAULT 1,
    "preco_unitario_centavos" INTEGER NOT NULL,
    "desconto_centavos" INTEGER NOT NULL DEFAULT 0,
    "total_centavos" INTEGER NOT NULL,
    "custo_unitario_centavos" INTEGER NOT NULL DEFAULT 0,
    "comissao_bp" INTEGER NOT NULL DEFAULT 0,
    "comissao_centavos" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "venda_itens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financeiro_lancamentos" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "tipo" "tipo_lancamento" NOT NULL,
    "status" "status_lancamento" NOT NULL DEFAULT 'PENDENTE',
    "origem" "origem_lancamento" NOT NULL DEFAULT 'MANUAL',
    "descricao" VARCHAR(200) NOT NULL,
    "categoria" VARCHAR(80),
    "valor_centavos" INTEGER NOT NULL,
    "metodo_pagamento" "metodo_pagamento",
    "data_vencimento" DATE NOT NULL,
    "data_pagamento" TIMESTAMPTZ(3),
    "venda_id" UUID,
    "profissional_id" UUID,
    "observacoes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "financeiro_lancamentos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regras_fidelidade" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "visitas_necessarias" INTEGER NOT NULL,
    "tipo_recompensa" "tipo_recompensa" NOT NULL,
    "desconto_bp" INTEGER,
    "desconto_valor_centavos" INTEGER,
    "servico_id" UUID,
    "descricao_brinde" VARCHAR(200),
    "validade_cupom_dias" INTEGER NOT NULL DEFAULT 30,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "regras_fidelidade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cupons" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "codigo" VARCHAR(32) NOT NULL,
    "origem" "origem_cupom" NOT NULL,
    "status" "status_cupom" NOT NULL DEFAULT 'ATIVO',
    "cliente_id" UUID,
    "regra_fidelidade_id" UUID,
    "agendamento_origem_id" UUID,
    "tipo_recompensa" "tipo_recompensa" NOT NULL,
    "desconto_bp" INTEGER,
    "desconto_valor_centavos" INTEGER,
    "servico_id" UUID,
    "descricao_brinde" VARCHAR(200),
    "valor_minimo_centavos" INTEGER,
    "valido_de" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valido_ate" TIMESTAMPTZ(3),
    "utilizado_em" TIMESTAMPTZ(3),
    "notificado_em" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_configs" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT false,
    "numero_remetente" VARCHAR(16),
    "evolution_base_url" VARCHAR(500),
    "evolution_instancia" VARCHAR(120),
    "evolution_api_key_cifrada" TEXT,
    "meta_phone_number_id" VARCHAR(64),
    "meta_business_account_id" VARCHAR(64),
    "meta_access_token_cifrado" TEXT,
    "confirmacao_agendamento_ativa" BOOLEAN NOT NULL DEFAULT true,
    "lembrete_ativo" BOOLEAN NOT NULL DEFAULT true,
    "lembrete_horas_antes" INTEGER NOT NULL DEFAULT 24,
    "aniversario_ativo" BOOLEAN NOT NULL DEFAULT true,
    "aniversario_horario_envio" VARCHAR(5) NOT NULL DEFAULT '09:00',
    "cupom_ganho_ativo" BOOLEAN NOT NULL DEFAULT true,
    "reativacao_ativa" BOOLEAN NOT NULL DEFAULT false,
    "pesquisa_satisfacao_ativa" BOOLEAN NOT NULL DEFAULT false,
    "pesquisa_atraso_minutos" INTEGER NOT NULL DEFAULT 120,
    "template_confirmacao" TEXT,
    "template_lembrete" TEXT,
    "template_aniversario" TEXT,
    "template_cupom_ganho" TEXT,
    "template_reativacao" TEXT,
    "template_pesquisa" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "whatsapp_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_logs" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "tipo" "tipo_mensagem_whatsapp" NOT NULL,
    "status" "status_mensagem_whatsapp" NOT NULL DEFAULT 'PENDENTE',
    "cliente_id" UUID,
    "agendamento_id" UUID,
    "cupom_id" UUID,
    "telefone_destino" VARCHAR(16) NOT NULL,
    "mensagem" TEXT NOT NULL,
    "provider_message_id" VARCHAR(128),
    "job_id" VARCHAR(128),
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "erro" TEXT,
    "enviado_em" TIMESTAMPTZ(3),
    "entregue_em" TIMESTAMPTZ(3),
    "lido_em" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "whatsapp_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresas_slug_key" ON "empresas"("slug");

-- CreateIndex
CREATE INDEX "empresas_pais_idx" ON "empresas"("pais");

-- CreateIndex
CREATE UNIQUE INDEX "empresas_pais_documento_key" ON "empresas"("pais", "documento");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

-- CreateIndex
CREATE INDEX "usuarios_empresa_id_papel_idx" ON "usuarios"("empresa_id", "papel");

-- CreateIndex
CREATE INDEX "usuarios_empresa_id_ativo_idx" ON "usuarios"("empresa_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_empresa_id_id_key" ON "usuarios"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "clientes_empresa_id_nome_idx" ON "clientes"("empresa_id", "nome");

-- CreateIndex
CREATE INDEX "clientes_empresa_id_ultima_visita_em_idx" ON "clientes"("empresa_id", "ultima_visita_em");

-- CreateIndex
CREATE INDEX "clientes_empresa_id_data_nascimento_idx" ON "clientes"("empresa_id", "data_nascimento");

-- CreateIndex
CREATE UNIQUE INDEX "clientes_empresa_id_id_key" ON "clientes"("empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "clientes_empresa_id_telefone_key" ON "clientes"("empresa_id", "telefone");

-- CreateIndex
CREATE INDEX "servicos_empresa_id_ativo_idx" ON "servicos"("empresa_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "servicos_empresa_id_id_key" ON "servicos"("empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "servicos_empresa_id_nome_key" ON "servicos"("empresa_id", "nome");

-- CreateIndex
CREATE INDEX "agendamentos_empresa_id_profissional_id_inicio_idx" ON "agendamentos"("empresa_id", "profissional_id", "inicio");

-- CreateIndex
CREATE INDEX "agendamentos_empresa_id_inicio_idx" ON "agendamentos"("empresa_id", "inicio");

-- CreateIndex
CREATE INDEX "agendamentos_empresa_id_cliente_id_idx" ON "agendamentos"("empresa_id", "cliente_id");

-- CreateIndex
CREATE INDEX "agendamentos_empresa_id_status_idx" ON "agendamentos"("empresa_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agendamentos_empresa_id_id_key" ON "agendamentos"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "produtos_empresa_id_nome_idx" ON "produtos"("empresa_id", "nome");

-- CreateIndex
CREATE INDEX "produtos_empresa_id_ativo_idx" ON "produtos"("empresa_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "produtos_empresa_id_id_key" ON "produtos"("empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "produtos_empresa_id_sku_key" ON "produtos"("empresa_id", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "produtos_empresa_id_codigo_barras_key" ON "produtos"("empresa_id", "codigo_barras");

-- CreateIndex
CREATE INDEX "movimentacoes_estoque_empresa_id_produto_id_created_at_idx" ON "movimentacoes_estoque"("empresa_id", "produto_id", "created_at");

-- CreateIndex
CREATE INDEX "movimentacoes_estoque_empresa_id_tipo_created_at_idx" ON "movimentacoes_estoque"("empresa_id", "tipo", "created_at");

-- CreateIndex
CREATE INDEX "movimentacoes_estoque_empresa_id_venda_id_idx" ON "movimentacoes_estoque"("empresa_id", "venda_id");

-- CreateIndex
CREATE UNIQUE INDEX "movimentacoes_estoque_empresa_id_id_key" ON "movimentacoes_estoque"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "vendas_empresa_id_status_concluida_em_idx" ON "vendas"("empresa_id", "status", "concluida_em");

-- CreateIndex
CREATE INDEX "vendas_empresa_id_cliente_id_idx" ON "vendas"("empresa_id", "cliente_id");

-- CreateIndex
CREATE INDEX "vendas_empresa_id_created_at_idx" ON "vendas"("empresa_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_empresa_id_id_key" ON "vendas"("empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_empresa_id_numero_key" ON "vendas"("empresa_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "vendas_empresa_id_cupom_id_key" ON "vendas"("empresa_id", "cupom_id");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_venda_id_idx" ON "venda_itens"("empresa_id", "venda_id");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_profissional_id_created_at_idx" ON "venda_itens"("empresa_id", "profissional_id", "created_at");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_produto_id_idx" ON "venda_itens"("empresa_id", "produto_id");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_servico_id_idx" ON "venda_itens"("empresa_id", "servico_id");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_agendamento_id_idx" ON "venda_itens"("empresa_id", "agendamento_id");

-- CreateIndex
CREATE UNIQUE INDEX "venda_itens_empresa_id_id_key" ON "venda_itens"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "financeiro_lancamentos_empresa_id_tipo_status_data_vencimen_idx" ON "financeiro_lancamentos"("empresa_id", "tipo", "status", "data_vencimento");

-- CreateIndex
CREATE INDEX "financeiro_lancamentos_empresa_id_data_pagamento_idx" ON "financeiro_lancamentos"("empresa_id", "data_pagamento");

-- CreateIndex
CREATE INDEX "financeiro_lancamentos_empresa_id_venda_id_idx" ON "financeiro_lancamentos"("empresa_id", "venda_id");

-- CreateIndex
CREATE INDEX "financeiro_lancamentos_empresa_id_profissional_id_idx" ON "financeiro_lancamentos"("empresa_id", "profissional_id");

-- CreateIndex
CREATE UNIQUE INDEX "financeiro_lancamentos_empresa_id_id_key" ON "financeiro_lancamentos"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "regras_fidelidade_empresa_id_ativo_idx" ON "regras_fidelidade"("empresa_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "regras_fidelidade_empresa_id_id_key" ON "regras_fidelidade"("empresa_id", "id");

-- CreateIndex
CREATE INDEX "cupons_empresa_id_cliente_id_status_idx" ON "cupons"("empresa_id", "cliente_id", "status");

-- CreateIndex
CREATE INDEX "cupons_empresa_id_status_valido_ate_idx" ON "cupons"("empresa_id", "status", "valido_ate");

-- CreateIndex
CREATE UNIQUE INDEX "cupons_empresa_id_id_key" ON "cupons"("empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "cupons_empresa_id_codigo_key" ON "cupons"("empresa_id", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_configs_empresa_id_key" ON "whatsapp_configs"("empresa_id");

-- CreateIndex
CREATE INDEX "whatsapp_logs_empresa_id_tipo_created_at_idx" ON "whatsapp_logs"("empresa_id", "tipo", "created_at");

-- CreateIndex
CREATE INDEX "whatsapp_logs_empresa_id_status_idx" ON "whatsapp_logs"("empresa_id", "status");

-- CreateIndex
CREATE INDEX "whatsapp_logs_empresa_id_cliente_id_idx" ON "whatsapp_logs"("empresa_id", "cliente_id");

-- CreateIndex
CREATE INDEX "whatsapp_logs_empresa_id_agendamento_id_idx" ON "whatsapp_logs"("empresa_id", "agendamento_id");

-- CreateIndex
CREATE INDEX "whatsapp_logs_provider_message_id_idx" ON "whatsapp_logs"("provider_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_logs_empresa_id_id_key" ON "whatsapp_logs"("empresa_id", "id");

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "servicos" ADD CONSTRAINT "servicos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_cliente_fkey" FOREIGN KEY ("empresa_id", "cliente_id") REFERENCES "clientes"("empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_profissional_fkey" FOREIGN KEY ("empresa_id", "profissional_id") REFERENCES "usuarios"("empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_servico_fkey" FOREIGN KEY ("empresa_id", "servico_id") REFERENCES "servicos"("empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentacoes_estoque" ADD CONSTRAINT "movimentacoes_estoque_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentacoes_estoque" ADD CONSTRAINT "movimentacoes_estoque_produto_fkey" FOREIGN KEY ("empresa_id", "produto_id") REFERENCES "produtos"("empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentacoes_estoque" ADD CONSTRAINT "movimentacoes_estoque_usuario_fkey" FOREIGN KEY ("empresa_id", "usuario_id") REFERENCES "usuarios"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimentacoes_estoque" ADD CONSTRAINT "movimentacoes_estoque_venda_fkey" FOREIGN KEY ("empresa_id", "venda_id") REFERENCES "vendas"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_cliente_fkey" FOREIGN KEY ("empresa_id", "cliente_id") REFERENCES "clientes"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_operador_fkey" FOREIGN KEY ("empresa_id", "operador_id") REFERENCES "usuarios"("empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_cupom_fkey" FOREIGN KEY ("empresa_id", "cupom_id") REFERENCES "cupons"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_venda_fkey" FOREIGN KEY ("empresa_id", "venda_id") REFERENCES "vendas"("empresa_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_produto_fkey" FOREIGN KEY ("empresa_id", "produto_id") REFERENCES "produtos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_servico_fkey" FOREIGN KEY ("empresa_id", "servico_id") REFERENCES "servicos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_agendamento_fkey" FOREIGN KEY ("empresa_id", "agendamento_id") REFERENCES "agendamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_profissional_fkey" FOREIGN KEY ("empresa_id", "profissional_id") REFERENCES "usuarios"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financeiro_lancamentos" ADD CONSTRAINT "financeiro_lancamentos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financeiro_lancamentos" ADD CONSTRAINT "financeiro_lancamentos_venda_fkey" FOREIGN KEY ("empresa_id", "venda_id") REFERENCES "vendas"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financeiro_lancamentos" ADD CONSTRAINT "financeiro_lancamentos_profissional_fkey" FOREIGN KEY ("empresa_id", "profissional_id") REFERENCES "usuarios"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regras_fidelidade" ADD CONSTRAINT "regras_fidelidade_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regras_fidelidade" ADD CONSTRAINT "regras_fidelidade_servico_fkey" FOREIGN KEY ("empresa_id", "servico_id") REFERENCES "servicos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_cliente_fkey" FOREIGN KEY ("empresa_id", "cliente_id") REFERENCES "clientes"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_regra_fidelidade_fkey" FOREIGN KEY ("empresa_id", "regra_fidelidade_id") REFERENCES "regras_fidelidade"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_agendamento_origem_fkey" FOREIGN KEY ("empresa_id", "agendamento_origem_id") REFERENCES "agendamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_servico_fkey" FOREIGN KEY ("empresa_id", "servico_id") REFERENCES "servicos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_configs" ADD CONSTRAINT "whatsapp_configs_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_logs" ADD CONSTRAINT "whatsapp_logs_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_logs" ADD CONSTRAINT "whatsapp_logs_cliente_fkey" FOREIGN KEY ("empresa_id", "cliente_id") REFERENCES "clientes"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_logs" ADD CONSTRAINT "whatsapp_logs_agendamento_fkey" FOREIGN KEY ("empresa_id", "agendamento_id") REFERENCES "agendamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_logs" ADD CONSTRAINT "whatsapp_logs_cupom_fkey" FOREIGN KEY ("empresa_id", "cupom_id") REFERENCES "cupons"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
