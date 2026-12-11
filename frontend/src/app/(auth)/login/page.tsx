"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Campo } from "@/components/shared/feedback";
import { useAuth } from "@/contexts/AuthContext";
import { ApiError, mensagemDeErro } from "@/lib/api";
import { rotaInicial } from "@/lib/navegacao";

function destinoSeguro(redirect: string | null, padrao: string): string {
  return redirect && redirect.startsWith("/") && !redirect.startsWith("//") ? redirect : padrao;
}

function FormularioLogin() {
  const { login, status, usuario } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [errosCampo, setErrosCampo] = useState<Record<string, string>>({});

  useEffect(() => {
    if (status === "autenticado" && usuario) {
      router.replace(destinoSeguro(params.get("redirect"), rotaInicial(usuario.papel)));
    }
  }, [status, usuario, router, params]);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setErrosCampo({});
    const locais: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) locais.email = "Informe um e-mail válido";
    if (!senha) locais.senha = "Informe a senha";
    if (Object.keys(locais).length > 0) {
      setErrosCampo(locais);
      return;
    }
    setEnviando(true);
    try {
      const resposta = await login(email.trim(), senha);
      router.replace(destinoSeguro(params.get("redirect"), rotaInicial(resposta.usuario.papel)));
    } catch (falha) {
      if (falha instanceof ApiError) setErrosCampo(falha.fieldErrors);
      setErro(falha instanceof ApiError && falha.status === 401 ? "E-mail ou senha incorretos." : mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">Entrar no painel</CardTitle>
        <CardDescription>Acesse a agenda, o PDV e a gestão do seu comércio.</CardDescription>
      </CardHeader>
      <form onSubmit={enviar} noValidate>
        <CardContent className="space-y-4">
          {erro ? (
            <Alert variant="destructive">
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          ) : null}
          <Campo rotulo="E-mail" htmlFor="email" erro={errosCampo.email}>
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Campo>
          <Campo rotulo="Senha" htmlFor="senha" erro={errosCampo.senha}>
            <Input id="senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
          </Campo>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" size="lg" disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <LogIn />}
            Entrar
          </Button>
          <p className="text-sm text-muted-foreground">
            Ainda não tem conta?{" "}
            <Link href="/cadastro" className="font-medium text-primary hover:underline">
              Cadastre sua empresa
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <FormularioLogin />
    </Suspense>
  );
}
