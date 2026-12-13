// Sends one email through Brevo's transactional email API (https://developers.brevo.com/reference/sendtransacemail).
// fetchImpl is replaceable so tests never call Brevo.
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export async function sendBrevoEmail({ apiKey, message, fetchImpl = fetch }) {
  const response = await fetchImpl(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    // Brevo explains failures in the body, e.g. {"code":"unauthorized","message":"Key not found"}.
    const detail = await response.text().catch(() => '');
    throw new Error(`Brevo responded ${response.status}: ${detail.slice(0, 500)}`);
  }
  return response.json().catch(() => ({}));
}
