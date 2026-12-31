// Übersetzt die Fehlerantwort der YouTube Data API in eine Anleitung.
const QUOTA = 'Das Suchkontingent ist aufgebraucht. YouTube-Links gehen weiterhin.';
const OFF = 'Die „YouTube Data API v3“ ist im Google-Projekt dieses Schlüssels nicht aktiviert. Aktiviere sie und warte ein paar Minuten.';
const APP = 'Der Schlüssel ist auf Apps oder IP-Adressen beschränkt. Wähle bei Google unter „Anwendungseinschränkungen“ die Option „Websites“.';
const TEXTS = {
  quotaExceeded: QUOTA, dailyLimitExceeded: QUOTA, rateLimitExceeded: QUOTA, RATE_LIMIT_EXCEEDED: QUOTA,
  accessNotConfigured: OFF, SERVICE_DISABLED: OFF,
  API_KEY_INVALID: 'Der API-Schlüssel ist ungültig. Prüfe ihn in den Einstellungen.',
  API_KEY_SERVICE_BLOCKED: 'Der Schlüssel ist nicht für YouTube freigegeben. Wähle bei Google unter „API-Einschränkungen“ die „YouTube Data API v3“ aus.',
  API_KEY_IP_ADDRESS_BLOCKED: APP, API_KEY_ANDROID_APP_BLOCKED: APP, API_KEY_IOS_APP_BLOCKED: APP,
};

export function searchError(status, data, origin) {
  const e = data?.error ?? {};
  // details ist genauer als errors
  const reasons = [...(e.details ?? []), ...(e.errors ?? [])].map((x) => x.reason).filter(Boolean);
  if (reasons.includes('API_KEY_HTTP_REFERRER_BLOCKED')) return `Der Schlüssel ist für diese Webadresse nicht freigegeben. Trage bei Google unter „Websites“ genau das ein: ${origin}/*`;
  const known = reasons.find((r) => TEXTS[r]);
  if (known) return TEXTS[known];
  const said = String(e.message ?? '').replace(/<[^>]*>/g, '').slice(0, 300);
  return `YouTube meldet Fehler ${status}${reasons[0] ? ` (${reasons[0]})` : ''}. ${said}`.trim();
}
