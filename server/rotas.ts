/**
 * Roteador da API. Recebe um Request (padrão Web) e devolve um Response.
 * Funciona igual no Cloudflare Worker (worker/index.ts) e no `npm run dev` (plugin do Vite).
 *
 * Sem login por enquanto: o CRM é de uso pessoal. Quem tiver a URL acessa os dados.
 *
 *   GET    /api/produtos                  id, nome, cor e modelo de cobrança
 *   (as rotas do dashboard aceitam &produto=<id> para filtrar por produto)
 *   GET    /api/dashboard/kpis?periodo=mes
 *   GET    /api/dashboard/detalhe?tipo=recorrente|fechado|implantacoes&periodo=mes   quem compõe cada número
 *   GET    /api/dashboard/funil?periodo=mes
 *   GET    /api/dashboard/propostas-vencendo
 *   GET    /api/dashboard/tarefas-hoje
 *   GET    /api/dashboard/origem-leads?periodo=mes
 *   POST   /api/prospeccao/importar                    assistente: aprova o lote (aprovar:false deixa na fila)
 *   GET    /api/prospectos                             fila da tela (login do CRM)
 *   POST   /api/prospectos                             importar CSV/JSON ou inclusão manual
 *   POST   /api/prospectos/aprovar                     { ids } cria/atualiza lead, negócio e tarefa
 *   POST   /api/prospectos/descartar                   { ids }
 *   PATCH  /api/prospectos/:id                         edita (aprovado: só a mensagem)
 *   POST   /api/integracoes/central/leads              Central Nuvox: lead (idempotente pela ref)
 *   POST   /api/integracoes/central/tarefas            Central Nuvox: tarefa (idempotente pela ref)
 *   GET    /api/integracoes/central/resumo             Central Nuvox: números do mês
 *   POST   /api/integracoes/central/ciclo              Central Nuvox: último ciclo de envio (selo de conexão)
 *   GET    /api/central/status                         selo da Central no CRM (último ciclo)
 *   GET    /api/integracoes/central/refs               Central Nuvox: refs já recebidas (leads e tarefas)
 *   GET    /api/dashboard/publico?produto=ID            estados, cidades e perfil dos leads
 *   GET    /api/leads                  leads com o negócio mais recente
 *   POST   /api/leads                  cria lead + negócio (422 com { campos } se inválido)
 *   GET    /api/leads/:id              lead com o negócio mais recente (para editar)
 *   PATCH  /api/leads/:id              salva lead + negócio (mesmo corpo do POST; etapa pode ser "perdido")
 *   GET    /api/pipeline               negócios abertos + fechados no mês
 *   PATCH  /api/negocios/:id           { etapa }
 *   GET    /api/cnpj/:14digitos         dados da empresa na Receita (razão social, endereço, sócios)
 *   GET/POST /api/propostas, DELETE /api/propostas/:id, PUT/GET /api/propostas/:id/arquivo (PDF no R2), POST .../enviar e .../status
 *   POST /api/contratos/assistente   chat que monta o rascunho do contrato (Claude Haiku; segredo ANTHROPIC_API_KEY)
 *   GET/POST /api/contratos, GET/PUT/DELETE /api/contratos/:id, POST /api/contratos/:id/status,
 *   GET/PUT/DELETE /api/contratos/:id/arquivo   contratos por produto; PDF assinado (gov.br) em base64
 *   DELETE /api/leads/:id              exclui lead, negócios, tarefas e conversas (não se for cliente com licença)
 *   PATCH  /api/leads/:id/direcionar   { produtoId?, etapa?, temperatura? }
 *   POST   /api/leads/:id/juntar       { removerId } junta o duplicado neste lead
 *   GET    /api/leads/:id/tarefas      próximas tarefas abertas
 *   GET    /api/leads/duplicados       grupos com mesmo telefone ou nome
 *   POST   /api/tarefas                { leadId, titulo, dataHora, canal? }
 *   GET|POST /api/respostas, PATCH|DELETE /api/respostas/:id   respostas rápidas
 *   GET|POST /api/campanhas, GET /api/campanhas/:id, POST /api/campanhas/:id/enviar (lote de 10),
 *   POST /api/campanhas/:id/reenviar-falhas
 *   GET /api/push/chave, POST /api/push/inscrever|cancelar { endpoint }   aviso no celular
 *   PATCH  /api/tarefas/:id            { concluida: boolean }
 *   GET|POST /api/parcelas, PATCH|DELETE /api/parcelas/:id   recebimentos (valores diferentes)
 *   GET|POST /api/custos, PATCH|DELETE /api/custos/:id       despesas mensais, anuais e avulsas
 *
 *   WhatsApp (veja server/whatsapp.ts):
 *   GET    /api/whatsapp/webhook                       verificação da Meta (hub.challenge)
 *   POST   /api/whatsapp/webhook                       avisos da Meta (assinatura obrigatória)
 *   GET    /api/whatsapp/nao-lidas                     total de mensagens não lidas
 *   GET    /api/whatsapp/numero-publico                número da Nuvox (só dígitos) para o link wa.me e o QR Code
 *   GET    /api/whatsapp/status                        configuração, contas/números que o token vê e últimos avisos
 *   POST   /api/whatsapp/numero                        { id } escolhe o número usado pelo CRM
 *   POST   /api/whatsapp/contas/:id/webhook            liga o app ao webhook da conta do WhatsApp
 *   POST   /api/whatsapp/numeros/:id/registrar         { pin } registra o número na API
 *   GET    /api/whatsapp/conversas                     uma linha por telefone
 *   GET    /api/whatsapp/conversas/:telefone           mensagens da conversa
 *   POST   /api/whatsapp/conversas/:telefone/lidas     marca as recebidas como vistas
 *   POST   /api/whatsapp/conversas/:telefone/mensagens { texto } (só na janela de 24 h)
 *   PATCH  /api/whatsapp/conversas/:telefone/rascunho  { texto } edita o rascunho do Grok Bot
 *   DELETE /api/whatsapp/conversas/:telefone/rascunho  descarta o rascunho
 *   POST   /api/whatsapp/conversas/:telefone/rascunho/enviar  { texto? } aprova e envia (mesmo com o envio direto desligado)
 *   POST   /api/whatsapp/conversas/:telefone/contatos  { mensagemId, indice } vira lead (origem indicação)
 *   POST   /api/whatsapp/conversas/:telefone/midia     multipart: arquivo + legenda (só na janela de 24 h)
 *   GET    /api/whatsapp/modelos                       modelos aprovados que o CRM sabe enviar
 *   POST   /api/whatsapp/ia                            { ativo } liga/desliga o atendente com IA
 *   POST   /api/whatsapp/menu                          { ativo } liga/desliga o menu automático de produtos
 *   POST   /api/whatsapp/conversas/:telefone/modelo    { nome, idioma, variaveis[], leadId? } inicia conversa
 *
 *   Atendimento (Grok Bot; o Worker só aceita o Service Token em /api/atendimento/*):
 *   GET    /api/atendimento/conversas                         fila: última mensagem é do cliente e ainda não foi tratada
 *   GET    /api/atendimento/conversas/:telefone               histórico, lead, janela de 24 h, pausa da IA e rascunho
 *   PUT    /api/atendimento/conversas/:telefone/rascunho      { texto }
 *   POST   /api/atendimento/conversas/:telefone/tratada       marca a conversa como tratada até a última mensagem
 *   POST   /api/atendimento/conversas/:telefone/mensagens     { texto } só com configuracoes.atendimento_envio = ligado
 */
