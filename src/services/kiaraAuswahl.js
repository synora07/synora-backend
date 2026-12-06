// ============================================
// SYNORA - Kiara 2.0: Auswahl mit Testurteil, Rollen, 7 Produkte
// ============================================
// Gebaut am 6.12.2026. Reine Funktionen ohne Datenbank und ohne
// Netz - darum offline voll pruefbar (scripts/kiara2Probe.js).
//
//   einbauen()     Die Kandidaten-Recherche (kandidaten.js) bringt
//                  Modelle, die unabhaengige Tests empfehlen. Treffer,
//                  die schon in der Google-Liste sind, bekommen das
//                  Testurteil angeheftet; nachgesuchte kommen dazu.
//   uebertragen()  Werden Doppelte zusammengefasst, darf das
//                  Testurteil dabei nicht verloren gehen.
//   mitVorrang()   Getestete Produkte kommen sicher in die Auswahl
//                  fuer das Modell - hoechstens 6, der Rest wie bisher.
//   rollenSetzen() Platz 1 bis 3 bekommen ihre Rolle VOM CODE, nicht
//                  vom Modell: Platz 1 = "Beste Wahl", danach nach
//                  Preis "Guenstigere Alternative" oder "Wenn du mehr
//                  willst". So passt die Rolle immer zur Reihenfolge,
//                  auch wenn die Konsens-Pruefung sie umstellt.
//
// Alle Regeln von SYNORA bleiben: Budget-Wand, Shop-Bewertung,
// Faktenpruefung laufen fuer nachgesuchte Angebote genauso wie fuer
// alle anderen - sie werden VOR diesen Schritten eingebaut.
// ============================================

'use strict';

const MAX_MIT_TEST = 6;
const MAX_EMPFEHLUNGEN = 7;
const AUSFUEHRLICH = 3;

