import { Suspense } from "react";
import type { Metadata } from "next";
import { AgendamentoPublico } from "./AgendamentoPublico";

export const metadata: Metadata = {
  title: "Agendar horário",
  description: "Agende seu horário online em poucos passos.",
  robots: { index: false, follow: false },
};

/**
 * Link público de agendamento (jirevale.com/agendar/[slug]).
 * `params` é dado de requisição: com Cache Components ele precisa ser lido dentro de <Suspense>.
 */
export default function AgendarPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background" />}>
      <Conteudo params={params} />
    </Suspense>
  );
}

async function Conteudo({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AgendamentoPublico slug={decodeURIComponent(slug)} />;
}
