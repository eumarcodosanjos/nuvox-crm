import { Check, RefreshCw, X } from "lucide-react";
import { Erro, SkeletonLinhas } from "@/components/dashboard/Estados";
import { Icone } from "@/components/marca/Icone";
import { useStatusWhatsapp } from "@/hooks/useWhatsapp";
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
  PENDING: "Pendente",
  DISCONNECTED: "Desconectado",
  FLAGGED: "Sinalizado pela Meta",
  RESTRICTED: "Restrito",
  BANNED: "Banido",
  UNVERIFIED: "Não verificado",
};

/** Checklist da ligação com a Meta: configuração no Worker, número e últimos avisos do webhook. */
export function PainelIntegracao({ aberto }: { aberto: boolean }) {
  const { data, isPending, isError, error, refetch, isFetching } = useStatusWhatsapp(aberto);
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
      <div className="flex flex-col gap-4 p-3.5 text-sm">
        {isPending ? (
          <SkeletonLinhas linhas={4} altura="h-5" />
        ) : isError ? (
          <Erro mensagem={error.message} aoTentar={() => refetch()} />
        ) : (
          <>
            <div>
              <p className="rotulo mb-2">Configuração na Cloudflare</p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                <Item ok={data.configuracao.tokenVerificacao} texto="WHATSAPP_VERIFY_TOKEN" />
                <Item ok={data.configuracao.chaveSecreta} texto="WHATSAPP_APP_SECRET" />
                <Item ok={data.configuracao.token} texto="WHATSAPP_TOKEN" />
                <Item ok={data.configuracao.numero} texto="WHATSAPP_PHONE_NUMBER_ID" />
              </ul>
            </div>

            <div>
              <p className="rotulo mb-2">Número na Meta</p>
              {!data.numero ? (
                <p className="text-apoio">Falta o token ou a identificação do número.</p>
              ) : data.numero.ok ? (
                <p className="text-tatame">
                  {data.numero.telefone ?? "—"}
                  {data.numero.nome ? ` · ${data.numero.nome}` : ""}
                  {data.numero.situacao ? (
                    <span className={cn("ml-2 font-semibold", data.numero.situacao === "CONNECTED" ? "text-limao" : "text-alerta")}>
                      {SITUACAO[data.numero.situacao] ?? data.numero.situacao}
                    </span>
                  ) : null}
                </p>
              ) : (
                <p className="text-alerta">A Meta recusou a consulta: {data.numero.erro}</p>
              )}
            </div>

            <div>
              <p className="rotulo mb-2">Últimos avisos da Meta</p>
              {data.avisos.length === 0 ? (
                <p className="text-apoio">
                  Nenhum aviso chegou ainda. Mande uma mensagem para o número e confira na Meta se o campo
                  <strong className="text-tatame"> messages</strong> está assinado e se o app está no modo
                  <strong className="text-tatame"> Ao vivo</strong>.
                </p>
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

function Item({ ok, texto }: { ok: boolean; texto: string }) {
  return (
    <li className="flex items-center gap-2">
      <span
        className={cn("flex size-5 shrink-0 items-center justify-center", ok ? "bg-limao text-podio" : "bg-alerta text-podio")}
        aria-label={ok ? "configurado" : "faltando"}
      >
        <Icone icone={ok ? Check : X} className="size-3.5" strokeWidth={3} />
      </span>
      <code className="truncate text-xs text-tatame">{texto}</code>
    </li>
  );
}
