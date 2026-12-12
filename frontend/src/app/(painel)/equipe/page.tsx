"use client";

import { useState } from "react";
import { CalendarCheck, Info, KeyRound, Loader2, MoreHorizontal, Pencil, Plus, Power, Search } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Campo, Carregando, ErroCarga, PageHeader, Paginacao, Vazio } from "@/components/shared/feedback";
import { PercentualInput, TelefoneInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { PAPEL_LABEL } from "@/lib/constants";
import { formatBp, formatDateTime, iniciais, separarTelefone, telefoneParaE164 } from "@/lib/formatters";
import type { Membro, Paginado, Pais, Papel } from "@/types/api";

type PapelEquipe = Exclude<Papel, "ADMIN_GERAL">;

const PAPEIS_EQUIPE: readonly PapelEquipe[] = ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"];

/** Espelha a regra da API: DONO gerencia todos; GERENTE só profissionais e atendentes. */
function papeisGerenciaveis(papel: Papel): readonly PapelEquipe[] {
  if (papel === "DONO") return PAPEIS_EQUIPE;
  if (papel === "GERENTE") return ["PROFISSIONAL", "ATENDENTE"];
  return [];
}

const DESCRICAO_PAPEL: Record<PapelEquipe, string> = {
  DONO: "Acesso total, incluindo financeiro, equipe e configurações",
  GERENTE: "Gestão do dia a dia; cadastra profissionais e atendentes",
  PROFISSIONAL: "Agenda, PDV, clientes e as próprias comissões",
  ATENDENTE: "Agenda, PDV e clientes (sem financeiro)",
};

const COR_PAPEL: Record<PapelEquipe, string> = {
  DONO: "border-violet-200 bg-violet-50 text-violet-800",
  GERENTE: "border-sky-200 bg-sky-50 text-sky-800",
  PROFISSIONAL: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ATENDENTE: "border-amber-200 bg-amber-50 text-amber-800",
};

const CORES_AGENDA = ["#2563EB", "#DB2777", "#059669", "#D97706", "#7C3AED", "#DC2626", "#0891B2", "#4B5563"];

export default function EquipePage() {
  const { usuario } = useEmpresa();
  const gerenciaveis = papeisGerenciaveis(usuario.papel);
  const [versao, setVersao] = useState(0);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Membro | null>(null);
  const [senhaDe, setSenhaDe] = useState<Membro | null>(null);

  const recarregar = () => setVersao((v) => v + 1);

  return (
    <>
      <PageHeader
        titulo="Equipe"
        descricao="Pessoas com acesso ao sistema, perfis e comissões padrão"
        acoes={
          <Button
            onClick={() => {
              setEditando(null);
              setFormAberto(true);
            }}
          >
            <Plus /> Novo membro
          </Button>
        }
      />

      <Alert className="mb-4">
        <Info />
        <AlertTitle>Como a comissão é calculada</AlertTitle>
        <AlertDescription>
          Em cada item vendido vale primeiro a comissão definida no serviço ou no produto. Se ela estiver vazia, vale a comissão padrão do profissional,
          definida aqui. O valor fica registrado na venda: alterar uma comissão não muda vendas já feitas.
        </AlertDescription>
      </Alert>

      <ListaEquipe
        versao={versao}
        gerenciaveis={gerenciaveis}
        onEditar={(m) => {
          setEditando(m);
          setFormAberto(true);
        }}
        onSenha={setSenhaDe}
        onAlterado={recarregar}
      />

      <Dialog open={formAberto} onOpenChange={setFormAberto}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          {formAberto ? (
            <MembroForm
              key={editando?.id ?? "novo"}
              membro={editando}
              gerenciaveis={gerenciaveis}
              onCancelar={() => setFormAberto(false)}
              onSalvo={() => {
                setFormAberto(false);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={senhaDe !== null} onOpenChange={(v) => !v && setSenhaDe(null)}>
        <DialogContent className="sm:max-w-md">{senhaDe ? <SenhaForm key={senhaDe.id} membro={senhaDe} onFechar={() => setSenhaDe(null)} /> : null}</DialogContent>
      </Dialog>
    </>
  );
}

// =============================================================================
// Lista
// =============================================================================

function ListaEquipe({
  versao,
  gerenciaveis,
  onEditar,
  onSenha,
  onAlterado,
}: {
  versao: number;
  gerenciaveis: readonly PapelEquipe[];
  onEditar: (membro: Membro) => void;
  onSenha: (membro: Membro) => void;
  onAlterado: () => void;
}) {
  const { usuario, empresa } = useEmpresa();
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 350);
  const [ativo, setAtivo] = useState<"true" | "false" | "todos">("true");
  const [papel, setPapel] = useState<PapelEquipe | "todos">("todos");
  const [pagina, setPagina] = useState(1);
  const [desativando, setDesativando] = useState<Membro | null>(null);
  const [processando, setProcessando] = useState(false);

  const lista = useApiQuery<Paginado<Membro>>(`equipe-${termo}-${ativo}-${papel}-${pagina}-${versao}`, (signal) =>
    api.get("/equipe", {
      query: { busca: termo || undefined, ativo, papel: papel === "todos" ? undefined : papel, pagina, porPagina: 20 },
      signal,
    }),
  );

  async function definirAtivo(membro: Membro, novoAtivo: boolean) {
    setProcessando(true);
    try {
      await api.patch(`/equipe/${membro.id}`, { ativo: novoAtivo });
      toast.success(novoAtivo ? `${membro.nome} foi reativado(a)` : `${membro.nome} foi desativado(a)`);
      setDesativando(null);
      onAlterado();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Nome, e-mail ou telefone"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
          />
        </div>
        <Select
          value={papel}
          onValueChange={(v) => {
            setPapel(v as typeof papel);
            setPagina(1);
          }}
        >
          <SelectTrigger className="w-full md:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os perfis</SelectItem>
            {PAPEIS_EQUIPE.map((p) => (
              <SelectItem key={p} value={p}>
                {PAPEL_LABEL[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={ativo}
          onValueChange={(v) => {
            setAtivo(v as typeof ativo);
            setPagina(1);
          }}
        >
          <SelectTrigger className="w-full md:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Ativos</SelectItem>
            <SelectItem value="false">Inativos</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum membro encontrado" /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Membro</TableHead>
                  <TableHead>Perfil</TableHead>
                  <TableHead className="hidden md:table-cell">Agenda</TableHead>
                  <TableHead className="text-right">Comissão serviços</TableHead>
                  <TableHead className="text-right">Comissão produtos</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((m) => {
                  const proprio = m.id === usuario.id;
                  const podeGerenciar = gerenciaveis.includes(m.papel as PapelEquipe);
                  return (
                    <TableRow key={m.id} className={m.ativo ? undefined : "opacity-60"}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span
                            className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                            style={{ backgroundColor: m.corAgenda ?? "#6B7280" }}
                            aria-hidden
                          >
                            {iniciais(m.nome)}
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium">
                              {m.nome}
                              {proprio ? <span className="ml-1 text-xs font-normal text-muted-foreground">(você)</span> : null}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{[m.email, m.telefoneFormatado].filter(Boolean).join(" · ")}</p>
                            <p className="text-xs text-muted-foreground">
                              {m.ultimoLoginEm ? `Último acesso: ${formatDateTime(m.ultimoLoginEm, empresa.fusoHorario, empresa.idioma)}` : "Nunca acessou"}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={COR_PAPEL[m.papel as PapelEquipe]}>
                          {PAPEL_LABEL[m.papel]}
                        </Badge>
                        {!m.ativo ? (
                          <Badge variant="secondary" className="ml-1">
                            Inativo
                          </Badge>
                        ) : null}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {m.atendeClientes ? (
                          <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
                            <CalendarCheck className="size-4" /> Atende
                          </span>
                        ) : (
                          <span className="text-sm text-muted-foreground">Não atende</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatBp(m.comissaoServicoBp, empresa.idioma)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatBp(m.comissaoProdutoBp, empresa.idioma)}</TableCell>
                      <TableCell>
                        {podeGerenciar ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Ações para ${m.nome}`}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => onEditar(m)}>
                                <Pencil /> Editar
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => onSenha(m)}>
                                <KeyRound /> Redefinir senha
                              </DropdownMenuItem>
                              {!proprio ? (
                                <>
                                  <DropdownMenuSeparator />
                                  {m.ativo ? (
                                    <DropdownMenuItem variant="destructive" onSelect={() => setDesativando(m)}>
                                      <Power /> Desativar
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem onSelect={() => definirAtivo(m, true)}>
                                      <Power /> Reativar
                                    </DropdownMenuItem>
                                  )}
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </CardContent>

      <Dialog open={desativando !== null} onOpenChange={(v) => !v && setDesativando(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Desativar {desativando?.nome}?</DialogTitle>
            <DialogDescription>
              A pessoa perde o acesso na hora e sai da agenda. O histórico de vendas e comissões é mantido, e você pode reativar depois.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDesativando(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={processando} onClick={() => desativando && definirAtivo(desativando, false)}>
              {processando ? <Loader2 className="animate-spin" /> : null}
              Desativar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// =============================================================================
// Formulário de membro
// =============================================================================

function MembroForm({
  membro,
  gerenciaveis,
  onSalvo,
  onCancelar,
}: {
  membro: Membro | null;
  gerenciaveis: readonly PapelEquipe[];
  onSalvo: () => void;
  onCancelar: () => void;
}) {
  const { empresa, usuario } = useEmpresa();
  const proprio = membro?.id === usuario.id;
  const telefoneInicial = separarTelefone(membro?.telefone, empresa.pais);
  const papelInicial: PapelEquipe = (membro?.papel as PapelEquipe | undefined) ?? (gerenciaveis.includes("PROFISSIONAL") ? "PROFISSIONAL" : gerenciaveis[0]!);

  const [nome, setNome] = useState(membro?.nome ?? "");
  const [email, setEmail] = useState(membro?.email ?? "");
  const [senha, setSenha] = useState("");
  const [papel, setPapel] = useState<PapelEquipe>(papelInicial);
  const [paisTelefone, setPaisTelefone] = useState<Pais>(telefoneInicial.pais);
  const [telefone, setTelefone] = useState(telefoneInicial.numero);
  const [atendeClientes, setAtendeClientes] = useState(membro?.atendeClientes ?? papelInicial === "PROFISSIONAL");
  const [comissaoServico, setComissaoServico] = useState<number | null>(membro?.comissaoServicoBp ?? 0);
  const [comissaoProduto, setComissaoProduto] = useState<number | null>(membro?.comissaoProdutoBp ?? 0);
  const [corAgenda, setCorAgenda] = useState<string>(membro?.corAgenda ?? CORES_AGENDA[0]!);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  function trocarPapel(novo: PapelEquipe) {
    setPapel(novo);
    // Num cadastro novo, sugere "atende clientes" só para profissionais
    if (!membro) setAtendeClientes(novo === "PROFISSIONAL");
  }

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    if (nome.trim().length < 2) novos.nome = "Informe o nome";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) novos.email = "E-mail inválido";
    if (!membro) {
      if (senha.length < 8) novos.senha = "Mínimo de 8 caracteres";
      else if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) novos.senha = "Use letras e números";
    }
    let telefoneE164: string | null = null;
    if (telefone.trim()) {
      const tel = telefoneParaE164(paisTelefone, telefone);
      if (tel.ok) telefoneE164 = tel.valor;
      else novos.telefone = tel.mensagem;
    }
    if (comissaoServico === null || comissaoServico < 0 || comissaoServico > 10000) novos.comissaoServicoBp = "Entre 0% e 100%";
    if (comissaoProduto === null || comissaoProduto < 0 || comissaoProduto > 10000) novos.comissaoProdutoBp = "Entre 0% e 100%";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    const comum = {
      nome: nome.trim(),
      email: email.trim().toLowerCase(),
      papel,
      telefone: telefoneE164,
      atendeClientes,
      comissaoServicoBp: comissaoServico,
      comissaoProdutoBp: comissaoProduto,
      corAgenda,
    };

    setSalvando(true);
    try {
      if (membro) {
        // O próprio usuário não altera o perfil (a API recusa); não envia o campo
        const { papel: papelEnviado, ...resto } = comum;
        await api.patch(`/equipe/${membro.id}`, proprio ? resto : { ...resto, papel: papelEnviado });
      } else {
        await api.post("/equipe", { ...comum, senha });
      }
      toast.success(membro ? "Dados atualizados" : `${comum.nome} foi cadastrado(a)`);
      onSalvo();
    } catch (falha) {
      if (falha instanceof ApiError) {
        const mapeados = { ...falha.fieldErrors };
        if (falha.status === 409 && /e-mail/i.test(falha.message)) mapeados.email = falha.message;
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
        <DialogTitle>{membro ? `Editar ${membro.nome}` : "Novo membro da equipe"}</DialogTitle>
        <DialogDescription>
          {membro ? "Mudar o perfil ou o e-mail encerra a sessão aberta da pessoa." : "A pessoa entra no sistema com o e-mail e a senha definidos aqui."}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome *" htmlFor="mem-nome" erro={erros.nome} className="sm:col-span-2">
          <Input id="mem-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={150} autoComplete="off" />
        </Campo>
        <Campo rotulo="E-mail (login) *" htmlFor="mem-email" erro={erros.email} className={membro ? "sm:col-span-2" : undefined}>
          <Input id="mem-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
        </Campo>
        {!membro ? (
          <Campo rotulo="Senha inicial *" htmlFor="mem-senha" erro={erros.senha} ajuda="Mínimo de 8 caracteres, com letras e números">
            <Input id="mem-senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} maxLength={128} autoComplete="new-password" />
          </Campo>
        ) : null}
        <Campo rotulo="Telefone" htmlFor="mem-tel" erro={erros.telefone} className="sm:col-span-2">
          <TelefoneInput id="mem-tel" pais={paisTelefone} onPaisChange={setPaisTelefone} numero={telefone} onNumeroChange={setTelefone} invalido={!!erros.telefone} />
        </Campo>

        <Campo
          rotulo="Perfil de acesso *"
          htmlFor="mem-papel"
          erro={erros.papel}
          ajuda={proprio ? "Você não pode alterar o seu próprio perfil" : DESCRICAO_PAPEL[papel]}
          className="sm:col-span-2"
        >
          <Select value={papel} onValueChange={(v) => trocarPapel(v as PapelEquipe)} disabled={proprio}>
            <SelectTrigger id="mem-papel" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(proprio ? [papel] : gerenciaveis).map((p) => (
                <SelectItem key={p} value={p}>
                  {PAPEL_LABEL[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Campo>

        <div className="flex items-start justify-between gap-4 rounded-lg border p-3 sm:col-span-2">
          <div>
            <label htmlFor="mem-atende" className="text-sm font-medium">
              Atende clientes
            </label>
            <p className="text-xs text-muted-foreground">Aparece na agenda, no PDV e no link público de agendamento, usando o horário de funcionamento da empresa.</p>
          </div>
          <Switch id="mem-atende" checked={atendeClientes} onCheckedChange={setAtendeClientes} />
        </div>

        <Campo rotulo="Comissão padrão em serviços" htmlFor="mem-com-serv" erro={erros.comissaoServicoBp} ajuda="Usada quando o serviço não tem comissão própria">
          <PercentualInput id="mem-com-serv" valorBp={comissaoServico} onChange={setComissaoServico} />
        </Campo>
        <Campo rotulo="Comissão padrão em produtos" htmlFor="mem-com-prod" erro={erros.comissaoProdutoBp} ajuda="Usada quando o produto não tem comissão própria">
          <PercentualInput id="mem-com-prod" valorBp={comissaoProduto} onChange={setComissaoProduto} />
        </Campo>

        <Campo rotulo="Cor na agenda" erro={erros.corAgenda} className="sm:col-span-2">
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Cor na agenda">
            {CORES_AGENDA.map((cor) => (
              <button
                key={cor}
                type="button"
                role="radio"
                aria-checked={corAgenda === cor}
                aria-label={`Cor ${cor}`}
                onClick={() => setCorAgenda(cor)}
                className="size-7 rounded-full ring-offset-2 ring-offset-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-foreground"
                style={{ backgroundColor: cor }}
              />
            ))}
            <input
              type="color"
              aria-label="Outra cor"
              value={corAgenda}
              onChange={(e) => setCorAgenda(e.target.value.toUpperCase())}
              className="h-7 w-10 cursor-pointer rounded border bg-transparent"
            />
          </div>
        </Campo>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : null}
          Salvar
        </Button>
      </DialogFooter>
    </form>
  );
}

// =============================================================================
// Redefinir senha
// =============================================================================

function SenhaForm({ membro, onFechar }: { membro: Membro; onFechar: () => void }) {
  const { usuario } = useEmpresa();
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const proprio = membro.id === usuario.id;

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    if (senha.length < 8) novos.senha = "Mínimo de 8 caracteres";
    else if (!/[A-Za-z]/.test(senha) || !/\d/.test(senha)) novos.senha = "Use letras e números";
    if (confirmacao !== senha) novos.confirmacao = "As senhas não conferem";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    setSalvando(true);
    try {
      await api.post(`/equipe/${membro.id}/senha`, { senha });
      toast.success(`Senha de ${membro.nome} redefinida`);
      onFechar();
    } catch (falha) {
      if (falha instanceof ApiError) setErros(falha.fieldErrors);
      toast.error(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Redefinir senha</DialogTitle>
        <DialogDescription>
          {proprio
            ? "Sua nova senha passa a valer no próximo login."
            : `${membro.nome} precisará entrar de novo com a nova senha. Combine com a pessoa como enviar a senha.`}
        </DialogDescription>
      </DialogHeader>
      <Campo rotulo="Nova senha" htmlFor="sen-nova" erro={erros.senha} ajuda="Mínimo de 8 caracteres, com letras e números">
        <Input id="sen-nova" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} maxLength={128} autoComplete="new-password" />
      </Campo>
      <Campo rotulo="Confirme a nova senha" htmlFor="sen-conf" erro={erros.confirmacao}>
        <Input id="sen-conf" type="password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} maxLength={128} autoComplete="new-password" />
      </Campo>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onFechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : null}
          Redefinir
        </Button>
      </DialogFooter>
    </form>
  );
}
