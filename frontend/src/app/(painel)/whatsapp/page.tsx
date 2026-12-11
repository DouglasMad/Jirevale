"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Loader2, MessageSquareText, QrCode, RefreshCw, Send, Settings, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Campo, Carregando, ErroCarga, PageHeader } from "@/components/shared/feedback";
import { TelefoneInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api, mensagemDeErro } from "@/lib/api";
import { telefoneParaE164 } from "@/lib/formatters";
import type { ConexaoWhatsapp, EstadoConexao, Pais, QrCodeWhatsapp, WhatsappConfig, WhatsappLog } from "@/types/api";
import { ConfiguracaoForm } from "./ConfiguracaoForm";
import { Logs } from "./Logs";
import { Templates } from "./Templates";

const ESTADO: Record<EstadoConexao, { rotulo: string; classe: string }> = {
  CONECTADO: { rotulo: "Conectado", classe: "border-emerald-200 bg-emerald-100 text-emerald-800" },
  CONECTANDO: { rotulo: "Aguardando leitura do QR Code", classe: "border-amber-200 bg-amber-100 text-amber-800" },
  DESCONECTADO: { rotulo: "Desconectado", classe: "border-rose-200 bg-rose-100 text-rose-800" },
  DESCONHECIDO: { rotulo: "Estado desconhecido", classe: "border-zinc-200 bg-zinc-100 text-zinc-700" },
};

export default function WhatsappPage() {
  const config = useApiQuery<WhatsappConfig>("whatsapp-config", (signal) => api.get("/whatsapp/config", { signal }));
  const c = config.data;

  return (
    <>
      <PageHeader titulo="WhatsApp" descricao="Provedor, conexão, mensagens automáticas e histórico de envios" />
      {config.error ? <ErroCarga erro={config.error} onRetry={config.reload} /> : null}
      {config.loading && !c ? <Carregando /> : null}
      {c ? (
        <>
          {!c.configurado ? (
            <Alert className="mb-4">
              <Settings />
              <AlertTitle>WhatsApp ainda não configurado</AlertTitle>
              <AlertDescription>Escolha o provedor e salve a configuração para liberar conexão, templates e envios.</AlertDescription>
            </Alert>
          ) : (
            <div className="mb-6 grid gap-4 lg:grid-cols-2">
              <PainelConexao config={c} />
              <MensagemTeste habilitado={c.ativo} />
            </div>
          )}
          <Tabs defaultValue={c.configurado ? "logs" : "config"}>
            <TabsList className="mb-4 flex-wrap">
              <TabsTrigger value="config">
                <Settings /> Configuração
              </TabsTrigger>
              <TabsTrigger value="templates" disabled={!c.configurado}>
                <FileText /> Templates
              </TabsTrigger>
              <TabsTrigger value="logs">
                <MessageSquareText /> Envios
              </TabsTrigger>
            </TabsList>
            <TabsContent value="config">
              <ConfiguracaoForm key={c.updatedAt ?? "novo"} config={c} onSalvo={(novo) => config.setData(novo)} />
            </TabsContent>
            <TabsContent value="templates">{c.configurado ? <Templates /> : null}</TabsContent>
            <TabsContent value="logs">
              <Logs />
            </TabsContent>
          </Tabs>
        </>
      ) : null}
    </>
  );
}

// =============================================================================
// Conexão + QR Code
// =============================================================================

