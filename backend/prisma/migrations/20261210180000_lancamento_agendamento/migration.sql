-- AlterEnum
ALTER TYPE "origem_lancamento" ADD VALUE 'AGENDAMENTO';

-- AlterTable
ALTER TABLE "financeiro_lancamentos" ADD COLUMN     "agendamento_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "financeiro_lancamentos_empresa_id_agendamento_id_key" ON "financeiro_lancamentos"("empresa_id", "agendamento_id");

-- AddForeignKey
ALTER TABLE "financeiro_lancamentos" ADD CONSTRAINT "financeiro_lancamentos_agendamento_fkey" FOREIGN KEY ("empresa_id", "agendamento_id") REFERENCES "agendamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

