/**
 * The API answers in English (it also serves agents and the MCP). The page says the common refusals in
 * Spanish, by reason code; anything else shows the server's own words after a Spanish lead-in.
 */
const ES: Record<string, string> = {
  RATE_LIMITED: "Demasiadas solicitudes desde esta red. Espera un minuto y vuelve a intentarlo.",
  DAILY_CAP_REACHED: "La wallet demo llegó a su tope de pedidos por hoy desde esta red. Prueba con tu propia wallet o vuelve mañana.",
  TOO_MANY_UNFUNDED_ORDERS: "Ya tienes 3 pedidos sin financiar. Financia uno o espera a que venzan (30 minutos).",
  INSUFFICIENT_FUNDS: "No hay USDC de prueba suficiente para pagar este escrow.",
  NO_USDC_TRUSTLINE: "Esta cuenta todavía no acepta USDC. Configúrala primero.",
  STATE_CHANGED: "El pedido cambió de estado mientras tanto. La página ya se está actualizando.",
  TX_EXPIRED: "La transacción venció antes de firmarse. Vuelve a intentarlo.",
  BAD_SEQ: "La cuenta cambió mientras firmabas. Vuelve a intentarlo.",
  TX_FAILED: "Stellar rechazó la transacción. Nada se movió; vuelve a intentarlo.",
  TW_ERROR: "Trustless Work no respondió bien. Vuelve a intentarlo en un momento.",
  WRONG_SIGNER: "Esa wallet no es la compradora de este pedido.",
  BAD_SIGNATURE: "La firma no corresponde a esta transacción.",
  HASH_MISMATCH: "La transacción firmada no es la que se preparó. Vuelve a intentarlo.",
  NOT_FOUND: "No se encontró lo que buscabas.",
  INVALID_BODY: "Faltan datos o no son válidos.",
  UNAUTHORIZED: "No tienes permiso para hacer esto.",
};

export function apiMessage(reasonCode: string | undefined, message: string | undefined): string {
  if (reasonCode && ES[reasonCode]) return ES[reasonCode];
  return message ? `El servidor respondió: ${message}` : "Algo salió mal. Vuelve a intentarlo.";
}