function PainelConexao({ config }: { config: WhatsappConfig }) {
  const { fmt } = useEmpresa();
  const evolution = config.provider === "EVOLUTION_API";
  const [versao, setVersao] = useState(0);
  const conexao = useApiQuery<ConexaoWhatsapp>(`whatsapp-conexao-${config.updatedAt}-${versao}`, (signal) => api.get("/whatsapp/conexao", { signal }));
  const [qr, setQr] = useState<QrCodeWhatsapp | null>(null);
  const [gerandoQr, setGerandoQr] = useState(false);
  const estado = conexao.data?.estado ?? "DESCONHECIDO";

  // O QR só faz sentido enquanto não conectou
  const qrAtivo = estado === "CONECTADO" ? null : qr;
  const aguardandoLeitura = qr !== null;

  // Enquanto o QR Code está na tela, verifica a conexão a cada 5s até conectar.
  useEffect(() => {
    if (!qrAtivo) return;
    const timer = window.setInterval(() => setVersao((v) => v + 1), 5000);
    return () => window.clearInterval(timer);
  }, [qrAtivo]);

  // Avisa uma única vez quando a leitura do QR conecta o número
  const avisado = useRef(false);
  useEffect(() => {
    if (estado === "CONECTADO" && aguardandoLeitura && !avisado.current) {
      avisado.current = true;
      toast.success("WhatsApp conectado!");
    }
  }, [estado, aguardandoLeitura]);

  async function gerarQr() {
    setGerandoQr(true);
    try {
      const resposta = await api.get<QrCodeWhatsapp>("/whatsapp/conexao/qrcode");
      if (resposta.estado === "CONECTADO") {
        toast.success("Este número já está conectado");
        setVersao((v) => v + 1);
      } else {
        avisado.current = false;
        setQr(resposta);
      }
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setGerandoQr(false);
    }
  }

  const qrImagem = qrAtivo?.qrCodeBase64
    ? qrAtivo.qrCodeBase64.startsWith("data:")
      ? qrAtivo.qrCodeBase64
      : `data:image/png;base64,${qrAtivo.qrCodeBase64}`
    : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            {estado === "CONECTADO" ? <Wifi className="size-5 text-emerald-600" /> : <WifiOff className="size-5 text-muted-foreground" />}
            Conexão
          </CardTitle>
          <CardDescription>
            {evolution ? "Evolution API" : "Meta Cloud API"}
            {config.numeroRemetente ? ` · ${config.numeroRemetente}` : ""}
            {!config.ativo ? " · envio desativado" : ""}
          </CardDescription>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Verificar conexão" onClick={() => setVersao((v) => v + 1)} disabled={conexao.loading}>
          <RefreshCw className={conexao.loading ? "animate-spin" : undefined} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {conexao.error ? (
          <Alert variant="destructive">
            <AlertDescription>{mensagemDeErro(conexao.error)}</AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline" className={ESTADO[estado].classe}>
              {ESTADO[estado].rotulo}
            </Badge>
            {conexao.data ? <span className="text-muted-foreground">verificado {fmt.dataHora(conexao.data.verificadoEm)}</span> : null}
          </div>
        )}

        {evolution && estado !== "CONECTADO" ? (
          <>
            <Button variant="outline" onClick={gerarQr} disabled={gerandoQr}>
              {gerandoQr ? <Loader2 className="animate-spin" /> : <QrCode />}
              {qrAtivo ? "Gerar novo QR Code" : "Conectar com QR Code"}
            </Button>
            {qrAtivo ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border p-4 text-center">
                {qrImagem ? (
                  // eslint-disable-next-line @next/next/no-img-element -- imagem base64 gerada pela Evolution API
                  <img src={qrImagem} alt="QR Code para conectar o WhatsApp" className="size-56" />
                ) : (
                  <p className="text-sm text-muted-foreground">QR Code ainda não disponível; gere novamente em alguns segundos.</p>
                )}
                {qrAtivo.pairingCode ? (
                  <p className="text-sm">
                    Ou use o código de pareamento: <span className="font-mono text-lg font-semibold tracking-widest">{qrAtivo.pairingCode}</span>
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  No celular: WhatsApp → Aparelhos conectados → Conectar aparelho. Instância <code>{qrAtivo.instancia}</code>.
                </p>
              </div>
            ) : null}
          </>
        ) : null}
        {!evolution && estado !== "CONECTADO" ? (
          <p className="text-sm text-muted-foreground">Na Meta Cloud API o número é registrado no WhatsApp Manager; confira o Phone number ID e o access token.</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

// =============================================================================
// Mensagem de teste
// =============================================================================

function MensagemTeste({ habilitado }: { habilitado: boolean }) {
  const { empresa } = useEmpresa();
  const [pais, setPais] = useState<Pais>(empresa.pais);
  const [numero, setNumero] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    setErro(null);
    const tel = telefoneParaE164(pais, numero);
    if (!tel.ok) {
      setErro(tel.mensagem);
      return;
    }
    setEnviando(true);
    try {
      const log = await api.post<WhatsappLog>("/whatsapp/teste", { telefone: tel.valor, mensagem: mensagem.trim() || undefined });
      toast.success("Mensagem de teste enfileirada; acompanhe o status na aba Envios", { description: `Status atual: ${log.status}` });
      setMensagem("");
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mensagem de teste</CardTitle>
        <CardDescription>Valida provedor, credenciais e a fila de envio.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={enviar} className="grid gap-3">
          <Campo rotulo="Telefone de destino" htmlFor="teste-tel" erro={erro}>
            <TelefoneInput id="teste-tel" pais={pais} onPaisChange={setPais} numero={numero} onNumeroChange={setNumero} invalido={!!erro} disabled={!habilitado} />
          </Campo>
          <Textarea rows={2} placeholder="Texto (opcional)" value={mensagem} maxLength={1000} onChange={(e) => setMensagem(e.target.value)} disabled={!habilitado} />
          <Button type="submit" disabled={!habilitado || enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}
            Enviar teste
          </Button>
          {!habilitado ? <p className="text-xs text-muted-foreground">Ative o envio na configuração para testar.</p> : null}
        </form>
      </CardContent>
    </Card>
  );
}
