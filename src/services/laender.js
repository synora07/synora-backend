// ============================================
// SYNORA - Laender-Paket (International, Schritt I1)
// ============================================
// Gebaut am 3.12.2026. Entscheid Pavinash: Kiara wird international.
//
// Hier steht ALLES, was von Land zu Land verschieden ist: Sprache,
// Waehrung, wie Google Shopping das Land findet, Testhaeuser. Der
// restliche Code fragt nur noch dieses Paket - so kommt ein neues
// Land dazu, ohne dass man an zehn Stellen "CH" suchen muss.
//
// ZWEI SCHLOESSER, BEVOR EIN LAND FUER KUNDEN LAEUFT
//
//   1. status: 'live' hier im Paket. Das setzt nur, wer den Code
//      aendert - und zwar erst, wenn fuer dieses Land das
//      Shop-Vertrauen steht (International I5) und der Pruefstand
//      bestanden ist (I7). Sonst empfiehlt Kiara im Ausland auch
//      unserioese Haendler, weil die Shop-Stufen nur Schweizer
//      Shops kennen.
//   2. LAENDER_AKTIV in Railway (z. B. "CH,DE,AT"). Damit laesst sich
//      ein Land ohne neuen Code wieder abschalten. Ein Land, das
//      hier nicht 'live' ist, schaltet auch diese Variable NICHT ein.
//
// Die Schweiz ist der Heimmarkt und immer erlaubt. Alles, was nicht
// passt - unbekanntes Land, Tippfehler, Angriff -, wird zur Schweiz.
// So bleibt fuer alle heutigen Nutzer alles genau wie bisher.
//
// Was hier NICHT steht: Preise, Zollgrenzen, MwSt-Saetze. Solche
// Zahlen kommen erst dazu, wenn sie mit amtlicher Quelle geprueft
// sind (Regel: keine Zahl ohne Beleg).
// ============================================

'use strict';

const STANDARD = 'CH';

// "UK" ist bei Google das Land fuer Grossbritannien, ISO sagt "GB".
const ALIAS = { UK: 'GB' };

function einfrieren(obj) {
  for (const wert of Object.values(obj)) {
    if (wert && typeof wert === 'object' && !Object.isFrozen(wert)) einfrieren(wert);
  }
  return Object.freeze(obj);
}

const LAENDER = einfrieren({
  CH: {
    code: 'CH',
    name: 'Schweiz',
    sprache: 'de',
    sprachen: ['de', 'fr', 'it'],
    waehrung: 'CHF',
    // Genau die Werte, die serpApiService.js bisher fest hatte.
    suche: { gl: 'ch', hl: 'de', location: 'Switzerland' },
    status: 'live',
    testhaeuser: ['ktipp.ch', 'saldo.ch', 'srf.ch', 'tcs.ch', 'test.de', 'heise.de', 'chip.de',
      'computerbild.de', 'rtings.com', 'notebookcheck.com']
  },
  DE: {
    code: 'DE',
    name: 'Deutschland',
    sprache: 'de',
    sprachen: ['de'],
    waehrung: 'EUR',
    suche: { gl: 'de', hl: 'de', location: 'Germany' },
    status: 'vorbereitet',
    testhaeuser: ['test.de', 'oekotest.de', 'heise.de', 'chip.de', 'computerbild.de', 'connect.de',
      'golem.de', 'adac.de', 'notebookcheck.com', 'rtings.com']
  },
  AT: {
    code: 'AT',
    name: 'Oesterreich',
    sprache: 'de',
    sprachen: ['de'],
    waehrung: 'EUR',
    suche: { gl: 'at', hl: 'de', location: 'Austria' },
    status: 'vorbereitet',
    testhaeuser: ['konsument.at', 'oeamtc.at', 'test.de', 'heise.de', 'chip.de', 'computerbild.de',
      'notebookcheck.com', 'rtings.com']
  },
  US: {
    code: 'US',
    name: 'USA',
    sprache: 'en',
    sprachen: ['en'],
    waehrung: 'USD',
    suche: { gl: 'us', hl: 'en', location: 'United States' },
    status: 'vorbereitet',
    testhaeuser: ['consumerreports.org', 'rtings.com', 'nytimes.com', 'cnet.com', 'tomsguide.com',
      'theverge.com', 'pcmag.com', 'notebookcheck.net']
  },
  GB: {
    code: 'GB',
    name: 'Grossbritannien',
    sprache: 'en',
    sprachen: ['en'],
    waehrung: 'GBP',
    suche: { gl: 'uk', hl: 'en', location: 'United Kingdom' },
    status: 'vorbereitet',
    testhaeuser: ['which.co.uk', 'whathifi.com', 'techradar.com', 'trustedreviews.com',
      'expertreviews.co.uk', 'rtings.com']
  },
  FR: {
    code: 'FR',
    name: 'Frankreich',
    sprache: 'fr',
    sprachen: ['fr'],
    waehrung: 'EUR',
    suche: { gl: 'fr', hl: 'fr', location: 'France' },
    status: 'vorbereitet',
    testhaeuser: ['quechoisir.org', 'lesnumeriques.com', '60millions-mag.com', '01net.com', 'frandroid.com']
  },
  IT: {
    code: 'IT',
    name: 'Italien',
    sprache: 'it',
    sprachen: ['it'],
    waehrung: 'EUR',
    suche: { gl: 'it', hl: 'it', location: 'Italy' },
    status: 'vorbereitet',
    testhaeuser: ['altroconsumo.it', 'hdblog.it', 'tomshw.it', 'dday.it']
  }
});