import type { ContextoExecucao } from "./config.js";
import { ErroBanco } from "./db.js";
import { tratarKime } from "./kime.js";
import * as dash from "./dashboard.js";
import { periodoValido } from "./periodo.js";
import * as leads from "./leads.js";
import { adicionarOportunidade, historicoLead, registrarContato } from "./historicoLead.js";
import * as pipeline from "./pipeline.js";
import * as fluxo from "./fluxo.js";
import * as campanhas from "./campanhas.js";
import * as push from "./push.js";
import * as whatsapp from "./whatsapp.js";
import * as email from "./email.js";
import * as publico from "./publico.js";
import * as central from "./central.js";
import * as prospeccao from "./prospeccao.js";
import * as atendimento from "./atendimento.js";
import * as contratos from "./contratos.js";
import * as propostas from "./propostas.js";
import { conversar as conversarContrato } from "./assistente.js";
import { consultarCnpj } from "./cnpj.js";
import * as financeiro from "./financeiro.js";

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const erro = (mensagem: string, status: number) => json({ erro: mensagem }, status);

/** ?produto=<id> filtra por produto; ausente ou inválido = todos. */
function produtoValido(v: string | null): number | null {
  const n = Number(v);
  return v && Number.isInteger(n) && n > 0 ? n : null;
}

