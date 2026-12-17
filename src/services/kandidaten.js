// ============================================
// SYNORA - Kandidaten-Recherche (Kiara, Schritt 2)
// ============================================
// Gebaut am 30.11.2026. Fassung 6.12.2026-3
//
// FASSUNG 2 (6.12.2026, nach dem ersten Live-Test):
//   - Abgleich ueber das KENNZEICHEN des Modells ("EP5447", "WH-1000XM6",
//     "ECAM450.55.S"), nicht ueber jedes Wort. "Philips EP5447/90 Series 5400"
//     steht in Shops als "Philips EP5447/90 Kaffeevollautomat".
//     Klammern (Artikelnummern) und Woerter wie "Series" zaehlen nicht.
//   - Nachsuche mit Marke + Kennzeichen statt dem ganzen Namen.
//   - Anweisung weniger streng: aktuelle Tests bevorzugt, nicht nur aus
//     diesem Jahr. Leere Liste nur, wenn wirklich nichts gefunden.
//
// DAS PROBLEM, DAS DIESER BAUSTEIN LOEST
//
//   Heute nimmt Kiara die ersten 20 Treffer von Google Shopping und
//   waehlt daraus 3. Google sortiert aber nach Werbung und Klicks,
//   nicht nach Qualitaet. Ist der Testsieger nicht unter den 20,
//   kann Kiara ihn nie empfehlen - egal wie gut das Modell danach ist.
//
//   Ein Fachverkaeufer macht es umgekehrt: Er weiss zuerst, WELCHE
//   Modelle gut sind, und schaut dann, wo es sie gibt und was sie
//   kosten. Genau das macht dieser Baustein.
//
// DER ABLAUF
//
//   1. Recherche: Perplexity sucht im Netz, welche Modelle in
//      unabhaengigen Tests fuer diesen Bedarf vorne liegen.
//      Jedes Modell braucht eine ECHTE Quelle aus den Suchergebnissen
//      von Perplexity. Ohne unabhaengige Quelle fliegt es raus.
//   2. Abgleich: Sind diese Modelle schon unter den 20 Treffern?
//   3. Nachsuchen: Nur fuer die fehlenden fragt SerpApi in der Schweiz
//      nach (hoechstens 4 Suchen).
//
// WAS DER CODE PRUEFT (nicht der Prompt)
//
//   - Regel 1: Preise und Verfuegbarkeit kommen NUR von SerpApi.
//     Jedes Textfeld der Recherche laeuft durch denselben Filter wie
//     in perplexityService.js. Ein Preis im Grund-Text = Text weg.
//   - Regel 2: Keine Behauptung ohne Beleg. Ein Kandidat zaehlt nur,
//     wenn er auf eine Quelle zeigt, die Perplexity WIRKLICH geliefert
//     hat. Shopseiten und Herstellerseiten gelten nicht als Beleg.
//   - Ein Angebot gehoert nur dann zu einem Kandidaten, wenn Marke und
//     ALLE Teile der Modellbezeichnung im Titel stehen. "iPhone 16" ist
//     nicht "iPhone 16 Pro". "Ohrpolster fuer Sony WH-1000XM5" ist
//     kein Kopfhoerer.
//
// null HEISST: ALLES LAEUFT WIE BISHER. Dieser Baustein kann die Auswahl
// besser machen, aber nie eine Suche verhindern.
//
// Perplexity und SerpApi werden NICHT hier aufgerufen, sondern von
// aussen hereingereicht (opt.recherche, opt.suche). So laesst sich
// alles ohne Kosten pruefen, und dieser Baustein bleibt unabhaengig
// davon, wie die Dienste angesprochen werden.
// ============================================

'use strict';

const ZEITLIMIT_RECHERCHE_MS = 15000;
const ZEITLIMIT_SUCHE_MS = 12000;
const MAX_KANDIDATEN = 8;
const MAX_NACHSUCHEN = 4;
const MAX_ANGEBOTE_PRO_KANDIDAT = 5;
const RECHERCHE_CACHE_TAGE = 7;
const SUCHE_CACHE_STUNDEN = 3;
const CACHE_GROESSE = 500;

const ROLLEN = ['testsieger', 'spartipp', 'oberklasse', 'solide'];

// ---------- Regel 1: derselbe Filter wie in perplexityService.js ----------
// Absichtlich zu streng. Lieber ein Satz zu wenig als ein geratener
// Preis. Einzige Abweichung: "teuer" zaehlt nicht, wenn ein s davor
// steht. Sonst flog "App-Steuerung" raus (Steuerung enthaelt "teuer").
// BEIM EINBAU: beide Listen in eine gemeinsame Datei verschieben.

