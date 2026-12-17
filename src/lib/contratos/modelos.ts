/**
 * Modelos de contrato da Nuvox, um por produto.
 *
 * O modelo "Sistemas" é o contrato da Federação de Karatê do Maranhão (cláusulas redigidas pelo jurídico da Nuvox),
 * com os dados do cliente, valores, datas e a tabela de parcelas calculados. Os de Academia, Combat e GovEscolar
 * seguem a mesma estrutura, adaptados a licenciamento de uso (SaaS). Esses três são MINUTAS: precisam de revisão
 * jurídica antes do primeiro uso (o GovEscolar, por ser órgão público, mais ainda).
 */
import { moedaBR, moedaComExtenso, numeroComExtenso, inteiroExtenso } from "./extenso";

export type ChaveModelo = "sistemas" | "academia" | "combat" | "govescolar";

export const MODELOS: Record<ChaveModelo, { nome: string; produto: string; minuta: boolean }> = {
  sistemas: { nome: "Desenvolvimento, licenciamento e manutenção", produto: "Nuvox Sistemas", minuta: false },
  academia: { nome: "Licenciamento de uso (SaaS)", produto: "Nuvox Academia", minuta: true },
  combat: { nome: "Licenciamento de uso (SaaS)", produto: "Nuvox Combat", minuta: true },
  govescolar: { nome: "Licenciamento de uso, órgão público", produto: "GovEscolar", minuta: true },
};

/** Quem presta o serviço. Fixo por enquanto. */
export const PRESTADOR = {
  nome: "40.463.090 MARCO ANTONIO LEITE RODRIGUES DOS ANJOS - ME",
  fantasia: "Nuvox.Co",
  tipo: "empresário individual",
  cnpj: "40.463.090/0001-71",
  endereco: "Rua dos Estudantes, nº 173, bairro Efapi, Chapecó/SC, CEP 89809-538",
  representante: "Marco Antonio Leite Rodrigues dos Anjos",
};

/** Um sistema dentro do contrato: seus módulos e seus valores. */
export interface ItemContrato {
  chave: ChaveModelo;
  escopo: string[];
  principalValor: number;
  mensalidadeValor: number;
}

export interface DadosContrato {
  /** Sistemas do contrato (1 ou mais). Contratos antigos não têm: valem os campos soltos abaixo. */
  itens?: ItemContrato[];
  // Contratante
  contratanteNome: string;
  contratanteTipo: string;
  contratanteCnpj: string;
  contratanteEndereco: string;
  representanteNome: string;
  representanteCargo: string;
  // Valores (em centavos). "Principal" = projeto, licença do ano ou implantação; pode ser 0.
  principalValor: number;
  principalParcelas: number;
  principalPrimeiroVencimento: string; // AAAA-MM-DD
  /**
   * Parcelas do saldo com valor e vencimento próprios.
   * Ausente ou vazia: o saldo é dividido em `principalParcelas` partes iguais
   * (a última fica com o resto), mês a mês a partir do primeiro vencimento.
   */
  parcelasCustomizadas?: ParcelaCronograma[];
  /** Parte do principal paga (ou a pagar) como entrada, em centavos; o saldo vai nas parcelas. 0 = sem entrada. */
  entradaValor: number;
  entradaData: string; // AAAA-MM-DD
  entradaPaga: boolean;
  mensalidadeValor: number;
  mensalidadeInicio: string; // AAAA-MM-DD
  mensalidadeDia: number;
  // Prazo
  periodoMinimoMeses: number; // 0 = sem período mínimo
  multaRescisoriaPct: number; // 0 = sem multa
  avisoPrevioDias: number;
  reajusteIpca: boolean;
  // Atraso
  multaMoraPct: number;
  jurosMesPct: number;
  suspensaoDias: number;
  rescisaoAtrasoDias: number;
  // Texto
  objetoComplemento: string; // ex.: "para o evento Copa Sul, a realizar-se em 12/03/2027"
  escopo: string[];
  observacaoPreco: string;
  clausulasExtras: string;
  // Órgão público (GovEscolar)
  processo: string;
  fundamentoLegal: string;
  dotacao: string;
  // Fecho
  dataContrato: string; // AAAA-MM-DD
  localContrato: string;
  foro: string;
  testemunhas: boolean;
}

/** "A, B e C". */
export const listaE = (nomes: string[]) => (nomes.length < 2 ? (nomes[0] ?? "") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`);

/** Sistemas do contrato: a lista nova ou, nos contratos antigos, um só montado dos campos soltos. */
export function itensDe(chave: ChaveModelo, d: DadosContrato): ItemContrato[] {
  return d.itens?.length ? d.itens : [{ chave, escopo: d.escopo, principalValor: d.principalValor, mensalidadeValor: d.mensalidadeValor }];
}

/** Valor total do contrato: a soma dos sistemas. */
export function totais(chave: ChaveModelo, d: DadosContrato) {
  const itens = itensDe(chave, d);
  return { principal: itens.reduce((t, i) => t + i.principalValor, 0), mensal: itens.reduce((t, i) => t + i.mensalidadeValor, 0) };
}

export const escopoPadrao = (chave: ChaveModelo) => [...ESCOPO_PADRAO[chave]];

export type Bloco =
  | { tipo: "p"; texto: string }
  | { tipo: "lista"; itens: string[] }
  | { tipo: "tabela"; cabecalho: string[]; linhas: string[][] };

export interface ClausulaDoc {
  titulo: string;
  blocos: Bloco[];
}

export interface DocumentoContrato {
  titulo: string;
  subtitulo: string;
  abertura: string;
  partes: { rotulo: string; texto: string }[];
  clausulas: ClausulaDoc[];
  fecho: string;
  dataLocal: string;
  assinaturas: { nome: string; doc: string; papel: string }[];
  testemunhas: boolean;
  /** Avisos para quem preenche (campos em [colchetes], minuta). */
  avisos: string[];
}

/* ── Datas ─────────────────────────────────────────────────────── */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function partes(iso: string): [number, number, number] {
  const [a, m, d] = iso.split("-").map(Number) as [number, number, number];
  return [a, m, d];
}
export const dataValida = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso));
export function fmtData(iso: string): string {
  if (!dataValida(iso)) return "[data]";
  const [a, m, d] = partes(iso);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${a}`;
}
export function dataExtenso(iso: string): string {
  if (!dataValida(iso)) return "[data]";
  const [a, m, d] = partes(iso);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}
