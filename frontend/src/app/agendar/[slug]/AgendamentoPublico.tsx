"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { ArrowLeft, CalendarCheck, CalendarX, Check, Clock, Loader2, MapPin, Phone, Scissors, Sparkles, UserRound } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/shared/feedback";
import { TelefoneInput } from "@/components/shared/inputs";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { diaDaSemana, duracaoTexto, formatDataCivil, formatDataExtensa, hojeNoFuso, iniciais, somarDias, telefoneParaE164 } from "@/lib/formatters";
import { REGIOES } from "@/lib/regional";
import { cn } from "@/lib/utils";
import type { AgendamentoPublicoInput, AgendamentoPublicoResponse, DisponibilidadeDiaResponse, LojaPublica, Pais, Slot } from "@/types/api";

type Etapa = "servico" | "profissional" | "horario" | "dados" | "concluido";

/** Valor especial: o sistema escolhe um profissional livre no horário. */
const QUALQUER = "qualquer";

/** Limite de dias exibidos no seletor (a janela da loja pode ser maior). */
const MAXIMO_DIAS_EXIBIDOS = 60;

export function AgendamentoPublico({ slug }: { slug: string }) {
  const loja = useApiQuery<LojaPublica>(`loja-${slug}`, (signal) => api.get(`/public/loja/${encodeURIComponent(slug)}`, { auth: false, signal }));

  if (loja.error) {
    const naoEncontrada = loja.error instanceof ApiError && loja.error.status === 404;
    return (
      <Moldura>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <CalendarX className="size-10 text-muted-foreground" />
            <p className="text-lg font-semibold">{naoEncontrada ? "Estabelecimento não encontrado" : "Não foi possível carregar a agenda"}</p>
            <p className="text-sm text-muted-foreground">{naoEncontrada ? "Confira o link de agendamento recebido." : mensagemDeErro(loja.error)}</p>
            {!naoEncontrada ? (
              <Button variant="outline" onClick={loja.reload}>
                Tentar novamente
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </Moldura>
    );
  }

  if (!loja.data) {
    return (
      <Moldura>
        <div className="space-y-3">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      </Moldura>
    );
  }

  return <Fluxo slug={slug} loja={loja.data} />;
}

function Moldura({ children, loja }: { children: React.ReactNode; loja?: LojaPublica }) {
  const endereco = loja?.empresa.endereco;
  const linhaEndereco = endereco ? [endereco.logradouro && `${endereco.logradouro}${endereco.numero ? `, ${endereco.numero}` : ""}`, endereco.bairro, endereco.cidade].filter(Boolean).join(" · ") : "";
  return (
    <div className="min-h-dvh bg-gradient-to-b from-primary/10 via-background to-background">
      <div className="mx-auto w-full max-w-lg px-4 pt-6 pb-16">
        {loja ? (
          <header className="mb-6 flex items-center gap-3">
            {loja.empresa.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- logo externo cadastrado pela empresa
              <img src={loja.empresa.logoUrl} alt="" className="size-14 rounded-xl border object-cover" />
            ) : (
              <div className="flex size-14 items-center justify-center rounded-xl bg-primary text-lg font-bold text-primary-foreground">{iniciais(loja.empresa.nomeFantasia)}</div>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold">{loja.empresa.nomeFantasia}</h1>
              {linhaEndereco ? (
                <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                  <MapPin className="size-3 shrink-0" /> {linhaEndereco}
                </p>
              ) : null}
              {loja.empresa.telefoneFormatado ? (
                <a href={`tel:${loja.empresa.telefone}`} className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Phone className="size-3" /> {loja.empresa.telefoneFormatado}
                </a>
              ) : null}
            </div>
          </header>
        ) : null}
        {children}
        <p className="mt-10 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          Agendamento online por
          <Image src="/logo-jirevale.png" alt="Jirevale" width={629} height={192} className="h-5 w-auto" />
        </p>
      </div>
    </div>
  );
}

function Fluxo({ slug, loja }: { slug: string; loja: LojaPublica }) {
  const { empresa, agendamentoOnline } = loja;
  const regional = REGIOES[empresa.pais];
  const hoje = hojeNoFuso(empresa.fusoHorario);

  const [etapa, setEtapa] = useState<Etapa>("servico");
  const [servicoId, setServicoId] = useState<string | null>(null);
  const [profissionalId, setProfissionalId] = useState<string>(QUALQUER);
  const [data, setData] = useState(hoje);
  const [slot, setSlot] = useState<Slot | null>(null);

  const [nome, setNome] = useState("");
  const [paisTelefone, setPaisTelefone] = useState<Pais>(empresa.pais);
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [aceitaWhatsapp, setAceitaWhatsapp] = useState(true);
  const [aceitaMarketing, setAceitaMarketing] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmacao, setConfirmacao] = useState<AgendamentoPublicoResponse | null>(null);

  const servico = loja.servicos.find((s) => s.id === servicoId) ?? null;
  const profissional = loja.profissionais.find((p) => p.id === profissionalId) ?? null;

  const dias = useMemo(() => {
    const total = Math.max(1, Math.min(agendamentoOnline.janelaMaximaDias, MAXIMO_DIAS_EXIBIDOS));
    const abertos = new Set(agendamentoOnline.horarioFuncionamento.filter((d) => d.faixas.length > 0).map((d) => d.diaSemana));
    return Array.from({ length: total }, (_, i) => {
      const d = somarDias(hoje, i);
      return { data: d, aberto: abertos.size === 0 || abertos.has(diaDaSemana(d)) };
    });
  }, [agendamentoOnline.horarioFuncionamento, agendamentoOnline.janelaMaximaDias, hoje]);

  const disponibilidade = useApiQuery<DisponibilidadeDiaResponse>(
    etapa === "horario" && servicoId ? `disp-${slug}-${servicoId}-${profissionalId}-${data}` : null,
    (signal) =>
      api.get(`/public/loja/${encodeURIComponent(slug)}/disponibilidade`, {
        auth: false,
        query: { servicoId: servicoId ?? undefined, data, profissionalId: profissionalId === QUALQUER ? undefined : profissionalId },
        signal,
      }),
  );

  const slots: Slot[] = useMemo(() => {
    const d = disponibilidade.data;
    if (!d) return [];
    if (profissionalId === QUALQUER) return d.qualquerProfissional;
    return d.profissionais.find((p) => p.profissional.id === profissionalId)?.slots ?? [];
  }, [disponibilidade.data, profissionalId]);

  if (!agendamentoOnline.ativo) {
    return (
      <Moldura loja={loja}>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <CalendarX className="size-10 text-muted-foreground" />
            <p className="text-lg font-semibold">Agendamento online indisponível</p>
            <p className="text-sm text-muted-foreground">
              Entre em contato diretamente{empresa.telefoneFormatado ? ` pelo telefone ${empresa.telefoneFormatado}` : ""} para marcar seu horário.
            </p>
          </CardContent>
        </Card>
      </Moldura>
    );
  }

  function voltar() {
    setErroGeral(null);
    if (etapa === "profissional") setEtapa("servico");
    else if (etapa === "horario") setEtapa(loja.profissionais.length > 1 ? "profissional" : "servico");
    else if (etapa === "dados") setEtapa("horario");
  }

  function escolherServico(id: string) {
    setServicoId(id);
    setSlot(null);
    if (loja.profissionais.length > 1) {
      setEtapa("profissional");
    } else {
      setProfissionalId(loja.profissionais[0]?.id ?? QUALQUER);
      setEtapa("horario");
    }
  }

  async function confirmar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!servico || !slot) return;
    setErroGeral(null);
    const novos: Record<string, string> = {};
    if (nome.trim().length < 2) novos.nome = "Informe seu nome";
    const tel = telefoneParaE164(paisTelefone, telefone);
    if (!tel.ok) novos.telefone = tel.mensagem;
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) novos.email = "E-mail inválido";
    setErros(novos);
    if (Object.keys(novos).length > 0 || !tel.ok) return;

    const payload: AgendamentoPublicoInput = {
      servicoId: servico.id,
      profissionalId: profissionalId === QUALQUER ? undefined : profissionalId,
      inicio: slot.inicio,
      nome: nome.trim(),
      telefone: tel.valor,
      email: email.trim() || undefined,
      observacoes: observacoes.trim() || undefined,
      aceitaWhatsapp,
      aceitaMarketing,
    };

    setEnviando(true);
    try {
      const resposta = await api.post<AgendamentoPublicoResponse>(`/public/loja/${encodeURIComponent(slug)}/agendar`, payload, { auth: false });
      setConfirmacao(resposta);
      setEtapa("concluido");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (falha) {
      if (falha instanceof ApiError && falha.status === 409) {
        setErroGeral(`${falha.message} Escolha outro horário.`);
        setSlot(null);
        setEtapa("horario");
        disponibilidade.reload();
      } else if (falha instanceof ApiError && falha.status === 429) {
        setErroGeral("Muitas tentativas em pouco tempo. Aguarde um minuto e tente novamente.");
      } else {
        if (falha instanceof ApiError) setErros(falha.fieldErrors);
        setErroGeral(mensagemDeErro(falha));
      }
    } finally {
      setEnviando(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Concluído
  // ---------------------------------------------------------------------------
  if (etapa === "concluido" && confirmacao) {
    const a = confirmacao.agendamento;
    const pendente = a.status === "PENDENTE";
    return (
      <Moldura loja={loja}>
        <Card className="border-primary/30">
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-primary/10">
              <CalendarCheck className="size-8 text-primary" />
            </div>
            <div>
              <p className="text-xl font-bold">{pendente ? "Pedido de agendamento enviado!" : "Agendamento confirmado!"}</p>
              <p className="mt-1 text-sm text-muted-foreground">{confirmacao.mensagem}</p>
            </div>
            <div className="w-full space-y-2 rounded-xl bg-muted/50 p-4 text-left text-sm">
              <Linha icone={<Scissors className="size-4" />} texto={`${a.servico.nome} · ${a.servico.precoFormatado}`} />
              <Linha icone={<UserRound className="size-4" />} texto={a.profissional.nome} />
              <Linha icone={<CalendarCheck className="size-4" />} texto={formatDataExtensa(a.dataLocal, empresa.idioma)} />
              <Linha icone={<Clock className="size-4" />} texto={`${a.horaInicio} – ${a.horaFim}`} />
            </div>
            {aceitaWhatsapp ? <p className="text-xs text-muted-foreground">Você receberá a confirmação e o lembrete pelo WhatsApp.</p> : null}
            <Button
              variant="outline"
              onClick={() => {
                setConfirmacao(null);
                setServicoId(null);
                setSlot(null);
                setObservacoes("");
                setEtapa("servico");
              }}
            >
              Fazer outro agendamento
            </Button>
          </CardContent>
        </Card>
      </Moldura>
    );
  }

  return (
    <Moldura loja={loja}>
      <Progresso etapa={etapa} temProfissional={loja.profissionais.length > 1} />

      {etapa !== "servico" ? (
        <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={voltar}>
          <ArrowLeft /> Voltar
        </Button>
      ) : null}

      {servico && etapa !== "servico" ? (
        <div className="mb-4 rounded-xl border bg-card p-3 text-sm">
          <p className="font-medium">{servico.nome}</p>
          <p className="text-muted-foreground">
            {duracaoTexto(servico.duracaoMinutos)} · {servico.precoFormatado}
            {etapa !== "profissional" ? ` · ${profissional ? profissional.nome : "Qualquer profissional"}` : ""}
            {slot && etapa === "dados" ? ` · ${formatDataCivil(data, empresa.idioma, { day: "2-digit", month: "short" })} às ${slot.horario}` : ""}
          </p>
        </div>
      ) : null}

      {erroGeral ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{erroGeral}</AlertDescription>
        </Alert>
      ) : null}

      {/* 1. Serviço */}
      {etapa === "servico" ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Escolha o serviço</h2>
          {loja.servicos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum serviço disponível para agendamento online.</p> : null}
          {loja.servicos.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => escolherServico(s.id)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:border-primary active:scale-[0.99]"
            >
              <span className="min-w-0">
                <span className="block font-medium">{s.nome}</span>
                {s.descricao ? <span className="line-clamp-2 block text-xs text-muted-foreground">{s.descricao}</span> : null}
                <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="size-3" /> {duracaoTexto(s.duracaoMinutos)}
                </span>
              </span>
              <span className="shrink-0 font-semibold">{s.precoFormatado}</span>
            </button>
          ))}
        </section>
      ) : null}

      {/* 2. Profissional */}
      {etapa === "profissional" ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Com quem?</h2>
          <OpcaoProfissional
            selecionado={profissionalId === QUALQUER}
            onClick={() => {
              setProfissionalId(QUALQUER);
              setSlot(null);
              setEtapa("horario");
            }}
            icone={<Sparkles className="size-5" />}
            nome="Qualquer profissional"
            descricao="Mais horários disponíveis"
          />
          {loja.profissionais.map((p) => (
            <OpcaoProfissional
              key={p.id}
              selecionado={profissionalId === p.id}
              onClick={() => {
                setProfissionalId(p.id);
                setSlot(null);
                setEtapa("horario");
              }}
              icone={<span className="text-sm font-semibold">{iniciais(p.nome)}</span>}
              cor={p.corAgenda}
              nome={p.nome}
            />
          ))}
        </section>
      ) : null}

      {/* 3. Data e horário */}
      {etapa === "horario" ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Escolha o dia e o horário</h2>
          <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-2">
            {dias.map((d) => {
              const ativo = d.data === data;
              return (
                <button
                  key={d.data}
                  type="button"
                  disabled={!d.aberto}
                  onClick={() => {
                    setData(d.data);
                    setSlot(null);
                  }}
                  className={cn(
                    "flex w-16 shrink-0 snap-start flex-col items-center rounded-xl border bg-card py-2 text-sm transition-colors disabled:opacity-40",
                    ativo && "border-primary bg-primary text-primary-foreground",
                  )}
                  aria-pressed={ativo}
                >
                  <span className="text-xs uppercase">{formatDataCivil(d.data, empresa.idioma, { weekday: "short" }).replace(".", "")}</span>
                  <span className="text-lg font-bold">{d.data.slice(8, 10)}</span>
                  <span className="text-[10px] uppercase">{formatDataCivil(d.data, empresa.idioma, { month: "short" }).replace(".", "")}</span>
                </button>
              );
            })}
          </div>
          <p className="text-sm font-medium capitalize">{formatDataExtensa(data, empresa.idioma)}</p>

          {disponibilidade.loading && !disponibilidade.data ? (
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : null}
          {disponibilidade.error ? (
            <Alert variant="destructive">
              <AlertDescription>{mensagemDeErro(disponibilidade.error)}</AlertDescription>
            </Alert>
          ) : null}
          {disponibilidade.data && slots.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Sem horários livres neste dia. Escolha outra data.</div>
          ) : null}
          {slots.length > 0 ? (
            <div className={cn("grid grid-cols-4 gap-2", disponibilidade.loading && "opacity-60")}>
              {slots.map((s) => (
                <Button
                  key={s.inicio}
                  type="button"
                  variant={slot?.inicio === s.inicio ? "default" : "outline"}
                  className="tabular-nums"
                  onClick={() => {
                    setSlot(s);
                    setErroGeral(null);
                    setEtapa("dados");
                  }}
                >
                  {s.horario}
                </Button>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">Horários no fuso {empresa.fusoHorario}.</p>
        </section>
      ) : null}

      {/* 4. Dados do cliente */}
      {etapa === "dados" && slot ? (
        <form onSubmit={confirmar} className="space-y-4">
          <h2 className="text-lg font-semibold">Seus dados</h2>
          <Campo rotulo="Nome completo" htmlFor="pub-nome" erro={erros.nome}>
            <Input id="pub-nome" autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={150} aria-invalid={!!erros.nome || undefined} />
          </Campo>
          <Campo rotulo="WhatsApp / telefone" htmlFor="pub-tel" erro={erros.telefone} ajuda={`Brasil (+55) ou Portugal (+351). Ex.: ${REGIOES[paisTelefone].placeholderTelefone}`}>
            <TelefoneInput id="pub-tel" pais={paisTelefone} onPaisChange={setPaisTelefone} numero={telefone} onNumeroChange={setTelefone} invalido={!!erros.telefone} />
          </Campo>
          <Campo rotulo="E-mail (opcional)" htmlFor="pub-email" erro={erros.email}>
            <Input id="pub-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} />
          </Campo>
          <Campo rotulo="Observações (opcional)" htmlFor="pub-obs" erro={erros.observacoes}>
            <Textarea id="pub-obs" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} maxLength={500} />
          </Campo>
          <div className="space-y-3 rounded-xl border bg-card p-3">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={aceitaWhatsapp} onCheckedChange={(v) => setAceitaWhatsapp(v === true)} />
              Quero receber a confirmação e o lembrete do horário pelo WhatsApp.
            </label>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" checked={aceitaMarketing} onCheckedChange={(v) => setAceitaMarketing(v === true)} />
              Aceito receber novidades e promoções (pode cancelar quando quiser · {regional.leiProtecaoDados}).
            </label>
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <Check />}
            Confirmar agendamento
          </Button>
          {!agendamentoOnline.confirmacaoAutomatica ? (
            <p className="text-center text-xs text-muted-foreground">O estabelecimento confirmará seu horário em breve.</p>
          ) : null}
        </form>
      ) : null}
    </Moldura>
  );
}

