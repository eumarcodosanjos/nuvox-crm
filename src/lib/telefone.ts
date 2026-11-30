/** Formato da Meta. Telefones nacionais sem DDI explícito mantêm o padrão brasileiro. */
export function numeroWhatsapp(telefone: string | null | undefined): string | null {
  const texto = telefone?.trim() ?? "";
  let digitos = texto.replace(/\D/g, "");
  if (texto.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digitos) ? digitos : null;
  if (digitos.startsWith("0")) digitos = digitos.slice(1);
  if (digitos.length === 10 || digitos.length === 11) digitos = "55" + digitos;
  return digitos.length >= 12 && digitos.length <= 15 ? digitos : null;
}