/** "ch", " de ", "UK" -> "CH", "DE", "GB". Unbekannt oder kein Text -> null. */
function normalisieren(code) {
  if (typeof code !== 'string') return null;
  const roh = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(roh)) return null;
  const c = ALIAS[roh] || roh;
  return Object.prototype.hasOwnProperty.call(LAENDER, c) ? c : null;
}

let gewarnt = false;

/**
 * Laender, die Kunden jetzt benutzen duerfen: 'live' im Paket UND in
 * LAENDER_AKTIV. Die Schweiz ist immer dabei und steht vorne.
 */
function aktive() {
  const roh = process.env.LAENDER_AKTIV;
  const gewuenscht = String(roh === undefined || String(roh).trim() === '' ? STANDARD : roh)
    .split(',').map((s) => s.trim()).filter(Boolean);
  const erlaubt = [STANDARD];
  const abgelehnt = [];
  for (const w of gewuenscht) {
    const c = normalisieren(w);
    if (!c) { abgelehnt.push(`${w} (unbekannt)`); continue; }
    if (LAENDER[c].status !== 'live') { abgelehnt.push(`${c} (noch nicht freigegeben)`); continue; }
    if (!erlaubt.includes(c)) erlaubt.push(c);
  }
  if (abgelehnt.length && !gewarnt) {
    gewarnt = true;
    console.warn(`[laender] LAENDER_AKTIV: bleibt aus: ${abgelehnt.join(', ')}. ` +
      'Ein Land wird erst live, wenn Shop-Vertrauen und Pruefstand stehen.');
  }
  return erlaubt;
}

/**
 * Reine Auswahl ohne Umgebung - darum gut pruefbar.
 * @param {Array<*>} wuensche  in Reihenfolge des Vorrangs
 * @param {string[]} erlaubt
 */
function waehlen(wuensche, erlaubt) {
  const liste = Array.isArray(erlaubt) ? erlaubt : [STANDARD];
  for (const w of Array.isArray(wuensche) ? wuensche : []) {
    const c = normalisieren(w);
    if (c && liste.includes(c)) return c;
  }
  return STANDARD;
}

/**
 * Das Land fuer eine Anfrage. Vorrang:
 *   1. was das Frontend mitschickt (req.body.land) - der Nutzer hat es gewaehlt
 *   2. das Land im Konto (req.user.settings.country)
 *   3. Schweiz
 * Wirft nie. Ergebnis ist immer ein Land aus aktive().
 */
function ausAnfrage(req) {
  try {
    const koerper = req && req.body && typeof req.body === 'object' ? req.body : {};
    const konto = req && req.user && req.user.settings ? req.user.settings.country : undefined;
    return waehlen([koerper.land, konto], aktive());
  } catch (_) {
    return STANDARD;
  }
}

/** Das ganze Paket. Unbekannt -> Schweiz. */
function paket(code) {
  return LAENDER[normalisieren(code) || STANDARD];
}

/** gl, hl, location fuer SerpApi. Unbekannt -> Schweiz, wie bisher. */
function suchParameter(code) {
  return { ...paket(code).suche };
}

function waehrung(code) {
  return paket(code).waehrung;
}

module.exports = {
  STANDARD,
  LAENDER,
  normalisieren,
  aktive,
  waehlen,
  ausAnfrage,
  paket,
  suchParameter,
  waehrung
};
