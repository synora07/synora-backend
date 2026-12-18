// ============================================
// SYNORA - Takt fuer Perplexity (Kiara-Fix K7)
// ============================================
// Gemessen am 17.12.2026 im Testlauf mit echten KIs: 68 von 83
// Perplexity-Anfragen kamen mit "429 Request rate limit exceeded"
// zurueck. Eine Frage dauerte 55 Sekunden.
//
// Der Grund: Ein Perplexity-Konto ohne bisherige Kaeufe (Tier 0)
// darf 50 Anfragen pro Minute schicken - und nur EINE pro Sekunde.
// Kiara schickt pro Suche vier gleichzeitig (3x Produktwissen,
// 1x Testrecherche). Drei davon wurden abgewiesen, wiederholt,
// wieder abgewiesen. Das Wissen fehlte, und die Wartezeit wuchs.
//
// Jetzt bekommt jede Anfrage einen Startplatz im Takt: hoechstens
// PERPLEXITY_PRO_SEKUNDE pro Sekunde und PERPLEXITY_PRO_MINUTE pro
// Minute. Die vierte Anfrage startet so rund 3 Sekunden nach der
// ersten - statt dreimal abgewiesen zu werden.
//
// Muesste eine Anfrage laenger als WARTE_MAX_MS warten (viele Nutzer
// gleichzeitig), wird sie uebersprungen. Produktwissen ist eine
// Zugabe - die Suche laeuft ohne weiter, nur mit weniger Angaben.
//
// EINSTELLUNGEN (.env / Railway), nur noetig nach einem Tier-Wechsel:
//   PERPLEXITY_PRO_SEKUNDE=1    Tier 0: 1   | Tier 1 ($50 gekauft): 3
//   PERPLEXITY_PRO_MINUTE=45    Tier 0: 50  | Tier 1: 150 (mit Abstand)
//
// Gilt pro Server-Prozess. Laeuft SYNORA spaeter auf mehreren
// Instanzen, teilen sie sich das Konto - dann die Werte teilen.
// ============================================
'use strict';

function zahl(name, vorgabe, minimum) {
  const roh = process.env[name];
  if (roh === undefined || String(roh).trim() === '') return vorgabe;
  const wert = Number(roh);
  return Number.isFinite(wert) && wert >= minimum ? wert : vorgabe;
}

const PRO_SEKUNDE = zahl('PERPLEXITY_PRO_SEKUNDE', 1, 0.1);
const PRO_MINUTE = Math.floor(zahl('PERPLEXITY_PRO_MINUTE', 45, 1));
// Etwas Luft, damit Uhren-Ungenauigkeit nicht doch ein 429 ausloest
const ABSTAND_MS = Math.ceil(1000 / PRO_SEKUNDE) + 150;
const WARTE_MAX_MS = zahl('PERPLEXITY_WARTE_MAX_MS', 8000, 0);
const MINUTE_MS = 60 * 1000;

let naechsterStart = 0;      // fruehester Start fuer die naechste Anfrage
const starts = [];           // vergebene Startzeiten (aufsteigend)

function schlafen(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Startplatz holen. Der Platz wird SOFORT vergeben (ohne await
 * dazwischen), damit zwei gleichzeitige Aufrufe nie denselben bekommen.
 * @returns {Promise<boolean>} false = zu lange Wartezeit, nicht senden
 */
async function warten(maxWartenMs = WARTE_MAX_MS) {
  const jetzt = Date.now();
  while (starts.length && starts[0] <= jetzt - MINUTE_MS) starts.shift();

  let start = Math.max(jetzt, naechsterStart);
  if (starts.length >= PRO_MINUTE) {
    start = Math.max(start, starts[starts.length - PRO_MINUTE] + MINUTE_MS);
  }

  const wartezeit = start - jetzt;
  if (wartezeit > maxWartenMs) return false;

  naechsterStart = start + ABSTAND_MS;
  starts.push(start);
  if (wartezeit > 0) await schlafen(wartezeit);
  return true;
}

/** Nach einem 429 (z.B. von einer anderen Instanz): alle kurz bremsen. */
function bremsen(ms = 2000) {
  const bis = Date.now() + Math.min(Math.max(ms, 0), 10000);
  if (bis > naechsterStart) naechsterStart = bis;
}

module.exports = { warten, bremsen, PRO_SEKUNDE, PRO_MINUTE, ABSTAND_MS, WARTE_MAX_MS };
