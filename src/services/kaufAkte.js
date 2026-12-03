// ============================================
// SYNORA - Garantie-Akte und Nachfassen (Kiara Stufe 3, Baustein K1)
// ============================================
// Gebaut am 3.12.2026.
//
//   1. Kauf festhalten: aus einem Klick ("Hast du es gekauft?") oder
//      von Hand. Nur was die Person bestaetigt.
//   2. Nachfragen: Ist ein Kauf ETWA DREI MONATE her (85 bis 130 Tage),
//      fragt Kiara EINMAL "Bist du zufrieden?". Spaeter nicht mehr,
//      nie doppelt - auch nicht, wenn zwei Fenster gleichzeitig fragen.
//   3. Garantie: Laeuft sie in den naechsten 30 Tagen ab, erinnert
//      Kiara EINMAL. Ist die Garantiedauer unbekannt, erinnert sie nicht
//      (Kiara raet keine Garantiedauer).
//   4. Hilfe bei Problemen: Rueckgabe, Umtausch, Reklamation - mit den
//      Regeln des Landes und einer Vorlage fuer die Nachricht an den Shop.
//
// Die Antworten aus Schritt 2 sind die ersten echten Ausfalldaten.
// Darum lohnt es sich, Kaeufe frueh festzuhalten: die erste Nachfrage
// kommt erst drei Monate spaeter.
//
// Jede Funktion verlangt die userId. Das Modell lehnt Abfragen ohne
// sie ab (Besitzerpflicht in Kauf.js).
// ============================================

'use strict';

const mongoose = require('mongoose');
const Kauf = require('../models/Kauf');
const laender = require('./laender');

// ---------- Einstellungen ----------
function zahl(name, vorgabe, min, max) {
  const roh = process.env[name];
  if (roh === undefined || String(roh).trim() === '') return vorgabe;
  const w = Number(roh);
  if (!Number.isInteger(w) || w < min || w > max) {
    console.warn(`[kaufAkte] ${name}="${roh}" ist unbrauchbar - es gilt ${vorgabe}`);
    return vorgabe;
  }
  return w;
}

function konfig() {
  return {
    // Garantie-Akte und Nachfassen gehoeren zu Kiara Plus (Entscheid 30.11.2026).
    // KAUFAKTE_NUR_PLUS=false oeffnet sie fuer alle Konten.
    nurPlus: String(process.env.KAUFAKTE_NUR_PLUS || '').trim().toLowerCase() !== 'false',
    max: zahl('KAUFAKTE_MAX', 200, 1, 5000),
    nachfrageAbTage: zahl('KAUFAKTE_NACHFRAGE_AB_TAGE', 85, 1, 365),
    nachfrageBisTage: zahl('KAUFAKTE_NACHFRAGE_BIS_TAGE', 130, 1, 365),
    garantieVorTage: zahl('KAUFAKTE_GARANTIE_VOR_TAGE', 30, 1, 180)
  };
}

const TAG_MS = 24 * 60 * 60 * 1000;
const PLUS_STUFEN = ['kiara_plus', 'nora'];

function istPlus(user) {
  return !!(user && PLUS_STUFEN.includes(user.stufe));
}

// ---------- Fehler mit Code ----------
function fehler(code, text, status = 400) {
  const e = new Error(text);
  e.code = code;
  e.status = status;
  return e;
}

// ---------- Eingaben pruefen ----------
// Steuerzeichen raus, Leerraum zusammen, Laenge begrenzen.
function text(wert, min, max) {
  if (typeof wert !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = wert.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < min || t.length > max) return null;
  return t;
}

