/**
 * Modelos de e-mail "Editorial" e "Destaque" (desenhados no Claude Design), um visual por produto.
 *
 * Feitos para os programas de e-mail: tabelas, cores no próprio elemento (o Gmail descarta o CSS do
 * <head> e o fundo do <body>), largura de 600px, fonte segura e nenhum SVG (o Gmail não mostra).
 * Todo texto que chega aqui já vem escapado e com {primeiro_nome} etc. preenchidos.
 */

export type ModeloEmail = "simples" | "editorial" | "destaque";

export type Beneficio = { t: string; d: string };

/** Campos do modelo, como o usuário escreve (texto puro). */
export type ConteudoModelo = {
  etiqueta?: string;
  titulo?: string;
  subtitulo?: string;
  beneficios?: Beneficio[];
  linhaBotao?: string;
  fechamentoTitulo?: string;
  fechamentoTexto?: string;
  assinatura?: string;
};

type Tema = {
  /** Editorial: botão, ✓ e etiqueta (precisa de contraste com texto branco). */
  forte: string;
  /** Editorial: fundo do círculo do ✓. */
  suave: string;
  /** Destaque: cor viva sobre o fundo escuro (texto do botão fica escuro). */
  viva: string;
  /** Destaque: fundo do topo e do rodapé. */
  escuro: string;
  /** Destaque: fundo da etiqueta sobre o escuro. */
  etiquetaFundo: string;
  /** Destaque: faixa final (fundo, título, texto). */
  faixa: string;
  faixaTitulo: string;
  faixaTexto: string;
};

const TEMAS: Record<string, Tema> = {
  // Nuvox Sistemas (Federações)
  "1": { forte: "#4A41AD", suave: "#ECEAF8", viva: "#8F87F2", escuro: "#0B0B0B", etiquetaFundo: "#221F45", faixa: "#EFEDFB", faixaTitulo: "#231C63", faixaTexto: "#4A4570" },
  // Nuvox Combat
  "2": { forte: "#5B21C9", suave: "#EEE6FB", viva: "#FF5CC8", escuro: "#0B0B0B", etiquetaFundo: "#3A1235", faixa: "#F3EEFD", faixaTitulo: "#2B0F5E", faixaTexto: "#4D3A73" },
  // Nuvox Academia
  "3": { forte: "#087A5A", suave: "#E2F3EC", viva: "#20D6A4", escuro: "#0B0B0B", etiquetaFundo: "#133A2F", faixa: "#E5F8F1", faixaTitulo: "#0B3B2C", faixaTexto: "#2F5A4C" },
  // GovEscolar
  "4": { forte: "#1B3A5C", suave: "#E3F3E9", viva: "#2BD46B", escuro: "#0E2238", etiquetaFundo: "#0F3D24", faixa: "#E6F4EC", faixaTitulo: "#0F3D24", faixaTexto: "#3A5A48" },
  // Nuvox (geral)
  nuvox: { forte: "#111111", suave: "#F1F5DC", viva: "#D4FF3D", escuro: "#0B0B0B", etiquetaFundo: "#2A3300", faixa: "#F4FFD6", faixaTitulo: "#2E3A00", faixaTexto: "#4C5A1E" },
};

const FONTE = "font-family:Arial,Helvetica,sans-serif";

export function temaDe(chave: string | null | undefined): Tema {
  return TEMAS[chave ?? ""] ?? TEMAS.nuvox!;
}

export type Pecas = {
  chave: string;
  nomeMarca: string;
  /** <img> pronta (ou null: escreve o nome). */
  logo: string | null;
  /** A logo foi feita para fundo claro? Decide a cor do cabeçalho no Editorial. */
  logoClara: boolean;
  /** Campos já escapados/preenchidos. */
  c: Required<Omit<ConteudoModelo, "beneficios">> & { beneficios: Beneficio[] };
  /** Corpo (parágrafos) já em HTML. */
  corpoHtml: string;
  botaoTexto: string | null;
  botaoLink: string | null;
  remetente: string;
  linkDescadastro: string;
  emailContato: string;
};

const casca = (titulo: string, fundo: string, miolo: string, rodape: string) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${titulo}</title>
<style>@media only screen and (max-width:520px){.nx-px{padding-left:22px!important;padding-right:22px!important}.nx-h1{font-size:26px!important;line-height:1.18!important}.nx-col{display:block!important;width:100%!important;box-sizing:border-box}.nx-fim{display:block!important;width:100%!important;padding:16px 0 0!important;text-align:left!important}}</style></head>
<body style="margin:0;padding:0;background:${fundo}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${fundo}" style="background:${fundo}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
${miolo}
</table>
${rodape}
</td></tr></table></body></html>`;

const rodapeSimples = (p: Pecas, comContato: boolean) =>
  `<p style="max-width:560px;margin:16px auto 0;padding:0 12px;${FONTE};font-size:12px;line-height:1.6;color:#85857F;text-align:center">${comContato ? `Nuvox · ${p.emailContato}<br>` : ""}Não quer mais receber nossos e-mails? <a href="${p.linkDescadastro}" style="color:#85857F">Descadastrar</a></p>`;

/** Botão "à prova de Outlook": tabela com fundo na célula. */
function botao(texto: string, link: string, fundo: string, cor: string, tamanho = 15, pad = "14px 26px") {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${fundo}" style="background:${fundo};border-radius:6px"><a href="${link}" style="display:inline-block;padding:${pad};${FONTE};font-size:${tamanho}px;font-weight:bold;color:${cor};text-decoration:none;border-radius:6px">${texto}</a></td></tr></table>`;
}

