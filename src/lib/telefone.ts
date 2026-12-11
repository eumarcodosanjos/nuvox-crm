/** Abre o WhatsApp de quem está usando o aparelho (wa.me), com o texto já escrito se houver. */
export function linkWhatsappPessoal(telefone: string | null | undefined, texto?: string): string | null {
  const numero = numeroWhatsapp(telefone);
  if (!numero) return null;
  const frase = texto?.trim();
  return frase ? `https://wa.me/${numero}?text=${encodeURIComponent(frase)}` : `https://wa.me/${numero}`;
}

import { primeiroNome, saudacao } from "./formato";

/** "Bom dia, Carla. Como estão as coisas?" no horário de São Paulo. Ignora um prefixo [TESTE]. */
export function oiPessoal(nome: string, agora = new Date()): string {
  const limpo = nome.replace(/^\s*\[[^\]]+\]\s*/, "");
  return `${saudacao(agora)}, ${primeiroNome(limpo || nome)}. Como estão as coisas?`;
}

/** Formato da Meta. Telefones nacionais sem DDI explícito mantêm o padrão brasileiro. */
export function numeroWhatsapp(telefone: string | null | undefined): string | null {
  const texto = telefone?.trim() ?? "";
  let digitos = texto.replace(/\D/g, "");
  if (texto.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digitos) ? digitos : null;
  if (digitos.startsWith("0")) digitos = digitos.slice(1);
  if (digitos.length === 10 || digitos.length === 11) digitos = "55" + digitos;
  return digitos.length >= 12 && digitos.length <= 15 ? digitos : null;
}
