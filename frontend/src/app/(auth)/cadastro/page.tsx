"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Campo } from "@/components/shared/feedback";
import { CodigoPostalInput, DocumentoInput, TelefoneInput } from "@/components/shared/inputs";
import { useAuth } from "@/contexts/AuthContext";
import { ApiError, mensagemDeErro } from "@/lib/api";
import {
  formatCurrency,
  inferirTipoDocumento,
  limparDocumento,
  telefoneParaE164,
  validarCodigoPostal,
  validarDocumento,
} from "@/lib/formatters";
import { rotaInicial } from "@/lib/navegacao";
import { PAISES, REGIOES } from "@/lib/regional";
import { cn } from "@/lib/utils";
import type { Pais, RegisterEmpresaInput } from "@/types/api";

interface Formulario {
  pais: Pais;
  razaoSocial: string;
  nomeFantasia: string;
  documento: string;
  fusoHorario: string;
  emailEmpresa: string;
  telefoneEmpresaPais: Pais;
  telefoneEmpresa: string;
  codigoPostal: string;
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  regiao: string;
  donoNome: string;
  donoEmail: string;
  donoSenha: string;
  donoSenhaConfirmacao: string;
  donoTelefonePais: Pais;
  donoTelefone: string;
}

function formularioInicial(pais: Pais): Formulario {
  return {
    pais,
    razaoSocial: "",
    nomeFantasia: "",
    documento: "",
    fusoHorario: REGIOES[pais].fusoPadrao,
    emailEmpresa: "",
    telefoneEmpresaPais: pais,
    telefoneEmpresa: "",
    codigoPostal: "",
    logradouro: "",
    numero: "",
    bairro: "",
    cidade: "",
    regiao: "",
    donoNome: "",
    donoEmail: "",
    donoSenha: "",
    donoSenhaConfirmacao: "",
    donoTelefonePais: pais,
    donoTelefone: "",
  };
}

type Erros = Partial<Record<string, string>>;

