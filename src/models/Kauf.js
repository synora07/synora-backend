// ============================================
// SYNORA - Kauf (Garantie-Akte, Kiara Stufe 3)
// ============================================
// Gebaut am 3.12.2026. Entscheid Pavinash: Kiara bleibt nach dem
// Kauf dran - fragt nach etwa drei Monaten einmal nach, hilft bei
// Rueckgabe und Reklamation, erinnert vor Ablauf der Garantie.
//
// Ein Eintrag = ein Kauf einer Person. Nicht zu verwechseln mit
// KaufMeldung.js (Aktion "Kauf melden", Pruefung von Hand).
//
// BESITZERPFLICHT
//   Die Kaeufe einer Person duerfen NIE bei einer anderen auftauchen.
//   Darum lehnt dieses Modell jede Abfrage ab, die keine eindeutige
//   userId enthaelt (gleiches Muster wie firmaPflicht bei Nora), und
//   kein Update darf die userId aendern.
//   NICHT benutzen: Kauf.bulkWrite() und Kauf.collection.* - die laufen
//   an diesem Schutz vorbei.
//
// DATENSCHUTZ
//   Gespeichert wird nur, was die Person selbst bestaetigt oder
//   eintraegt. Loeschen heisst: wirklich loeschen (deleteOne), nicht
//   verstecken.
// ============================================

'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
// Laender und Waehrungen aus EINER Quelle: dem Laender-Paket (International I1).
const laender = require('../services/laender');

const STATUS = ['aktiv', 'zurueckgegeben', 'umgetauscht', 'reklamiert'];
const ANTWORTEN = ['zufrieden', 'teilweise', 'unzufrieden'];
const QUELLEN = ['klick', 'manuell'];
const LAENDER = Object.keys(laender.LAENDER);
const WAEHRUNGEN = [...new Set(LAENDER.map((c) => laender.LAENDER[c].waehrung))];

// ---------- Besitzerpflicht ----------
const ABFRAGEN = [
  'find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
  'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
  'countDocuments', 'distinct'
];
const MIT_UPDATE = new Set(['findOneAndUpdate', 'findOneAndReplace', 'updateOne', 'updateMany', 'replaceOne']);

function istEindeutig(wert) {
  if (wert instanceof mongoose.Types.ObjectId) return true;
  return typeof wert === 'string' && /^[0-9a-fA-F]{24}$/.test(wert);
}

function filterHatBesitzer(filter) {
  return !!(filter && Object.prototype.hasOwnProperty.call(filter, 'userId') && istEindeutig(filter.userId));
}

function updateBeruehrtBesitzer(update) {
  if (!update || typeof update !== 'object') return false;
  if (Array.isArray(update)) return true;
  for (const [schluessel, wert] of Object.entries(update)) {
    if (schluessel === 'userId') return true;
    if (schluessel.startsWith('$') && wert && typeof wert === 'object' &&
        Object.prototype.hasOwnProperty.call(wert, 'userId')) return true;
  }
  return false;
}

// ---------- Schema ----------
const kaufSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  produkt: {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    googleProduktId: { type: String, default: null, maxlength: 80 }
  },
  shop: {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    url: { type: String, default: null, maxlength: 500 }
  },
  preis: {
    betrag: { type: Number, default: null, min: 0, max: 1000000 },
    waehrung: { type: String, default: null, enum: [...WAEHRUNGEN, null] }
  },
  land: { type: String, enum: LAENDER, default: 'CH' },

  kaufdatum: { type: Date, required: true },
  // Unbekannt = null. Kiara raet keine Garantiedauer.
  garantieMonate: { type: Number, default: null, min: 0, max: 120 },

  quelle: { type: String, enum: QUELLEN, required: true },
  // kurzId des ProduktKlick, aus dem der Kauf bestaetigt wurde.
  // Bei einem Eintrag von Hand eine eigene Zufalls-ID ("m_..."), damit
  // ein einfacher eindeutiger Index reicht (siehe unten).
  klickId: { type: String, required: true, maxlength: 40, default: () => 'm_' + crypto.randomBytes(8).toString('hex') },

  status: { type: String, enum: STATUS, default: 'aktiv' },

  nachfrage: {
    gestelltAm: { type: Date, default: null },
    antwort: { type: String, enum: [...ANTWORTEN, null], default: null },
    kommentar: { type: String, default: '', maxlength: 500 },
    beantwortetAm: { type: Date, default: null }
  },
  garantie: {
    erinnertAm: { type: Date, default: null }
  },

  notiz: { type: String, default: '', maxlength: 500 }
}, { timestamps: true, collection: 'kiara_kaeufe' });

kaufSchema.index({ userId: 1, kaufdatum: -1 });
// Derselbe Klick ergibt hoechstens einen Kauf pro Person - auch wenn
// zwei Fenster gleichzeitig "Ja, gekauft" schicken.
kaufSchema.index({ userId: 1, klickId: 1 }, { unique: true });

kaufSchema.pre(ABFRAGEN, function () {
  const art = this.op;
  if (!filterHatBesitzer(this.getFilter())) {
    throw new Error(`KAUF: ${art} ohne eindeutige userId verweigert`);
  }
  if (MIT_UPDATE.has(art) && updateBeruehrtBesitzer(this.getUpdate())) {
    throw new Error(`KAUF: ${art} darf die userId nicht aendern`);
  }
});

kaufSchema.pre('aggregate', function () {
  const erste = this.pipeline()[0];
  if (!erste || !erste.$match || !filterHatBesitzer(erste.$match)) {
    throw new Error('KAUF: Aggregation muss mit $match auf eine userId beginnen');
  }
});

module.exports = mongoose.models.Kauf || mongoose.model('Kauf', kaufSchema);
module.exports.STATUS = STATUS;
module.exports.ANTWORTEN = ANTWORTEN;
module.exports.QUELLEN = QUELLEN;
module.exports.WAEHRUNGEN = WAEHRUNGEN;
module.exports.LAENDER = LAENDER;
module.exports.filterHatBesitzer = filterHatBesitzer;
