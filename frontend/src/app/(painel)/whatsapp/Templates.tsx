"use client";

import { useRef, useState } from "react";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Carregando, ErroCarga } from "@/components/shared/feedback";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { TIPO_MENSAGEM_LABEL } from "@/lib/constants";
import type { TemplateWhatsapp } from "@/types/api";

const TAMANHO_MAXIMO = 1000;

/** Edição dos textos das mensagens automáticas (PUT /whatsapp/templates/:tipo). */
export function Templates() {
  const lista = useApiQuery<{ templates: TemplateWhatsapp[] }>("whatsapp-templates", (signal) => api.get("/whatsapp/templates", { signal }));

  if (lista.error) return <ErroCarga erro={lista.error} onRetry={lista.reload} />;
  if (!lista.data) return <Carregando />;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {lista.data.templates.map((t) => (
        <EditorTemplate
          key={`${t.tipo}-${t.conteudo}`}
          template={t}
          onSalvo={(novo) => lista.setData({ templates: lista.data!.templates.map((x) => (x.tipo === novo.tipo ? novo : x)) })}
        />
      ))}
    </div>
  );
}

function EditorTemplate({ template, onSalvo }: { template: TemplateWhatsapp; onSalvo: (t: TemplateWhatsapp) => void }) {
  const [conteudo, setConteudo] = useState(template.conteudo);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const alterado = conteudo !== template.conteudo;

  function inserirVariavel(variavel: string) {
    const marcador = `{{${variavel}}}`;
    const el = campo.current;
    if (!el) {
      setConteudo((c) => c + marcador);
      return;
    }
    const inicio = el.selectionStart;
    const fim = el.selectionEnd;
    const novo = conteudo.slice(0, inicio) + marcador + conteudo.slice(fim);
    setConteudo(novo);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(inicio + marcador.length, inicio + marcador.length);
    });
  }

  async function salvar(valor: string | null) {
    setErro(null);
    if (valor !== null && valor.trim().length < 5) {
      setErro("Texto muito curto (mínimo 5 caracteres)");
      return;
    }
    setSalvando(true);
    try {
      const novo = await api.put<TemplateWhatsapp>(`/whatsapp/templates/${template.tipo}`, { conteudo: valor === null ? null : valor.trim() });
      toast.success(valor === null ? "Template padrão restaurado" : "Template salvo");
      onSalvo(novo);
    } catch (falha) {
      setErro(falha instanceof ApiError ? falha.descricao : mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {TIPO_MENSAGEM_LABEL[template.tipo]}
          <Badge variant={template.personalizado ? "default" : "secondary"}>{template.personalizado ? "Personalizado" : "Padrão"}</Badge>
        </CardTitle>
        {template.metaTemplate ? (
          <CardDescription>
            Na Meta Cloud API é usado o template aprovado <code>{template.metaTemplate.nome}</code> ({template.metaTemplate.idioma}); este texto vale fora dele.
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1">
          {template.variaveis.map((v) => (
            <Button key={v} type="button" variant="outline" size="xs" className="font-mono" onClick={() => inserirVariavel(v)}>
              {`{{${v}}}`}
            </Button>
          ))}
        </div>
        <Textarea ref={campo} rows={6} value={conteudo} maxLength={TAMANHO_MAXIMO} onChange={(e) => setConteudo(e.target.value)} aria-label={`Texto de ${TIPO_MENSAGEM_LABEL[template.tipo]}`} />
        <p className="text-right text-xs text-muted-foreground">
          {conteudo.length}/{TAMANHO_MAXIMO}
        </p>
        <div className="rounded-lg bg-emerald-50 p-3 text-sm whitespace-pre-wrap text-emerald-950">
          <p className="mb-1 text-xs font-medium text-emerald-800 uppercase">Exemplo com dados fictícios (texto salvo)</p>
          {template.exemplo}
        </div>
        {erro ? <p className="text-sm text-destructive">{erro}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {alterado ? (
            <Button type="button" variant="ghost" onClick={() => setConteudo(template.conteudo)}>
              Descartar
            </Button>
          ) : null}
          {template.personalizado ? (
            <Button type="button" variant="outline" disabled={salvando} onClick={() => salvar(null)}>
              <RotateCcw /> Restaurar padrão
            </Button>
          ) : null}
          <Button type="button" disabled={salvando || !alterado} onClick={() => salvar(conteudo)}>
            {salvando ? <Loader2 className="animate-spin" /> : <Save />}
            Salvar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
