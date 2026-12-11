/**
 * Modalidade do lead, lida do texto que já existe (organização, nome e, se
 * esses dois não disserem o esporte, observações).
 *
 * Não há coluna no D1: a grafia varia (Karatê/Karate, Tae Kwon Do/Taekwondo,
 * Jiu-Jitsu/BJJ) e as observações misturam endereço ("Capoeiras") com o
 * esporte de verdade. Uma coluna preenchida uma vez ficaria errada ou velha
 * assim que o nome mudasse. A classificação roda na listagem e vale para os
 * leads que já estão no banco, sem preenchimento manual.
 */
import { normalizar } from "./formato";

export const SEM_MODALIDADE = "sem";

interface ModalidadeConhecida {
  id: string;
  rotulo: string;
  /** Sobre o texto já sem acento e em minúsculas. A ordem é a prioridade. */
  teste: RegExp;
}

/**
 * A ordem importa: "Muay Thai - Boxe Tailandês" é muay thai, e "Kung Fu Wushu"
 * é uma modalidade só. O que não casa fica sem modalidade.
 */
const MODALIDADES: readonly ModalidadeConhecida[] = [
  { id: "muay-thai", rotulo: "Muay Thai", teste: /\bmuay[\s-]*thai\b|\bboxe[\s-]+tailandes\b/ },
  { id: "kung-fu", rotulo: "Kung Fu / Wushu", teste: /\bkung[\s-]*fu\b|\bwushu\b/ },
  { id: "jiu-jitsu", rotulo: "Jiu-Jitsu", teste: /\bjiu[\s-]*j[iu]tsu\b|\bbjj\b/ },
  { id: "taekwondo", rotulo: "Taekwondo", teste: /\btaekwondo\b|\btae[\s-]*kwon[\s-]*do\b/ },
  { id: "kickboxing", rotulo: "Kickboxing", teste: /\bkick[\s-]*boxing\b/ },
  { id: "full-contact", rotulo: "Full Contact", teste: /\bfull[\s-]*contact\b/ },
  { id: "luta-olimpica", rotulo: "Luta olímpica", teste: /\bluta olimpica\b|\bwrestling\b|\bgreco[\s-]*romana\b/ },
  { id: "luta-livre", rotulo: "Luta livre", teste: /\bluta livre\b/ },
  { id: "karate", rotulo: "Karatê", teste: /\bkarate\b|\bshotokan\b|\bkyokushin\b/ },
  { id: "judo", rotulo: "Judô", teste: /\bjudo\b/ },
  { id: "boxe", rotulo: "Boxe", teste: /\bboxe\b|\bpugilismo\b/ },
  { id: "capoeira", rotulo: "Capoeira", teste: /\bcapoeira\b/ },
  { id: "esgrima", rotulo: "Esgrima", teste: /\besgrima\b/ },
  { id: "aikido", rotulo: "Aikido", teste: /\baikido\b|\baikikai\b/ },
  { id: "hapkido", rotulo: "Hapkido", teste: /\bhapkido\b/ },
  { id: "mma", rotulo: "MMA", teste: /\bmma\b/ },
  { id: "sambo", rotulo: "Sambo", teste: /\bsambo\b/ },
  { id: "sumo", rotulo: "Sumô", teste: /\bsumo\b/ },
  { id: "kendo", rotulo: "Kendo", teste: /\bkendo\b/ },
  { id: "kempo", rotulo: "Kempo", teste: /\bkempo\b|\bkenpo\b/ },
  { id: "krav-maga", rotulo: "Krav Maga", teste: /\bkrav[\s-]*maga\b/ },
  { id: "handebol", rotulo: "Handebol", teste: /\bhandebol\b/ },
  { id: "hipismo", rotulo: "Hipismo", teste: /\bhipismo\b/ },
  { id: "surf", rotulo: "Surf", teste: /\bsurf\b/ },
  { id: "skate", rotulo: "Skate", teste: /\bskate\b/ },
  { id: "triathlon", rotulo: "Triathlon", teste: /\btriathlon\b|\btriatlo\b/ },
  { id: "pole-dance", rotulo: "Pole Dance", teste: /\bpole[\s-]*dance\b/ },
  { id: "esporte-escolar", rotulo: "Esporte escolar", teste: /\besporte escolar\b/ },
];

const POR_ID = new Map(MODALIDADES.map((m) => [m.id, m.rotulo]));

export function rotuloModalidade(id: string): string {
  if (id === SEM_MODALIDADE) return "Sem modalidade";
  return POR_ID.get(id) ?? id;
}

function preparar(texto: string): string {
  return normalizar(texto).replace(/[\u2010-\u2015\u2212]/g, "-");
}

function achar(texto: string): string | null {
  if (!texto) return null;
  for (const m of MODALIDADES) if (m.teste.test(texto)) return m.id;
  return null;
}

/** `null` = não deu para ler a modalidade (fica na opção "Sem modalidade"). */
export function modalidadeDoLead(lead: {
  nome?: string | null;
  organizacao?: string | null;
  observacoes?: string | null;
}): string | null {
  const naFicha = achar(preparar(`${lead.organizacao ?? ""} ${lead.nome ?? ""}`));
  if (naFicha) return naFicha;
  return achar(preparar(lead.observacoes ?? ""));
}

export interface OpcaoModalidade {
  valor: string;
  rotulo: string;
  quantidade: number;
}

/** Opções presentes na lista, em ordem alfabética, com "Sem modalidade" por último. */
export function opcoesModalidade(
  modalidades: Iterable<string | null | undefined>,
  selecionada: string | readonly string[] = "",
): OpcaoModalidade[] {
  const contagem = new Map<string, number>();
  let sem = 0;
  for (const m of modalidades) {
    if (m) contagem.set(m, (contagem.get(m) ?? 0) + 1);
    else sem += 1;
  }
  const escolhidas = typeof selecionada === "string" ? (selecionada ? [selecionada] : []) : selecionada;
  for (const id of escolhidas) {
    if (id && id !== SEM_MODALIDADE && !contagem.has(id)) contagem.set(id, 0);
  }
  const opcoes = [...contagem.entries()]
    .map(([id, quantidade]) => ({ valor: id, rotulo: rotuloModalidade(id), quantidade }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));
  if (sem > 0 || escolhidas.includes(SEM_MODALIDADE)) {
    opcoes.push({ valor: SEM_MODALIDADE, rotulo: "Sem modalidade", quantidade: sem });
  }
  return opcoes;
}

/** Filtro vazio deixa passar. Vários valores entram juntos. "sem" pega quem não tem modalidade. */
export function correspondeModalidade(modalidade: string | null | undefined, filtro: string | readonly string[]): boolean {
  const lista = typeof filtro === "string" ? (filtro ? [filtro] : []) : filtro;
  if (!lista.length) return true;
  return lista.some((item) => (item === SEM_MODALIDADE ? !modalidade : modalidade === item));
}
