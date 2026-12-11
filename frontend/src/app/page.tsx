"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Carregando } from "@/components/shared/feedback";
import { useAuth } from "@/contexts/AuthContext";
import { rotaInicial } from "@/lib/navegacao";

/** Raiz: envia para a tela inicial do papel ou para o login. */
export default function Inicio() {
  const { status, usuario } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "autenticado" && usuario) router.replace(rotaInicial(usuario.papel));
    if (status === "anonimo") router.replace("/login");
  }, [status, usuario, router]);

  return <Carregando className="min-h-screen" />;
}