function text(wert, max) {
  return typeof wert === 'string' ? wert.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Das Testurteil, wie es ans Modell und ans Frontend geht. Nur geprueftes. */
function testurteilAus(kandidat, prio) {
  const quellen = (Array.isArray(kandidat.belege) ? kandidat.belege : [])
    .filter((b) => b && typeof b.url === 'string' && /^https?:\/\//i.test(b.url) && typeof b.domain === 'string')
    .slice(0, 3)
    .map((b) => ({ domain: text(b.domain, 80), url: b.url.slice(0, 500), test: !!b.test }));
  if (!quellen.length) return null;
  return {
    kandidat: text(kandidat.name, 120),
    rolle: ['testsieger', 'spartipp', 'oberklasse', 'solide'].includes(kandidat.rolle) ? kandidat.rolle : 'solide',
    grund: text(kandidat.grund, 200) || null,
    schwaeche: text(kandidat.schwaeche, 160) || null,
    quellen,
    prio: Number.isInteger(prio) ? prio : 99
  };
}

function schluessel(p) {
  if (!p) return '';
  return [String(p.title || p.name || '').toLowerCase().replace(/\s+/g, ' ').trim(),
    typeof p.priceValue === 'number' ? p.priceValue.toFixed(2) : '-',
    String(p.source || p.shop || '').toLowerCase().trim()].join('|');
}

/**
 * Recherche-Ergebnis in die Trefferliste einbauen.
 * @param {object[]} gefunden  Treffer der normalen Suche (wird nicht veraendert)
 * @param {object|null} ergebnis  Rueckgabe von kandidaten.finden()
 * @returns {{liste: object[], markiert: number, neu: number}}
 */
function einbauen(gefunden, ergebnis) {
  const basis = Array.isArray(gefunden) ? gefunden : [];
  if (!ergebnis || !Array.isArray(ergebnis.kandidaten) || !ergebnis.kandidaten.length) {
    return { liste: basis, markiert: 0, neu: 0 };
  }
  const liste = basis.map((p) => ({ ...p }));
  const nachSchluessel = new Map(liste.map((p) => [schluessel(p), p]));
  let markiert = 0;
  let neu = 0;

  ergebnis.kandidaten.forEach((k, prio) => {
    const urteil = testurteilAus(k, prio);
    if (!urteil || !Array.isArray(k.angebote)) return;
    for (const a of k.angebote) {
      if (!a || typeof a !== 'object') continue;
      const s = schluessel(a);
      const da = nachSchluessel.get(s);
      if (da) {
        if (!da.testurteil || da.testurteil.prio > urteil.prio) { da.testurteil = urteil; markiert += 1; }
        continue;
      }
      // Nachgesucht: als normales Angebot dazu - mit denselben Feldern
      // wie jeder Google-Treffer, nur mit Testurteil.
      const kopie = { ...a, testurteil: urteil };
      delete kopie.ausRecherche;
      delete kopie.kandidat;
      delete kopie.rolle;
      liste.push(kopie);
      nachSchluessel.set(s, kopie);
      neu += 1;
    }
  });
  return { liste, markiert, neu };
}

/** Beim Zusammenfassen Doppelter: Testurteil auf den behaltenen Eintrag. */
function uebertragen(von, auf) {
  if (!von || !auf || !von.testurteil) return;
  if (!auf.testurteil || auf.testurteil.prio > von.testurteil.prio) auf.testurteil = von.testurteil;
}

/**
 * Auswahl fuers Modell: Getestete zuerst (hoechstens 6, in der
 * Reihenfolge der Recherche), den Rest fuellt die bisherige Auswahl.
 * @param {object[]} produkte
 * @param {function} waehlen  kandidatenWaehlen(liste, budget, anzahl) aus dem Controller
 */
function mitVorrang(produkte, waehlen, budget, anzahl = 12) {
  const liste = Array.isArray(produkte) ? produkte : [];
  const getestet = liste.filter((p) => p && p.testurteil)
    .sort((a, b) => a.testurteil.prio - b.testurteil.prio)
    .slice(0, Math.min(MAX_MIT_TEST, anzahl));
  if (!getestet.length) return waehlen(liste, budget, anzahl);
  const drin = new Set(getestet);
  const rest = liste.filter((p) => !drin.has(p));
  return [...getestet, ...waehlen(rest, budget, anzahl - getestet.length)];
}

/** Zeile fuer den Prompt. Nur was die Recherche belegt hat. */
function testurteilZeile(p) {
  const t = p && p.testurteil;
  if (!t || !Array.isArray(t.quellen) || !t.quellen.length) return '';
  const art = { testsieger: 'Testsieger', spartipp: 'Spartipp', oberklasse: 'Oberklasse', solide: 'solide Wahl' }[t.rolle] || 'empfohlen';
  let z = `   TESTURTEIL: ${art} laut ${t.quellen.map((q) => q.domain).join(', ')}`;
  if (t.grund) z += ` - gelobt: ${t.grund}`;
  if (t.schwaeche) z += ` - kritisiert: ${t.schwaeche}`;
  return z + '\n';
}

/**
 * Rollen und Darstellung setzen - auf der fertigen Reihenfolge.
 * Platz 1: beste_wahl. Platz 2 und 3: guenstiger / mehr / alternative,
 * je nach Preis gegenueber Platz 1. Ab Platz 4: kompakt, ohne Rolle.
 */
function rollenSetzen(produkte) {
  if (!Array.isArray(produkte) || !produkte.length) return produkte;
  const erster = produkte[0];
  const preisEins = typeof erster.priceValue === 'number' ? erster.priceValue : null;

  produkte.forEach((p, i) => {
    p.rolle = null;
    p.kompakt = !!p.bewertetVonKi && i >= AUSFUEHRLICH;
  });
  if (!erster.bewertetVonKi) return produkte;
  erster.rolle = 'beste_wahl';

  // Platz 2 und 3: jede Rolle hoechstens einmal. Der guenstigste der
  // guenstigeren wird "Guenstigere Alternative", der teuerste der
  // teureren "Wenn du mehr willst", alles andere "Gute Alternative".
  const zwei = produkte.slice(1, AUSFUEHRLICH).filter((p) => p.bewertetVonKi);
  const preis = (p) => (typeof p.priceValue === 'number' ? p.priceValue : null);
  if (preisEins !== null) {
    const billiger = zwei.filter((p) => preis(p) !== null && preis(p) < preisEins * 0.97)
      .sort((a, b) => preis(a) - preis(b));
    const teurer = zwei.filter((p) => preis(p) !== null && preis(p) > preisEins * 1.03)
      .sort((a, b) => preis(b) - preis(a));
    if (billiger.length) billiger[0].rolle = 'guenstiger';
    if (teurer.length) teurer[0].rolle = 'mehr';
  }
  for (const p of zwei) if (!p.rolle) p.rolle = 'alternative';
  return produkte;
}

/** Testurteil fuer das Frontend - ohne interne Felder. */
function testurteilFuerAnzeige(t) {
  if (!t || !Array.isArray(t.quellen) || !t.quellen.length) return null;
  return {
    rolle: t.rolle,
    grund: t.grund || null,
    quellen: t.quellen.map((q) => ({ domain: q.domain, url: q.url, test: !!q.test }))
  };
}

module.exports = {
  MAX_EMPFEHLUNGEN,
  AUSFUEHRLICH,
  testurteilAus,
  einbauen,
  uebertragen,
  mitVorrang,
  testurteilZeile,
  rollenSetzen,
  testurteilFuerAnzeige
};
