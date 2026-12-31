export const WHATSAPP_PHRASES = [
  'La pasión por servirte es el motor que nunca se apaga.',
  'Tu confianza es el combustible; nuestra vocación, el motor.',
  'Encendemos cada jornada con la meta de darte el mejor rendimiento.',
  'Más que piezas de recambio, entregamos la potencia de un servicio comprometido.',
  'Aceleramos soluciones para que tus proyectos nunca se detengan.',
  'Alineamos cada detalle de nuestra atención a la altura de tu camino.',
  'La tracción que necesitas para avanzar con total seguridad.',
  'Calidad en cada repuesto, dirección firme en cada asesoría.',
  'Sincronizamos nuestra dedicación para mantener tu marcha perfecta.',
  'Atención precisa y repuestos firmes: el engranaje de tu tranquilidad.',
  'Tu satisfacción es la fuerza que mueve cada uno de nuestros engranajes.',
  'Ajustamos cada solución con la precisión que tu trabajo merece.',
] as const;

export function getRandomWhatsAppPhrase(): string {
  return WHATSAPP_PHRASES[Math.floor(Math.random() * WHATSAPP_PHRASES.length)];
}

export interface WhatsAppMessageOptions {
  clientName?: string | null;
  documentType?: string | null;
  phrase?: string;
}

/**
 * Builds a concise WhatsApp caption containing only greeting, document type,
 * and closing phrase, leaving full line items and pricing for the attached image/PDF.
 */
export function buildWhatsAppQuoteMessage({
  clientName,
  documentType,
  phrase,
}: WhatsAppMessageOptions = {}): string {
  const rawName = clientName?.trim() || '';
  const bracketMatch = rawName.match(/^\[(.*?)\]\s*(.*)$/);
  const cleanName = (bracketMatch ? bracketMatch[2] : rawName).trim();
  const resolvedDoc = (documentType || bracketMatch?.[1] || 'cotización').trim().toLowerCase();

  const greeting = cleanName ? `Hola *${cleanName}*,` : 'Hola,';
  const closingPhrase = phrase || getRandomWhatsAppPhrase();

  return `${greeting} adjunto tu ${resolvedDoc} de *Repuestos Sotomayor*.\n\n_${closingPhrase}_`;
}

/**
 * Normalizes Venezuelan phone numbers (handles +58, 0058, 580..., 0412..., 412..., etc.).
 */
export function normalizeVenezuelanPhone(raw?: string | null): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 13 && digits.startsWith('580')) {
    return `58${digits.slice(3)}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `58${digits.slice(1)}`;
  }
  if (digits.length === 10 && (digits.startsWith('4') || digits.startsWith('2'))) {
    return `58${digits}`;
  }
  return digits;
}

/**
 * Safely triggers a Blob download without revoking the Object URL prematurely.
 */
export function downloadBlobSafely(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10000);
}

/**
 * Opens WhatsApp directly into the chat:
 * - On desktop: uses `whatsapp://send?...` via anchor click (opens Windows WhatsApp Desktop
 *   directly without leaving an empty tab or hitting popup blockers).
 * - On mobile: uses `https://api.whatsapp.com/send?...`.
 */
export function openWhatsAppChat({
  phone,
  message,
}: {
  phone?: string | null;
  message: string;
}): { url: string; fallbackUrl: string } {
  const normalizedPhone = normalizeVenezuelanPhone(phone);
  const query = normalizedPhone
    ? `phone=${normalizedPhone}&text=${encodeURIComponent(message)}`
    : `text=${encodeURIComponent(message)}`;

  const desktopAppUrl = `whatsapp://send?${query}`;
  const webApiUrl = `https://api.whatsapp.com/send?${query}`;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (!isMobile) {
    const a = document.createElement('a');
    a.href = desktopAppUrl;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { url: desktopAppUrl, fallbackUrl: webApiUrl };
  }

  const win = window.open(webApiUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    const a = document.createElement('a');
    a.href = webApiUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  return { url: webApiUrl, fallbackUrl: webApiUrl };
}