export function mesAno(iso: string): string {
  if (!dataValida(iso)) return "[mês/ano]";
  const [a, m] = partes(iso);
  return `${MESES[m - 1]} de ${a}`;
}
/** Soma meses mantendo o dia (ou o último dia do mês, se ele não existir). */
export function addMeses(iso: string, n: number): string {
  const [a, m, d] = partes(iso);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth(), Math.min(d, ultimo))).toISOString().slice(0, 10);
}
export function diaAnterior(iso: string): string {
  const [a, m, d] = partes(iso);
  return new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
}

const pct = (n: number) => `${n}% (${Number.isInteger(n) ? inteiroExtenso(n) : String(n).replace(".", ",")} por cento)`;
const dias = (n: number) => numeroComExtenso(n);

/* ── Parcelas e cronograma ─────────────────────────────────────── */

export function parcelasPrincipal(total: number, n: number): number[] {
  if (n <= 0 || total <= 0) return [];
  const base = Math.floor(total / n);
  const lista = Array<number>(n).fill(base);
  lista[n - 1] = total - base * (n - 1);
  return lista;
}

/** Entrada válida (nunca maior que o total). */
export const entradaDe = (d: DadosContrato) => Math.min(Math.max(d.entradaValor ?? 0, 0), d.principalValor);

function textoEntrada(d: DadosContrato): string {
  const e = entradaDe(d);
  if (e <= 0) return "";
  return `${moedaComExtenso(e)} ${d.entradaPaga ? `já pagos a título de entrada, com quitação em ${fmtData(d.entradaData)}` : `a título de entrada, com vencimento em ${fmtData(d.entradaData)}`}`;
}

/** Número de parcelas (feminino): 2 (duas), 21 (vinte e uma). */
const nParcelas = (n: number) => numeroComExtenso(n).replace(/\bdois\b/g, "duas").replace(/\bum\b/g, "uma");

/** Uma parcela do saldo: valor em centavos e vencimento AAAA-MM-DD. */
export interface ParcelaCronograma {
  valor: number;
  vencimento: string;
}

/**
 * Cronograma do saldo. Com `parcelasCustomizadas` preenchidas, usa esses valores e datas.
 * Sem elas, divide o saldo em partes iguais (a última absorve o resto dos centavos).
 */
export function parcelasDoContrato(d: DadosContrato): ParcelaCronograma[] {
  const custom = (d.parcelasCustomizadas ?? []).filter((p) => p.valor > 0 && dataValida(p.vencimento));
  if (custom.length) {
    return custom
      .map((p) => ({ valor: Math.round(p.valor), vencimento: p.vencimento }))
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.valor - b.valor);
  }
  const saldo = d.principalValor - entradaDe(d);
  return parcelasPrincipal(saldo, d.principalParcelas).map((valor, i) => ({
    valor,
    vencimento: addMeses(d.principalPrimeiroVencimento, i),
  }));
}

function textoParcelas(d: DadosContrato, lista: ParcelaCronograma[]): string {
  const entrada = textoEntrada(d);
  if (entrada) {
    if (!lista.length) return `sendo ${entrada}, sem saldo a pagar`;
    return `sendo ${entrada}, e o saldo de ${moedaComExtenso(d.principalValor - entradaDe(d))} ${textoParcelas({ ...d, entradaValor: 0 }, lista)}`;
  }
  if (lista.length === 1) return `em parcela única, com vencimento em ${fmtData(lista[0]!.vencimento)}`;
  const valores = lista.map((p) => p.valor);
  if (valores.every((v) => v === valores[0])) return `dividido em ${nParcelas(lista.length)} parcelas de ${moedaComExtenso(valores[0]!)}`;
  if (valores.slice(0, -1).every((v) => v === valores[0])) {
    return `dividido em ${nParcelas(lista.length)} parcelas, sendo ${nParcelas(lista.length - 1)} de ${moedaComExtenso(valores[0]!)} e a última de ${moedaComExtenso(valores[valores.length - 1]!)}`;
  }
  return `dividido em ${nParcelas(lista.length)} parcelas de valores distintos, conforme o cronograma`;
}

function cronograma(d: DadosContrato, rotuloPrincipal: string, rotuloMensal: string): { cabecalho: string[]; linhas: string[][] } {
  const lista = parcelasDoContrato(d);
  const linhas: string[][] = [];
  const temMensal = d.mensalidadeValor > 0;
  if (entradaDe(d) > 0) linhas.push([fmtData(d.entradaData), moedaBR(entradaDe(d)), "—", d.entradaPaga ? "Entrada paga" : "Entrada"]);
  lista.forEach((p, i) => {
    const mensal = temMensal && p.vencimento >= d.mensalidadeInicio;
    linhas.push([
      fmtData(p.vencimento),
      moedaBR(p.valor),
      temMensal ? (mensal ? moedaBR(d.mensalidadeValor) : "Isenta") : "—",
      mensal ? `Total de ${moedaBR(p.valor + d.mensalidadeValor)}` : `${i + 1}ª parcela`,
    ]);
  });
  if (temMensal) {
    const ultima = lista.length ? lista[lista.length - 1]!.vencimento : null;
    const proxima = ultima ? addMeses(ultima, 1) : d.mensalidadeInicio;
    const inicio = proxima > d.mensalidadeInicio ? proxima : d.mensalidadeInicio;
    linhas.push([`A partir de ${fmtData(inicio)}`, lista.length ? "Quitado" : "—", moedaBR(d.mensalidadeValor), "Cobrança mensal continuada"]);
  }
  return { cabecalho: ["Data", rotuloPrincipal, rotuloMensal, "Situação ou composição"], linhas };
}

