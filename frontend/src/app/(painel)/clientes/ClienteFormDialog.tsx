"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/shared/feedback";
import { CodigoPostalInput, DocumentoInput, TelefoneInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { inferirTipoDocumento, separarTelefone, telefoneParaE164, validarCodigoPostal, validarDocumento } from "@/lib/formatters";
import type { Cliente, ClienteInput, Pais, TipoDocumento } from "@/types/api";

interface LinhaFicha {
  chave: string;
  valor: string;
}

const AUTO = "auto";

function fichaParaLinhas(ficha: Record<string, unknown> | null): LinhaFicha[] {
  if (!ficha) return [];
  return Object.entries(ficha).map(([chave, valor]) => ({
    chave,
    valor: typeof valor === "string" ? valor : JSON.stringify(valor),
  }));
}

/** Formulário de criação/edição de cliente (POST /clientes · PATCH /clientes/:id). */
export function ClienteFormDialog({
  aberto,
  onOpenChange,
  cliente,
  onSalvo,
}: {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  cliente: Cliente | null;
  onSalvo: (cliente: Cliente) => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {aberto ? <Formulario key={cliente?.id ?? "novo"} cliente={cliente} onSalvo={onSalvo} onCancelar={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ cliente, onSalvo, onCancelar }: { cliente: Cliente | null; onSalvo: (c: Cliente) => void; onCancelar: () => void }) {
  const { empresa, regional } = useEmpresa();
  const pais = empresa.pais;
  const telefoneInicial = separarTelefone(cliente?.telefone, pais);

  const [nome, setNome] = useState(cliente?.nome ?? "");
  const [paisTelefone, setPaisTelefone] = useState<Pais>(telefoneInicial.pais);
  const [telefone, setTelefone] = useState(telefoneInicial.numero);
  const [email, setEmail] = useState(cliente?.email ?? "");
  const [dataNascimento, setDataNascimento] = useState(cliente?.dataNascimento ?? "");
  const [tipoDocumento, setTipoDocumento] = useState<TipoDocumento | typeof AUTO>(cliente?.tipoDocumento ?? AUTO);
  const [documento, setDocumento] = useState(cliente?.documentoFormatado ?? cliente?.documento ?? "");
  const [codigoPostal, setCodigoPostal] = useState(cliente?.endereco.codigoPostal ?? "");
  const [logradouro, setLogradouro] = useState(cliente?.endereco.logradouro ?? "");
  const [numero, setNumero] = useState(cliente?.endereco.numero ?? "");
  const [complemento, setComplemento] = useState(cliente?.endereco.complemento ?? "");
  const [bairro, setBairro] = useState(cliente?.endereco.bairro ?? "");
  const [cidade, setCidade] = useState(cliente?.endereco.cidade ?? "");
  const [regiaoEndereco, setRegiaoEndereco] = useState(cliente?.endereco.regiao ?? "");
  const [observacoes, setObservacoes] = useState(cliente?.observacoes ?? "");
  const [ficha, setFicha] = useState<LinhaFicha[]>(fichaParaLinhas(cliente?.fichaTecnica ?? null));
  const [aceitaWhatsapp, setAceitaWhatsapp] = useState(cliente?.aceitaWhatsapp ?? true);
  const [aceitaMarketing, setAceitaMarketing] = useState(cliente?.aceitaMarketing ?? false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  const hoje = new Date().toISOString().slice(0, 10);

  function validar(): { payload: ClienteInput } | null {
    const novos: Record<string, string> = {};
    if (nome.trim().length < 2) novos.nome = "Informe o nome (mínimo 2 caracteres)";

    const tel = telefoneParaE164(paisTelefone, telefone);
    if (!tel.ok) novos.telefone = tel.mensagem;

    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) novos.email = "E-mail inválido";
    if (dataNascimento && (dataNascimento > hoje || dataNascimento < "1900-01-01")) novos.dataNascimento = "Data de nascimento inválida";

    let tipoFinal: TipoDocumento | null = null;
    if (documento.trim()) {
      tipoFinal = tipoDocumento === AUTO ? inferirTipoDocumento(pais, documento) : tipoDocumento;
      if (!tipoFinal) novos.documento = "Não foi possível identificar o tipo do documento";
      else {
        const erro = validarDocumento(tipoFinal, documento);
        if (erro) novos.documento = erro;
      }
    }
    if (codigoPostal.trim()) {
      const erro = validarCodigoPostal(pais, codigoPostal);
      if (erro) novos.codigoPostal = erro;
    }

    const fichaTecnica: Record<string, string> = {};
    for (const linha of ficha) {
      const chave = linha.chave.trim();
      if (!chave && !linha.valor.trim()) continue;
      if (!chave) {
        novos.fichaTecnica = "Toda linha da ficha técnica precisa de um campo";
        break;
      }
      if (chave in fichaTecnica) {
        novos.fichaTecnica = `Campo repetido na ficha técnica: ${chave}`;
        break;
      }
      fichaTecnica[chave] = linha.valor.trim();
    }

    setErros(novos);
    if (Object.keys(novos).length > 0 || !tel.ok) return null;

    // Em edição, string vazia/null limpa o campo na API; na criação, omitimos.
    const vazioPara = (valor: string): string | null | undefined => (valor.trim() ? valor.trim() : cliente ? null : undefined);

    return {
      payload: {
        nome: nome.trim(),
        telefone: tel.valor,
        email: vazioPara(email),
        dataNascimento: dataNascimento || (cliente ? null : undefined),
        tipoDocumento: documento.trim() ? tipoFinal : cliente ? null : undefined,
        documento: vazioPara(documento),
        endereco: {
          codigoPostal: vazioPara(codigoPostal),
          logradouro: vazioPara(logradouro),
          numero: vazioPara(numero),
          complemento: vazioPara(complemento),
          bairro: vazioPara(bairro),
          cidade: vazioPara(cidade),
          regiao: vazioPara(regiaoEndereco),
        } as ClienteInput["endereco"],
        observacoes: vazioPara(observacoes),
        fichaTecnica: Object.keys(fichaTecnica).length > 0 ? fichaTecnica : cliente ? null : undefined,
        aceitaWhatsapp,
        aceitaMarketing,
      },
    };
  }

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const resultado = validar();
    if (!resultado) return;
    setSalvando(true);
    try {
      const salvo = cliente
        ? await api.patch<Cliente>(`/clientes/${cliente.id}`, resultado.payload)
        : await api.post<Cliente>("/clientes", resultado.payload);
      toast.success(cliente ? "Cliente atualizado" : "Cliente cadastrado");
      onSalvo(salvo);
    } catch (falha) {
      if (falha instanceof ApiError) {
        const campos = falha.fieldErrors;
        const mapeados: Record<string, string> = {};
        for (const [campo, mensagem] of Object.entries(campos)) {
          const chave = campo.replace(/^endereco\./, "");
          mapeados[chave.startsWith("fichaTecnica") ? "fichaTecnica" : chave] = mensagem;
        }
        if (falha.status === 409) mapeados.telefone = falha.message;
        setErros(mapeados);
      }
      toast.error(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{cliente ? "Editar cliente" : "Novo cliente"}</DialogTitle>
        <DialogDescription>Telefone salvo no formato internacional (E.164). Documento e código postal seguem as regras de {regional.nome}.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome *" htmlFor="cli-nome" erro={erros.nome} className="sm:col-span-2">
          <Input id="cli-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={150} aria-invalid={!!erros.nome || undefined} />
        </Campo>
        <Campo rotulo="Telefone (WhatsApp) *" htmlFor="cli-tel" erro={erros.telefone}>
          <TelefoneInput id="cli-tel" pais={paisTelefone} onPaisChange={setPaisTelefone} numero={telefone} onNumeroChange={setTelefone} invalido={!!erros.telefone} />
        </Campo>
        <Campo rotulo="E-mail" htmlFor="cli-email" erro={erros.email}>
          <Input id="cli-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} />
        </Campo>
        <Campo rotulo="Data de nascimento" htmlFor="cli-nasc" erro={erros.dataNascimento} ajuda="Usada nos alertas e mensagens de aniversário">
          <Input id="cli-nasc" type="date" max={hoje} min="1900-01-01" value={dataNascimento} onChange={(e) => setDataNascimento(e.target.value)} />
        </Campo>
        <Campo rotulo="Documento" htmlFor="cli-doc" erro={erros.documento}>
          <div className="flex gap-2">
            <Select value={tipoDocumento} onValueChange={(v) => setTipoDocumento(v as TipoDocumento | typeof AUTO)}>
              <SelectTrigger className="w-28 shrink-0" aria-label="Tipo de documento">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>Auto</SelectItem>
                {regional.tiposDocumentoPessoa.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DocumentoInput id="cli-doc" pais={pais} tipo={tipoDocumento === AUTO ? null : tipoDocumento} valor={documento} onChange={setDocumento} />
          </div>
        </Campo>
      </div>

      <Separator />
      <p className="text-sm font-medium">Endereço</p>
      <div className="grid gap-4 sm:grid-cols-6">
        <Campo rotulo={regional.rotuloCodigoPostal} htmlFor="cli-cp" erro={erros.codigoPostal} className="sm:col-span-2">
          <CodigoPostalInput id="cli-cp" pais={pais} valor={codigoPostal} onChange={setCodigoPostal} />
        </Campo>
        <Campo rotulo="Logradouro" htmlFor="cli-log" erro={erros.logradouro} className="sm:col-span-4">
          <Input id="cli-log" value={logradouro} onChange={(e) => setLogradouro(e.target.value)} maxLength={200} />
        </Campo>
        <Campo rotulo="Número" htmlFor="cli-num" className="sm:col-span-2">
          <Input id="cli-num" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={20} />
        </Campo>
        <Campo rotulo="Complemento" htmlFor="cli-comp" className="sm:col-span-4">
          <Input id="cli-comp" value={complemento} onChange={(e) => setComplemento(e.target.value)} maxLength={120} />
        </Campo>
        <Campo rotulo={regional.rotuloBairro} htmlFor="cli-bairro" className="sm:col-span-2">
          <Input id="cli-bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} maxLength={120} />
        </Campo>
        <Campo rotulo="Cidade" htmlFor="cli-cidade" className="sm:col-span-2">
          <Input id="cli-cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} maxLength={120} />
        </Campo>
        <Campo rotulo={regional.rotuloRegiao} htmlFor="cli-regiao" className="sm:col-span-2">
          <Input id="cli-regiao" value={regiaoEndereco} onChange={(e) => setRegiaoEndereco(e.target.value)} maxLength={120} />
        </Campo>
      </div>

      <Separator />
      <Campo rotulo="Observações técnicas" htmlFor="cli-obs" ajuda="Preferências, histórico de procedimentos, cuidados...">
        <Textarea id="cli-obs" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} maxLength={5000} rows={3} />
      </Campo>

      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Ficha técnica</p>
          <Button type="button" variant="outline" size="xs" onClick={() => setFicha((f) => [...f, { chave: "", valor: "" }])}>
            <Plus /> Campo
          </Button>
        </div>
        {ficha.length === 0 ? <p className="text-xs text-muted-foreground">Ex.: alergias, coloração, fórmula, tipo de pele, raça do pet...</p> : null}
        {ficha.map((linha, indice) => (
          <div key={indice} className="flex gap-2">
            <Input
              placeholder="Campo (ex.: Alergias)"
              className="w-40 shrink-0 sm:w-52"
              value={linha.chave}
              maxLength={60}
              onChange={(e) => setFicha((f) => f.map((l, i) => (i === indice ? { ...l, chave: e.target.value } : l)))}
            />
            <Input
              placeholder="Valor"
              value={linha.valor}
              maxLength={500}
              onChange={(e) => setFicha((f) => f.map((l, i) => (i === indice ? { ...l, valor: e.target.value } : l)))}
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Remover campo" onClick={() => setFicha((f) => f.filter((_, i) => i !== indice))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        {erros.fichaTecnica ? <p className="text-xs text-destructive">{erros.fichaTecnica}</p> : null}
      </div>

      <div className="grid gap-2 rounded-lg border p-3">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={aceitaWhatsapp} onCheckedChange={(v) => setAceitaWhatsapp(v === true)} />
          Aceita receber lembretes e avisos por WhatsApp
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={aceitaMarketing} onCheckedChange={(v) => setAceitaMarketing(v === true)} />
          Aceita mensagens de marketing (aniversário, reativação) — consentimento {regional.leiProtecaoDados}
        </label>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : null}
          {cliente ? "Salvar alterações" : "Cadastrar cliente"}
        </Button>
      </DialogFooter>
    </form>
  );
}