export default function CadastroPage() {
  const { cadastrar } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState<Formulario>(formularioInicial("BR"));
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const regiao = REGIOES[form.pais];
  const tipoDocumento = inferirTipoDocumento(form.pais, form.documento);

  function atualizar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
  }

  /** Trocar o país ajusta moeda, fuso, idioma, documento, código postal e telefones. */
  function trocarPais(pais: Pais) {
    if (pais === form.pais) return;
    setForm((atual) => ({
      ...formularioInicial(pais),
      razaoSocial: atual.razaoSocial,
      nomeFantasia: atual.nomeFantasia,
      emailEmpresa: atual.emailEmpresa,
      logradouro: atual.logradouro,
      numero: atual.numero,
      cidade: atual.cidade,
      donoNome: atual.donoNome,
      donoEmail: atual.donoEmail,
      donoSenha: atual.donoSenha,
      donoSenhaConfirmacao: atual.donoSenhaConfirmacao,
    }));
    setErros({});
  }

  function validar(): { erros: Erros; payload: RegisterEmpresaInput | null } {
    const e: Erros = {};
    if (form.razaoSocial.trim().length < 2) e["empresa.razaoSocial"] = "Informe a razão social";
    if (form.nomeFantasia.trim().length < 2) e["empresa.nomeFantasia"] = "Informe o nome fantasia";

    if (!tipoDocumento) {
      e["empresa.documento"] = `Informe o ${regiao.rotuloDocumentoEmpresa}`;
    } else {
      const erroDoc = validarDocumento(tipoDocumento, form.documento);
      if (erroDoc) e["empresa.documento"] = erroDoc;
    }

    let telefoneEmpresa: string | undefined;
    if (form.telefoneEmpresa.trim()) {
      const r = telefoneParaE164(form.telefoneEmpresaPais, form.telefoneEmpresa);
      if (r.ok) telefoneEmpresa = r.valor;
      else e["empresa.telefone"] = r.mensagem;
    }
    if (form.emailEmpresa.trim() && !/^\S+@\S+\.\S+$/.test(form.emailEmpresa.trim())) e["empresa.email"] = "E-mail inválido";

    const temEndereco = [form.codigoPostal, form.logradouro, form.numero, form.bairro, form.cidade, form.regiao].some((v) => v.trim());
    if (temEndereco) {
      const erroCp = validarCodigoPostal(form.pais, form.codigoPostal);
      if (erroCp) e["empresa.endereco.codigoPostal"] = erroCp;
    }

    if (form.donoNome.trim().length < 2) e["dono.nome"] = "Informe seu nome";
    if (!/^\S+@\S+\.\S+$/.test(form.donoEmail.trim())) e["dono.email"] = "E-mail inválido";
    if (form.donoSenha.length < 8 || !/[A-Za-z]/.test(form.donoSenha) || !/\d/.test(form.donoSenha)) {
      e["dono.senha"] = "Mínimo de 8 caracteres, com letras e números";
    }
    if (form.donoSenha !== form.donoSenhaConfirmacao) e["dono.senhaConfirmacao"] = "As senhas não conferem";
    let telefoneDono: string | undefined;
    if (form.donoTelefone.trim()) {
      const r = telefoneParaE164(form.donoTelefonePais, form.donoTelefone);
      if (r.ok) telefoneDono = r.valor;
      else e["dono.telefone"] = r.mensagem;
    }

    if (Object.keys(e).length > 0 || !tipoDocumento) return { erros: e, payload: null };

    const opcional = (v: string) => (v.trim() ? v.trim() : undefined);
    return {
      erros: e,
      payload: {
        empresa: {
          razaoSocial: form.razaoSocial.trim(),
          nomeFantasia: form.nomeFantasia.trim(),
          pais: form.pais,
          tipoDocumento,
          documento: limparDocumento(tipoDocumento, form.documento),
          email: opcional(form.emailEmpresa),
          telefone: telefoneEmpresa,
          fusoHorario: form.fusoHorario,
          endereco: temEndereco
            ? {
                codigoPostal: form.codigoPostal,
                logradouro: opcional(form.logradouro),
                numero: opcional(form.numero),
                bairro: opcional(form.bairro),
                cidade: opcional(form.cidade),
                regiao: opcional(form.regiao),
              }
            : undefined,
        },
        dono: {
          nome: form.donoNome.trim(),
          email: form.donoEmail.trim(),
          senha: form.donoSenha,
          telefone: telefoneDono,
        },
      },
    };
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setErroGeral(null);
    const { erros: errosLocais, payload } = validar();
    setErros(errosLocais);
    if (!payload) {
      setErroGeral("Revise os campos destacados.");
      return;
    }
    setEnviando(true);
    try {
      const resposta = await cadastrar(payload);
      toast.success(`Bem-vindo ao Jirevale, ${resposta.empresa?.nomeFantasia ?? ""}!`);
      router.replace(rotaInicial(resposta.usuario.papel));
    } catch (falha) {
      if (falha instanceof ApiError) setErros(falha.fieldErrors);
      setErroGeral(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-xl">
          <Building2 className="size-5" /> Cadastre sua empresa
        </CardTitle>
        <CardDescription>Escolha o país: moeda, fuso horário, idioma, documento e código postal se ajustam automaticamente.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={enviar} noValidate className="space-y-6">
          <div className="grid grid-cols-2 gap-3">
            {PAISES.map((pais) => {
              const r = REGIOES[pais];
              const ativo = form.pais === pais;
              return (
                <button
                  key={pais}
                  type="button"
                  onClick={() => trocarPais(pais)}
                  aria-pressed={ativo}
                  className={cn(
                    "rounded-xl border-2 p-4 text-left transition-colors",
                    ativo ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
                  )}
                >
                  <p className="text-lg font-semibold">
                    {r.bandeira} {r.nome}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.moeda} · {r.idioma} · {r.tiposDocumentoEmpresa.join("/")}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="secondary">Moeda: {regiao.moeda} (ex.: {formatCurrency(123450, regiao.moeda, regiao.idioma)})</Badge>
            <Badge variant="secondary">Idioma: {regiao.idioma}</Badge>
            <Badge variant="secondary">Telefone: {regiao.codigoDiscagem}</Badge>
            <Badge variant="secondary">
              {regiao.rotuloCodigoPostal}: {regiao.placeholderCodigoPostal}
            </Badge>
          </div>

          {erroGeral ? (
            <Alert variant="destructive">
              <AlertDescription>{erroGeral}</AlertDescription>
            </Alert>
          ) : null}

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Empresa</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="Razão social" htmlFor="razaoSocial" erro={erros["empresa.razaoSocial"]}>
                <Input id="razaoSocial" value={form.razaoSocial} onChange={(e) => atualizar("razaoSocial", e.target.value)} />
              </Campo>
              <Campo rotulo="Nome fantasia" htmlFor="nomeFantasia" erro={erros["empresa.nomeFantasia"]} ajuda="Usado no link público de agendamento">
                <Input id="nomeFantasia" value={form.nomeFantasia} onChange={(e) => atualizar("nomeFantasia", e.target.value)} />
              </Campo>
              <Campo
                rotulo={regiao.rotuloDocumentoEmpresa}
                htmlFor="documento"
                erro={erros["empresa.documento"] ?? erros["empresa.tipoDocumento"]}
                ajuda={form.pais === "BR" ? (tipoDocumento ? `Detectado: ${tipoDocumento}` : "CNPJ (inclusive alfanumérico) ou CPF") : "NIF/NIPC com dígito de controle"}
              >
                <DocumentoInput id="documento" pais={form.pais} valor={form.documento} onChange={(v) => atualizar("documento", v)} />
              </Campo>
              <Campo rotulo="Fuso horário" erro={erros["empresa.fusoHorario"]}>
                <Select value={form.fusoHorario} onValueChange={(v) => atualizar("fusoHorario", v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {regiao.fusos.map((f) => (
                      <SelectItem key={f.valor} value={f.valor}>
                        {f.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Campo>
              <Campo rotulo="E-mail da empresa (opcional)" htmlFor="emailEmpresa" erro={erros["empresa.email"]}>
                <Input id="emailEmpresa" type="email" value={form.emailEmpresa} onChange={(e) => atualizar("emailEmpresa", e.target.value)} />
              </Campo>
              <Campo rotulo="Telefone da empresa (opcional)" htmlFor="telefoneEmpresa" erro={erros["empresa.telefone"]}>
                <TelefoneInput
                  id="telefoneEmpresa"
                  pais={form.telefoneEmpresaPais}
                  onPaisChange={(p) => setForm((a) => ({ ...a, telefoneEmpresaPais: p, telefoneEmpresa: "" }))}
                  numero={form.telefoneEmpresa}
                  onNumeroChange={(v) => atualizar("telefoneEmpresa", v)}
                  invalido={Boolean(erros["empresa.telefone"])}
                />
              </Campo>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Endereço (opcional)</h2>
            <div className="grid gap-4 sm:grid-cols-6">
              <Campo rotulo={regiao.rotuloCodigoPostal} htmlFor="codigoPostal" erro={erros["empresa.endereco.codigoPostal"]} className="sm:col-span-2">
                <CodigoPostalInput id="codigoPostal" pais={form.pais} valor={form.codigoPostal} onChange={(v) => atualizar("codigoPostal", v)} />
              </Campo>
              <Campo rotulo="Logradouro" htmlFor="logradouro" className="sm:col-span-3">
                <Input id="logradouro" value={form.logradouro} onChange={(e) => atualizar("logradouro", e.target.value)} />
              </Campo>
              <Campo rotulo="Número" htmlFor="numero" className="sm:col-span-1">
                <Input id="numero" value={form.numero} onChange={(e) => atualizar("numero", e.target.value)} />
              </Campo>
              <Campo rotulo={regiao.rotuloBairro} htmlFor="bairro" className="sm:col-span-2">
                <Input id="bairro" value={form.bairro} onChange={(e) => atualizar("bairro", e.target.value)} />
              </Campo>
              <Campo rotulo="Cidade" htmlFor="cidade" className="sm:col-span-2">
                <Input id="cidade" value={form.cidade} onChange={(e) => atualizar("cidade", e.target.value)} />
              </Campo>
              <Campo rotulo={regiao.rotuloRegiao} htmlFor="regiao" className="sm:col-span-2">
                <Input id="regiao" value={form.regiao} onChange={(e) => atualizar("regiao", e.target.value)} />
              </Campo>
            </div>
          </section>

          <Separator />

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Seu acesso (dono)</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="Nome completo" htmlFor="donoNome" erro={erros["dono.nome"]}>
                <Input id="donoNome" autoComplete="name" value={form.donoNome} onChange={(e) => atualizar("donoNome", e.target.value)} />
              </Campo>
              <Campo rotulo="E-mail de login" htmlFor="donoEmail" erro={erros["dono.email"]}>
                <Input id="donoEmail" type="email" autoComplete="email" value={form.donoEmail} onChange={(e) => atualizar("donoEmail", e.target.value)} />
              </Campo>
              <Campo rotulo="Senha" htmlFor="donoSenha" erro={erros["dono.senha"]} ajuda="Mínimo de 8 caracteres, com letras e números">
                <Input id="donoSenha" type="password" autoComplete="new-password" value={form.donoSenha} onChange={(e) => atualizar("donoSenha", e.target.value)} />
              </Campo>
              <Campo rotulo="Confirmar senha" htmlFor="donoSenhaConfirmacao" erro={erros["dono.senhaConfirmacao"]}>
                <Input
                  id="donoSenhaConfirmacao"
                  type="password"
                  autoComplete="new-password"
                  value={form.donoSenhaConfirmacao}
                  onChange={(e) => atualizar("donoSenhaConfirmacao", e.target.value)}
                />
              </Campo>
              <Campo rotulo="Seu telefone (opcional)" htmlFor="donoTelefone" erro={erros["dono.telefone"]}>
                <TelefoneInput
                  id="donoTelefone"
                  pais={form.donoTelefonePais}
                  onPaisChange={(p) => setForm((a) => ({ ...a, donoTelefonePais: p, donoTelefone: "" }))}
                  numero={form.donoTelefone}
                  onNumeroChange={(v) => atualizar("donoTelefone", v)}
                  invalido={Boolean(erros["dono.telefone"])}
                />
              </Campo>
            </div>
          </section>

          <div className="flex flex-col-reverse items-center gap-3 sm:flex-row sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Já tem conta?{" "}
              <Link href="/login" className="font-medium text-primary hover:underline">
                Entrar
              </Link>
            </p>
            <Button type="submit" size="lg" disabled={enviando} className="w-full sm:w-auto">
              {enviando ? <Loader2 className="animate-spin" /> : null}
              Criar empresa
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