const PREIS_MUSTER = [
  /chf/i,
  /franken/i,
  /\bsfr\b/i,
  /\bfr\.?\s*\d/i,
  /\beuro?\b/i,
  /\busd\b/i,
  /\bgbp\b/i,
  /[€£$]/,
  /preis/i,
  /kostet|kostenpunkt/i,
  /marktwert/i,
  /rabatt/i,
  /angebot/i,
  /\buvp\b/i,
  /g(?:ue|ü)nstig/i,
  /(?<![sS])teuer/i,
  /\d[\d'’’.,\s]*[.,]\s*[-‐-―]/
];

const VERFUEGBARKEIT_MUSTER = [
  /lager/i,
  /verf(?:ue|ü)gbar/i,
  /lieferbar|lieferzeit|lieferung/i,
  /versand/i,
  /ausverkauft/i,
  /vergriffen/i,
  /restposten/i,
  /vorbestell/i,
  /erh(?:ae|ä)ltlich/i,
  /bestellbar/i,
  /vorr(?:ae|ä)tig/i
];

function istSauber(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  for (const m of PREIS_MUSTER) if (m.test(text)) return false;
  for (const m of VERFUEGBARKEIT_MUSTER) if (m.test(text)) return false;
  return true;
}

function kurz(text, max) {
  if (typeof text !== 'string') return '';
  return text.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ---------- Quellen ----------
// Unabhaengige Testhaeuser und Fachmedien. Wer hier steht, bekommt
// das Zeichen "Test". Alle anderen echten Quellen zaehlen auch, nur
// Shops und Hersteller nicht.

const TESTHAEUSER = [
  'test.de', 'ktipp.ch', 'saldo.ch', 'srf.ch', 'konsument.at', 'tcs.ch', 'adac.de',
  'heise.de', 'chip.de', 'computerbild.de', 'connect.de', 'pcwelt.de', 'golem.de',
  'netzwelt.de', 'notebookcheck.com', 'notebookcheck.net', 'rtings.com', 'which.co.uk',
  'techradar.com', 'tomsguide.com', 'whathifi.com', 'hifi.de', 'areadvd.de',
  'digitalfernsehen.de', 'imtest.de', 'oekotest.de', 'testberichte.de', 'kassensturz.ch',
  'beobachter.ch', 'macwelt.de', 'theverge.com', 'wired.com', 'cnet.com',
  'consumerreports.org', 'runnersworld.de', 'outdoor-magazin.com', 'coffeeness.de'
];

// Shops gelten nie als Beleg. Sie wollen verkaufen.
const SHOPS = [
  'digitec.ch', 'galaxus.ch', 'galaxus.de', 'brack.ch', 'interdiscount.ch', 'mediamarkt.ch',
  'mediamarkt.de', 'fust.ch', 'microspot.ch', 'melectronics.ch', 'migros.ch', 'coop.ch',
  'manor.ch', 'nettoshop.ch', 'steg-electronics.ch', 'conrad.ch', 'conrad.de', 'amazon.de',
  'amazon.com', 'amazon.co.uk', 'ebay.ch', 'ebay.de', 'ebay.com', 'ricardo.ch', 'tutti.ch',
  'aliexpress.com', 'temu.com', 'otto.de', 'zalando.ch', 'jelmoli-shop.ch', 'ochsner-sport.ch',
  'sportxx.ch', 'decathlon.ch', 'ikea.com', 'jumbo.ch', 'hornbach.ch', 'bauhaus.ch', 'bergzeit.ch',
  'idealo.de', 'idealo.ch', 'toppreise.ch', 'geizhals.de', 'geizhals.at', 'preisvergleich.ch'
];

function domainVon(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch (_) {
    return null;
  }
}

function gehoertZu(domain, liste) {
  return liste.some((d) => domain === d || domain.endsWith('.' + d));
}

function kompakt(text) {
  return String(text || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

/** Herstellerseite? sony.ch fuer Sony, dyson.com fuer Dyson. */
function istHerstellerSeite(domain, hersteller) {
  const marke = kompakt(hersteller);
  if (marke.length < 2) return false;
  const kern = kompakt(domain.split('.').slice(0, -1).join('.'));
  // Kurze Marken (LG, HP) nur bei genauem Treffer: lg.com ja, algolia.com nein.
  return marke.length < 3 ? kern === marke : kern.includes(marke);
}

// ---------- Abgleich Titel <-> Kandidat ----------

// Steht eines dieser Woerter im Titel, aber nicht im Modell, ist es ein
// anderes Produkt derselben Reihe: "Galaxy S25 Edge", "QuietComfort Ultra Earbuds".
const VARIANTEN = new Set(['pro', 'max', 'plus', 'ultra', 'mini', 'lite', 'se', 'fe', 'neo', 'xl', 'slim', 'kids',
  'edge', 'earbuds', 'buds', 'earphones']);
// "In-Ear" steht absichtlich NICHT oben: Shops schreiben es in fast jeden
// Earbuds-Titel ("SONY WF-1000XM5 (In-Ear, Bluetooth)").
const IN_EAR = ['inear', 'earbuds', 'buds', 'earphones', 'ohrhoerer', 'truewireless'];

// Woerter, die es NUR bei Zubehoer oder Gebrauchtware gibt: ueberall im Titel ein Ausschluss.
const NUR_ZUBEHOER = new Set([
  'huelle', 'bumper', 'skin', 'sticker', 'ersatz', 'ersatzteil', 'ersatzteile', 'ersatzakku',
  'polster', 'ohrpolster', 'schutzfolie', 'panzerglas', 'displayschutz', 'schutzglas',
  'filterset', 'wandhalterung', 'entkalker', 'refurbished', 'generalueberholt', 'gebraucht',
  'occasion', 'b-ware'
].map(kompakt));

// Woerter, die auch bei echten Produkten im Titel stehen ("30h Akku",
// "mit Ladecase"). Ausschluss nur, wenn sie VOR der Marke stehen:
// "Akku fuer Dyson V15", "Tasche Sony WH-1000XM5".
const ZUBEHOER_VORNE = new Set([
  'case', 'cover', 'tasche', 'etui', 'adapter', 'halterung', 'halter', 'filter', 'buerste',
  'buersten', 'duese', 'akku', 'ladestation', 'ladekabel', 'kabel', 'fernbedienung', 'staender',
  'reiniger', 'zubehoer', 'set', 'kit'
].map(kompakt));

const FUER = new Set(['fuer', 'for', 'kompatibel', 'passend', 'compatible', 'geeignet']);

function woerter(text) {
  return String(text || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .split(/[\s/(),;:|+]+/)
    .map((w) => w.replace(/[^a-z0-9-]/g, ''))
    .filter(Boolean);
}

/**
 * Gehoert dieser Angebotstitel zum Kandidaten?
 * @param {string} titel
 * @param {{hersteller:string, modell:string}} kandidat
 * @param {Set<string>} erlaubt  Woerter aus dem Bedarf ("akku" bei Akku-Staubsauger)
 * @param {boolean} nurName     true = nur Marke und Modell pruefen (fuer Quellentexte)
 */
// Woerter, die zur Beschreibung gehoeren, nicht zum Modell.
const GENERISCH = new Set(['series', 'serie', 'edition', 'generation', 'gen', 'modell', 'model', 'version', 'reihe']);

/** Kennzeichen: Buchstaben UND Ziffern, z. B. ep5447, wh1000xm6, e8, v15. */
function istKennzeichen(t) {
  return t.length >= 2 && /[a-z]/.test(t) && /\d/.test(t);
}

/** Teile der Modellbezeichnung, ohne Klammern, Marke und Beschreibungswoerter. */
function modellTeileVon(modell, marke) {
  const ohneKlammern = String(modell || '').replace(/\([^)]*\)/g, ' ');
  return woerter(ohneKlammern).map(kompakt).filter((t) => t && t !== marke && !GENERISCH.has(t));
}

/**
 * Suchbegriff fuer die Nachsuche: Marke + Modellbezeichnung.
 *
 * Kiara-Fix K3: Vorher blieben nur die Woerter MIT Kennzeichen stehen.
 * Aus "JBL Tune 770NC" wurde "JBL 770NC" - der Serienname fehlte, und
 * aus "Galaxy S24 Ultra" wurde "Samsung S24" (ein anderes Geraet).
 * Jetzt bleibt die ganze Bezeichnung, ohne Klammern, ohne doppelte
 * Marke und ohne Beschreibungswoerter (GENERISCH). Gibt es gar kein
 * Kennzeichen, bleibt es wie bisher beim Namen.
 */
function suchbegriffFuer(k) {
  const marke = kompakt(k.hersteller);
  const ohneKlammern = String(k.modell || '').replace(/\([^)]*\)/g, ' ');
  const roh = ohneKlammern.split(/\s+/).filter(Boolean);
  const behalten = roh.filter((w) => {
    const teile = woerter(w).map(kompakt).filter(Boolean);
    return teile.length && !teile.every((t) => t === marke || GENERISCH.has(t));
  }).slice(0, 5);
  const mitKennzeichen = behalten.some((w) => woerter(w).map(kompakt).some(istKennzeichen));
  return mitKennzeichen ? `${k.hersteller} ${behalten.join(' ')}` : k.name;
}

function passt(titel, kandidat, erlaubt = new Set(), nurName = false) {
  const roh = woerter(titel);
  const teile = roh.map(kompakt).filter(Boolean);
  if (!teile.length) return false;

  // Marke irgendwo im Titel. "De'Longhi", "DeLonghi", "De Longhi" sind gleich.
  const marke = kompakt(kandidat.hersteller);
  const titelKompakt = teile.join('');
  if (!marke || !titelKompakt.includes(marke)) return false;

  // Jeder Teil der Modellbezeichnung als ganzes Wort (oder 2-3 Woerter
  // zusammengezogen: "WH 1000XM5" = "WH-1000XM5"). "16" passt so nicht
  // auf "160", "XM5" nicht auf "XM50".
  const stuecke = new Set();
  for (let i = 0; i < teile.length; i++) {
    let s = '';
    for (let j = i; j < Math.min(i + 3, teile.length); j++) {
      s += teile[j];
      stuecke.add(s);
    }
  }
  // Marke nicht doppelt verlangen: "Apple AirPods Pro 2" -> Modell "AirPods Pro 2"
  const modellTeile = modellTeileVon(kandidat.modell, marke);
  if (!modellTeile.length) return false;
  // Hat das Modell ein Kennzeichen (EP5447, WH-1000XM6), muss genau das
  // im Titel stehen - die uebrigen Woerter nicht. Sonst alle Woerter
  // ("iPhone 16", "Momentum 4 Wireless").
  const kennzeichen = modellTeile.filter(istKennzeichen);
  const pflicht = kennzeichen.length ? kennzeichen : modellTeile;
  for (const t of pflicht) if (!stuecke.has(t)) return false;
  // In Testberichten ("WH-1000XM6 vs. Bose QC Ultra") nur der Name.
  if (nurName) return true;

  // Variante, die das Modell nicht hat: "iPhone 16" ist nicht "iPhone 16 Pro".
  const imModell = new Set(modellTeile);
  for (const t of teile) if (VARIANTEN.has(t) && !imModell.has(t) && !erlaubt.has(t)) return false;

  // Zubehoer und Gebrauchtware: "Ohrpolster Sony WH-1000XM5", "iPhone 16 refurbished".
  for (const t of teile) {
    if (NUR_ZUBEHOER.has(t) && !erlaubt.has(t) && !imModell.has(t)) return false;
  }
  // Vor der Marke: "Ersatzakku fuer Dyson V15", "Filter Set Dyson V15".
  const markeStelle = teile.findIndex((t, i) => teile.slice(i, i + 3).join('').startsWith(marke));
  for (let i = 0; i < markeStelle; i++) {
    if (FUER.has(teile[i])) return false;
    if (ZUBEHOER_VORNE.has(teile[i]) && !erlaubt.has(teile[i])) return false;
  }

  return true;
}

/** Ausreisser nach unten raus: ein Angebot unter 40 % des Medians ist fast immer Zubehoer. */
function ohneAusreisser(angebote) {
  const preise = angebote.map((a) => a.priceValue).filter((p) => typeof p === 'number' && p > 0).sort((a, b) => a - b);
  if (preise.length < 3) return angebote;
  const mitte = preise[Math.floor(preise.length / 2)];
  return angebote.filter((a) => typeof a.priceValue !== 'number' || a.priceValue >= mitte * 0.4);
}

function nachPreis(a, b) {
  const pa = typeof a.priceValue === 'number' ? a.priceValue : Infinity;
  const pb = typeof b.priceValue === 'number' ? b.priceValue : Infinity;
  return pa - pb;
}

// ---------- Recherche-Antwort pruefen ----------

function jsonLesen(roh) {
  if (typeof roh !== 'string' || !roh.trim()) return null;
  let text = roh.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const von = text.indexOf('{');
  const bis = text.lastIndexOf('}');
  if (von === -1 || bis <= von) return null;
  text = text.slice(von, bis + 1);
  try { return JSON.parse(text); } catch (_) { /* weiter */ }
  try { return JSON.parse(text.replace(/\[\d+\]/g, '')); } catch (_) { return null; }
}

/** [1], "2", "[3]" -> 1, 2, 3 */
function belegNummern(wert, text) {
  const nummern = new Set();
  const liste = Array.isArray(wert) ? wert : [];
  for (const x of liste.slice(0, 8)) {
    const n = Number(String(x).replace(/[^\d]/g, ''));
    if (Number.isInteger(n) && n > 0) nummern.add(n);
  }
  // Perplexity setzt Marker auch mitten in den Text: "sehr leise [2]"
  const m = String(text || '').match(/\[(\d{1,2})\]/g) || [];
  for (const x of m) nummern.add(Number(x.replace(/[^\d]/g, '')));
  return [...nummern];
}

/**
 * @param {string} roh     Text der Recherche
 * @param {Array<{url:string, titel?:string, auszug?:string}>} quellen  WIRKLICH gelieferte Quellen, Reihenfolge = Nummer 1, 2, ...
 * @returns {{kandidaten: object[], entfernt: string[]}}
 */
function pruefen(roh, quellen) {
  const entfernt = [];
  const daten = jsonLesen(roh);
  const liste = daten && Array.isArray(daten.kandidaten) ? daten.kandidaten : null;
  if (!liste) return { kandidaten: [], entfernt: ['kein lesbares JSON'] };

  const echteQuellen = (Array.isArray(quellen) ? quellen : []).map((q) => {
    const url = q && typeof q.url === 'string' ? q.url : null;
    const domain = url ? domainVon(url) : null;
    return domain ? { url, domain, titel: kurz(q.titel || '', 120), auszug: kurz(q.auszug || '', 400) } : null;
  });

  const gesehen = new Set();
  const kandidaten = [];

  for (const k of liste.slice(0, MAX_KANDIDATEN * 2)) {
    if (kandidaten.length >= MAX_KANDIDATEN) break;
    if (!k || typeof k !== 'object') continue;

    const hersteller = kurz(k.hersteller, 40);
    let modell = kurz(k.modell, 60);
    if (hersteller.length < 2 || modell.length < 1) { entfernt.push('Kandidat ohne Marke oder Modell'); continue; }
    if (!istSauber(hersteller) || !istSauber(modell)) { entfernt.push(`"${hersteller} ${modell}": Preis/Verfuegbarkeit im Namen`); continue; }

    // "Sony" + "Sony WH-1000XM6" -> Modell ohne die doppelte Marke.
    // Wortweise, damit "De'Longhi" + "DeLonghi Magnifica" auch klappt.
    const marke = kompakt(hersteller);
    const mw = modell.split(/\s+/);
    let bisher = '';
    for (let i = 0; i < mw.length - 1; i++) {
      bisher += kompakt(mw[i]);
      if (bisher === marke) { modell = mw.slice(i + 1).join(' '); break; }
      if (!marke.startsWith(bisher)) break;
    }
    const name = `${hersteller} ${modell}`;
    const schluessel = kompakt(name);
    if (gesehen.has(schluessel)) { entfernt.push(`"${name}": doppelt`); continue; }

    // Belege: nur Nummern, die auf eine echte Quelle zeigen. Gibt das
    // Modell keine Nummern an, zaehlt eine echte Quelle, in deren Titel
    // oder Auszug genau dieses Modell steht.
    let nummern = belegNummern(k.belege, `${k.grund || ''} ${k.schwaeche || ''}`);
    if (!nummern.length) {
      nummern = echteQuellen
        .map((q, i) => (q && passt(`${q.titel} ${q.auszug}`, { hersteller, modell }, new Set(), true) ? i + 1 : 0))
        .filter(Boolean);
    }
    const belege = [];
    for (const n of nummern) {
      const q = echteQuellen[n - 1];
      if (!q) continue;
      if (gehoertZu(q.domain, SHOPS)) continue;
      if (istHerstellerSeite(q.domain, hersteller)) continue;
      if (belege.some((b) => b.domain === q.domain)) continue;
      belege.push({ ...q, test: gehoertZu(q.domain, TESTHAEUSER) });
    }
    if (!belege.length) { entfernt.push(`"${name}": keine unabhaengige Quelle`); continue; }
    belege.forEach((b) => { delete b.auszug; });

    const grundRoh = kurz(k.grund, 200);
    const schwaecheRoh = kurz(k.schwaeche, 160);
    const grund = istSauber(grundRoh) ? grundRoh : null;
    const schwaeche = istSauber(schwaecheRoh) ? schwaecheRoh : null;
    if (grundRoh && !grund) entfernt.push(`"${name}": Grund mit Preis/Verfuegbarkeit verworfen`);
    if (schwaecheRoh && !schwaeche) entfernt.push(`"${name}": Schwaeche mit Preis/Verfuegbarkeit verworfen`);

    const rolle = ROLLEN.includes(String(k.rolle || '').toLowerCase()) ? String(k.rolle).toLowerCase() : 'solide';

    gesehen.add(schluessel);
    kandidaten.push({ hersteller, modell, name, rolle, grund, schwaeche, belege });
  }

  // Kandidaten mit Testhaus-Beleg zuerst, sonst Reihenfolge der Recherche.
  kandidaten.sort((a, b) => Number(b.belege.some((x) => x.test)) - Number(a.belege.some((x) => x.test)));
  return { kandidaten, entfernt };
}

// ---------- Anweisung an die Recherche ----------

// WICHTIG (Perplexity-Doku, Prompt Guide): Die Websuche von Sonar sieht
// NUR die Nutzer-Nachricht, nicht die Anweisung. Darum:
//   - frageBauen() = die Suchfrage: nur Produkt, Merkmale, "Tests" -
//     KEINE Preise, kein "Franken", keine "Schweiz" (das zieht Shops an)
//   - anweisungBauen() = Regeln fuer die Antwort, dazu Budget und die
//     Originalfrage des Kunden (wirkt erst, wenn die Quellen da sind)
function anweisungBauen(jahr, bedarf, frage) {
  const kontext = [];
  const b = (bedarf && bedarf.budget) || {};
  if (typeof b.max === 'number') kontext.push(`- Budget des Kunden: hoechstens etwa ${b.max} Franken. Testsieger und Spartipps sollen in diese Klasse passen; ein teureres Oberklasse-Modell ist erlaubt. Nenne selbst KEINE Preise.`);
  if (typeof b.min === 'number') kontext.push(`- Der Kunde will mindestens etwa ${b.min} Franken ausgeben - keine Billigmodelle.`);
  if (frage) kontext.push(`- Originalfrage des Kunden: "${String(frage).replace(/["\n\r]/g, ' ').slice(0, 300)}"`);
  return `Du recherchierst fuer einen Schweizer Einkaufsberater, welche Produktmodelle fuer einen Bedarf am besten sind.

VORGEHEN
- Nutze unabhaengige Tests und Vergleiche: Stiftung Warentest, K-Tipp, Saldo, Kassensturz, Konsument, TCS, c't, Chip, Computerbild, Rtings, Which?, Notebookcheck und Fachmedien.
- Bevorzuge aktuelle Tests (${jahr - 1} und ${jahr}), aeltere nur, wenn das Modell noch verkauft wird. Gibt es einen Nachfolger, nenne den Nachfolger.
- Findest du keine klassischen Tests, nimm aktuelle Vergleiche und Kaufberatungen von Fachmedien - auch dann mit Beleg.
- Modelle, die im Schweizer Handel ueblich sind.
${kontext.length ? '\nKUNDE\n' + kontext.join('\n') + '\n' : ''}
LIEFERE 5 BIS 8 MODELLE
- Bezeichnung so, wie sie in Shops steht: Hersteller und Modell mit Kennzeichen (z. B. "Sony" / "WH-1000XM6", "Philips" / "EP5447/90"). Keine Serie, kein Oberbegriff, keine Artikelnummer in Klammern.
- Mischung: Testsieger, mindestens zwei Spartipps aus der unteren Klasse, mindestens ein Modell der Oberklasse.
- rolle ist genau eines von: testsieger, spartipp, oberklasse, solide.
- grund: ein Satz, was die Tests loben. schwaeche: ein Satz, was die Tests bemaengeln.
- belege: die Nummern deiner Suchergebnisse, aus denen das stammt. Nur Testberichte und Fachmedien, keine Shops, keine Herstellerseiten.

VERBOTEN
- Preise, Waehrungen, Rabatte, Shops, Lieferzeiten, Lagerbestand. Nichts davon, auch nicht im grund.
- Modelle ohne Beleg. Lieber 5 belegte Modelle als 8 geratene.
- Eine leere Liste nur, wenn du fuer diesen Bedarf wirklich keinen Test und keinen Vergleich findest.

ANTWORTE NUR MIT DIESEM JSON:
{"kandidaten":[{"hersteller":"","modell":"","rolle":"","grund":"","schwaeche":"","belege":[1]}]}`;
}

const BAENDER = [50, 100, 200, 300, 500, 800, 1200, 2000, 3500];
function band(wert) {
  if (typeof wert !== 'number' || !Number.isFinite(wert)) return '-';
  const i = BAENDER.findIndex((b) => wert <= b);
  return i === -1 ? '>3500' : `<=${BAENDER[i]}`;
}

// Die Suchfrage fuer Perplexity: eine klare Frage nach Tests.
// Bewusst OHNE Budget, Franken, Schweiz und Originalfrage (siehe oben).
function frageBauen(bedarf, jahr) {
  const j = Number.isFinite(jahr) ? jahr : new Date().getFullYear();
  const produkt = String(bedarf.produkt || String(bedarf.kategorie || '').split('.').pop().replace(/_/g, ' ')).trim();
  const teile = [];
  if (Array.isArray(bedarf.muss) && bedarf.muss.length) teile.push(`wichtig: ${bedarf.muss.join(', ')}`);
  if (bedarf.fuerWen) teile.push(`für ${bedarf.fuerWen}`);
  if (bedarf.zweck) teile.push(`Einsatz: ${bedarf.zweck}`);
  const zusatz = teile.length ? ` (${teile.join('; ')})` : '';
  return `Welche Modelle empfehlen aktuelle Tests und Vergleiche ${j - 1} und ${j} für: ${produkt}${zusatz}? ` +
    'Gesucht sind Testsieger, Preis-Leistungs-Tipps und Oberklasse-Modelle mit genauer Modellbezeichnung.';
}

function bedarfSchluessel(bedarf) {
  const b = bedarf.budget || {};
  const muss = Array.isArray(bedarf.muss) ? [...bedarf.muss].map((m) => String(m).toLowerCase().trim()).sort().join(',') : '';
  return [bedarf.kategorie || '', String(bedarf.produkt || '').toLowerCase().trim(), muss,
    band(b.min), band(b.max), String(bedarf.fuerWen || '').toLowerCase(), String(bedarf.zweck || '').toLowerCase()].join('|');
}

// ---------- Cache ----------

const rechercheCache = new Map();
const sucheCache = new Map();

function lesen(cache, schluessel, jetzt) {
  const e = cache.get(schluessel);
  if (!e) return undefined;
  if (jetzt > e.bis) { cache.delete(schluessel); return undefined; }
  return e.wert;
}

function schreiben(cache, schluessel, wert, ms, jetzt) {
  if (ms <= 0) return;
  if (cache.size >= CACHE_GROESSE) cache.delete(cache.keys().next().value);
  cache.set(schluessel, { wert, bis: jetzt + ms });
}

function mitZeitlimit(versprechen, ms, name) {
  let uhr;
  return Promise.race([
    versprechen,
    new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error(`${name}: Zeitlimit ${ms} ms`)), ms); })
  ]).finally(() => clearTimeout(uhr));
}

