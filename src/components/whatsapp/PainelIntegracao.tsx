import { useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { Erro, SkeletonLinhas } from "@/components/dashboard/Estados";
import { AvisosCelular } from "./AvisosCelular";
import { Icone } from "@/components/marca/Icone";
import { useAcaoWhatsapp, useStatusWhatsapp, type ContaMeta, type NumeroMeta } from "@/hooks/useWhatsapp";
import { horario } from "@/lib/formato";
import { cn } from "@/lib/utils";

const diaMes = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

const RESULTADO: Record<string, { rotulo: string; ok: boolean; dica?: string }> = {
  ok: { rotulo: "Recebido", ok: true },
  assinatura_invalida: {
    rotulo: "Recusado: assinatura não confere",
    ok: false,
    dica: "O WHATSAPP_APP_SECRET na Cloudflare é diferente da Chave Secreta do Aplicativo na Meta. Copie de novo e salve.",
  },
  sem_chave_secreta: {
    rotulo: "Recusado: falta a chave secreta",
    ok: false,
    dica: "Crie o segredo WHATSAPP_APP_SECRET na Cloudflare.",
  },
  ignorado: { rotulo: "Ignorado", ok: false },
};

const SITUACAO: Record<string, string> = {
  CONNECTED: "Conectado",
  PENDING: "Pendente de registro",
  DISCONNECTED: "Desconectado",
  FLAGGED: "Sinalizado pela Meta",
  RESTRICTED: "Restrito",
  BANNED: "Banido",
  UNVERIFIED: "Não verificado",
  MIGRATED: "Migrado",
};

const botao =
  "flex min-h-11 items-center justify-center border border-tatame px-3 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:bg-tatame hover:text-podio disabled:opacity-40";

/**
 * Diagnóstico da ligação com a Meta: o que falta, as contas e os números que o token enxerga
 * (com a identificação certa de cada número) e botões para corrigir sem sair do CRM.
 */
export function PainelIntegracao({ aberto }: { aberto: boolean }) {
  const { data, isPending, isError, error, refetch, isFetching } = useStatusWhatsapp(aberto);
  const acao = useAcaoWhatsapp();
  if (!aberto) return null;

  return (
    <section aria-label="Status da integração com o WhatsApp" className="border border-borda bg-superficie">
      <header className="flex min-h-11 items-center justify-between border-b border-borda pl-3.5 pr-1">
        <h2 className="font-titulo text-[13px] text-tatame">Status do WhatsApp</h2>
        <button
          type="button"
          onClick={() => refetch()}
          className="flex min-h-11 items-center gap-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-rotulo text-tatame hover:text-limao"
        >
          <Icone icone={RefreshCw} className={cn("size-4", isFetching && "animate-spin")} />
          Atualizar
        </button>
      </header>
      <div className="flex flex-col gap-5 p-3.5 text-sm">
        {isPending ? (
          <SkeletonLinhas linhas={4} altura="h-5" />
        ) : isError ? (
          <Erro mensagem={error.message} aoTentar={() => refetch()} />
        ) : (
          <>
            {/* O que falta */}
            {data.pendencias.length > 0 ? (
              <div className="border-l-2 border-alerta bg-podio px-3 py-2.5">
                <p className="rotulo mb-1.5 !text-alerta">O que falta</p>
                <ul className="flex list-disc flex-col gap-1 pl-4 text-tatame">
                  {data.pendencias.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="border-l-2 border-limao bg-podio px-3 py-2.5 text-tatame">
                Tudo ligado. Mande uma mensagem de outro celular para o número e ela aparece aqui.
              </p>
            )}

            {acao.isError && (
              <p role="alert" className="border-l-2 border-alerta px-3 text-xs text-alerta">
                {acao.error.message}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border border-borda px-3 py-2.5">
              <span className="min-w-0">
                <span className="block font-semibold text-tatame">Menu automático de produtos</span>
                <span className="block text-xs text-apoio">
                  Quem escreve pela primeira vez escolhe o assunto (Nuvox Sistemas, Combat, Academia, GovEscolar ou outro) e já
                  entra no Pipeline com o produto.
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={data.menuAtivo}
                disabled={acao.isPending}
                onClick={() => acao.mutate({ caminho: "whatsapp/menu", corpo: { ativo: !data.menuAtivo } })}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-2 border px-3 text-[11px] font-semibold uppercase tracking-rotulo disabled:opacity-40",
                  data.menuAtivo ? "border-limao bg-limao text-podio" : "border-borda text-apoio hover:border-tatame",
                )}
              >
                {data.menuAtivo ? "Ligado" : "Desligado"}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border border-borda px-3 py-2.5">
              <span className="min-w-0">
                <span className="block font-semibold text-tatame">Atendente com IA</span>
                <span className="block text-xs text-apoio">
                  Responde sozinho quem escreve, fala do teste grátis e passa para você quando pedem preço, reclamam ou querem uma pessoa.
                  Quando você responde pelo CRM, ele se cala nessa conversa por 12 horas. {!data.iaChave && "Falta a chave ANTHROPIC_API_KEY no Cloudflare."}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={data.iaAtiva}
                disabled={acao.isPending || (!data.iaChave && !data.iaAtiva)}
                onClick={() => acao.mutate({ caminho: "whatsapp/ia", corpo: { ativo: !data.iaAtiva } })}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-2 border px-3 text-[11px] font-semibold uppercase tracking-rotulo disabled:opacity-40",
                  data.iaAtiva ? "border-limao bg-limao text-podio" : "border-borda text-apoio hover:border-tatame",
                )}
              >
                {data.iaAtiva ? "Ligado" : "Desligado"}
              </button>
            </div>

            <AvisosCelular />

            <div>
              <p className="rotulo mb-2">Configuração na Cloudflare</p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                <Item ok={data.configuracao.tokenVerificacao} texto="WHATSAPP_VERIFY_TOKEN" />
                <Item ok={data.configuracao.chaveSecreta} texto="WHATSAPP_APP_SECRET" />
                <Item ok={!!data.token?.valido} texto="WHATSAPP_TOKEN" extra={textoToken(data.token)} />
                <Item ok={data.configuracao.numero} texto="Número em uso" extra={data.numeroEmUso ?? "nenhum"} />
              </ul>
            </div>

            <div>
              <p className="rotulo mb-2">Contas e números que o token enxerga</p>
              {data.contas.length === 0 ? (
                <p className="text-apoio">Nenhuma. {data.token?.erro ?? ""}</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {data.contas.map((c) => (
                    <Conta
                      key={c.id}
                      conta={c}
                      ocupado={acao.isPending}
                      aoLigarWebhook={() => acao.mutate({ caminho: `whatsapp/contas/${c.id}/webhook` })}
                      aoEscolher={(n) => acao.mutate({ caminho: "whatsapp/numero", corpo: { id: n.id } })}
                      aoRegistrar={(n, pin) => acao.mutate({ caminho: `whatsapp/numeros/${n.id}/registrar`, corpo: { pin } })}
                    />
                  ))}
                </ul>
              )}
            </div>

            <div>
              <p className="rotulo mb-2">Últimos avisos da Meta</p>
              {data.avisos.length === 0 ? (
                <p className="text-apoio">Nenhum aviso chegou ainda.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.avisos.map((a, i) => {
                    const r = RESULTADO[a.resultado] ?? { rotulo: a.resultado, ok: false };
                    return (
                      <li key={i} className="flex flex-col gap-0.5 border-l-2 pl-2.5" style={{ borderColor: r.ok ? "#D4FF3D" : "#FF6B4A" }}>
                        <span className="num text-xs text-apoio">
                          {diaMes.format(new Date(a.criadoEm))} {horario(a.criadoEm)} ·{" "}
                          <span className={r.ok ? "text-tatame" : "text-alerta"}>{r.rotulo}</span>
                        </span>
                        {a.detalhe && <span className="text-xs text-apoio">{a.detalhe}</span>}
                        {r.dica && i === 0 && <span className="text-xs text-tatame">{r.dica}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <p className="num text-xs text-apoio">{data.mensagens} mensagens guardadas no CRM.</p>
          </>
        )}
      </div>
    </section>
  );
}

function textoToken(t: { valido: boolean; expiraEm: string | null; erro?: string } | null) {
  if (!t) return "faltando";
  if (!t.valido) return t.erro ? `inválido: ${t.erro}` : "inválido";
  if (!t.expiraEm) return "válido, permanente";
  return `válido até ${diaMes.format(new Date(t.expiraEm))} ${horario(t.expiraEm)}`;
}

function Conta({
  conta: c,
  ocupado,
  aoLigarWebhook,
  aoEscolher,
  aoRegistrar,
}: {
  conta: ContaMeta;
  ocupado: boolean;
  aoLigarWebhook: () => void;
  aoEscolher: (n: NumeroMeta) => void;
  aoRegistrar: (n: NumeroMeta, pin: string) => void;
}) {
  return (
    <li className="border border-borda">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-3 py-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold text-tatame">{c.nome ?? "Conta do WhatsApp"}</span>
          <span className="num block text-xs text-apoio">Conta {c.id}</span>
        </span>
        {c.webhookLigado === false ? (
          <button type="button" disabled={ocupado} onClick={aoLigarWebhook} className={botao}>
            Ligar webhook
          </button>
        ) : c.webhookLigado ? (
          <span className="text-xs text-limao">Webhook ligado</span>
        ) : null}
      </div>
      {c.erro && <p className="px-3 py-2 text-xs text-alerta">{c.erro}</p>}
      {c.numeros.length === 0 && !c.erro && <p className="px-3 py-2 text-xs text-apoio">Nenhum número nesta conta.</p>}
      <ul className="divide-y divide-borda">
        {c.numeros.map((n) => (
          <Numero key={n.id} numero={n} ocupado={ocupado} aoEscolher={() => aoEscolher(n)} aoRegistrar={(pin) => aoRegistrar(n, pin)} />
        ))}
      </ul>
    </li>
  );
}

/** Análise do nome de exibição: texto em português e cor. */
const STATUS_NOME: Record<string, { texto: string; cor: string }> = {
  APPROVED: { texto: "Aprovado", cor: "text-limao" },
  AVAILABLE_WITHOUT_REVIEW: { texto: "Disponível, ainda sem análise", cor: "text-apoio" },
  PENDING_REVIEW: { texto: "Em análise", cor: "text-[#F5A623]" },
  DECLINED: { texto: "Recusado", cor: "text-alerta" },
  EXPIRED: { texto: "Expirado", cor: "text-alerta" },
};

function Numero({
  numero: n,
  ocupado,
  aoEscolher,
  aoRegistrar,
}: {
  numero: NumeroMeta;
  ocupado: boolean;
  aoEscolher: () => void;
  aoRegistrar: (pin: string) => void;
}) {
  const [pin, setPin] = useState("");
  const conectado = n.situacao === "CONNECTED";
  return (
    <li className={cn("flex flex-col gap-2 px-3 py-2.5", n.emUso && "bg-podio")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-tatame">
            {n.telefone ?? "—"}
            {n.nome ? <span className="text-apoio"> · {n.nome}</span> : null}
          </span>
          <span className="num block text-xs text-apoio">
            Identificação {n.id} ·{" "}
            <span className={conectado ? "text-limao" : "text-alerta"}>{SITUACAO[n.situacao ?? ""] ?? n.situacao ?? "sem situação"}</span>
          </span>
          {(n.statusNome || n.nomeNovo) && (
            <span className="block text-xs text-apoio">
              Nome de exibição:{" "}
              {n.statusNome && STATUS_NOME[n.statusNome] ? (
                <span className={cn("font-semibold", STATUS_NOME[n.statusNome]!.cor)}>{STATUS_NOME[n.statusNome]!.texto}</span>
              ) : (
                n.statusNome && <span>{n.statusNome}</span>
              )}
              {n.nomeNovo && (
                <span>
                  {" "}
                  · pedido “{n.nomeNovo}”
                  {n.statusNomeNovo && STATUS_NOME[n.statusNomeNovo] ? (
                    <span className={cn("font-semibold", STATUS_NOME[n.statusNomeNovo]!.cor)}> ({STATUS_NOME[n.statusNomeNovo]!.texto.toLowerCase()})</span>
                  ) : null}
                </span>
              )}
            </span>
          )}
        </span>
        {n.emUso ? (
          <span className="text-xs font-semibold uppercase tracking-rotulo text-limao">Em uso no CRM</span>
        ) : (
          <button type="button" disabled={ocupado} onClick={aoEscolher} className={botao}>
            Usar este número
          </button>
        )}
      </div>
      {n.emUso && !conectado && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d{6}$/.test(pin)) aoRegistrar(pin);
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-apoio">
            Crie um PIN de 6 números (verificação em duas etapas do WhatsApp)
            <input
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              className="num min-h-11 w-40 border border-borda bg-superficie px-3 text-sm tracking-[0.3em] text-tatame focus:border-tatame focus:outline-none"
            />
          </label>
          <button type="submit" disabled={ocupado || pin.length !== 6} className={botao}>
            Registrar número
          </button>
        </form>
      )}
    </li>
  );
}

function Item({ ok, texto, extra }: { ok: boolean; texto: string; extra?: string }) {
  return (
    <li className="flex min-w-0 items-center gap-2">
      <span
        className={cn("flex size-5 shrink-0 items-center justify-center", ok ? "bg-limao text-podio" : "bg-alerta text-podio")}
        aria-label={ok ? "ok" : "com problema"}
      >
        <Icone icone={ok ? Check : X} className="size-3.5" strokeWidth={3} />
      </span>
      <code className="shrink-0 text-xs text-tatame">{texto}</code>
      {extra && <span className="num truncate text-xs text-apoio">{extra}</span>}
    </li>
  );
}
