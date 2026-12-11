-- AlterTable
ALTER TABLE "clientes" ADD COLUMN     "aceita_marketing" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "whatsapp_configs" ADD COLUMN     "meta_templates" JSONB,
ADD COLUMN     "webhook_segredo_cifrado" TEXT,
ALTER COLUMN "lembrete_horas_antes" SET DEFAULT 2;

-- AlterTable
ALTER TABLE "whatsapp_logs" ADD COLUMN     "meta_template" JSONB;

-- CreateTable
CREATE TABLE "whatsapp_webhook_eventos" (
    "id" UUID NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "evento_id" VARCHAR(200) NOT NULL,
    "empresa_id" UUID,
    "tipo" VARCHAR(40) NOT NULL,
    "resultado" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_webhook_eventos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whatsapp_webhook_eventos_empresa_id_created_at_idx" ON "whatsapp_webhook_eventos"("empresa_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_webhook_eventos_provider_evento_id_key" ON "whatsapp_webhook_eventos"("provider", "evento_id");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_configs_evolution_instancia_key" ON "whatsapp_configs"("evolution_instancia");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_configs_meta_phone_number_id_key" ON "whatsapp_configs"("meta_phone_number_id");

-- AddForeignKey
ALTER TABLE "whatsapp_webhook_eventos" ADD CONSTRAINT "whatsapp_webhook_eventos_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