// ---------- Hauptfunktion ----------

/**
 * @param {object} bedarf   Ergebnis von frageVerstehen: { produkt, kategorie, budget:{min,max}, muss, fuerWen, zweck }
 * @param {string} frage    die Originalfrage
 * @param {object} opt
 * @param {function} opt.recherche  async (anweisung, frage) => { text, quellen:[{url, titel, auszug}] }
 * @param {function} opt.suche      async (suchbegriff) => { produkte:[...] }  (SerpApi, Schweiz)
 * @param {object[]|Promise<object[]>} [opt.vorhandene]  die Treffer der normalen Suche.
 *        Darf ein Versprechen sein: Dann laufen Recherche und normale Suche
 *        GLEICHZEITIG, und die Recherche kostet kaum Wartezeit.
 * @param {number}  [opt.maxNachsuchen]
 * @param {number}  [opt.rechercheCacheTage]
 * @param {number}  [opt.sucheCacheStunden]
 * @param {function} [opt.log]
 * @returns {Promise<null|{kandidaten:object[], entfernt:string[], verbrauch:{recherche:number, suchen:number}, ausCache:boolean, dauer:{rechercheMs:number, sucheMs:number}}>}
 */
async function finden(bedarf, frage, opt = {}) {
  const log = typeof opt.log === 'function' ? opt.log : () => {};
  if (!bedarf || typeof bedarf !== 'object' || (!bedarf.produkt && !bedarf.kategorie)) return null;
  if (typeof opt.recherche !== 'function') return null;

  const jetzt = typeof opt.jetzt === 'function' ? opt.jetzt : () => Date.now();
  // Fehler der normalen Suche duerfen hier nicht als unbehandelt hochkommen.
  const vorhandeneSpaeter = Promise.resolve(opt.vorhandene).then((v) => (Array.isArray(v) ? v : []), () => []);
  const dauer = { rechercheMs: 0, sucheMs: 0 };
  const start = Date.now();
  const maxNachsuchen = Number.isInteger(opt.maxNachsuchen) && opt.maxNachsuchen >= 0 ? Math.min(opt.maxNachsuchen, 6) : MAX_NACHSUCHEN;
  const rechercheMs = (Number.isFinite(opt.rechercheCacheTage) ? opt.rechercheCacheTage : RECHERCHE_CACHE_TAGE) * 86400000;
  const sucheMs = (Number.isFinite(opt.sucheCacheStunden) ? opt.sucheCacheStunden : SUCHE_CACHE_STUNDEN) * 3600000;
  const verbrauch = { recherche: 0, suchen: 0 };

  // Woerter des Bedarfs duerfen im Titel stehen, auch wenn sie nach
  // Zubehoer klingen: "akku" bei "Akku-Staubsauger".
  const erlaubt = new Set(woerter(`${bedarf.produkt || ''} ${(bedarf.muss || []).join(' ')}`)
    .flatMap((w) => [w, ...w.split('-')]).map(kompakt).filter(Boolean));
  // Wer In-Ear sucht, dem duerfen "Earbuds"-Titel nicht wegfallen.
  if (IN_EAR.some((w) => erlaubt.has(w))) IN_EAR.forEach((w) => erlaubt.add(w));

  // 1. Recherche (aus dem Cache, wenn derselbe Bedarf schon recherchiert wurde)
  const schluessel = bedarfSchluessel(bedarf);
  const jahr = new Date(jetzt()).getFullYear();
  let geprueft = lesen(rechercheCache, schluessel, jetzt());
  const ausCache = geprueft !== undefined;
  if (!ausCache) {
    try {
      verbrauch.recherche = 1;
      const antwort = await mitZeitlimit(
        Promise.resolve(opt.recherche(anweisungBauen(jahr, bedarf, frage), frageBauen(bedarf, jahr))),
        opt.zeitlimitMs || ZEITLIMIT_RECHERCHE_MS, 'Recherche');
      geprueft = pruefen(antwort && antwort.text, antwort && antwort.quellen);
    } catch (e) {
      log(`[kandidaten] Recherche uebersprungen: ${e.message}`);
      return null;
    }
    dauer.rechercheMs = Date.now() - start;
    for (const e of geprueft.entfernt) log(`[kandidaten] entfernt: ${e}`);
    // Leeres Ergebnis NICHT speichern - beim naechsten Mal neu versuchen.
    if (geprueft.kandidaten.length) schreiben(rechercheCache, schluessel, geprueft, rechercheMs, jetzt());
  }
  if (!geprueft.kandidaten.length) {
    log('[kandidaten] keine belegten Kandidaten - alles wie bisher');
    return null;
  }

  // 2. Abgleich mit den vorhandenen Treffern
  const vorhandene = await vorhandeneSpaeter;
  const kandidaten = geprueft.kandidaten.map((k) => {
    const treffer = vorhandene.filter((p) => p && passt(p.title || p.name, k, erlaubt));
    return { ...k, angebote: treffer, herkunft: treffer.length ? 'vorhanden' : null };
  });

  // 3. Nachsuchen fuer die fehlenden, hoechstens maxNachsuchen
  const fehlend = kandidaten.filter((k) => !k.angebote.length);
  const nachsuchen = typeof opt.suche === 'function' ? fehlend.slice(0, maxNachsuchen) : [];
  const sucheStart = Date.now();

  await Promise.all(nachsuchen.map(async (k) => {
    const sk = kompakt(k.name);
    let gefunden = lesen(sucheCache, sk, jetzt());
    if (gefunden === undefined) {
      try {
        verbrauch.suchen += 1;
        k.suchbegriff = suchbegriffFuer(k);
        const r = await mitZeitlimit(Promise.resolve(opt.suche(k.suchbegriff)), opt.sucheZeitlimitMs || ZEITLIMIT_SUCHE_MS, 'Suche');
        const produkte = r && Array.isArray(r.produkte) ? r.produkte : [];
        gefunden = produkte.filter((p) => p && passt(p.title || p.name, k, erlaubt));
        schreiben(sucheCache, sk, gefunden, sucheMs, jetzt());
      } catch (e) {
        log(`[kandidaten] Suche "${k.name}" fehlgeschlagen: ${e.message}`);
        gefunden = [];
      }
    }
    k.angebote = gefunden;
    k.herkunft = gefunden.length ? 'nachgesucht' : null;
  }));
  dauer.sucheMs = nachsuchen.length ? Date.now() - sucheStart : 0;

  // 4. Angebote aufraeumen und markieren
  const budgetMax = bedarf.budget && typeof bedarf.budget.max === 'number' ? bedarf.budget.max : null;
  for (const k of kandidaten) {
    k.angebote = ohneAusreisser(k.angebote).sort(nachPreis).slice(0, MAX_ANGEBOTE_PRO_KANDIDAT)
      .map((p) => ({ ...p, ausRecherche: true, kandidat: k.name, rolle: k.rolle }));
    const preise = k.angebote.map((a) => a.priceValue).filter((p) => typeof p === 'number');
    k.ueberBudget = budgetMax !== null && preise.length > 0 && Math.min(...preise) > budgetMax;
    if (!k.angebote.length && !nachsuchen.includes(k) && fehlend.includes(k)) k.herkunft = 'nicht gesucht';
  }

  log(`[kandidaten] ${kandidaten.length} belegt | ${kandidaten.filter((k) => k.herkunft === 'vorhanden').length} schon da | ` +
    `${kandidaten.filter((k) => k.herkunft === 'nachgesucht').length} nachgesucht | ${verbrauch.suchen} SerpApi-Suchen`);

  return { kandidaten, entfernt: geprueft.entfernt, verbrauch, ausCache, dauer };
}

function cacheLeeren() {
  rechercheCache.clear();
  sucheCache.clear();
}

module.exports = { finden, pruefen, passt, suchbegriffFuer, anweisungBauen, frageBauen, bedarfSchluessel, istSauber, cacheLeeren };
