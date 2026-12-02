/**
 * Textos prontos dos modelos Editorial e Destaque, por produto (os mesmos do Claude Design).
 * Ao escolher modelo + marca na nova campanha, os campos vêm preenchidos com isto.
 */

export type ModeloEmail = "simples" | "editorial" | "destaque";
export type Beneficio = { t: string; d: string };
export type ConteudoModelo = {
  etiqueta: string;
  titulo: string;
  subtitulo: string;
  beneficios: Beneficio[];
  linhaBotao: string;
  fechamentoTitulo: string;
  fechamentoTexto: string;
  assinatura: string;
};
export type Predefinido = { assunto: string; corpo: string; botaoTexto: string; conteudo: ConteudoModelo };

export const VAZIO: ConteudoModelo = {
  etiqueta: "",
  titulo: "",
  subtitulo: "",
  beneficios: [],
  linhaBotao: "",
  fechamentoTitulo: "",
  fechamentoTexto: "",
  assinatura: "",
};

type PorProduto = { editorial: Predefinido; destaque: Predefinido };

const ACADEMIA: PorProduto = {
  editorial: {
    assunto: "{primeiro_nome}, chamada e exame de faixa num app só",
    corpo:
      "Olá, {primeiro_nome}! A rotina de um dojô já é puxada. Chamada no papel, mensalidade atrasada e planilha desatualizada só tiram tempo do treino. O Nuvox Academia junta tudo num lugar só.",
    botaoTexto: "Quero testar 7 dias grátis",
    conteudo: {
      ...VAZIO,
      etiqueta: "7 dias grátis, sem fidelidade",
      titulo: "Sua academia organizada, do tatame ao financeiro.",
      beneficios: [
        { t: "Chamada em segundos", d: "Com QR Code ou um toque no celular, direto no tatame." },
        { t: "Exames de faixa sem planilha", d: "O sistema mostra quem está apto pela presença e pelo tempo de faixa." },
        { t: "Mensalidades em dia", d: "Lembretes automáticos pelo WhatsApp para quem está atrasado." },
        { t: "App para pais e alunos", d: "Carteirinha digital com QR Code e a evolução de cada aluno." },
      ],
      linhaBotao: "Depois, R$ 59,90 por mês ou R$ 599 por ano. Cancela em um clique.",
      assinatura: "Nuvox Academia · feito por quem vive o tatame",
    },
  },
  destaque: {
    assunto: "Menos burocracia, mais tatame, {primeiro_nome}",
    corpo: "Olá, {primeiro_nome}! Se a sua academia ainda roda em caderno e planilha, veja o que muda já na primeira semana:",
    botaoTexto: "Quero testar 7 dias grátis",
    conteudo: {
      ...VAZIO,
      etiqueta: "7 dias grátis, todos os recursos",
      titulo: "Menos burocracia. Mais tatame.",
      subtitulo: "Chamada, exames de faixa, mensalidades e carteirinha digital no mesmo app, feito por quem vive o dojô.",
      beneficios: [
        { t: "Chamada em segundos", d: "QR Code ou um toque, direto no tatame." },
        { t: "Exames de faixa", d: "Veja quem está apto por presença e tempo de faixa." },
        { t: "Mensalidades em dia", d: "Lembretes automáticos pelo WhatsApp." },
        { t: "App para pais e alunos", d: "Carteirinha digital e evolução de cada aluno." },
      ],
      fechamentoTitulo: "Do cadastro à primeira chamada em 10 minutos",
      fechamentoTexto: "Depois, R$ 59,90/mês ou R$ 599/ano. Cancela em um clique.",
      assinatura: "Nuvox Academia",
    },
  },
};