const nomeEscrito = (p: Pecas, cor: string) =>
  `<span style="${FONTE};font-size:15px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${cor}">${p.nomeMarca}</span>`;

/* ── Editorial: carta pessoal, fundo branco ─────────────────────── */

export function editorial(p: Pecas): string {
  const t = temaDe(p.chave);
  const cabecalhoEscuro = !!p.logo && !p.logoClara;
  const fundoCab = cabecalhoEscuro ? "#0B0B0B" : "#FFFFFF";
  const beneficios = p.c.beneficios
    .map(
      (b) => `<tr><td valign="top" width="42" style="padding:0 0 18px;width:42px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="28" height="28" align="center" bgcolor="${t.suave}" style="width:28px;height:28px;background:${t.suave};border-radius:14px;${FONTE};font-size:14px;font-weight:bold;color:${t.forte};line-height:28px">&#10003;</td></tr></table></td>
<td valign="top" style="padding:3px 0 18px;${FONTE}"><strong style="font-size:15px;color:#111111">${b.t}</strong>${b.d ? `<br><span style="font-size:14px;line-height:1.5;color:#5A5A56">${b.d}</span>` : ""}</td></tr>`,
    )
    .join("");
  const miolo = `<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td class="nx-px" bgcolor="${fundoCab}" style="background:${fundoCab};padding:${cabecalhoEscuro ? "16px" : "28px"} 40px ${cabecalhoEscuro ? "16px" : "20px"}">${p.logo ?? nomeEscrito(p, "#111111")}</td></tr>
${cabecalhoEscuro ? "" : `<tr><td class="nx-px" style="padding:0 40px"><div style="height:1px;line-height:1px;font-size:0;background:#ECECE8">&nbsp;</div></td></tr>`}
<tr><td class="nx-px" style="padding:36px 40px 8px;${FONTE}">
${p.c.etiqueta ? `<p style="margin:0 0 14px;font-size:13px;font-weight:bold;color:${p.chave === "4" ? "#008A35" : t.forte}">${p.c.etiqueta}</p>` : ""}
${p.c.titulo ? `<h1 class="nx-h1" style="margin:0 0 18px;font-size:30px;line-height:1.2;font-weight:bold;color:#111111;letter-spacing:-0.3px">${p.c.titulo}</h1>` : ""}
<div style="font-size:16px;line-height:1.65;color:#3D3D3A">${p.corpoHtml}</div>
</td></tr>
${beneficios ? `<tr><td class="nx-px" style="padding:8px 40px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${beneficios}</table></td></tr>` : ""}
${
  p.botaoTexto && p.botaoLink
    ? `<tr><td class="nx-px" style="padding:20px 40px 0">${botao(p.botaoTexto, p.botaoLink, t.forte, "#FFFFFF")}</td></tr>`
    : ""
}
${p.c.linhaBotao ? `<tr><td class="nx-px" style="padding:12px 40px 0;${FONTE};font-size:13px;line-height:1.5;color:#6B6B66">${p.c.linhaBotao}</td></tr>` : ""}
<tr><td class="nx-px" style="padding:32px 40px 36px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #ECECE8;padding-top:24px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="44" height="44" align="center" bgcolor="#111111" style="width:44px;height:44px;background:#111111;border-radius:22px;${FONTE};font-size:16px;font-weight:bold;color:#FFFFFF;line-height:44px">${p.remetente.slice(0, 1).toUpperCase()}</td>
<td style="padding-left:14px;${FONTE}"><strong style="font-size:15px;color:#111111">${p.remetente}</strong>${p.c.assinatura ? `<br><span style="font-size:13px;color:#6B6B66">${p.c.assinatura}</span>` : ""}</td>
</tr></table></td></tr></table></td></tr>
</table></td></tr>`;
  return casca(p.nomeMarca, "#EDEDEA", miolo, rodapeSimples(p, true));
}

/* ── Destaque: topo escuro, cartões e faixa final ───────────────── */

export function destaque(p: Pecas): string {
  const t = temaDe(p.chave);
  const cartao = (b: Beneficio | undefined) =>
    b
      ? `<td class="nx-col" valign="top" width="50%" style="width:50%;padding:6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#F5F5F2" style="background:#F5F5F2;border-radius:8px;padding:20px;${FONTE}">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="34" height="34" align="center" bgcolor="${t.escuro}" style="width:34px;height:34px;background:${t.escuro};border-radius:8px;font-size:16px;font-weight:bold;color:${t.viva};line-height:34px">&#10003;</td></tr></table>
<p style="margin:12px 0 0;font-size:15px;font-weight:bold;color:#111111">${b.t}</p>${b.d ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.5;color:#5A5A56">${b.d}</p>` : ""}
</td></tr></table></td>`
      : `<td class="nx-col" width="50%" style="width:50%;padding:0">&nbsp;</td>`;
  const linhas: string[] = [];
  for (let i = 0; i < p.c.beneficios.length; i += 2) linhas.push(`<tr>${cartao(p.c.beneficios[i])}${cartao(p.c.beneficios[i + 1])}</tr>`);
  const temBotao = !!(p.botaoTexto && p.botaoLink);
  const miolo = `<tr><td bgcolor="${t.escuro}" class="nx-px" style="background:${t.escuro};padding:28px 40px 44px;${FONTE}">
${p.logo ?? nomeEscrito(p, "#FFFFFF")}
${p.c.etiqueta ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:34px"><tr><td bgcolor="${t.etiquetaFundo}" style="background:${t.etiquetaFundo};border-radius:999px;padding:6px 12px;font-size:12px;font-weight:bold;color:${t.viva}">${p.c.etiqueta}</td></tr></table>` : `<div style="height:26px;line-height:26px;font-size:0">&nbsp;</div>`}
${p.c.titulo ? `<h1 class="nx-h1" style="margin:22px 0 0;font-size:34px;line-height:1.14;font-weight:bold;color:#FFFFFF;letter-spacing:-0.5px">${p.c.titulo}</h1>` : ""}
${p.c.subtitulo ? `<p style="margin:18px 0 0;font-size:16px;line-height:1.6;color:#C9C9C4">${p.c.subtitulo}</p>` : ""}
${temBotao ? `<div style="height:24px;line-height:24px;font-size:0">&nbsp;</div>${botao(p.botaoTexto!, p.botaoLink!, t.viva, "#0B0B0B")}` : ""}
</td></tr>
<tr><td bgcolor="${t.viva}" style="background:${t.viva};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td bgcolor="#FFFFFF" class="nx-px" style="background:#FFFFFF;padding:36px 40px 4px;${FONTE};font-size:16px;line-height:1.65;color:#3D3D3A">${p.corpoHtml}</td></tr>
${linhas.length ? `<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;padding:4px 34px 8px" class="nx-px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${linhas.join("")}</table></td></tr>` : ""}
${
  p.c.fechamentoTitulo || p.c.fechamentoTexto
    ? `<tr><td bgcolor="#FFFFFF" class="nx-px" style="background:#FFFFFF;padding:22px 40px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${t.faixa}" style="background:${t.faixa};border-radius:8px;padding:24px;${FONTE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle">${p.c.fechamentoTitulo ? `<p style="margin:0;font-size:16px;font-weight:bold;color:${t.faixaTitulo}">${p.c.fechamentoTitulo}</p>` : ""}${p.c.fechamentoTexto ? `<p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:${t.faixaTexto}">${p.c.fechamentoTexto}</p>` : ""}</td>
${temBotao ? `<td class="nx-fim" valign="middle" align="right" style="padding-left:16px">${botao("Começar", p.botaoLink!, t.escuro, "#FFFFFF", 14, "12px 18px")}</td>` : ""}
</tr></table></td></tr></table></td></tr>`
    : `<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;height:32px;line-height:32px;font-size:0">&nbsp;</td></tr>`
}
<tr><td bgcolor="${t.escuro}" class="nx-px" style="background:${t.escuro};padding:22px 40px;${FONTE};font-size:13px;color:#FFFFFF"><strong>${p.remetente}</strong>${p.c.assinatura ? ` · ${p.c.assinatura}` : ""}<br><span style="font-size:12px;color:#9A9A95">${p.emailContato}</span></td></tr>`;
  return casca(p.nomeMarca, "#EDEDEA", miolo, rodapeSimples(p, false));
}

/** Validação dos campos do modelo (limites de tamanho e no máximo 4 benefícios). */
export function validarConteudo(v: unknown): ConteudoModelo {
  const c = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const txt = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const beneficios = (Array.isArray(c.beneficios) ? c.beneficios : [])
    .slice(0, 4)
    .map((b) => {
      const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
      return { t: txt(o.t, 60), d: txt(o.d, 160) };
    })
    .filter((b) => b.t);
  return {
    etiqueta: txt(c.etiqueta, 60),
    titulo: txt(c.titulo, 120),
    subtitulo: txt(c.subtitulo, 300),
    beneficios,
    linhaBotao: txt(c.linhaBotao, 160),
    fechamentoTitulo: txt(c.fechamentoTitulo, 100),
    fechamentoTexto: txt(c.fechamentoTexto, 200),
    assinatura: txt(c.assinatura, 80),
  };
}