/** Rota relativa a /api, ex.: "dashboard/kpis". */
function rotaDe(url: URL): string {
  return url.pathname.replace(/^\/api\/?/, "").replace(/^\/+|\/+$/g, "");
}

export async function tratar(req: Request, ctx?: ContextoExecucao): Promise<Response> {
  const url = new URL(req.url);
  const rota = rotaDe(url);
  const periodo = periodoValido(url.searchParams.get("periodo"));
  const produto = produtoValido(url.searchParams.get("produto"));

  try {
    if (rota.startsWith("integracoes/kime/")) return await tratarKime(req, rota);
    // Central Nuvox (o Worker já conferiu o Service Token do Access).
    if (rota === "integracoes/central/leads" && req.method === "POST") {
      await central.contarChamada();
      return json(await central.receberLead(await req.json().catch(() => null)));
    }
    if (rota === "integracoes/central/tarefas" && req.method === "POST") {
      await central.contarChamada();
      return json(await central.receberTarefa(await req.json().catch(() => null)));
    }
    if (rota === "integracoes/central/resumo" && req.method === "GET") return json(await central.resumo());
    if (rota === "integracoes/central/refs" && req.method === "GET") return json({ refs: await central.listarRefs() });
    if (rota === "integracoes/central/ciclo" && req.method === "POST") return json(await central.registrarCiclo(await req.json().catch(() => null)));
    // Assistente (o Worker já conferiu o Service Token da Prospecção).
    if (rota === "prospeccao/importar" && req.method === "POST") {
      return json(await prospeccao.importar(await req.json().catch(() => null), { externo: true }));
    }
    if (rota === "prospectos" && req.method === "GET") return json(await prospeccao.listar(url));
    if (rota === "prospectos" && req.method === "POST") return json(await prospeccao.importar(await req.json().catch(() => null)));
    if (rota === "prospectos/aprovar" && req.method === "POST") return json(await prospeccao.aprovar(await req.json().catch(() => null)));
    if (rota === "prospectos/descartar" && req.method === "POST") return json(await prospeccao.descartar(await req.json().catch(() => null)));
    const prospecto = /^prospectos\/(\d+)$/.exec(rota);
    if (prospecto && req.method === "PATCH") return json(await prospeccao.atualizar(Number(prospecto[1]), await req.json().catch(() => null)));
    // Selo da Central no CRM (rota privada comum, com o login de quem usa o CRM).
    if (rota === "central/status" && req.method === "GET") return json({ ultimoCiclo: await central.ultimoCiclo() });
    // Grok Bot Atendimento (o Worker já conferiu o Service Token).
    if (rota.startsWith("atendimento/")) return await atendimento.tratarAtendimento(req, rota);
    if (rota === "whatsapp/webhook") {
      if (req.method === "GET") return whatsapp.verificarWebhook(url);
      if (req.method === "POST") return await whatsapp.receberWebhook(req, ctx);
    }
    // E-mail (Amazon SES). O descadastro é público: o link vai no e-mail e o Gmail/Yahoo fazem POST de um clique.
    if (rota === "email/descadastro" && (req.method === "GET" || req.method === "POST")) return await email.descadastro(req);
    if (rota === "email/abertura" && req.method === "GET") return await email.registrarAbertura(req);
    if (rota === "email/clique" && req.method === "GET") return await email.registrarClique(req);
    if (rota === "email/status" && req.method === "GET") return json(await email.statusEmail());
    if (rota === "email/credito" && req.method === "GET") return json(await email.lerCredito());
    if (rota === "email/credito" && req.method === "PUT") return json(await email.definirCredito(await req.json().catch(() => null)));
    if (rota === "email/remetente" && req.method === "PUT") return json(await email.definirRemetente(await req.json().catch(() => null)));
    if (rota === "email/dominio" && req.method === "POST") return json(await email.cadastrarDominio());
    if (rota === "email/producao" && req.method === "POST") return json(await email.pedirProducao(await req.json().catch(() => null)));
    if (rota === "email/marcas" && req.method === "GET") return json(await email.listarMarcas());
    if (rota === "email/logos" && req.method === "GET") return json(await email.listarLogos());
    if (rota === "email/logos" && req.method === "POST") return json(await email.enviarLogo(await req.json().catch(() => null)), 201);
    const logoApagar = rota.match(/^email\/logos\/(enviada-[a-z0-9-]+)$/);
    if (logoApagar && req.method === "DELETE") return json(await email.apagarLogo(logoApagar[1]!));
    const marca = rota.match(/^email\/marcas\/(\d+|nuvox)$/);
    if (marca && req.method === "PUT") return json(await email.salvarMarca(marca[1]!, await req.json().catch(() => null)));
    if (rota === "email/publico" && req.method === "GET") return json(await email.contarPublicoEmail(url.searchParams.get("produto")));
    if (rota === "email/previa" && req.method === "POST") return json(await email.previa(await req.json().catch(() => null)));
    if (rota === "email/teste" && req.method === "POST") return json(await email.enviarTeste(await req.json().catch(() => null)));
    if (rota === "email/campanhas" && req.method === "GET") return json(await email.listarCampanhas());
    if (rota === "email/campanhas" && req.method === "POST") return json(await email.criarCampanha(await req.json().catch(() => null)), 201);
    const campEmail = /^email\/campanhas\/(\d+)(?:\/(enviar|reenviar-falhas))?$/.exec(rota);
    if (campEmail) {
      const id = Number(campEmail[1]);
      if (!campEmail[2] && req.method === "GET") return json(await email.detalheCampanha(id));
      if (campEmail[2] === "enviar" && req.method === "POST") return json(await email.enviarLote(id));
      if (campEmail[2] === "reenviar-falhas" && req.method === "POST") return json(await email.reenviarFalhas(id));
    }
    if (rota === "whatsapp/pulso" && req.method === "GET") return json(await whatsapp.pulsoMensagens());
    if (rota === "whatsapp/nao-lidas" && req.method === "GET") {
      return json({ total: await whatsapp.contarNaoLidas() });
    }
    if (rota === "whatsapp/conversas" && req.method === "GET") return json(await whatsapp.listarConversas());
    if (rota === "whatsapp/status" && req.method === "GET") return json(await whatsapp.statusIntegracao());
    if (rota === "whatsapp/numero-publico" && req.method === "GET") return json(await whatsapp.numeroPublico());
    if (rota === "whatsapp/numero" && req.method === "POST") {
      return json(await whatsapp.escolherNumero(await req.json().catch(() => null)));
    }
    const contaWa = /^whatsapp\/contas\/(\d{1,32})\/webhook$/.exec(rota);
    if (contaWa && req.method === "POST") return json(await whatsapp.ligarWebhook(contaWa[1]!));
    const numeroWa = /^whatsapp\/numeros\/(\d{1,32})\/registrar$/.exec(rota);
    if (numeroWa && req.method === "POST") {
      return json(await whatsapp.registrarNumero(numeroWa[1]!, await req.json().catch(() => null)));
    }
    const midia = /^whatsapp\/conversas\/(\d{8,15})\/midias\/(\d+)$/.exec(rota);
    if (midia && req.method === "GET") {
      const id = Number(midia[2]);
      if (!Number.isSafeInteger(id) || id < 1) return erro("Mídia não encontrada.", 404);
      return await whatsapp.abrirMidia(midia[1]!, id);
    }
    if (rota === "whatsapp/modelos" && req.method === "GET") return json(await whatsapp.listarModelos());
    if (rota === "whatsapp/ia" && req.method === "POST") {
      return json(await whatsapp.definirIaWhatsapp(await req.json().catch(() => null)));
    }
    if (rota === "whatsapp/menu" && req.method === "POST") {
      return json(await whatsapp.definirMenu(await req.json().catch(() => null)));
    }
    const contatoWa = /^whatsapp\/conversas\/(\d{8,15})\/contatos$/.exec(rota);
    if (contatoWa && req.method === "POST") {
      return json(await whatsapp.contatoParaLead(contatoWa[1]!, await req.json().catch(() => null)));
    }
    const rascunho = /^whatsapp\/conversas\/(\d{8,15})\/rascunho(?:\/(enviar))?$/.exec(rota);
    if (rascunho) {
      const telefone = rascunho[1]!;
      if (!rascunho[2] && req.method === "PATCH") return json(await atendimento.salvarRascunho(telefone, await req.json().catch(() => null)));
      if (!rascunho[2] && req.method === "DELETE") return json(await atendimento.descartarRascunho(telefone));
      if (rascunho[2] === "enviar" && req.method === "POST") {
        return json(await atendimento.enviarRascunho(telefone, await req.json().catch(() => null)), 201);
      }
    }
    const conversa = /^whatsapp\/conversas\/(\d{8,15})(?:\/(lidas|mensagens|midia|modelo))?$/.exec(rota);
    if (conversa) {
      const [, telefone, acao] = conversa;
      if (!acao && req.method === "GET") return json(await whatsapp.mensagensDaConversa(telefone!));
      if (acao === "lidas" && req.method === "POST") {
        await whatsapp.marcarComoLidas(telefone!);
        return json({ ok: true });
      }
      if (acao === "midia" && req.method === "POST") return json(await whatsapp.enviarMidia(telefone!, req), 201);
      if (acao === "modelo" && req.method === "POST") {
        return json(await whatsapp.enviarModelo(telefone!, await req.json().catch(() => null)), 201);
      }
      if (acao === "mensagens" && req.method === "POST") {
        const corpo = await req.json().catch(() => null);
        return json(await whatsapp.enviarTexto(telefone!, corpo), 201);
      }
    }
    if (req.method === "GET") {
      switch (rota) {
        case "produtos":
          return json(await dash.listarProdutos());
        case "dashboard/kpis":
          return json(await dash.kpis(periodo, produto));
        case "dashboard/detalhe": {
          const tipo = url.searchParams.get("tipo");
          if (tipo !== "recorrente" && tipo !== "fechado" && tipo !== "implantacoes") return erro("Tipo inválido.", 400);
          return json(await dash.detalheIndicador(tipo, periodo, produto));
        }
        case "dashboard/funil":
          return json(await dash.funil(periodo, produto));
        case "dashboard/propostas-vencendo":
          return json(await dash.propostasVencendo(produto));
        case "dashboard/tarefas-hoje":
          return json(await dash.tarefasHoje(produto));
        case "dashboard/origem-leads":
          return json(await dash.origemLeads(periodo, produto));
        case "dashboard/publico":
          return json(await publico.publico(produto));
      }
    }

    if (rota === "leads") {
      if (req.method === "GET") return json(await leads.listarLeads());
      if (req.method === "POST") {
        const corpo = await req.json().catch(() => null);
        return json(await leads.criarLead(corpo), 201);
      }
    }

    if (rota === "leads/duplicados" && req.method === "GET") return json(await fluxo.duplicados());
    const acaoLead = /^leads\/(\d+)\/(direcionar|juntar|tarefas)$/.exec(rota);
    if (acaoLead) {
      const id = Number(acaoLead[1]);
      if (acaoLead[2] === "direcionar" && req.method === "PATCH") return json(await fluxo.direcionar(id, await req.json().catch(() => null)));
      if (acaoLead[2] === "juntar" && req.method === "POST") return json(await fluxo.juntarLeads(id, await req.json().catch(() => null)));
      if (acaoLead[2] === "tarefas" && req.method === "GET") return json(await fluxo.tarefasDoLead(id));
    }
    if (rota === "push/chave" && req.method === "GET") return json(await push.chavePublica());
    if (rota === "push/inscrever" && req.method === "POST") return json(await push.inscrever(await req.json().catch(() => null)));
    if (rota === "push/cancelar" && req.method === "POST") return json(await push.cancelar(await req.json().catch(() => null)));
    if (rota === "campanhas") {
      if (req.method === "GET") return json(await campanhas.listarCampanhas());
      if (req.method === "POST") return json(await campanhas.criarCampanha(await req.json().catch(() => null)), 201);
    }
    const camp = /^campanhas\/(\d+)(?:\/(enviar|reenviar-falhas))?$/.exec(rota);
    if (camp) {
      const id = Number(camp[1]);
      if (!camp[2] && req.method === "GET") return json(await campanhas.detalheCampanha(id));
      if (camp[2] === "enviar" && req.method === "POST") return json(await campanhas.enviarLote(id));
      if (camp[2] === "reenviar-falhas" && req.method === "POST") return json(await campanhas.reenviarFalhas(id));
    }
    if (rota === "tarefas" && req.method === "GET") return json(await fluxo.listarTarefas());
    if (rota === "tarefas" && req.method === "POST") return json(await fluxo.criarTarefa(await req.json().catch(() => null)), 201);
    if (rota === "respostas") {
      if (req.method === "GET") return json(await fluxo.listarRespostas());
      if (req.method === "POST") return json(await fluxo.criarResposta(await req.json().catch(() => null)), 201);
    }
    const resposta = /^respostas\/(\d+)$/.exec(rota);
    if (resposta) {
      if (req.method === "PATCH") return json(await fluxo.atualizarResposta(Number(resposta[1]), await req.json().catch(() => null)));
      if (req.method === "DELETE") return json(await fluxo.excluirResposta(Number(resposta[1])));
    }

    const historico = /^leads\/(\d+)\/historico$/.exec(rota);
    if (historico) {
      const id = Number(historico[1]);
      if (!Number.isSafeInteger(id) || id < 1) return erro("Lead não encontrado.", 404);
      if (req.method === "GET") {
        const pagina = Number(url.searchParams.get("pagina") ?? 0);
        if (!Number.isSafeInteger(pagina) || pagina < 0 || pagina > 100000) return erro("Página inválida.", 400);
        const filtro = url.searchParams.get("produto");
        const produto = filtro == null ? null : Number(filtro);
        if (produto != null && (!Number.isSafeInteger(produto) || produto < 1)) return erro("Produto inválido.", 400);
        const dados = await historicoLead(id, pagina, produto);
        return dados ? json(dados) : erro("Lead não encontrado.", 404);
      }
      if (req.method === "POST") {
        if (!(await leads.buscarLead(id))) return erro("Lead não encontrado.", 404);
        const salvo = await registrarContato(id, await req.json().catch(() => null));
        return salvo ? json({ ok: true }, 201) : erro("Confira os dados do contato.", 422);
      }
    }

    const oportunidade = /^leads\/(\d+)\/oportunidades$/.exec(rota);
    if (oportunidade && req.method === "POST") {
      const id = Number(oportunidade[1]);
      const corpo = (await req.json().catch(() => null)) as { produtoId?: number } | null;
      const produto = corpo?.produtoId;
      if (!produto || !Number.isSafeInteger(produto) || produto < 1) return erro("Escolha um produto.", 422);
      if (!Number.isSafeInteger(id) || !(await leads.buscarLead(id))) return erro("Lead não encontrado.", 404);
      return await adicionarOportunidade(id, produto) ? json({ ok: true }, 201) : erro("Produto não encontrado.", 422);
    }

    const lead = /^leads\/(\d+)$/.exec(rota);
    if (lead) {
      const id = Number(lead[1]);
      if (req.method === "DELETE") return json(await fluxo.excluirLead(id));
      if (req.method === "GET") {
        const encontrado = await leads.buscarLead(id);
        return encontrado ? json(encontrado) : erro("Lead não encontrado.", 404);
      }
      if (req.method === "PATCH") {
        const corpo = await req.json().catch(() => null);
        const salvo = await leads.atualizarLead(id, corpo);
        return salvo ? json(salvo) : erro("Lead não encontrado.", 404);
      }
    }

    if (req.method === "GET" && rota === "pipeline") {
      return json(await pipeline.listarPipeline());
    }

    const negocio = /^negocios\/(\d+)$/.exec(rota);
    if (negocio && req.method === "PATCH") {
      const corpo = (await req.json().catch(() => null)) as { etapa?: unknown } | null;
      if (!pipeline.etapaValida(corpo?.etapa)) return erro("Envie { etapa } com uma etapa válida.", 400);
      const movido = await pipeline.moverNegocio(Number(negocio[1]), corpo.etapa);
      return movido ? json(movido) : erro("Negócio não encontrado.", 404);
    }

    // Consulta de CNPJ na Receita (preenche o contrato).
    const cnpj = /^cnpj\/(\d{14})$/.exec(rota);
    if (cnpj && req.method === "GET") return json(await consultarCnpj(cnpj[1]!));
    // Contratos (PDF gerado no navegador; o PDF assinado no gov.br volta por aqui).
    if (rota === "propostas" && req.method === "GET") return json(await propostas.listar());
    if (rota === "propostas" && req.method === "POST") return json(await propostas.criar(await req.json().catch(() => null)), 201);
    const proposta = /^propostas\/(\d+)(?:\/(arquivo|enviar|status))?$/.exec(rota);
    if (proposta) {
      const id = Number(proposta[1]);
      if (!proposta[2]) {
        if (req.method === "DELETE") return json(await propostas.excluir(id));
      } else if (proposta[2] === "arquivo") {
        if (req.method === "GET") return await propostas.baixarArquivo(id);
        if (req.method === "PUT") return json(await propostas.anexarArquivo(id, req));
      } else if (proposta[2] === "enviar" && req.method === "POST") return json(await propostas.enviar(id, await req.json().catch(() => null)));
      else if (proposta[2] === "status" && req.method === "POST") return json(await propostas.mudarStatus(id, await req.json().catch(() => null)));
    }
    if (rota === "contratos/assistente" && req.method === "POST") return json(await conversarContrato(await req.json().catch(() => null)));
    if (rota === "contratos" && req.method === "GET") return json(await contratos.listarContratos());
    if (rota === "contratos" && req.method === "POST") return json(await contratos.criarContrato(await req.json().catch(() => null)), 201);
    const contrato = /^contratos\/(\d+)(?:\/(status|arquivo))?$/.exec(rota);
    if (contrato) {
      const id = Number(contrato[1]);
      if (!contrato[2]) {
        if (req.method === "GET") return json(await contratos.detalheContrato(id));
        if (req.method === "PUT") return json(await contratos.salvarContrato(id, await req.json().catch(() => null)));
        if (req.method === "DELETE") return json(await contratos.excluirContrato(id));
      } else if (contrato[2] === "status" && req.method === "POST") {
        return json(await contratos.mudarStatus(id, await req.json().catch(() => null)));
      } else if (contrato[2] === "arquivo") {
        if (req.method === "GET") return await contratos.baixarArquivo(id);
        if (req.method === "PUT") return json(await contratos.anexarArquivo(id, await req.json().catch(() => null)));
        if (req.method === "DELETE") return json(await contratos.removerArquivo(id));
      }
    }

    if (rota === "parcelas" && req.method === "GET") return json(await financeiro.listarParcelas());
    if (rota === "parcelas" && req.method === "POST") return json(await financeiro.criarParcela(await req.json().catch(() => null)), 201);
    const parcela = /^parcelas\/(\d+)$/.exec(rota);
    if (parcela) {
      const id = Number(parcela[1]);
      if (req.method === "PATCH") {
        const salvo = await financeiro.atualizarParcela(id, await req.json().catch(() => null));
        return salvo ? json(salvo) : erro("Parcela não encontrada.", 404);
      }
      if (req.method === "DELETE") return (await financeiro.excluirParcela(id)) ? json({ ok: true }) : erro("Parcela não encontrada.", 404);
    }
    if (rota === "custos" && req.method === "GET") return json(await financeiro.listarCustos());
    if (rota === "custos" && req.method === "POST") return json(await financeiro.criarCusto(await req.json().catch(() => null)), 201);
    const custo = /^custos\/(\d+)$/.exec(rota);
    if (custo) {
      const id = Number(custo[1]);
      if (req.method === "PATCH") {
        const salvo = await financeiro.atualizarCusto(id, await req.json().catch(() => null));
        return salvo ? json(salvo) : erro("Custo não encontrado.", 404);
      }
      if (req.method === "DELETE") return (await financeiro.excluirCusto(id)) ? json({ ok: true }) : erro("Custo não encontrado.", 404);
    }

    const tarefa = /^tarefas\/(\d+)$/.exec(rota);
    if (tarefa && req.method === "PATCH") {
      const corpo = (await req.json().catch(() => null)) as { concluida?: unknown } | null;
      if (typeof corpo?.concluida !== "boolean") return erro("Envie { concluida: true | false }.", 400);
      const ok = await dash.marcarTarefa(Number(tarefa[1]), corpo.concluida);
      return ok ? json({ ok: true }) : erro("Tarefa não encontrada.", 404);
    }

    return erro("Rota não encontrada.", 404);
  } catch (e) {
    if (e instanceof leads.ErroValidacao) return json({ erro: e.message, campos: e.campos }, 422);
    if (e instanceof whatsapp.ErroWhatsapp) return erro(e.message, e.status);
    if (e instanceof fluxo.ErroFluxo) return erro(e.message, e.status);
    if (e instanceof email.ErroEmail) return erro(e.message, e.status);
    if (e instanceof central.ErroLimite) return erro(e.message, 429);
    if (e instanceof prospeccao.ErroProspeccao) return erro(e.message, e.status);
    if (e instanceof atendimento.ErroAtendimento) return erro(e.message, e.status);
    if (e instanceof financeiro.ErroFinanceiro) return erro(e.message, e.status);
    console.error(`[api] ${req.method} /${rota}`, e);
    if (/row read limit|free tier/i.test(String((e as Error)?.message ?? e)))
      return erro("O banco (D1) atingiu o limite diário de leituras do plano grátis. Volta sozinho às 21h (Brasília) ou ao migrar para o plano pago.", 503);
    const msg = e instanceof ErroBanco ? e.message : "Erro interno. Tente de novo em instantes.";
    return erro(msg, 500);
  }
}