/* ── Textos que mudam com o produto ────────────────────────────── */

const ESCOPO_PADRAO: Record<ChaveModelo, string[]> = {
  sistemas: [
    "gestão de competições e de seus cadastros operacionais;",
    "gestão da federação e de seus registros administrativos;",
    "gestão de filiados, entidades, usuários e respectivos dados cadastrais;",
    "emissão e consulta de carteirinha digital; e",
    "painel administrativo, controle de acesso e funcionalidades auxiliares necessárias à operação dos módulos acima.",
  ],
  academia: [
    "cadastro de alunos, turmas e responsáveis;",
    "controle de presença (chamada) por QR Code ou toque;",
    "graduações e exames de faixa, com apuração de aptidão por presença e tempo de faixa;",
    "controle financeiro de mensalidades, com lembretes automáticos por WhatsApp;",
    "carteirinha digital com QR Code;",
    "aplicativo para alunos e responsáveis acompanharem a evolução; e",
    "painel administrativo e controle de acesso.",
  ],
  combat: [
    "inscrições online de atletas e equipes, com tabela de preços por prazo;",
    "montagem e sorteio de chaves de kata e kumite;",
    "placar ao vivo, inclusive em televisão, e publicação de resultados e pódio;",
    "página pública do evento, com QR Code;",
    "operação em modo local quando não houver internet; e",
    "painel administrativo da competição.",
  ],
  govescolar: ["[listar aqui os módulos do GovEscolar efetivamente contratados]"],
};

const DECISOES: Record<ChaveModelo, string> = {
  sistemas: "decisões esportivas ou administrativas",
  academia: "decisões pedagógicas, esportivas, financeiras ou administrativas",
  combat: "decisões esportivas ou de organização do evento",
  govescolar: "decisões administrativas, pedagógicas ou de gestão da rede de ensino",
};

const PRINCIPAL: Record<ChaveModelo, { descricao: string; rotulo: string }> = {
  sistemas: { descricao: "desenvolvimento do projeto", rotulo: "Projeto" },
  academia: { descricao: "licenciamento de uso do sistema", rotulo: "Licença" },
  combat: { descricao: "licenciamento de uso da plataforma", rotulo: "Licença" },
  govescolar: { descricao: "implantação e configuração do sistema", rotulo: "Implantação" },
};

/** Dados iniciais de cada modelo (o que a pessoa vê ao abrir um contrato novo). */
export function dadosPadrao(chave: ChaveModelo, hoje = new Date().toISOString().slice(0, 10)): DadosContrato {
  const primeiroDe = addMeses(hoje, 1);
  return {
    contratanteNome: "",
    contratanteTipo: chave === "govescolar" ? "órgão público" : chave === "sistemas" ? "associação privada" : "pessoa jurídica",
    contratanteCnpj: "",
    contratanteEndereco: "",
    representanteNome: "",
    representanteCargo: chave === "sistemas" ? "Presidente" : chave === "govescolar" ? "Secretário(a) de Educação" : "Sócio-administrador",
    principalValor: 0,
    principalParcelas: 1,
    principalPrimeiroVencimento: hoje,
    entradaValor: 0,
    entradaData: hoje,
    entradaPaga: false,
    mensalidadeValor: 0,
    mensalidadeInicio: primeiroDe,
    mensalidadeDia: Number(primeiroDe.slice(8, 10)),
    periodoMinimoMeses: chave === "academia" ? 0 : 12,
    multaRescisoriaPct: chave === "sistemas" ? 80 : 0,
    avisoPrevioDias: 30,
    reajusteIpca: true,
    multaMoraPct: 2,
    jurosMesPct: 1,
    suspensaoDias: 10,
    rescisaoAtrasoDias: 30,
    objetoComplemento: "",
    escopo: [...ESCOPO_PADRAO[chave]],
    observacaoPreco: "",
    clausulasExtras: "",
    processo: chave === "govescolar" ? "[nº do processo administrativo]" : "",
    fundamentoLegal: chave === "govescolar" ? "[fundamento legal da contratação]" : "",
    dotacao: chave === "govescolar" ? "[dotação orçamentária]" : "",
    dataContrato: hoje,
    localContrato: "Chapecó/SC",
    foro: chave === "govescolar" ? "[comarca do foro]" : "Comarca de Chapecó, Estado de Santa Catarina",
    testemunhas: true,
  };
}

/* ── Geração ───────────────────────────────────────────────────── */

type IdClausula =
  | "objeto" | "execucao" | "preco" | "manutencao" | "suporte" | "inadimplencia" | "pi" | "lgpd"
  | "sigilo" | "resp" | "publico" | "vigencia" | "gerais" | "foro" | "extras";

const ORDEM: Record<ChaveModelo, IdClausula[]> = {
  sistemas: ["objeto", "execucao", "preco", "manutencao", "inadimplencia", "pi", "lgpd", "sigilo", "resp", "vigencia", "gerais", "foro"],
  academia: ["objeto", "preco", "suporte", "inadimplencia", "pi", "lgpd", "sigilo", "resp", "vigencia", "gerais", "foro"],
  combat: ["objeto", "preco", "suporte", "inadimplencia", "pi", "lgpd", "sigilo", "resp", "vigencia", "gerais", "foro"],
  govescolar: ["objeto", "preco", "suporte", "inadimplencia", "pi", "lgpd", "sigilo", "resp", "publico", "vigencia", "gerais", "foro"],
};

