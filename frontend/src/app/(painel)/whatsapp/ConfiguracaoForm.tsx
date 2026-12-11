"use client";

import { useState } from "react";
import { Copy, Eye, EyeOff, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Campo } from "@/components/shared/feedback";
import { InteiroInput, TelefoneInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { TIPO_MENSAGEM_LABEL } from "@/lib/constants";
import { separarTelefone, telefoneParaE164 } from "@/lib/formatters";
import type { MetaTemplateConfig, Pais, TipoMensagemWhatsapp, WhatsappConfig, WhatsappConfigInput } from "@/types/api";

type ProviderCurto = "EVOLUTION" | "META_CLOUD";

/** Segredo: vazio mantém o atual; "remover" envia null. */
interface EstadoSegredo {
  valor: string;
  remover: boolean;
}

const TIPOS_META: TipoMensagemWhatsapp[] = [
  "CONFIRMACAO_AGENDAMENTO",
  "LEMBRETE_AGENDAMENTO",
  "CANCELAMENTO_AGENDAMENTO",
  "ANIVERSARIO",
  "CUPOM_GANHO",
  "REATIVACAO",
  "PESQUISA_SATISFACAO",
];

async function copiar(texto: string, rotulo: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${rotulo} copiado`);
  } catch {
    toast.error("Não foi possível copiar");
  }
}

export function ConfiguracaoForm({ config, onSalvo }: { config: WhatsappConfig; onSalvo: (config: WhatsappConfig) => void }) {
  const { empresa } = useEmpresa();
  const idiomaMetaPadrao = empresa.idioma.replace("-", "_");
  const remetenteInicial = separarTelefone(config.numeroRemetente, empresa.pais);

  const [provider, setProvider] = useState<ProviderCurto>(config.provider === "META_CLOUD_API" ? "META_CLOUD" : "EVOLUTION");
  const [ativo, setAtivo] = useState(config.configurado ? config.ativo : true);
  const [paisRemetente, setPaisRemetente] = useState<Pais>(remetenteInicial.pais);
  const [remetente, setRemetente] = useState(remetenteInicial.numero);

  const [baseUrl, setBaseUrl] = useState(config.evolution.baseUrlPersonalizada ? (config.evolution.baseUrl ?? "") : "");
  const [instancia, setInstancia] = useState(config.evolution.instancia ?? "");
  const [apiKey, setApiKey] = useState<EstadoSegredo>({ valor: "", remover: false });

  const [phoneNumberId, setPhoneNumberId] = useState(config.meta.phoneNumberId ?? "");
  const [businessAccountId, setBusinessAccountId] = useState(config.meta.businessAccountId ?? "");
  const [accessToken, setAccessToken] = useState<EstadoSegredo>({ valor: "", remover: false });
  const [templatesMeta, setTemplatesMeta] = useState<Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>>>(config.meta.templates ?? {});

  const [automacoes, setAutomacoes] = useState(config.automacoes);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [mostrarToken, setMostrarToken] = useState(false);

  const definirAutomacao = <K extends keyof WhatsappConfig["automacoes"]>(campo: K, valor: WhatsappConfig["automacoes"][K]) =>
    setAutomacoes((a) => ({ ...a, [campo]: valor }));

  function montarPayload(): WhatsappConfigInput | null {
    const novos: Record<string, string> = {};
    let numeroRemetente: string | null = null;
    if (remetente.trim()) {
      const tel = telefoneParaE164(paisRemetente, remetente);
      if (!tel.ok) novos.numeroRemetente = tel.mensagem;
      else numeroRemetente = tel.valor;
    }

    const payload: WhatsappConfigInput = { provider, ativo, numeroRemetente, automacoes };

    if (provider === "EVOLUTION") {
      if (baseUrl.trim() && !/^https?:\/\/.+/i.test(baseUrl.trim())) novos["evolution.baseUrl"] = "URL inválida (http:// ou https://)";
      if (instancia.trim() && !/^[A-Za-z0-9_-]{3,80}$/.test(instancia.trim())) novos["evolution.instancia"] = "3 a 80 caracteres: letras, números, _ e -";
      if (apiKey.valor.trim() && apiKey.valor.trim().length < 8) novos["evolution.apiKey"] = "Chave muito curta";
      payload.evolution = {
        baseUrl: baseUrl.trim() || null,
        instancia: instancia.trim() || undefined,
        apiKey: apiKey.remover ? null : apiKey.valor.trim() || undefined,
      };
    } else {
      if (!/^\d{5,30}$/.test(phoneNumberId.trim())) novos["meta.phoneNumberId"] = "Somente dígitos (Phone number ID da Meta)";
      if (businessAccountId.trim() && !/^\d{5,30}$/.test(businessAccountId.trim())) novos["meta.businessAccountId"] = "Somente dígitos";
      if (!config.meta.accessTokenDefinido && !accessToken.valor.trim()) novos["meta.accessToken"] = "Informe o access token permanente";
      if (accessToken.valor.trim() && accessToken.valor.trim().length < 8) novos["meta.accessToken"] = "Token muito curto";

      const templates: Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>> = {};
      for (const tipo of TIPOS_META) {
        const t = templatesMeta[tipo];
        if (!t || !t.nome.trim()) continue;
        if (!/^[a-z0-9_]{1,512}$/.test(t.nome.trim())) novos[`meta.templates.${tipo}`] = "Apenas minúsculas, números e _";
        if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(t.idioma.trim())) novos[`meta.templates.${tipo}`] = "Idioma inválido (ex.: pt_BR)";
        templates[tipo] = { nome: t.nome.trim(), idioma: t.idioma.trim() };
      }
      payload.meta = {
        phoneNumberId: phoneNumberId.trim(),
        businessAccountId: businessAccountId.trim() || null,
        accessToken: accessToken.remover ? null : accessToken.valor.trim() || undefined,
        templates: Object.keys(templates).length > 0 ? templates : null,
      };
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(automacoes.aniversarioHorarioEnvio)) novos["automacoes.aniversarioHorarioEnvio"] = "Use HH:mm";
    if (automacoes.lembreteHorasAntes < 1 || automacoes.lembreteHorasAntes > 72) novos["automacoes.lembreteHorasAntes"] = "Entre 1 e 72 horas";

    setErros(novos);
    return Object.keys(novos).length === 0 ? payload : null;
  }

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const payload = montarPayload();
    if (!payload) {
      toast.error("Corrija os campos destacados");
      return;
    }
    setSalvando(true);
    try {
      const salvo = await api.put<WhatsappConfig>("/whatsapp/config", payload);
      toast.success("Configuração do WhatsApp salva");
      setApiKey({ valor: "", remover: false });
      setAccessToken({ valor: "", remover: false });
      onSalvo(salvo);
    } catch (falha) {
      if (falha instanceof ApiError) setErros(falha.fieldErrors);
      toast.error(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Provedor</CardTitle>
          <CardDescription>Evolution API (WhatsApp Web, QR Code) ou Meta Cloud API (oficial, com templates aprovados).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Tabs value={provider} onValueChange={(v) => setProvider(v as ProviderCurto)}>
            <TabsList className="w-full">
              <TabsTrigger value="EVOLUTION">Evolution API</TabsTrigger>
              <TabsTrigger value="META_CLOUD">Meta Cloud API</TabsTrigger>
            </TabsList>
          </Tabs>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={ativo} onCheckedChange={setAtivo} />
            Envio de mensagens ativo
          </label>
          <Campo rotulo="Número remetente" htmlFor="wa-remetente" erro={erros.numeroRemetente} ajuda="Informativo; o envio usa a instância/número conectado">
            <TelefoneInput id="wa-remetente" pais={paisRemetente} onPaisChange={setPaisRemetente} numero={remetente} onNumeroChange={setRemetente} invalido={!!erros.numeroRemetente} />
          </Campo>

          <Separator />

          {provider === "EVOLUTION" ? (
            <>
              <Campo
                rotulo="URL da Evolution API"
                htmlFor="wa-baseurl"
                erro={erros["evolution.baseUrl"]}
                ajuda={config.evolution.baseUrlPersonalizada ? undefined : `Vazio = padrão do servidor${config.evolution.baseUrl ? ` (${config.evolution.baseUrl})` : ""}`}
              >
                <Input id="wa-baseurl" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://evolution.suaempresa.com" />
              </Campo>
              <Campo rotulo="Instância" htmlFor="wa-instancia" erro={erros["evolution.instancia"]} ajuda="Vazio = jirevale-<slug da empresa>">
                <Input id="wa-instancia" value={instancia} onChange={(e) => setInstancia(e.target.value)} maxLength={80} />
              </Campo>
              <CampoSegredo
                id="wa-apikey"
                rotulo="API key da instância"
                definido={config.evolution.apiKeyDefinida}
                estado={apiKey}
                onChange={setApiKey}
                erro={erros["evolution.apiKey"]}
                ajuda={config.evolution.chaveGlobalDisponivel ? "Opcional: o servidor tem chave global para criar a instância" : "Obrigatória se o servidor não tiver chave global"}
              />
            </>
          ) : (
            <>
              <Campo rotulo="Phone number ID" htmlFor="wa-phoneid" erro={erros["meta.phoneNumberId"]}>
                <Input id="wa-phoneid" inputMode="numeric" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value.replace(/\D/g, ""))} />
              </Campo>
              <Campo rotulo="WhatsApp Business Account ID" htmlFor="wa-waba" erro={erros["meta.businessAccountId"]}>
                <Input id="wa-waba" inputMode="numeric" value={businessAccountId} onChange={(e) => setBusinessAccountId(e.target.value.replace(/\D/g, ""))} />
              </Campo>
              <CampoSegredo id="wa-token" rotulo="Access token permanente" definido={config.meta.accessTokenDefinido} estado={accessToken} onChange={setAccessToken} erro={erros["meta.accessToken"]} />
            </>
          )}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Automações</CardTitle>
            <CardDescription>Disparos automáticos pelas filas (respeitam o consentimento de cada cliente).</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={automacoes.lembreteAtivo} onCheckedChange={(v) => definirAutomacao("lembreteAtivo", v)} />
                Lembrete de agendamento
              </label>
              <label className="flex items-center gap-2 text-sm">
                <InteiroInput
                  className="w-16"
                  valor={automacoes.lembreteHorasAntes}
                  onChange={(v) => definirAutomacao("lembreteHorasAntes", v ?? 0)}
                  aria-label="Horas antes"
                  disabled={!automacoes.lembreteAtivo}
                />
                horas antes
              </label>
            </div>
            {erros["automacoes.lembreteHorasAntes"] ? <p className="text-xs text-destructive">{erros["automacoes.lembreteHorasAntes"]}</p> : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={automacoes.aniversarioAtivo} onCheckedChange={(v) => definirAutomacao("aniversarioAtivo", v)} />
                Parabéns de aniversário
              </label>
              <label className="flex items-center gap-2 text-sm">
                a partir de
                <Input
                  type="time"
                  className="w-28"
                  value={automacoes.aniversarioHorarioEnvio}
                  onChange={(e) => definirAutomacao("aniversarioHorarioEnvio", e.target.value)}
                  disabled={!automacoes.aniversarioAtivo}
                />
              </label>
            </div>
            {erros["automacoes.aniversarioHorarioEnvio"] ? <p className="text-xs text-destructive">{erros["automacoes.aniversarioHorarioEnvio"]}</p> : null}
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={automacoes.cupomGanhoAtivo} onCheckedChange={(v) => definirAutomacao("cupomGanhoAtivo", v)} />
              Aviso de cupom de fidelidade ganho
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={automacoes.reativacaoAtiva} onCheckedChange={(v) => definirAutomacao("reativacaoAtiva", v)} />
              Mensagem de reativação para clientes inativos
            </label>
          </CardContent>
        </Card>

        {provider === "META_CLOUD" ? (
          <Card>
            <CardHeader>
              <CardTitle>Templates aprovados na Meta</CardTitle>
              <CardDescription>Fora da janela de 24h a Meta exige template aprovado. Deixe em branco para não mapear.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {TIPOS_META.map((tipo) => {
                const t = templatesMeta[tipo];
                return (
                  <div key={tipo} className="grid gap-1">
                    <p className="text-sm font-medium">{TIPO_MENSAGEM_LABEL[tipo]}</p>
                    <div className="flex gap-2">
                      <Input
                        placeholder="nome_do_template"
                        className="font-mono"
                        value={t?.nome ?? ""}
                        onChange={(e) =>
                          setTemplatesMeta((m) => ({ ...m, [tipo]: { nome: e.target.value.toLowerCase(), idioma: m[tipo]?.idioma ?? idiomaMetaPadrao } }))
                        }
                      />
                      <Input
                        className="w-24 font-mono"
                        value={t?.idioma ?? idiomaMetaPadrao}
                        onChange={(e) => setTemplatesMeta((m) => ({ ...m, [tipo]: { nome: m[tipo]?.nome ?? "", idioma: e.target.value } }))}
                        aria-label="Idioma do template"
                      />
                    </div>
                    {erros[`meta.templates.${tipo}`] ? <p className="text-xs text-destructive">{erros[`meta.templates.${tipo}`]}</p> : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        {config.configurado ? (
          <Card>
            <CardHeader>
              <CardTitle>Webhooks</CardTitle>
              <CardDescription>Configure no provedor para receber status de entrega e respostas (SIM/NÃO) dos clientes.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {provider === "EVOLUTION" ? (
                <>
                  <LinhaCopiavel rotulo="URL" valor={config.webhooks.evolution.url} />
                  <LinhaCopiavel rotulo="Header" valor={config.webhooks.evolution.header} />
                  {config.webhooks.evolution.token ? (
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-muted-foreground">Token</span>
                      <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1">{mostrarToken ? config.webhooks.evolution.token : "••••••••••••••••"}</code>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={mostrarToken ? "Ocultar" : "Mostrar"} onClick={() => setMostrarToken((v) => !v)}>
                        {mostrarToken ? <EyeOff /> : <Eye />}
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Copiar token" onClick={() => copiar(config.webhooks.evolution.token ?? "", "Token")}>
                        <Copy />
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <LinhaCopiavel rotulo="URL" valor={config.webhooks.meta.url} />
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={config.webhooks.meta.verifyTokenConfigurado ? "default" : "destructive"}>
                      Verify token {config.webhooks.meta.verifyTokenConfigurado ? "configurado" : "ausente no servidor"}
                    </Badge>
                    <Badge variant={config.webhooks.meta.assinaturaConfigurada ? "default" : "destructive"}>
                      App secret {config.webhooks.meta.assinaturaConfigurada ? "configurado" : "ausente no servidor"}
                    </Badge>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        ) : null}

        {erros.provider ? (
          <Alert variant="destructive">
            <AlertDescription>{erros.provider}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="w-full" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : <Save />}
          Salvar configuração
        </Button>
      </div>
    </form>
  );
}

function CampoSegredo({
  id,
  rotulo,
  definido,
  estado,
  onChange,
  erro,
  ajuda,
}: {
  id: string;
  rotulo: string;
  definido: boolean;
  estado: EstadoSegredo;
  onChange: (estado: EstadoSegredo) => void;
  erro?: string;
  ajuda?: string;
}) {
  return (
    <Campo
      rotulo={
        <span className="flex items-center gap-2">
          {rotulo}
          {definido && !estado.remover ? <Badge variant="outline">definido</Badge> : null}
          {estado.remover ? <Badge variant="destructive">será removido</Badge> : null}
        </span>
      }
      htmlFor={id}
      erro={erro}
      ajuda={ajuda ?? (definido ? "Deixe em branco para manter o valor atual (gravado cifrado)" : undefined)}
    >
      <div className="flex gap-2">
        <Input
          id={id}
          type="password"
          autoComplete="new-password"
          value={estado.valor}
          disabled={estado.remover}
          placeholder={definido ? "••••••••" : ""}
          onChange={(e) => onChange({ valor: e.target.value, remover: false })}
        />
        {definido ? (
          <Button type="button" variant="outline" onClick={() => onChange({ valor: "", remover: !estado.remover })}>
            {estado.remover ? "Manter" : "Remover"}
          </Button>
        ) : null}
      </div>
    </Campo>
  );
}

function LinhaCopiavel({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-muted-foreground">{rotulo}</span>
      <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1">{valor}</code>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Copiar ${rotulo}`} onClick={() => copiar(valor, rotulo)}>
        <Copy />
      </Button>
    </div>
  );
}
