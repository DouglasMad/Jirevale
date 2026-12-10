-- AlterTable
ALTER TABLE "venda_itens" ADD COLUMN     "comissao_desconto_lancamento_id" UUID,
ADD COLUMN     "comissao_lancamento_id" UUID;

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_comissao_lancamento_id_idx" ON "venda_itens"("empresa_id", "comissao_lancamento_id");

-- CreateIndex
CREATE INDEX "venda_itens_empresa_id_comissao_desconto_lancamento_id_idx" ON "venda_itens"("empresa_id", "comissao_desconto_lancamento_id");

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_comissao_lancamento_fkey" FOREIGN KEY ("empresa_id", "comissao_lancamento_id") REFERENCES "financeiro_lancamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venda_itens" ADD CONSTRAINT "venda_itens_comissao_desconto_lancamento_fkey" FOREIGN KEY ("empresa_id", "comissao_desconto_lancamento_id") REFERENCES "financeiro_lancamentos"("empresa_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