function Progresso({ etapa, temProfissional }: { etapa: Etapa; temProfissional: boolean }) {
  const etapas: Array<{ id: Etapa; rotulo: string }> = [
    { id: "servico", rotulo: "Serviço" },
    ...(temProfissional ? [{ id: "profissional" as Etapa, rotulo: "Profissional" }] : []),
    { id: "horario", rotulo: "Horário" },
    { id: "dados", rotulo: "Dados" },
  ];
  const atual = etapas.findIndex((e) => e.id === etapa);
  return (
    <ol className="mb-5 flex gap-1" aria-label="Etapas do agendamento">
      {etapas.map((e, i) => (
        <li key={e.id} className="flex-1">
          <div className={cn("h-1.5 rounded-full", i <= atual ? "bg-primary" : "bg-muted")} />
          <span className={cn("mt-1 block text-[11px]", i === atual ? "font-semibold text-foreground" : "text-muted-foreground")}>{e.rotulo}</span>
        </li>
      ))}
    </ol>
  );
}

function OpcaoProfissional({
  selecionado,
  onClick,
  icone,
  nome,
  descricao,
  cor,
}: {
  selecionado: boolean;
  onClick: () => void;
  icone: React.ReactNode;
  nome: string;
  descricao?: string;
  cor?: string | null;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:border-primary",
        selecionado && "border-primary ring-1 ring-primary",
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary" style={cor ? { backgroundColor: `${cor}22`, color: cor } : undefined}>
        {icone}
      </span>
      <span>
        <span className="block font-medium">{nome}</span>
        {descricao ? <span className="text-xs text-muted-foreground">{descricao}</span> : null}
      </span>
      {selecionado ? <Badge className="ml-auto">Selecionado</Badge> : null}
    </button>
  );
}

function Linha({ icone, texto }: { icone: React.ReactNode; texto: string }) {
  return (
    <p className="flex items-center gap-2">
      <span className="text-muted-foreground">{icone}</span>
      <span className="first-letter:uppercase">{texto}</span>
    </p>
  );
}
