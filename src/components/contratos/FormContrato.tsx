import { Campo, CampoMoeda, Secao, campo } from "./campos";
import { escopoPadrao, itensDe, MODELOS, totais, type ChaveModelo, type DadosContrato, type ItemContrato } from "@/lib/contratos/modelos";
import { cn } from "@/lib/utils";

const ROTULO_PRINCIPAL: Record<ChaveModelo, { rotulo: string; dica: string }> = {
  sistemas: { rotulo: "Valor do projeto (desenvolvimento)", dica: "Total, dividido nas parcelas abaixo." },
  academia: { rotulo: "Valor da licença (plano anual)", dica: "Deixe 0 se for só mensalidade." },
  combat: { rotulo: "Valor da licença (anual ou por evento)", dica: "Deixe 0 se for só mensalidade." },
  govescolar: { rotulo: "Valor de implantação", dica: "Deixe 0 se não houver implantação." },
};

/** Campos do contrato. Não grava nada: quem usa decide quando salvar. */
export function FormContrato({
  chave,
  dados: d,
  aoMudar,
  desabilitado,
}: {
  chave: ChaveModelo;
  dados: DadosContrato;
  aoMudar: (parte: Partial<DadosContrato>) => void;
  desabilitado?: boolean;
}) {
  const texto = (k: keyof DadosContrato, rotulo: string, extra?: { dica?: string; className?: string; placeholder?: string }) => (
    <Campo rotulo={rotulo} dica={extra?.dica} className={extra?.className}>
      <input
        className={campo}
        disabled={desabilitado}
        value={String(d[k] ?? "")}
        placeholder={extra?.placeholder}
        onChange={(e) => aoMudar({ [k]: e.target.value } as Partial<DadosContrato>)}
      />
    </Campo>
  );
  const numero = (k: keyof DadosContrato, rotulo: string, min: number, max: number, extra?: { dica?: string }) => (
    <Campo rotulo={rotulo} dica={extra?.dica}>
      <input
        className={cn(campo, "num")}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        disabled={desabilitado}
        value={String(d[k] ?? "")}
        onChange={(e) => aoMudar({ [k]: e.target.value === "" ? min : Number(e.target.value) } as Partial<DadosContrato>)}
      />
    </Campo>
  );
  const dataCampo = (k: keyof DadosContrato, rotulo: string) => (
    <Campo rotulo={rotulo}>
      <input
        className={cn(campo, "num [color-scheme:dark]")}
        type="date"
        disabled={desabilitado}
        value={String(d[k] ?? "")}
        onChange={(e) => e.target.value && aoMudar({ [k]: e.target.value } as Partial<DadosContrato>)}
      />
    </Campo>
  );
  const sistemas = itensDe(chave, d);
  const tot = totais(chave, d);
  const faltam = (Object.keys(MODELOS) as ChaveModelo[]).filter((k) => !sistemas.some((i) => i.chave === k));
  /** Troca a lista de sistemas e mantém o total e o escopo principal em dia. */
  const mudarSistemas = (lista: ItemContrato[]) =>
    aoMudar({
      itens: lista,
      escopo: lista[0]?.escopo ?? d.escopo,
      principalValor: lista.reduce((t, i) => t + i.principalValor, 0),
      mensalidadeValor: lista.reduce((t, i) => t + i.mensalidadeValor, 0),
    });
  const mudarItem = (k: ChaveModelo, parte: Partial<ItemContrato>) => mudarSistemas(sistemas.map((i) => (i.chave === k ? { ...i, ...parte } : i)));

  return (
    <div className="flex flex-col gap-3">
      <Secao titulo="Contratante">
        {texto("contratanteNome", "Nome / razão social")}
        <div className="grid gap-3 sm:grid-cols-2">
          {texto("contratanteCnpj", "CNPJ", { placeholder: "00.000.000/0000-00" })}
          {texto("contratanteTipo", "Tipo", { placeholder: "associação privada, empresa, órgão público…" })}
        </div>
        {texto("contratanteEndereco", "Endereço da sede", { placeholder: "Rua, nº, bairro, cidade/UF, CEP" })}
        <div className="grid gap-3 sm:grid-cols-2">
          {texto("representanteNome", "Representante legal")}
          {texto("representanteCargo", "Cargo")}
        </div>
      </Secao>

      <Secao titulo={sistemas.length > 1 ? "Sistemas e valores" : "Valores"}>
        {sistemas.map((it) => {
          const r = ROTULO_PRINCIPAL[it.chave];
          return (
            <div key={it.chave} className="flex flex-col gap-3 border border-borda bg-podio p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-tatame">{MODELOS[it.chave].produto}</span>
                {sistemas.length > 1 && !desabilitado && (
                  <button type="button" className="min-h-11 px-2 text-xs font-semibold text-apoio hover:text-alerta" onClick={() => mudarSistemas(sistemas.filter((x) => x.chave !== it.chave))}>
                    Remover
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <CampoMoeda rotulo={r.rotulo} dica={r.dica} centavos={it.principalValor} aoMudar={(c) => mudarItem(it.chave, { principalValor: c })} desabilitado={desabilitado} />
                <CampoMoeda rotulo={it.chave === "sistemas" ? "Mensalidade de manutenção" : "Mensalidade"} dica="Deixe 0 se não houver." centavos={it.mensalidadeValor} aoMudar={(c) => mudarItem(it.chave, { mensalidadeValor: c })} desabilitado={desabilitado} />
              </div>
              <Campo rotulo="Módulos incluídos (um por linha)">
                <textarea
                  className={cn(campo, "resize-y py-2.5")}
                  rows={5}
                  disabled={desabilitado}
                  value={it.escopo.join("\n")}
                  onChange={(e) => mudarItem(it.chave, { escopo: e.target.value.split("\n") })}
                />
              </Campo>
            </div>
          );
        })}
        {!desabilitado && faltam.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="rotulo">Incluir outro sistema neste contrato</span>
            <div className="flex flex-wrap gap-2">
              {faltam.map((k) => (
                <button key={k} type="button" className="min-h-11 border border-borda px-3 text-xs font-semibold text-tatame hover:border-tatame" onClick={() => mudarSistemas([...sistemas, { chave: k, escopo: escopoPadrao(k), principalValor: 0, mensalidadeValor: 0 }])}>
                  + {MODELOS[k].produto}
                </button>
              ))}
            </div>
          </div>
        )}
        {sistemas.length > 1 && (
          <p className="num text-xs text-apoio">
            Total: {tot.principal ? (tot.principal / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "R$ 0,00"} de projeto ou licença
            {" · "}
            {(tot.mensal / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}/mês
          </p>
        )}
        {tot.principal > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {numero("principalParcelas", "Nº de parcelas", 1, 60)}
            {dataCampo("principalPrimeiroVencimento", "Vencimento da 1ª parcela")}
          </div>
        )}
        {tot.mensal > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {dataCampo("mensalidadeInicio", "Começa a cobrar em")}
            {numero("mensalidadeDia", "Dia do vencimento", 1, 28)}
          </div>
        )}
        <Campo rotulo="Observação sobre o preço" dica="Aparece no fim da cláusula de preço (ex.: valor já pago).">
          <textarea className={cn(campo, "resize-y py-2.5")} rows={2} disabled={desabilitado} value={d.observacaoPreco} onChange={(e) => aoMudar({ observacaoPreco: e.target.value })} />
        </Campo>
      </Secao>

      <Secao titulo="Prazo e rescisão">
        <div className="grid gap-3 sm:grid-cols-2">
          {numero("periodoMinimoMeses", "Período mínimo (meses)", 0, 120, { dica: "0 = sem período mínimo." })}
          {numero("avisoPrevioDias", "Aviso prévio (dias)", 1, 365)}
          {numero("multaRescisoriaPct", "Multa por rescisão antecipada (%)", 0, 100, { dica: "0 = sem multa." })}
          <label className="flex min-h-11 items-center gap-2.5 self-end text-sm text-tatame">
            <input type="checkbox" className="size-5 accent-[#D4FF3D]" disabled={desabilitado} checked={d.reajusteIpca} onChange={(e) => aoMudar({ reajusteIpca: e.target.checked })} />
            Reajuste anual pelo IPCA
          </label>
        </div>
      </Secao>

      <Secao titulo="Textos adicionais">
        {(chave !== "sistemas" || sistemas.length > 1) && texto("objetoComplemento", "Complemento do objeto", { dica: "Ex.: para o evento Copa Sul, a realizar-se em 12/03/2027.", placeholder: "opcional" })}
        <Campo rotulo="Cláusulas adicionais" dica="Um parágrafo por linha. Entram numa cláusula própria, antes do foro.">
          <textarea className={cn(campo, "resize-y py-2.5")} rows={3} disabled={desabilitado} value={d.clausulasExtras} onChange={(e) => aoMudar({ clausulasExtras: e.target.value })} />
        </Campo>
      </Secao>

      {sistemas.some((i) => i.chave === "govescolar") && (
        <Secao titulo="Órgão público">
          {texto("processo", "Nº do processo administrativo")}
          {texto("fundamentoLegal", "Fundamento legal da contratação")}
          {texto("dotacao", "Dotação orçamentária")}
        </Secao>
      )}

      <Secao titulo="Assinatura e foro">
        <div className="grid gap-3 sm:grid-cols-2">
          {dataCampo("dataContrato", "Data do contrato")}
          {texto("localContrato", "Local")}
        </div>
        {texto("foro", "Foro")}
        <label className="flex min-h-11 items-center gap-2.5 text-sm text-tatame">
          <input type="checkbox" className="size-5 accent-[#D4FF3D]" disabled={desabilitado} checked={d.testemunhas} onChange={(e) => aoMudar({ testemunhas: e.target.checked })} />
          Incluir duas testemunhas
        </label>
      </Secao>

      <Secao titulo="Atraso (avançado)" aberta={false}>
        <div className="grid gap-3 sm:grid-cols-2">
          {numero("multaMoraPct", "Multa por atraso (%)", 0, 100)}
          {numero("jurosMesPct", "Juros ao mês (%)", 0, 100)}
          {numero("suspensaoDias", "Suspensão após (dias de atraso)", 1, 365)}
          {numero("rescisaoAtrasoDias", "Rescisão após (dias de atraso)", 1, 365)}
        </div>
      </Secao>

      <p className="text-xs text-apoio">Modelo: {MODELOS[chave].produto} · {MODELOS[chave].nome}</p>
    </div>
  );
}
