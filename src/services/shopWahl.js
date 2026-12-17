// ============================================
// SYNORA - Shop-Wahl beim Klick (Kiara-Fix K4)
// ============================================
// Vorher stand das alles in routes/go.js. Dort hat der Klick den
// Shop NEU gewaehlt - den guenstigsten Schweizer Shop aus der
// Haendlerliste. Gemessen am 17.12.2026 (Kiara-Testlauf):
//
//   Karte:  "Interdiscount  CHF 91.50"
//   Klick:  -> digitec.ch
//
// Der Nutzer landet bei einem anderen Shop als angeschrieben. Das
// kostet Vertrauen, auch wenn der andere Shop billiger ist.
//
// Jetzt gilt: DER KLICK FUEHRT ZU DEM SHOP, DER AUF DER KARTE STEHT.
//   1. Der angezeigte Shop steht in der Haendlerliste -> dorthin
//      (mit dem direkten Link aus der Liste).
//   2. Sonst der Link aus der Suche, wenn er sicher ist (https, kein
//      Google-Link).
//   3. Erst wenn beides fehlt, waehlt waehleShop() wie bisher.
//
// ENDPREIS: Einfuhr-MWST und Zoll werden jetzt geschaetzt.
//   - Zoll: Die Schweiz hat die Industriezoelle am 1.1.2024
//     abgeschafft (SECO). Fuer Elektronik, Haushalt, Sport, Mode = 0.
//     Agrarprodukte (Lebensmittel) haben weiter Zoll - den kennen wir
//     nicht, er ist darin nicht enthalten.
//   - Einfuhr-MWST: 8.1 % auf Warenwert + Versand. Betraegt die Steuer
//     hoechstens CHF 5, wird sie nicht erhoben (BAZG).
//   - NICHT enthalten: Verzollungsgebuehr des Paketdienstes, und die
//     Umrechnung, falls der Shop in Euro rechnet. Darum bleibt
//     "vollstaendig" bei Auslandshops false, und ein Schweizer Shop
//     gewinnt weiterhin, wenn es einen gibt.
// ============================================
'use strict';

let isBlacklisted = () => false;
try {
  const db = require('./shopDatabasePart3');
  if (typeof db.isBlacklisted === 'function') isBlacklisted = db.isBlacklisted;
} catch (e) {
  console.warn('[shopWahl] Blacklist nicht geladen:', e.message);
}

// Ein Schweizer Shop darf bis zu diesem Anteil teurer sein und gewinnt
// trotzdem - wegen Lieferzeit, Rueckgabe und Garantie.
const CH_BONUS = 0.08; // 8 Prozent

// Solange Verzollungsgebuehr und Waehrung nicht gerechnet sind, kennen
// wir den Endpreis auslaendischer Shops nur ungefaehr. Dann gewinnt
// immer der Schweizer Shop - bei ihm stimmt der angezeigte Preis.
const NUR_CH_BIS_ZOLL_GERECHNET = true;

const MWST_SATZ = 0.081;        // Normalsatz seit 1.1.2024
const MWST_FREIGRENZE = 5;      // Steuerbetrag bis CHF 5 wird nicht erhoben

const runden = (x) => Math.round(x * 100) / 100;