export function gerarContrato(chave: ChaveModelo, dados: DadosContrato): DocumentoContrato {
  const sistemas = itensDe(chave, dados);
  const multi = sistemas.length > 1;
  const chaves = sistemas.map((i) => i.chave);
  const tot = totais(chave, dados);
  // De agora em diante, os valores do contrato são os totais (a soma dos sistemas).
  const d: DadosContrato = { ...dados, principalValor: tot.principal, mensalidadeValor: tot.mensal };
  const dev = chaves.includes("sistemas");
  const base: ChaveModelo = dev ? "sistemas" : chaves.includes("govescolar") ? "govescolar" : (chaves[0] ?? chave);
  const ids: IdClausula[] = [...ORDEM[base]];
  if (d.clausulasExtras.trim()) ids.splice(ids.indexOf("foro"), 0, "extras");
  const num = (id: IdClausula) => ids.indexOf(id) + 1;
  const produto = listaE(chaves.map((k) => MODELOS[k].produto));
  const lista = parcelasDoContrato(d);
  const temPrincipal = d.principalValor > 0;
  const temMensal = d.mensalidadeValor > 0;
  const fimMinimo = d.periodoMinimoMeses > 0 ? diaAnterior(addMeses(d.mensalidadeInicio, d.periodoMinimoMeses)) : "";
  /** Numera os itens de uma cláusula: "N.1 texto", "N.2 texto"... */
  const itens = (id: IdClausula, textos: (string | null | false)[]): Bloco[] =>
    textos
      .filter((t): t is string => !!t)
      .map((t, i) => ({ tipo: "p", texto: `${num(id)}.${i + 1}${i === 0 ? "." : ""} ${t}` }));

  /** Objeto de um contrato com mais de um sistema: cada um com seus módulos. */
  const objetoMultiplo = (): ClausulaDoc => {
    const blocos: Bloco[] = [];
    let n = 0;
    const p = (texto: string) => blocos.push({ tipo: "p", texto: `${num("objeto")}.${++n}${n === 1 ? "." : ""} ${texto}` });
    const compl = d.objetoComplemento.trim() ? `, ${d.objetoComplemento.trim().replace(/\.$/, "")}` : "";
    p(
      dev
        ? `Objeto. O PRESTADOR fornecerá à CONTRATANTE os sistemas indicados abaixo${compl}: o ${MODELOS.sistemas.produto}, por desenvolvimento, licenciamento e manutenção, e os demais, por licenciamento de uso e suporte, conforme o escopo, os valores e as condições deste documento.`
        : `Objeto. O PRESTADOR licencia à CONTRATANTE o uso dos sistemas indicados abaixo${compl}, com acesso pela internet e para as atividades da CONTRATANTE, conforme o escopo, os valores e as condições deste documento.`,
    );
    for (const it of sistemas) {
      blocos.push({ tipo: "p", texto: `${num("objeto")}.${++n}. ${MODELOS[it.chave].produto}. ${it.chave === "sistemas" ? "O escopo inicial compreende" : "O sistema compreende"} os seguintes módulos e núcleos funcionais:` });
      blocos.push({ tipo: "lista", itens: it.escopo.filter((x) => x.trim()) });
    }
    if (dev) p("O detalhamento de telas, fluxos, campos, regras e prioridades do sistema em desenvolvimento será validado entre as partes por escrito, inclusive por e-mail ou aplicativo de mensagens.");
    blocos.push({ tipo: "p", texto: `${num("objeto")}.${++n} Funcionalidades que não estejam nos escopos acima, ou que não tenham sido expressamente aprovadas antes da contratação, serão consideradas evolução ou serviço adicional e dependerão de orçamento e aceite específicos.` });
    blocos.push({ tipo: "p", texto: `${num("objeto")}.${++n} Os sistemas são oferecidos com as limitações técnicas das ferramentas, integrações e serviços de terceiros utilizados, e podem ser atualizados pelo PRESTADOR para manter segurança, compatibilidade e qualidade.` });
    return { titulo: "OBJETO E ESCOPO", blocos };
  };

  const C: Record<IdClausula, () => ClausulaDoc> = {
    objeto: () => multi ? objetoMultiplo() : ({
      titulo: "OBJETO E ESCOPO",
      blocos: [
        ...itens("objeto", [
          dev
            ? "Objeto. O PRESTADOR desenvolverá e disponibilizará à CONTRATANTE uma solução digital de gerenciamento para federações esportivas, voltada à administração institucional e à gestão de competições."
            : `Objeto. O PRESTADOR licencia à CONTRATANTE o uso do sistema ${produto}${d.objetoComplemento.trim() ? `, ${d.objetoComplemento.trim().replace(/\.$/, "")}` : ""}, com acesso pela internet e para as atividades da CONTRATANTE, conforme o escopo, os valores e as condições deste documento.`,
          `${dev ? "O escopo inicial compreende" : "O sistema compreende"} os seguintes módulos e núcleos funcionais:`,
        ]),
        { tipo: "lista", itens: (sistemas[0]?.escopo ?? d.escopo).filter((x) => x.trim()) },
        ...(dev
          ? ([
              "O detalhamento de telas, fluxos, campos, regras e prioridades será validado entre as partes por escrito, inclusive por e-mail ou aplicativo de mensagens. Funcionalidades que não estejam relacionadas ao escopo acima nem tenham sido expressamente aprovadas antes da contratação serão consideradas evolução ou serviço adicional.",
              "O sistema será desenvolvido de acordo com requisitos razoavelmente informados pela CONTRATANTE e com as limitações técnicas das ferramentas, integrações e serviços de terceiros utilizados.",
            ].map((t, i) => ({ tipo: "p", texto: `${num("objeto")}.${i + 3} ${t}` })) as Bloco[])
          : ([
              `${num("objeto")}.3 Funcionalidades que não estejam no escopo acima serão consideradas evolução ou serviço adicional e dependerão de orçamento e aceite específicos.`,
              `${num("objeto")}.4 O sistema é oferecido com as limitações técnicas das ferramentas, integrações e serviços de terceiros utilizados, e pode ser atualizado pelo PRESTADOR para manter segurança, compatibilidade e qualidade.`,
            ].map((texto) => ({ tipo: "p", texto })) as Bloco[])),
      ],
    }),

    execucao: () => ({
      titulo: "EXECUÇÃO ENTREGA E ACEITE",
      blocos: itens("execucao", [
        "Cooperação. A CONTRATANTE fornecerá, em tempo hábil, informações, conteúdo, regras de negócio, acessos, identidade visual e validações indispensáveis ao projeto. Atrasos ou alterações decorrentes da falta desses elementos poderão repercutir no cronograma.",
        "As etapas e datas de entrega serão acompanhadas pelos canais de comunicação adotados pelas partes. O cronograma poderá ser ajustado de comum acordo, sem alteração automática do preço.",
        "Cada entrega será submetida à validação da CONTRATANTE. Eventuais inconformidades com o escopo deverão ser informadas de forma objetiva, com evidências, em até 7 (sete) dias corridos. Sem manifestação nesse prazo, ou havendo uso produtivo da entrega, esta será considerada aceita, ressalvados defeitos ocultos.",
        "Ajustes destinados a corrigir divergência entre a entrega e o escopo aprovado não terão custo adicional. Mudanças de escopo, novas integrações, relatórios, automações ou funcionalidades dependerão de orçamento e aceite específicos.",
      ]),
    }),

    preco: () => {
      const { descricao, rotulo } = multi
        ? { descricao: dev ? "desenvolvimento e licenciamento dos sistemas" : "licenciamento de uso dos sistemas", rotulo: "Valor" }
        : PRINCIPAL[chaves[0] ?? chave];
      const blocos: Bloco[] = [];
      let n = 0;
      const p = (texto: string) => blocos.push({ tipo: "p", texto: `${num("preco")}.${++n}${n === 1 ? "." : ""} ${texto}` });
      if (multi) {
        p("Composição. O preço de cada sistema é o seguinte:");
        blocos.push({
          tipo: "tabela",
          cabecalho: ["Sistema", "Projeto ou licença", "Mensalidade"],
          linhas: [
            ...sistemas.map((it) => [MODELOS[it.chave].produto, it.principalValor ? moedaBR(it.principalValor) : "—", it.mensalidadeValor ? moedaBR(it.mensalidadeValor) : "—"]),
            ["Total", tot.principal ? moedaBR(tot.principal) : "—", tot.mensal ? moedaBR(tot.mensal) : "—"],
          ],
        });
      }
      if (temPrincipal) {
        p(`${multi ? "Valor total" : dev ? "Desenvolvimento" : "Valor"}. Pelo ${descricao}, a CONTRATANTE pagará o valor total de ${moedaComExtenso(d.principalValor)}, ${textoParcelas(d, lista)}.`);
        if (lista.length > 1 || temMensal || entradaDe(d) > 0) {
          const t = cronograma(d, rotulo, dev ? "Manutenção" : "Mensalidade");
          blocos.push({ tipo: "tabela", cabecalho: t.cabecalho, linhas: t.linhas });
        }
      }
      if (!dev && temMensal) {
        p(`Mensalidade. Pelo licenciamento e suporte, a CONTRATANTE pagará ${moedaComExtenso(d.mensalidadeValor)} por mês, com vencimento no dia ${d.mensalidadeDia} de cada mês, a partir de ${fmtData(d.mensalidadeInicio)}.`);
      }
      if (!temPrincipal && !temMensal) p("Os valores serão definidos em proposta ou aditivo assinado pelas partes.");
      if (d.observacaoPreco.trim()) p(d.observacaoPreco.trim());
      p("Os pagamentos serão realizados por transferência, PIX ou outro meio indicado pelo PRESTADOR. O comprovante identificável valerá como recibo provisório, sem prejuízo da emissão do documento fiscal aplicável.");
      p("Custos de serviços de terceiros, como domínio, hospedagem, envio de mensagens, APIs, certificados, lojas de aplicativos ou meios de pagamento, não integram o preço acima, salvo se expressamente incluídos por escrito.");
      return { titulo: "PREÇO E CRONOGRAMA DE PAGAMENTO", blocos };
    },

    manutencao: () => {
      const antes = temMensal && temPrincipal && addMeses(d.principalPrimeiroVencimento, 0) < d.mensalidadeInicio;
      return {
        titulo: "MANUTENÇÃO E SUPORTE",
        blocos: itens("manutencao", [
          temMensal
            ? `Mensalidade. A manutenção${multi ? " e o suporte dos sistemas terão valor total" : " terá valor"} de ${moedaComExtenso(d.mensalidadeValor)} por mês${multi ? `, conforme a composição da Cláusula ${num("preco")}` : ""}.${antes ? ` Os vencimentos anteriores a ${mesAno(d.mensalidadeInicio)} são isentos.` : ""} A cobrança começa em ${mesAno(d.mensalidadeInicio)} e permanece mensalmente, com vencimento no dia ${d.mensalidadeDia} de cada mês. A contratação da manutenção observará o período mínimo previsto na Cláusula ${num("vigencia")}.`
            : "Mensalidade. A manutenção será cobrada nas condições definidas em proposta ou aditivo assinado pelas partes.",
          "A manutenção inclui correções de falhas reproduzíveis, atualizações técnicas de compatibilidade, acompanhamento básico do funcionamento e suporte remoto em horário comercial, conforme disponibilidade operacional do PRESTADOR.",
          "A manutenção não inclui novos módulos, reformulação de funcionalidades aprovadas, migração extraordinária de dados, atendimento presencial, produção de conteúdo, treinamento adicional, integrações novas nem correções causadas por terceiros, uso indevido ou alteração do sistema sem autorização.",
          "Demandas serão classificadas segundo impacto e complexidade. O PRESTADOR iniciará a análise em prazo razoável, sem garantia de solução imediata quando houver dependência de terceiros ou necessidade de desenvolvimento adicional.",
          d.reajusteIpca && temMensal && "O valor da manutenção poderá ser reajustado a cada 12 (doze) meses pelo IPCA, ou índice oficial que o substitua, contado do início da cobrança.",
        ]),
      };
    },

    suporte: () => ({
      titulo: "SUPORTE E ATUALIZAÇÕES",
      blocos: itens("suporte", [
        "Suporte. O suporte inclui correções de falhas reproduzíveis, atualizações técnicas de compatibilidade, acompanhamento básico do funcionamento e atendimento remoto em horário comercial, conforme disponibilidade operacional do PRESTADOR.",
        "O suporte não inclui novos módulos, reformulação de funcionalidades, migração extraordinária de dados, atendimento presencial, produção de conteúdo, treinamento adicional, integrações novas nem correções causadas por terceiros, uso indevido ou alteração do sistema sem autorização.",
        "Demandas serão classificadas segundo impacto e complexidade. O PRESTADOR iniciará a análise em prazo razoável, sem garantia de solução imediata quando houver dependência de terceiros ou necessidade de desenvolvimento adicional.",
        d.reajusteIpca && (temMensal || temPrincipal) && "Os valores poderão ser reajustados a cada 12 (doze) meses pelo IPCA, ou índice oficial que o substitua, contado do início da cobrança.",
      ]),
    }),

    inadimplencia: () => ({
      titulo: "INADIMPLEMENTO",
      blocos: itens("inadimplencia", [
        `Encargos. O pagamento realizado após o vencimento ficará sujeito a multa moratória de ${pct(d.multaMoraPct)}, juros de ${pct(d.jurosMesPct)} ao mês, calculados proporcionalmente aos dias de atraso, e correção monetária pelo IPCA.`,
        `Atraso superior a ${dias(d.suspensaoDias)} dias autoriza o PRESTADOR, mediante aviso, a suspender serviços de ${dev ? "manutenção, suporte, atualizações e " : "suporte, atualizações e "}acesso ao sistema, sem que isso caracterize descumprimento contratual. O restabelecimento ocorrerá após a regularização, observado prazo técnico razoável.`,
        `O atraso superior a ${dias(d.rescisaoAtrasoDias)} dias poderá ensejar rescisão por justa causa e cobrança dos valores vencidos, sem prejuízo das medidas cabíveis.`,
      ]),
    }),

    pi: () => ({
      titulo: "PROPRIEDADE INTELECTUAL E LICENÇA",
      blocos: itens("pi", [
        "Titularidade. O PRESTADOR permanece titular do código-fonte, arquitetura, bibliotecas, componentes, métodos, estruturas, rotinas e conhecimentos preexistentes ou desenvolvidos no projeto, inclusive dos elementos reutilizáveis da solução.",
        dev
          ? "Após a quitação integral do desenvolvimento, e enquanto a CONTRATANTE cumprir as obrigações deste contrato, o PRESTADOR concede licença de uso não exclusiva, intransferível e por prazo indeterminado do sistema para as atividades institucionais da CONTRATANTE."
          : "Enquanto este contrato estiver vigente e a CONTRATANTE cumprir as suas obrigações, o PRESTADOR concede licença de uso não exclusiva, intransferível e revogável do sistema para as atividades da CONTRATANTE.",
        "A licença não implica cessão do código-fonte nem autoriza revenda, sublicenciamento, cópia, engenharia reversa, distribuição, exploração comercial por terceiros ou remoção de avisos de autoria, salvo autorização escrita do PRESTADOR.",
        "Marcas, textos, imagens, regulamentos, bases e demais materiais fornecidos pela CONTRATANTE permanecem de sua titularidade ou de seus respectivos titulares. A CONTRATANTE declara possuir autorização para seu uso.",
      ]),
    }),

    lgpd: () => ({
      titulo: "DADOS SEGURANÇA E LGPD",
      blocos: itens("lgpd", [
        "Dados da CONTRATANTE. Os dados inseridos no sistema pela CONTRATANTE, seus filiados e usuários pertencem à CONTRATANTE ou aos respectivos titulares. O PRESTADOR poderá tratá-los apenas para executar este contrato, prestar suporte, garantir segurança e cumprir obrigações legais.",
        "Para fins da Lei nº 13.709/2018, a CONTRATANTE atuará como controladora dos dados pessoais tratados na operação do sistema e será responsável pelas bases legais, avisos de privacidade, direitos dos titulares e conteúdo coletado. O PRESTADOR atuará como operador, observando instruções lícitas da CONTRATANTE.",
        "O PRESTADOR adotará medidas técnicas e administrativas razoáveis de segurança compatíveis com a natureza da solução. Nenhum ambiente conectado à internet é absolutamente imune a incidentes, sobretudo quando dependente de infraestrutura ou credenciais de terceiros.",
        "As partes comunicarão uma à outra, sem demora indevida, incidente relevante de segurança relacionado ao objeto deste contrato e cooperarão nas providências cabíveis.",
        "Encerrado o contrato, a CONTRATANTE poderá solicitar exportação tecnicamente disponível de seus dados no prazo de 30 (trinta) dias. Após esse período, o PRESTADOR poderá eliminá-los, ressalvadas cópias exigidas por lei ou mantidas temporariamente em rotinas de backup.",
      ]),
    }),

    sigilo: () => ({
      titulo: "CONFIDENCIALIDADE",
      blocos: itens("sigilo", [
        "Sigilo. Cada parte manterá confidenciais as informações técnicas, comerciais, estratégicas, credenciais e dados não públicos recebidos da outra, utilizando-os somente para a execução deste contrato.",
        "A obrigação de confidencialidade não alcança informação comprovadamente pública, já conhecida de forma legítima, recebida licitamente de terceiro ou cuja divulgação seja exigida por lei ou autoridade competente.",
        "O dever de confidencialidade permanecerá vigente por 5 (cinco) anos após o término do contrato, sem prejuízo de proteção por prazo maior prevista em lei para segredo de negócio e dados pessoais.",
      ]),
    }),

    resp: () => ({
      titulo: "RESPONSABILIDADES E LIMITES",
      blocos: itens("resp", [
        "Responsabilidades da CONTRATANTE. Compete à CONTRATANTE manter a exatidão e licitude dos dados cadastrados, administrar seus usuários e permissões, proteger credenciais e utilizar o sistema conforme a lei, seus regulamentos e as orientações técnicas.",
        `O PRESTADOR não responderá por ${multi ? "decisões esportivas, pedagógicas ou administrativas" : DECISOES[chaves[0] ?? chave]} tomadas com base em dados incorretos, indisponibilidade de serviços de terceiros, falhas de internet, equipamentos da CONTRATANTE, uso indevido, força maior ou alterações não autorizadas.`,
        "Nenhuma das partes responderá por lucros cessantes, perda de chance ou danos indiretos, salvo dolo, violação de confidencialidade, infração de propriedade intelectual ou hipótese em que a limitação seja vedada por lei.",
        "Observadas as exceções legais e o item anterior, a responsabilidade total do PRESTADOR relacionada a este contrato ficará limitada ao total efetivamente pago pela CONTRATANTE nos 12 (doze) meses anteriores ao fato gerador.",
      ]),
    }),

    publico: () => ({
      titulo: "DISPOSIÇÕES PARA ÓRGÃO PÚBLICO",
      blocos: itens("publico", [
        `Origem. Este contrato decorre do processo administrativo nº ${d.processo || "[nº do processo]"}, ${d.fundamentoLegal || "[fundamento legal da contratação]"}.`,
        `As despesas correrão por conta da dotação orçamentária ${d.dotacao || "[dotação orçamentária]"}.`,
        "Eventuais exigências legais específicas da Administração Pública, inclusive quanto a prazos de vigência, reajuste, publicidade e fiscalização, prevalecem sobre as disposições deste instrumento que lhes forem contrárias.",
      ]),
    }),

    vigencia: () => {
      const m = d.periodoMinimoMeses;
      const multa = d.multaRescisoriaPct;
      const base: (string | false)[] = dev
        ? [
            `Vigência. Este contrato entra em vigor na data da última assinatura e permanece vigente durante o desenvolvimento. A manutenção terá período mínimo de permanência de ${numeroComExtenso(m || 12)} meses, iniciado em ${fmtData(d.mensalidadeInicio)} e encerrado em ${fmtData(fimMinimo || addMeses(d.mensalidadeInicio, 12))}.`,
            `Concluído o período mínimo, a manutenção será renovada por prazo indeterminado e poderá ser encerrada por qualquer parte, sem multa, mediante aviso escrito com antecedência mínima de ${dias(d.avisoPrevioDias)} dias. Os valores vencidos e a mensalidade correspondente ao período de aviso continuam devidos.`,
            multa > 0 && `Se a CONTRATANTE rescindir imotivadamente a manutenção antes de ${fmtData(fimMinimo)}, pagará ao PRESTADOR multa compensatória equivalente a ${pct(multa)} da soma das mensalidades de manutenção que ainda venceriam até o término do período mínimo. Para o cálculo, será considerado o valor mensal vigente na data da rescisão e a quantidade de mensalidades ainda não vencidas.`,
            multa > 0 && `A multa será exigível na data da rescisão e não dará direito à continuidade dos serviços durante os meses utilizados em seu cálculo. Ela não será aplicada se a rescisão decorrer de descumprimento relevante do PRESTADOR, não corrigido no prazo do item ${num("vigencia")}.${multa > 0 ? 6 : 4}, ou de acordo escrito entre as partes.`,
            "Durante o desenvolvimento, a desistência imotivada da CONTRATANTE não afasta o pagamento das parcelas vencidas nem dos serviços já executados. Se o trabalho executado exceder os valores pagos, o saldo proporcional será apurado e cobrado; eventual excedente pago sobre o que foi executado será restituído." +
              (multa > 0 ? ` A multa do item ${num("vigencia")}.3 incidirá separadamente caso a desistência também implique o cancelamento antecipado da manutenção contratada.` : ""),
            "O descumprimento contratual relevante autoriza a parte inocente a notificar a outra para correção em 10 (dez) dias. Não sanada a falta, o contrato poderá ser rescindido, ressalvadas as hipóteses de suspensão e rescisão imediata previstas neste instrumento ou em lei.",
          ]
        : [
            m > 0
              ? `Vigência. Este contrato entra em vigor na data da última assinatura e vigora por ${numeroComExtenso(m)} meses, contados de ${fmtData(d.mensalidadeInicio)}, renovando-se automaticamente por períodos iguais, salvo aviso escrito de qualquer das partes com antecedência mínima de ${dias(d.avisoPrevioDias)} dias do término do período em curso.`
              : `Vigência. Este contrato entra em vigor na data da última assinatura e vigora por prazo indeterminado, podendo ser encerrado por qualquer das partes, sem multa, mediante aviso escrito com antecedência mínima de ${dias(d.avisoPrevioDias)} dias. Os valores vencidos e a mensalidade correspondente ao período de aviso continuam devidos.`,
            m > 0 && multa > 0 && `Se a CONTRATANTE rescindir imotivadamente o contrato antes de ${fmtData(fimMinimo)}, pagará ao PRESTADOR multa compensatória equivalente a ${pct(multa)} da soma das mensalidades que ainda venceriam até o término do período em curso. A multa não será aplicada se a rescisão decorrer de descumprimento relevante do PRESTADOR, não corrigido no prazo de 10 (dez) dias após notificação, ou de acordo escrito entre as partes.`,
            "O descumprimento contratual relevante autoriza a parte inocente a notificar a outra para correção em 10 (dez) dias. Não sanada a falta, o contrato poderá ser rescindido, ressalvadas as hipóteses de suspensão e rescisão imediata previstas neste instrumento ou em lei.",
          ];
      return { titulo: "VIGÊNCIA E RESCISÃO", blocos: itens("vigencia", base) };
    },

    extras: () => ({
      titulo: "DISPOSIÇÕES ADICIONAIS",
      blocos: d.clausulasExtras
        .split(/\n{1,}/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t, i) => ({ tipo: "p" as const, texto: `${num("extras")}.${i + 1}${i === 0 ? "." : ""} ${t}` })),
    }),

    gerais: () => ({
      titulo: "DISPOSIÇÕES GERAIS",
      blocos: itens("gerais", [
        "Autonomia. Este contrato não cria sociedade, vínculo empregatício, representação comercial, exclusividade ou subordinação entre as partes.",
        "Comunicações e aprovações enviadas pelos e-mails e aplicativos de mensagens habitualmente utilizados pelas partes serão válidas, desde que permitam identificar o remetente e preservar o conteúdo.",
        "Alterações deste contrato dependerão de registro escrito aceito por ambas as partes. A tolerância a descumprimento não constituirá renúncia, novação ou alteração contratual.",
        "A invalidade de uma disposição não prejudicará as demais. As partes buscarão substituí-la por disposição válida que preserve, na maior medida possível, sua finalidade econômica e jurídica.",
        "As partes reconhecem como válidas as assinaturas eletrônicas, inclusive as realizadas fora da ICP-Brasil quando aptas a demonstrar autoria e integridade, nos termos da legislação aplicável.",
      ]),
    }),

    foro: () => ({
      titulo: "FORO",
      blocos: itens("foro", [
        `Eleição de foro. Fica eleito o foro da ${d.foro.replace(/^(da |de )/i, "").replace(/^foro da /i, "")}, para dirimir controvérsias decorrentes deste contrato, com renúncia a qualquer outro, por mais privilegiado que seja, sem prejuízo de tentativa prévia de solução consensual.`,
      ]),
    }),
  };

  const clausulas = ids.map((id) => {
    const c = C[id]();
    return { ...c, titulo: `CLÁUSULA ${num(id)} ${c.titulo}` };
  });

  const avisos: string[] = [];
  if (chaves.some((k) => MODELOS[k].minuta)) avisos.push("Minuta baseada no contrato da Federação. Peça revisão jurídica antes do primeiro uso.");
  if (chaves.includes("govescolar")) avisos.push("Contrato com órgão público: confirme com o jurídico as exigências específicas (modalidade, vigência, reajuste e fiscalização).");
  // Campos ainda por preencher: textos entre colchetes, como "[CNPJ]" (só em texto, nunca em estrutura).
  const textos = [
    ...Object.values(d).filter((v): v is string => typeof v === "string"),
    ...sistemas.flatMap((i) => i.escopo),
    ...clausulas.flatMap((c) => c.blocos.flatMap((b) => (b.tipo === "p" ? [b.texto] : b.tipo === "lista" ? b.itens : b.linhas.flat()))),
  ].join("\n");
  const restantes = textos.match(/\[[^\[\]\d][^\[\]]{2,}\]/g);
  if (restantes?.length) avisos.push(`Há campos por preencher entre colchetes (${new Set(restantes).size}).`);

  return {
    titulo: `${dev ? "CONTRATO DE DESENVOLVIMENTO LICENCIAMENTO E MANUTENÇÃO DE SISTEMA" : "CONTRATO DE LICENCIAMENTO DE USO E SUPORTE DE SISTEMA"}${multi ? "S" : ""}`,
    subtitulo: dev && !multi ? "Sistema de gestão de competições e federações" : produto,
    abertura: multi
      ? `Pelo presente instrumento particular, as partes abaixo identificadas celebram contrato para ${dev ? "desenvolvimento, licenciamento, disponibilização e manutenção" : "licenciamento de uso e suporte"} dos sistemas ${produto}, destinados à operação da CONTRATANTE, conforme o escopo, os valores e as condições definidos neste documento.`
      : dev
      ? "Pelo presente instrumento particular, as partes abaixo identificadas celebram contrato para desenvolvimento, disponibilização e manutenção de sistema de gestão destinado à operação da CONTRATANTE, conforme o escopo, os valores e as condições definidos neste documento."
      : `Pelo presente instrumento particular, as partes abaixo identificadas celebram contrato para licenciamento de uso e suporte do sistema ${produto}, destinado à operação da CONTRATANTE, conforme o escopo, os valores e as condições definidos neste documento.`,
    partes: [
      {
        rotulo: "CONTRATANTE",
        texto: `${d.contratanteNome || "[nome da contratante]"}, ${d.contratanteTipo || "[tipo]"}, inscrita no CNPJ sob nº ${d.contratanteCnpj || "[CNPJ]"}, com sede na ${d.contratanteEndereco || "[endereço]"}, neste ato representada por ${d.representanteCargo ? `seu ${d.representanteCargo}, ` : ""}${d.representanteNome || "[representante]"}, doravante denominada CONTRATANTE.`,
      },
      {
        rotulo: "PRESTADOR",
        texto: `${PRESTADOR.nome}, nome fantasia ${PRESTADOR.fantasia}, ${PRESTADOR.tipo} inscrito no CNPJ sob nº ${PRESTADOR.cnpj}, com sede na ${PRESTADOR.endereco}, representado por ${PRESTADOR.representante}, doravante denominado PRESTADOR.`,
      },
    ],
    clausulas,
    fecho: `E, por estarem de acordo, as partes assinam este instrumento${d.testemunhas ? " em conjunto com duas testemunhas" : ""}.`,
    dataLocal: `${d.localContrato}, ${dataExtenso(d.dataContrato)}.`,
    assinaturas: [
      { nome: (d.contratanteNome || "[CONTRATANTE]").toUpperCase(), doc: `CNPJ ${d.contratanteCnpj || "[CNPJ]"}`, papel: "CONTRATANTE" },
      { nome: PRESTADOR.nome, doc: `CNPJ ${PRESTADOR.cnpj}`, papel: "PRESTADOR" },
    ],
    testemunhas: d.testemunhas,
    avisos,
  };
}
