"use client";

import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { centavosParaTexto, mascaraCodigoPostal, mascaraDocumento, mascaraTelefone, textoParaCentavos } from "@/lib/formatters";
import { PAISES, REGIOES } from "@/lib/regional";
import { cn } from "@/lib/utils";
import type { Pais, TipoDocumento } from "@/types/api";

type InputBase = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type">;

/** Valor monetário digitado em reais/euros e devolvido em centavos (inteiro). */
export function MoneyInput({
  valor,
  onChange,
  simbolo,
  className,
  ...props
}: InputBase & { valor: number | null; onChange: (centavos: number | null) => void; simbolo: string }) {
  const [texto, setTexto] = useState(centavosParaTexto(valor));
  const [valorAnterior, setValorAnterior] = useState(valor);

  // Sincroniza quando o valor muda de fora (ex.: "preencher restante"), sem effect
  if (valor !== valorAnterior) {
    setValorAnterior(valor);
    if (textoParaCentavos(texto) !== valor) setTexto(centavosParaTexto(valor));
  }

  return (
    <div className={cn("relative", className)}>
      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">{simbolo}</span>
      <Input
        {...props}
        inputMode="decimal"
        className="pl-9 tabular-nums"
        value={texto}
        onChange={(e) => {
          const novo = e.target.value.replace(/[^\d.,\s]/g, "");
          setTexto(novo);
          onChange(textoParaCentavos(novo));
        }}
        onBlur={(e) => {
          const centavos = textoParaCentavos(texto);
          setTexto(centavosParaTexto(centavos));
          props.onBlur?.(e);
        }}
      />
    </div>
  );
}

/** Seletor de país (+55 / +351) + número com máscara nacional. */
export function TelefoneInput({
  pais,
  onPaisChange,
  numero,
  onNumeroChange,
  id,
  invalido,
  disabled,
}: {
  pais: Pais;
  onPaisChange?: (pais: Pais) => void;
  numero: string;
  onNumeroChange: (numero: string) => void;
  id?: string;
  invalido?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <Select value={pais} onValueChange={(v) => onPaisChange?.(v as Pais)} disabled={disabled || !onPaisChange}>
        <SelectTrigger className="w-28 shrink-0" aria-label="Código do país">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAISES.map((p) => (
            <SelectItem key={p} value={p}>
              {REGIOES[p].bandeira} {REGIOES[p].codigoDiscagem}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder={REGIOES[pais].placeholderTelefone}
        value={numero}
        aria-invalid={invalido || undefined}
        disabled={disabled}
        onChange={(e) => onNumeroChange(mascaraTelefone(e.target.value, pais))}
      />
    </div>
  );
}

export function DocumentoInput({
  pais,
  tipo,
  valor,
  onChange,
  ...props
}: InputBase & { pais: Pais; tipo?: TipoDocumento | null; valor: string; onChange: (valor: string) => void }) {
  return (
    <Input
      {...props}
      autoComplete="off"
      placeholder={tipo === "CPF" ? "000.000.000-00" : REGIOES[pais].placeholderDocumento}
      value={valor}
      onChange={(e) => onChange(mascaraDocumento(pais, e.target.value, tipo))}
    />
  );
}

export function CodigoPostalInput({ pais, valor, onChange, ...props }: InputBase & { pais: Pais; valor: string; onChange: (valor: string) => void }) {
  return (
    <Input
      {...props}
      inputMode="numeric"
      autoComplete="postal-code"
      placeholder={REGIOES[pais].placeholderCodigoPostal}
      value={valor}
      onChange={(e) => onChange(mascaraCodigoPostal(pais, e.target.value))}
    />
  );
}

/** Inteiro não negativo (quantidades, dias, visitas). */
export function InteiroInput({
  valor,
  onChange,
  min = 0,
  ...props
}: InputBase & { valor: number | null; onChange: (valor: number | null) => void; min?: number }) {
  return (
    <Input
      {...props}
      inputMode="numeric"
      className={cn("tabular-nums", props.className)}
      value={valor === null ? "" : String(valor)}
      onChange={(e) => {
        const digitos = e.target.value.replace(/\D/g, "");
        onChange(digitos === "" ? null : Math.max(min, Number(digitos)));
      }}
    />
  );
}

/** Percentual com até 2 casas, devolvido em pontos-base (12,5% → 1250). */
export function PercentualInput({
  valorBp,
  onChange,
  ...props
}: InputBase & { valorBp: number | null; onChange: (bp: number | null) => void }) {
  const [texto, setTexto] = useState(valorBp === null ? "" : String(valorBp / 100).replace(".", ","));
  return (
    <div className="relative">
      <Input
        {...props}
        inputMode="decimal"
        className="pr-8 tabular-nums"
        value={texto}
        onChange={(e) => {
          const novo = e.target.value.replace(/[^\d,.]/g, "");
          setTexto(novo);
          const numero = Number(novo.replace(",", "."));
          onChange(novo === "" || Number.isNaN(numero) ? null : Math.round(numero * 100));
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">%</span>
    </div>
  );
}