// ============================================
// LAND AUS DER URL BESTIMMEN
// ============================================
function landAusUrl(url, name) {
  const text = String(url || name || '').toLowerCase();

  if (/\.ch(\/|$|\?)/.test(text) || /\.ch"/.test(text) || text.includes('.ch/')) return 'CH';
  if (text.includes('.de/') || /\.de(\/|$|\?)/.test(text)) return 'DE';
  if (text.includes('.at/')) return 'AT';
  if (text.includes('.fr/')) return 'FR';
  if (text.includes('.it/')) return 'IT';
  if (text.includes('.co.uk')) return 'UK';
  if (text.includes('.com/')) return 'INT';
  return 'UNBEKANNT';
}

// ============================================
// ENDPREIS
// ============================================
// Solange `vollstaendig` false ist, darf im Frontend nie "Endpreis"
// stehen, sondern nur "Preis beim Shop".
function berechneEndpreis(store) {
  const basis =
    typeof store.extracted_price === 'number'
      ? store.extracted_price
      : typeof store.extracted_total === 'number'
        ? store.extracted_total
        : null;

  let versand = 0;
  const versandText = String(store.shipping || '').toLowerCase();
  if (versandText && !/gratis|free|kostenlos|0\.00/.test(versandText)) {
    const treffer = versandText.match(/[\d.,]+/);
    if (treffer) {
      const zahl = Number.parseFloat(treffer[0].replace(',', '.'));
      if (Number.isFinite(zahl)) versand = zahl;
    }
  }

  const land = landAusUrl(store.link, store.name);
  const inland = land === 'CH';

  // Kiara-Fix K4: Zoll und Einfuhr-MWST fuer Auslandshops (siehe oben)
  let zoll = 0;
  let mwst = 0;
  if (!inland && basis !== null) {
    zoll = 0;
    const steuer = runden((basis + versand) * MWST_SATZ);
    mwst = steuer > MWST_FREIGRENZE ? steuer : 0;
  }

  return {
    basis,
    versand,
    zoll,
    mwst,
    land,
    summe: basis === null ? null : runden(basis + versand + zoll + mwst),
    // Nur bei Schweizer Shops ist der Preis schon der Endpreis
    vollstaendig: inland && basis !== null,
    geschaetzt: !inland
  };
}

// ============================================
// SHOP AUSWAEHLEN (nur noch, wenn der angezeigte fehlt)
// Nicht der niedrigste Produktpreis gewinnt, sondern der niedrigste
// Preis in die Schweiz. Bei aehnlichem Preis gewinnt der Schweizer Shop.
// ============================================
function waehleShop(stores) {
  const kandidaten = [];

  for (const s of stores || []) {
    if (!s || !s.link) continue;
    if (isBlacklisted(s.name || '')) continue;

    const preis = berechneEndpreis(s);
    if (preis.summe === null) continue;

    kandidaten.push({ store: s, preis });
  }

  if (!kandidaten.length) return null;

  kandidaten.sort((a, b) => a.preis.summe - b.preis.summe);
  const guenstigster = kandidaten[0];

  const schweizer = kandidaten.find((k) => k.preis.land === 'CH');
  if (!schweizer) return guenstigster;
  if (schweizer === guenstigster) return schweizer;

  if (NUR_CH_BIS_ZOLL_GERECHNET) return schweizer;

  const aufschlag = (schweizer.preis.summe - guenstigster.preis.summe) / guenstigster.preis.summe;
  return aufschlag <= CH_BONUS ? schweizer : guenstigster;
}

// ============================================
// DEN ANGEZEIGTEN SHOP FINDEN
// ============================================
function domain(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, '').toLowerCase();
  } catch (_) {
    return '';
  }
}

// "Digitec", "digitec.ch", "Digitec Galaxus AG" -> "digitec..."
function kurzName(name) {
  return String(name || '').toLowerCase()
    .replace(/\.(ch|de|at|fr|it|com|co\.uk)\b/g, '')
    .replace(/\b(ag|gmbh|sa|sarl|ltd|inc)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** https und kein Google-Zwischenlink - sonst nicht direkt weiterleiten */
function sichererLink(url) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return false;
  const d = domain(url);
  return !!d && !/(^|\.)google\./.test(d);
}

/**
 * Sucht den Shop der Karte in der Haendlerliste.
 * Gleiche Domain zaehlt zuerst, dann der Name. Ein Name allein reicht
 * nicht, wenn die Laender verschieden sind ("MediaMarkt" in der
 * Schweiz ist nicht "MediaMarkt.de").
 */
function angezeigtenFinden(stores, name, link) {
  const liste = (stores || []).filter((s) => s && s.link && !isBlacklisted(s.name || ''));
  const d = sichererLink(link) ? domain(link) : '';
  if (d) {
    const gleich = liste.find((s) => domain(s.link) === d);
    if (gleich) return { store: gleich, preis: berechneEndpreis(gleich) };
  }

  const n = kurzName(name);
  if (n.length < 4) return null;
  const landKarte = landAusUrl(link, name);
  for (const s of liste) {
    const sn = kurzName(s.name);
    if (sn.length < 4 || !(sn.includes(n) || n.includes(sn))) continue;
    const landShop = landAusUrl(s.link, s.name);
    const bekannt = (l) => l !== 'UNBEKANNT' && l !== 'INT';
    if (bekannt(landKarte) && bekannt(landShop) && landKarte !== landShop) continue;
    return { store: s, preis: berechneEndpreis(s) };
  }
  return null;
}

/**
 * Wohin fuehrt der Klick? Zu dem Shop auf der Karte.
 * @returns {{store:object, preis:object, wie:string}|null}
 */
function zielBeimKlick({ stores, angezeigterShop, angezeigterLink }) {
  const angezeigt = angezeigtenFinden(stores, angezeigterShop, angezeigterLink);
  if (angezeigt) return { ...angezeigt, wie: 'angezeigt' };

  if (sichererLink(angezeigterLink)) {
    return {
      store: { name: angezeigterShop || domain(angezeigterLink), link: angezeigterLink },
      preis: { summe: null, land: landAusUrl(angezeigterLink, angezeigterShop), vollstaendig: false },
      wie: 'link_aus_suche'
    };
  }

  const gewaehlt = waehleShop(stores);
  return gewaehlt ? { ...gewaehlt, wie: 'neu_gewaehlt' } : null;
}

module.exports = {
  landAusUrl,
  berechneEndpreis,
  waehleShop,
  angezeigtenFinden,
  zielBeimKlick,
  sichererLink,
  MWST_SATZ,
  MWST_FREIGRENZE
};
