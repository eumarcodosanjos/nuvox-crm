import { useRef, useState } from "react";
import { Campo, CampoMoeda, Secao, campo } from "./campos";
import { api } from "@/lib/api";
import { apenasDigitos, cnpjValido, formatarCnpj, type DadosCnpj } from "@/lib/contratos/cnpj";
import { escopoPadrao, itensDe, MODELOS, totais, type ChaveModelo, type DadosContrato, type ItemContrato } from "@/lib/contratos/modelos";
import { cn } from "@/lib/utils";

const reais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Parcelas do PDF com valor e data próprios. Vazio = o saldo é dividido em partes iguais. */
function ParcelasDiferentes({
  d,
  saldo,
  aoMudar,
  desabilitado,
}: {
  d: DadosContrato;
  saldo: number;
  aoMudar: (parte: Partial<DadosContrato>) => void;
  desabilitado?: boolean;
}) {
  const lista = d.parcelasCustomizadas ?? [];
  const salvar = (prox: { valor: number; vencimento: string }[]) => aoMudar({ parcelasCustomizadas: prox.length ? prox : undefined });
  const soma = lista.reduce((t, p) => t + p.valor, 0);
  return (
    <div className="flex flex-col gap-3 border border-borda bg-podio p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-tatame">Parcelas com valores diferentes</span>
        {!desabilitado && (
          <button
            type="button"
            className="min-h-11 px-2 text-xs font-semibold text-tatame hover:text-limao"
            onClick={() => salvar([...lista, { valor: 0, vencimento: d.principalPrimeiroVencimento }])}
          >
            + Parcela
          </button>
        )}
      </div>
      <p className="text-xs text-apoio">
        Sem parcelas aqui, o saldo de {reais(saldo)} é dividido em partes iguais. Com pelo menos uma parcela preenchida, o PDF usa estes valores e vencimentos.
      </p>
      {lista.map((p, i) => (
        <div key={`${lista.length}-${i}`} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <CampoMoeda rotulo={`Parcela ${i + 1}`} centavos={p.valor} desabilitado={desabilitado} aoMudar={(valor) => salvar(lista.map((item, j) => (j === i ? { ...item, valor } : item)))} />
          <Campo rotulo="Vencimento">
            <input
              type="date"
              className={campo}
              disabled={desabilitado}
              value={p.vencimento}
              onChange={(e) => e.target.value && salvar(lista.map((item, j) => (j === i ? { ...item, vencimento: e.target.value } : item)))}
            />
          </Campo>
          {!desabilitado && (
            <button type="button" className="min-h-11 px-2 text-xs font-semibold text-apoio hover:text-alerta" onClick={() => salvar(lista.filter((_, j) => j !== i))}>
              Remover
            </button>
          )}
        </div>
      ))}
      {lista.length > 0 && soma !== saldo && (
        <p className="text-xs text-alerta">A soma das parcelas ({reais(soma)}) é diferente do saldo ({reais(saldo)}).</p>
      )}
    </div>
  );
}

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
  // CNPJ completo e válido → busca a empresa na Receita e preenche o contratante.
  type Consulta = { estado: "buscando" } | { estado: "ok"; dados: DadosCnpj } | { estado: "erro"; msg: string } | null;
  const [consulta, setConsulta] = useState<Consulta>(null);
  const ultimoCnpj = useRef(apenasDigitos(d.contratanteCnpj)); // o CNPJ que já veio salvo não é buscado de novo

  async function buscarCnpj(digitos: string) {
    setConsulta({ estado: "buscando" });
    try {
      const r = await api<DadosCnpj>(`cnpj/${digitos}`);
      const unico = r.socios.length === 1 ? r.socios[0]! : null;
      aoMudar({
        contratanteNome: r.razaoSocial,
        ...(r.tipo ? { contratanteTipo: r.tipo } : {}),
        ...(r.endereco ? { contratanteEndereco: r.endereco } : {}),
        // Só com um único nome na Receita preenche o representante (e sem apagar o que já foi escrito).
        ...(unico && !d.representanteNome.trim() ? { representanteNome: unico.nome, ...(unico.cargo ? { representanteCargo: unico.cargo } : {}) } : {}),
      });
      setConsulta({ estado: "ok", dados: r });
    } catch (e) {
      ultimoCnpj.current = ""; // deixa tentar de novo
      setConsulta({ estado: "erro", msg: e instanceof Error ? e.message : "Não deu para consultar o CNPJ." });
    }
  }

  function aoDigitarCnpj(valor: string) {
    const formatado = formatarCnpj(valor);
    aoMudar({ contratanteCnpj: formatado });
    const digitos = apenasDigitos(formatado);
    if (digitos.length < 14) return setConsulta(null);
    if (digitos === ultimoCnpj.current) return;
    ultimoCnpj.current = digitos;
    if (!cnpjValido(digitos)) return setConsulta({ estado: "erro", msg: "CNPJ inválido: confira os números." });
    void buscarCnpj(digitos);
  }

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
          <Campo rotulo="CNPJ">
            <input
              className={cn(campo, "num")}
              inputMode="numeric"
              autoComplete="off"
              placeholder="00.000.000/0000-00"
              disabled={desabilitado}
              value={d.contratanteCnpj}
              onChange={(e) => aoDigitarCnpj(e.target.value)}
            />
          </Campo>
          {texto("contratanteTipo", "Tipo", { placeholder: "associação privada, empresa, órgão público…" })}
        </div>
        {consulta?.estado === "buscando" && (
          <p role="status" className="text-xs text-apoio">
            Buscando na Receita…
          </p>
        )}
        {consulta?.estado === "erro" && (
          <p role="alert" className="flex flex-wrap items-center gap-x-3 text-xs text-alerta">
            {consulta.msg}
            {cnpjValido(d.contratanteCnpj) && (
              <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={() => void buscarCnpj(apenasDigitos(d.contratanteCnpj))}>
                Tentar de novo
              </button>
            )}
          </p>
        )}
        {consulta?.estado === "ok" && (
          <div role="status" className="flex flex-col gap-1.5 border-l-2 border-limao px-3 text-xs text-apoio">
            <p>
              <strong className="text-tatame">{consulta.dados.razaoSocial}</strong>
              {consulta.dados.fantasia && ` (${consulta.dados.fantasia})`} · preenchido pela Receita ({consulta.dados.fonte}). Confira os acentos e o endereço.
            </p>
            {consulta.dados.situacao && !/^ativa$/i.test(consulta.dados.situacao) && (
              <p className="font-semibold text-alerta">Atenção: situação cadastral {consulta.dados.situacao}. Confirme antes de contratar.</p>
            )}
            {consulta.dados.socios.length > 0 && !(consulta.dados.socios.length === 1 && d.representanteNome === consulta.dados.socios[0]!.nome) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span>Representante, segundo a Receita:</span>
                {consulta.dados.socios.map((sc) => (
                  <button
                    key={sc.nome}
                    type="button"
                    className="min-h-11 border border-borda px-2.5 text-left font-semibold text-tatame hover:border-tatame"
                    onClick={() => aoMudar({ representanteNome: sc.nome, ...(sc.cargo ? { representanteCargo: sc.cargo } : {}) })}
                  >
                    {sc.nome}
                    {sc.cargo && <span className="font-normal text-apoio"> · {sc.cargo}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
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
            <CampoMoeda rotulo="Entrada" dica="Parte do valor paga de entrada. 0 = sem entrada." centavos={d.entradaValor ?? 0} aoMudar={(c) => aoMudar({ entradaValor: Math.min(c, tot.principal) })} desabilitado={desabilitado} />
            {(d.entradaValor ?? 0) > 0 && dataCampo("entradaData", "Data da entrada")}
            {(d.entradaValor ?? 0) > 0 && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-tatame">
                <input type="checkbox" disabled={desabilitado} checked={!!d.entradaPaga} onChange={(e) => aoMudar({ entradaPaga: e.target.checked })} />
                Entrada já paga
              </label>
            )}
            {numero("principalParcelas", "Nº de parcelas do saldo", 1, 60, { dica: "Usado quando não há parcelas com valor diferente." })}
            {dataCampo("principalPrimeiroVencimento", "Vencimento da 1ª parcela")}
          </div>
        )}
        {tot.principal > 0 && (
          <ParcelasDiferentes d={d} saldo={tot.principal - Math.min(d.entradaValor ?? 0, tot.principal)} aoMudar={aoMudar} desabilitado={desabilitado} />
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
