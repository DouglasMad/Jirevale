"use client";

import { HandCoins, Receipt, Wallet } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/feedback";
import { useEmpresa } from "@/contexts/AuthContext";
import { Comissoes } from "./Comissoes";
import { FechamentoCaixa } from "./FechamentoCaixa";
import { Lancamentos } from "./Lancamentos";

export default function FinanceiroPage() {
  const { temPapel, regional, empresa } = useEmpresa();
  const gestao = temPapel("DONO", "GERENTE");

  // PROFISSIONAL acessa somente as próprias comissões (espelha o RBAC da API)
  if (!gestao) {
    return (
      <>
        <PageHeader titulo="Minhas comissões" descricao="Comissões apuradas em vendas concluídas e pagamentos recebidos" />
        <Comissoes />
      </>
    );
  }

  return (
    <>
      <PageHeader titulo="Financeiro" descricao={`Contas a pagar e receber, caixa diário e comissões · ${regional.nome} (${empresa.moeda})`} />
      <Tabs defaultValue="lancamentos">
        <TabsList className="mb-4 flex-wrap print:hidden">
          <TabsTrigger value="lancamentos">
            <Receipt /> Lançamentos
          </TabsTrigger>
          <TabsTrigger value="caixa">
            <Wallet /> Fechamento de caixa
          </TabsTrigger>
          <TabsTrigger value="comissoes">
            <HandCoins /> Comissões a pagar
          </TabsTrigger>
        </TabsList>
        <TabsContent value="lancamentos">
          <Lancamentos />
        </TabsContent>
        <TabsContent value="caixa">
          <FechamentoCaixa />
        </TabsContent>
        <TabsContent value="comissoes">
          <Comissoes />
        </TabsContent>
      </Tabs>
    </>
  );
}