const COMBAT: PorProduto = {
  editorial: {
    assunto: "{primeiro_nome}, sua próxima competição sem papel",
    corpo:
      "Olá, {primeiro_nome}! Organizar um campeonato não precisa de planilha, chave no papel e fila na mesa de controle. O Nuvox Combat cuida de tudo, e o público acompanha em tempo real.",
    botaoTexto: "Solicitar demonstração",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para federações, clubes e organizadores",
      titulo: "Sua próxima competição, da inscrição ao pódio.",
      beneficios: [
        { t: "Inscrições online", d: "Portal do evento com preço por prazo, por atleta e por equipe." },
        { t: "Chaves e sorteio automáticos", d: "Kata e kumite montados na hora, sem papel na mesa." },
        { t: "Placar ao vivo na TV", d: "Placar sincronizado com a tela do ginásio e pódio publicado." },
        { t: "Página pública com QR Code", d: "Atletas, técnicos e público acompanham chaves e resultados." },
      ],
      linhaBotao: "Mostramos a plataforma com uma competição de exemplo, em 20 minutos.",
      assinatura: "Nuvox Combat · tecnologia a serviço do karatê",
    },
  },
  destaque: {
    assunto: "{primeiro_nome}, da inscrição ao pódio sem papel",
    corpo: "Olá, {primeiro_nome}! Para o seu próximo campeonato, é isto que sai da mesa de controle e vai para o sistema:",
    botaoTexto: "Solicitar demonstração",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para federações, clubes e organizadores",
      titulo: "Da inscrição ao pódio.",
      subtitulo: "Inscrições, chaves, placar na TV e resultados publicados numa plataforma só, feita para competições de karatê.",
      beneficios: [
        { t: "Inscrições online", d: "Portal com preço por prazo, atleta e equipe." },
        { t: "Chaves automáticas", d: "Kata e kumite sorteados na hora." },
        { t: "Placar ao vivo", d: "Sincronizado com a TV do ginásio." },
        { t: "Página pública", d: "Chaves e resultados com QR Code para o público." },
      ],
      fechamentoTitulo: "Funciona até sem internet no ginásio",
      fechamentoTexto: "Modo local mantém as lutas rodando e sincroniza depois.",
      assinatura: "Nuvox Combat",
    },
  },
};

const SISTEMAS: PorProduto = {
  editorial: {
    assunto: "{primeiro_nome}, sua federação inteira num só sistema",
    corpo:
      "Olá, {primeiro_nome}! Filiação por planilha, documentos por e-mail e cobrança no grupo do WhatsApp dão trabalho e geram erro. Com o Nuvox Sistemas, a federação organiza tudo e cada clube cuida dos próprios atletas.",
    botaoTexto: "Agendar uma demonstração",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para federações esportivas",
      titulo: "A federação inteira num só sistema, cada um no seu acesso.",
      beneficios: [
        { t: "Clubes cadastram os próprios atletas", d: "A federação libera o acesso e cada clube vê só a sua equipe." },
        { t: "Filiação e documentos no sistema", d: "Atletas, clubes e documentos organizados, sem planilha." },
        { t: "Competições e financeiro num painel", d: "Eventos, cobranças e relatórios da federação no mesmo lugar." },
        { t: "Dados isolados e protegidos", d: "Cada federação com seus dados separados e acesso por perfil." },
      ],
      linhaBotao: "Mostramos com os dados de exemplo de uma federação de karatê.",
      assinatura: "Nuvox Sistemas · gestão para federações",
    },
  },
  destaque: {
    assunto: "{primeiro_nome}, a federação organizada de ponta a ponta",
    corpo: "Olá, {primeiro_nome}! Veja o que sai da planilha e do grupo de WhatsApp e passa a ficar organizado no sistema:",
    botaoTexto: "Agendar demonstração",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para federações esportivas",
      titulo: "A federação inteira, num só sistema.",
      subtitulo: "A federação gerencia tudo e cada clube filiado cuida dos próprios atletas, com acesso separado e dados protegidos.",
      beneficios: [
        { t: "Clubes filiados", d: "Cada clube cadastra e vê só os próprios atletas." },
        { t: "Atletas e documentos", d: "Filiação e papéis organizados, sem planilha." },
        { t: "Competições", d: "Eventos da federação no mesmo sistema." },
        { t: "Financeiro", d: "Cobranças e relatórios num painel só." },
      ],
      fechamentoTitulo: "Veja com os dados de uma federação de exemplo",
      fechamentoTexto: "Demonstração online, no horário que for melhor para você.",
      assinatura: "Nuvox Sistemas",
    },
  },
};