function url(wert) {
  if (wert === undefined || wert === null || wert === '') return null;
  if (typeof wert !== 'string' || wert.length > 500) return undefined;
  try {
    const u = new URL(wert);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch (_) {
    return undefined;
  }
}

function datum(wert, jetzt) {
  if (wert === undefined || wert === null || wert === '') return null;
  const d = new Date(wert);
  if (Number.isNaN(d.getTime())) return undefined;
  if (d.getTime() > jetzt.getTime() + TAG_MS) return undefined;             // Zukunft (ein Tag Spielraum)
  if (d.getTime() < jetzt.getTime() - 10 * 366 * TAG_MS) return undefined;   // aelter als 10 Jahre
  return d;
}

function betrag(wert) {
  if (wert === undefined || wert === null || wert === '') return null;
  const n = typeof wert === 'number' ? wert : Number(String(wert).replace(/['’\s]/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 1000000) return undefined;
  return Math.round(n * 100) / 100;
}

function monate(wert) {
  if (wert === undefined || wert === null || wert === '') return null;
  const n = Number(wert);
  if (!Number.isInteger(n) || n < 0 || n > 120) return undefined;
  return n;
}

/**
 * Prueft eine Eingabe fuer einen neuen Kauf von Hand.
 * @returns {{ok:true, werte:object}|{ok:false, fehler:string}}
 */
function pruefeNeu(daten, jetzt = new Date()) {
  const d = daten && typeof daten === 'object' ? daten : {};
  const name = text(d.produkt, 2, 200);
  if (!name) return { ok: false, fehler: 'Welches Produkt? (2 bis 200 Zeichen)' };
  const shop = text(d.shop, 1, 80);
  if (!shop) return { ok: false, fehler: 'In welchem Shop? (1 bis 80 Zeichen)' };
  const link = url(d.url);
  if (link === undefined) return { ok: false, fehler: 'Der Link muss mit https:// beginnen.' };
  const kaufdatum = datum(d.kaufdatum, jetzt);
  if (kaufdatum === undefined) return { ok: false, fehler: 'Kaufdatum ungueltig (nicht in der Zukunft, nicht aelter als 10 Jahre).' };
  const preis = betrag(d.preis);
  if (preis === undefined) return { ok: false, fehler: 'Preis ungueltig.' };
  const garantie = monate(d.garantieMonate);
  if (garantie === undefined) return { ok: false, fehler: 'Garantie in ganzen Monaten, 0 bis 120.' };
  const land = laender.normalisieren(d.land) || laender.STANDARD;
  const notiz = d.notiz === undefined || d.notiz === null || d.notiz === '' ? '' : text(d.notiz, 0, 500);
  if (notiz === null) return { ok: false, fehler: 'Notiz hoechstens 500 Zeichen.' };

  return {
    ok: true,
    werte: {
      produkt: { name, googleProduktId: null },
      shop: { name: shop, url: link },
      preis: { betrag: preis, waehrung: preis === null ? null : laender.waehrung(land) },
      land,
      kaufdatum: kaufdatum || jetzt,
      garantieMonate: garantie,
      notiz
    }
  };
}

// ---------- Zeitrechnung ----------
function tageZwischen(von, bis) {
  return Math.floor((bis.getTime() - von.getTime()) / TAG_MS);
}

/** Kaufdatum + Monate, Monatsende sauber: 31.1. + 1 Monat = 28./29.2. (UTC) */
function plusMonate(start, anzahl) {
  const d = new Date(start);
  const tag = d.getUTCDate();
  const ziel = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + anzahl, 1,
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(tag, letzter));
  return ziel;
}

function garantieEnde(kauf) {
  if (!kauf || !kauf.kaufdatum || !Number.isInteger(kauf.garantieMonate)) return null;
  return plusMonate(kauf.kaufdatum, kauf.garantieMonate);
}

function nachfrageFaellig(kauf, jetzt = new Date(), k = konfig()) {
  if (!kauf || kauf.status !== 'aktiv') return false;
  if (kauf.nachfrage && (kauf.nachfrage.gestelltAm || kauf.nachfrage.antwort)) return false;
  const tage = tageZwischen(new Date(kauf.kaufdatum), jetzt);
  return tage >= k.nachfrageAbTage && tage <= k.nachfrageBisTage;
}

function garantieFaellig(kauf, jetzt = new Date(), k = konfig()) {
  if (!kauf || kauf.status !== 'aktiv') return false;
  if (kauf.garantie && kauf.garantie.erinnertAm) return false;
  const ende = garantieEnde(kauf);
  if (!ende) return false;
  const rest = (ende.getTime() - jetzt.getTime()) / TAG_MS;
  return rest >= 0 && rest <= k.garantieVorTage;
}

// ---------- Ausgabe ----------
function zeigen(kauf) {
  if (!kauf) return null;
  const ende = garantieEnde(kauf);
  return {
    id: String(kauf._id),
    produkt: kauf.produkt ? kauf.produkt.name : '',
    shop: kauf.shop ? kauf.shop.name : '',
    url: kauf.shop ? kauf.shop.url : null,
    preis: kauf.preis && typeof kauf.preis.betrag === 'number' ? { betrag: kauf.preis.betrag, waehrung: kauf.preis.waehrung } : null,
    land: kauf.land,
    kaufdatum: kauf.kaufdatum,
    garantieMonate: Number.isInteger(kauf.garantieMonate) ? kauf.garantieMonate : null,
    garantieEnde: ende,
    status: kauf.status,
    quelle: kauf.quelle,
    nachfrage: {
      antwort: kauf.nachfrage ? kauf.nachfrage.antwort : null,
      kommentar: kauf.nachfrage ? kauf.nachfrage.kommentar : '',
      beantwortetAm: kauf.nachfrage ? kauf.nachfrage.beantwortetAm : null
    },
    notiz: kauf.notiz || ''
  };
}

function idOderFehler(id) {
  if (typeof id !== 'string' || !/^[0-9a-fA-F]{24}$/.test(id)) throw fehler('NICHT_GEFUNDEN', 'Kauf nicht gefunden', 404);
  return new mongoose.Types.ObjectId(id);
}

async function platzFrei(userId, k) {
  const anzahl = await Kauf.countDocuments({ userId });
  if (anzahl >= k.max) throw fehler('LIMIT', `Hoechstens ${k.max} Kaeufe in der Akte. Loesche alte Eintraege.`, 409);
}

// ---------- Anlegen ----------
async function anlegen(userId, daten, jetzt = new Date()) {
  const k = konfig();
  const p = pruefeNeu(daten, jetzt);
  if (!p.ok) throw fehler('UNGUELTIG', p.fehler, 400);
  await platzFrei(userId, k);
  const kauf = await Kauf.create({ userId, quelle: 'manuell', ...p.werte });
  return zeigen(kauf);
}

/**
 * "Hast du es gekauft?" - Ja. Der Kauf wird aus dem Klick gebaut, den
 * DIESE Person gemacht hat. Ein fremder oder nie geklickter Klick gilt nicht.
 * Zweimal derselbe Klick ergibt denselben Kauf (kein Doppel).
 * @returns {{kauf:object, neu:boolean}}
 */
async function ausKlick(userId, kurzId, extra = {}, jetzt = new Date()) {
  if (typeof kurzId !== 'string' || !/^[A-Za-z0-9_-]{4,40}$/.test(kurzId)) {
    throw fehler('NICHT_GEFUNDEN', 'Klick nicht gefunden', 404);
  }
  const ProduktKlick = require('../models/ProduktKlick');
  const klick = await ProduktKlick.findOne({ kurzId, nutzer: userId }).lean();
  if (!klick || !(klick.klicks >= 1)) throw fehler('NICHT_GEFUNDEN', 'Klick nicht gefunden', 404);

  const vorhanden = await Kauf.findOne({ userId, klickId: kurzId }).lean();
  if (vorhanden) return { kauf: zeigen(vorhanden), neu: false };

  const k = konfig();
  await platzFrei(userId, k);

  const kaufdatum = datum(extra.kaufdatum, jetzt);
  if (kaufdatum === undefined) throw fehler('UNGUELTIG', 'Kaufdatum ungueltig.', 400);
  const garantie = monate(extra.garantieMonate);
  if (garantie === undefined) throw fehler('UNGUELTIG', 'Garantie in ganzen Monaten, 0 bis 120.', 400);

  const gewaehlt = klick.gewaehlterShop || {};
  const name = text(klick.produktName || '', 2, 200) || 'Produkt';
  const shop = text(gewaehlt.name || klick.angezeigterShop || '', 1, 80) || 'Shop';
  const link = url(gewaehlt.url) || null;
  const preisWert = betrag(typeof gewaehlt.preis === 'number' ? gewaehlt.preis : klick.angezeigterPreisWert);
  // Die Klicks stammen heute alle aus der Schweizer Suche (Preise in CHF).
  // Sobald weitere Laender live sind, bekommt ProduktKlick das Suchland.
  const land = laender.STANDARD;

  try {
    const kauf = await Kauf.create({
      userId,
      quelle: 'klick',
      klickId: kurzId,
      produkt: { name, googleProduktId: klick.googleProduktId ? String(klick.googleProduktId).slice(0, 80) : null },
      shop: { name: shop, url: link },
      preis: { betrag: preisWert === undefined ? null : preisWert, waehrung: preisWert === undefined || preisWert === null ? null : laender.waehrung(land) },
      land,
      kaufdatum: kaufdatum || jetzt,
      garantieMonate: garantie
    });
    return { kauf: zeigen(kauf), neu: true };
  } catch (e) {
    // Zwei Fenster gleichzeitig: der zweite Versuch trifft den Index.
    if (e && e.code === 11000) {
      const doch = await Kauf.findOne({ userId, klickId: kurzId }).lean();
      if (doch) return { kauf: zeigen(doch), neu: false };
    }
    throw e;
  }
}

// ---------- Lesen ----------
async function liste(userId) {
  const kaeufe = await Kauf.find({ userId }).sort({ kaufdatum: -1 }).limit(500).lean();
  return kaeufe.map(zeigen);
}

/**
 * Was beim Wiederkommen gezeigt wird: hoechstens EINE Nachfrage und die
 * faelligen Garantie-Erinnerungen. Jede wird genau einmal ausgeliefert -
 * die Markierung passiert atomar (Bedingung im Filter, matchedCount).
 */
async function offen(userId, jetzt = new Date()) {
  const k = konfig();
  const aktiv = await Kauf.find({ userId, status: 'aktiv' }).sort({ kaufdatum: 1 }).limit(500).lean();

  let nachfrage = null;
  for (const kauf of aktiv.filter((x) => nachfrageFaellig(x, jetzt, k)).slice(0, 5)) {
    const r = await Kauf.updateOne(
      { userId, _id: kauf._id, status: 'aktiv', 'nachfrage.gestelltAm': null, 'nachfrage.antwort': null },
      { $set: { 'nachfrage.gestelltAm': jetzt } }
    );
    if (r.matchedCount === 1) { nachfrage = zeigen(kauf); break; }
  }

  const garantie = [];
  for (const kauf of aktiv.filter((x) => garantieFaellig(x, jetzt, k)).slice(0, 5)) {
    const r = await Kauf.updateOne(
      { userId, _id: kauf._id, status: 'aktiv', 'garantie.erinnertAm': null },
      { $set: { 'garantie.erinnertAm': jetzt } }
    );
    if (r.matchedCount === 1) garantie.push(zeigen(kauf));
  }

  return { nachfrage, garantie };
}

// ---------- Aendern ----------
async function antworten(userId, id, daten, jetzt = new Date()) {
  const _id = idOderFehler(id);
  const d = daten && typeof daten === 'object' ? daten : {};
  if (!Kauf.ANTWORTEN.includes(d.antwort)) throw fehler('UNGUELTIG', `Antwort: ${Kauf.ANTWORTEN.join(', ')}`, 400);
  const kommentar = d.kommentar === undefined || d.kommentar === null || d.kommentar === '' ? '' : text(d.kommentar, 0, 500);
  if (kommentar === null) throw fehler('UNGUELTIG', 'Kommentar hoechstens 500 Zeichen.', 400);

  const kauf = await Kauf.findOneAndUpdate(
    { userId, _id },
    { $set: { 'nachfrage.antwort': d.antwort, 'nachfrage.kommentar': kommentar, 'nachfrage.beantwortetAm': jetzt } },
    { new: true }
  ).lean();
  if (!kauf) throw fehler('NICHT_GEFUNDEN', 'Kauf nicht gefunden', 404);
  // gestelltAm nachtragen, falls die Person von sich aus bewertet hat
  if (!kauf.nachfrage.gestelltAm) {
    await Kauf.updateOne({ userId, _id, 'nachfrage.gestelltAm': null }, { $set: { 'nachfrage.gestelltAm': jetzt } });
  }
  return zeigen(kauf);
}

async function aendern(userId, id, daten, jetzt = new Date()) {
  const _id = idOderFehler(id);
  const d = daten && typeof daten === 'object' ? daten : {};
  const setzen = {};

  if (d.status !== undefined) {
    if (!Kauf.STATUS.includes(d.status)) throw fehler('UNGUELTIG', `Status: ${Kauf.STATUS.join(', ')}`, 400);
    setzen.status = d.status;
  }
  if (d.garantieMonate !== undefined) {
    const m = monate(d.garantieMonate);
    if (m === undefined) throw fehler('UNGUELTIG', 'Garantie in ganzen Monaten, 0 bis 120.', 400);
    setzen.garantieMonate = m;
    // Neue Garantiedauer = neue Erinnerung moeglich
    setzen['garantie.erinnertAm'] = null;
  }
  if (d.kaufdatum !== undefined) {
    const k = datum(d.kaufdatum, jetzt);
    if (!k) throw fehler('UNGUELTIG', 'Kaufdatum ungueltig.', 400);
    setzen.kaufdatum = k;
  }
  if (d.preis !== undefined) {
    const b = betrag(d.preis);
    if (b === undefined) throw fehler('UNGUELTIG', 'Preis ungueltig.', 400);
    setzen['preis.betrag'] = b;
  }
  if (d.notiz !== undefined) {
    const n = d.notiz === null || d.notiz === '' ? '' : text(d.notiz, 0, 500);
    if (n === null) throw fehler('UNGUELTIG', 'Notiz hoechstens 500 Zeichen.', 400);
    setzen.notiz = n;
  }
  if (!Object.keys(setzen).length) throw fehler('UNGUELTIG', 'Nichts zu aendern.', 400);

  const kauf = await Kauf.findOneAndUpdate({ userId, _id }, { $set: setzen }, { new: true, runValidators: true }).lean();
  if (!kauf) throw fehler('NICHT_GEFUNDEN', 'Kauf nicht gefunden', 404);
  // Waehrung zum Preis ergaenzen, falls bisher keiner da war
  if (setzen['preis.betrag'] !== undefined && setzen['preis.betrag'] !== null && !kauf.preis.waehrung) {
    await Kauf.updateOne({ userId, _id }, { $set: { 'preis.waehrung': laender.waehrung(kauf.land) } });
    kauf.preis.waehrung = laender.waehrung(kauf.land);
  }
  return zeigen(kauf);
}

async function loeschen(userId, id) {
  const _id = idOderFehler(id);
  const r = await Kauf.deleteOne({ userId, _id });
  if (r.deletedCount !== 1) throw fehler('NICHT_GEFUNDEN', 'Kauf nicht gefunden', 404);
  return true;
}

// ---------- Hilfe bei Problemen ----------
// Geprueft am 3.12.2026 mit amtlichen Quellen. Andere Laender erst
// eintragen, wenn sie ebenso geprueft sind.
const EU = ['DE', 'AT', 'FR', 'IT'];
const RECHT = {
  CH: {
    rueckgabe: 'In der Schweiz gibt es bei Online-Kaeufen kein allgemeines gesetzliches Rueckgabe- oder Widerrufsrecht. ' +
      'Ob du zurueckgeben oder umtauschen kannst, steht in den AGB des Shops. Viele Shops bieten es freiwillig an.',
    mangel: 'Ist das Produkt defekt, melde den Mangel sofort nach dem Entdecken schriftlich beim Shop, mit Beleg und Fotos. ' +
      'In der Schweiz muss ein Mangel sofort gemeldet werden (Art. 201 OR).',
    quellen: ['https://www.seco.admin.ch/de/probleme-nach-dem-kauf', 'https://ch.ch/de/sicherheit-und-recht/waren-zuruckgeben-oder-umtauschen']
  },
  EU: {
    rueckgabe: 'In der EU kannst du einen Online-Kauf innert 14 Tagen ohne Angabe von Gruenden widerrufen. ' +
      'Die Frist beginnt mit der Lieferung, nicht mit der Bestellung. Den Widerruf ausdruecklich erklaeren, am besten schriftlich.',
    mangel: 'Bei einem Mangel gilt in der EU eine gesetzliche Gewaehrleistung von mindestens 2 Jahren. ' +
      'Melde den Mangel schriftlich beim Shop, mit Beleg und Fotos.',
    quellen: ['https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm',
      'https://europa.eu/youreurope/citizens/consumers/shopping/shopping-consumer-rights/']
  }
};

function datumText(d) {
  if (!d) return '';
  const x = new Date(d);
  const z = (n) => String(n).padStart(2, '0');
  return `${z(x.getUTCDate())}.${z(x.getUTCMonth() + 1)}.${x.getUTCFullYear()}`;
}

/** Was jetzt moeglich ist - plus eine Vorlage fuer die Nachricht an den Shop. */
function hilfeFuer(kaufRoh, jetzt = new Date()) {
  const kauf = kaufRoh;
  const recht = kauf.land === 'CH' ? RECHT.CH : (EU.includes(kauf.land) ? RECHT.EU : null);
  const seitKauf = tageZwischen(new Date(kauf.kaufdatum), jetzt);
  const ende = garantieEnde(kauf);

  const schritte = [];
  if (recht) {
    schritte.push(recht.rueckgabe);
    if (recht === RECHT.EU && seitKauf <= 14) {
      schritte.push(`Seit dem Kauf sind ${seitKauf} Tage vergangen. Die 14 Tage laufen ab der Lieferung - pruefe das Lieferdatum.`);
    }
    schritte.push(recht.mangel);
  } else {
    schritte.push('Fuer dieses Land sind die Regeln fuer Rueckgabe und Reklamation noch nicht hinterlegt. Pruefe die AGB des Shops.');
  }
  if (ende) {
    schritte.push(ende.getTime() >= jetzt.getTime()
      ? `Laut deiner Akte gilt die Garantie bis ${datumText(ende)}.`
      : `Laut deiner Akte ist die Garantie am ${datumText(ende)} abgelaufen.`);
  } else {
    schritte.push('Die Garantiedauer ist in deiner Akte nicht eingetragen. Du findest sie auf dem Beleg oder beim Hersteller.');
  }
  if (kauf.shop && kauf.shop.url) schritte.push(`Rueckgabe-Bedingungen und Kontakt findest du beim Shop: ${kauf.shop.url}`);

  const preis = kauf.preis && typeof kauf.preis.betrag === 'number' ? `${kauf.preis.waehrung || ''} ${kauf.preis.betrag.toFixed(2)}`.trim() : '[Preis]';
  const vorlage = {
    betreff: `Reklamation: ${kauf.produkt.name} - Kauf vom ${datumText(kauf.kaufdatum)}`,
    text: [
      'Guten Tag',
      '',
      `Am ${datumText(kauf.kaufdatum)} habe ich bei ${kauf.shop.name} folgendes Produkt gekauft:`,
      `${kauf.produkt.name}, Preis ${preis}, Bestellnummer [Bestellnummer].`,
      '',
      'Leider ist folgendes Problem aufgetreten: [Beschreibung des Problems, seit wann].',
      '',
      'Ich bitte Sie um [Reparatur / Ersatz / Rueckerstattung]. Beleg und Fotos lege ich bei.',
      'Bitte bestaetigen Sie den Eingang dieser Nachricht.',
      '',
      'Freundliche Gruesse',
      '[Name]'
    ].join('\n')
  };

  return {
    land: kauf.land,
    schritte,
    vorlage,
    quellen: recht ? recht.quellen : [],
    hinweis: 'Information, keine Rechtsberatung.'
  };
}

async function hilfe(userId, id, jetzt = new Date()) {
  const _id = idOderFehler(id);
  const kauf = await Kauf.findOne({ userId, _id }).lean();
  if (!kauf) throw fehler('NICHT_GEFUNDEN', 'Kauf nicht gefunden', 404);
  return hilfeFuer(kauf, jetzt);
}

module.exports = {
  konfig,
  istPlus,
  pruefeNeu,
  plusMonate,
  garantieEnde,
  nachfrageFaellig,
  garantieFaellig,
  hilfeFuer,
  zeigen,
  anlegen,
  ausKlick,
  liste,
  offen,
  antworten,
  aendern,
  loeschen,
  hilfe
};