const GOVESCOLAR: PorProduto = {
  editorial: {
    assunto: "{primeiro_nome}, a rede de ensino inteira num painel",
    corpo:
      "Olá, {primeiro_nome}! Quando cada escola guarda os dados do seu jeito, a secretaria demora para enxergar a rede. O GovEscolar reúne escolas, turmas e alunos num sistema só, com a informação pronta para decidir.",
    botaoTexto: "Agendar uma apresentação",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para secretarias de educação",
      titulo: "Toda a rede de ensino num só painel.",
      beneficios: [
        { t: "A rede inteira num painel", d: "Escolas, turmas e alunos da rede vistos de um só lugar." },
        { t: "Cada escola no seu acesso", d: "Direção e secretaria trabalham no mesmo sistema, cada uma com seu perfil." },
      ],
      linhaBotao: "Apresentamos para a equipe da secretaria, online, em 30 minutos.",
      assinatura: "GovEscolar · Nuvox",
    },
  },
  destaque: {
    assunto: "{primeiro_nome}, a rede de ensino num só painel",
    corpo: "Olá, {primeiro_nome}! O que a sua secretaria passa a ter num só lugar:",
    botaoTexto: "Agendar apresentação",
    conteudo: {
      ...VAZIO,
      etiqueta: "Para secretarias de educação",
      titulo: "Toda a rede de ensino num só painel.",
      subtitulo: "Escolas, turmas e alunos reunidos num sistema, com a informação pronta para a secretaria decidir.",
      beneficios: [
        { t: "Visão da rede", d: "Todas as escolas num painel da secretaria." },
        { t: "Escolas e turmas", d: "Cada escola no seu acesso, no mesmo sistema." },
      ],
      fechamentoTitulo: "Apresentação para a equipe da secretaria",
      fechamentoTexto: "Online, em 30 minutos, no horário da sua equipe.",
      assinatura: "GovEscolar",
    },
  },
};

const NUVOX: PorProduto = {
  editorial: {
    assunto: "{primeiro_nome}, novidades da Nuvox",
    corpo: "Olá, {primeiro_nome}! ",
    botaoTexto: "Falar no WhatsApp",
    conteudo: { ...VAZIO, titulo: "", assinatura: "Nuvox" },
  },
  destaque: {
    assunto: "{primeiro_nome}, novidades da Nuvox",
    corpo: "Olá, {primeiro_nome}! ",
    botaoTexto: "Falar no WhatsApp",
    conteudo: { ...VAZIO, assinatura: "Nuvox" },
  },
};

const PRESETS: Record<string, PorProduto> = { "1": SISTEMAS, "2": COMBAT, "3": ACADEMIA, "4": GOVESCOLAR, nuvox: NUVOX };

export function predefinido(marca: string, modelo: ModeloEmail): Predefinido | null {
  if (modelo === "simples") return null;
  const p = PRESETS[marca];
  return p ? structuredClone(p[modelo]) : null;
}

/* ── Textos prontos de campanhas (escolhidos na nova campanha) ───── */

export type TextoPronto = { id: string; nome: string; marca: string; modelo: Exclude<ModeloEmail, "simples">; dados: Predefinido };

export const TEXTOS_PRONTOS: TextoPronto[] = [
  {
    id: "academia-fim-de-ano",
    nome: "Academia · 2027 organizado (exames e matrículas)",
    marca: "3",
    modelo: "destaque",
    dados: {
      assunto: "{primeiro_nome}, janeiro começa sem planilha?",
      corpo:
        "Olá, {primeiro_nome}! Dezembro é a época mais corrida do dojô: exames de faixa, festa de encerramento e as matrículas de janeiro chegando. É o melhor momento para tirar a academia do caderno:",
      botaoTexto: "Quero testar 7 dias grátis",
      conteudo: {
        ...VAZIO,
        etiqueta: "Para começar 2027 organizado",
        titulo: "Exames de dezembro. Matrículas de janeiro. Tudo num app.",
        subtitulo:
          "Veja quem está apto para a próxima faixa, receba as matrículas novas e deixe as mensalidades no automático antes do ano começar.",
        beneficios: [
          { t: "Exames de faixa", d: "O sistema mostra quem está apto pela presença e pelo tempo de faixa." },
          { t: "Matrícula e carteirinha", d: "Aluno novo cadastrado na hora, com carteirinha digital e QR Code." },
          { t: "Mensalidades em dia", d: "Lembretes automáticos pelo WhatsApp, sem você cobrar um por um." },
          { t: "App para pais e alunos", d: "Cada família acompanha presença, faixa e evolução." },
        ],
        fechamentoTitulo: "Configure em 10 minutos, ainda este ano",
        fechamentoTexto: "7 dias grátis. Depois, R$ 59,90/mês ou R$ 599/ano. Cancela em um clique.",
        assinatura: "Nuvox Academia",
      },
    },
  },
];
