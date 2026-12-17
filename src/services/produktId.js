// ============================================
// SYNORA - feste Produkt-ID (Kiara-Fix K1, 17.12.2026)
// ============================================
// Jedes Produkt einer Suche hat intern die Platznummer "p_01".."p_20"
// als id - die wiederholt sich in JEDER Suche. Der Preisalarm hat sie
// als Produkt-ID gespeichert: Zwei Alarme auf zwei verschiedene
// Produkte auf "Platz 1" hiessen beide "p_01". Der Wochenlauf hat sie
// gebuendelt, nur das erste Produkt gesucht und dem zweiten Alarm den
// fremden Preis gegeben ("Preis gefallen" mit dem falschen Produkt).
//
// Jetzt bekommt jedes Produkt eine feste produktId:
//   - die Google-Produktnummer (product_id), wenn es sie gibt
//   - sonst "n-" + Pruefsumme des Namens (gleicher Name = gleiche ID)
// Eine alte Platznummer "p_.." wird beim Anlegen eines Alarms genauso
// in "n-..." umgerechnet - so passt auch ein Frontend aus dem Cache.
// ============================================
'use strict';

const crypto = require('crypto');

const PLATZNUMMER = /^p_\d{1,3}$/;

function nameSchluessel(name) {
  return String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function ausName(name) {
  const n = nameSchluessel(name);
  if (!n) return null;
  return 'n-' + crypto.createHash('sha1').update(n).digest('hex').slice(0, 16);
}

/** Fuer ein Produkt aus der Suche (serpApiService). */
function festeProduktId(quelle) {
  if (!quelle) return null;
  const google = quelle.product_id;
  if (google && !PLATZNUMMER.test(String(google))) return String(google).slice(0, 80);
  return ausName(quelle.title || quelle.name);
}

/** Fuer ein Produkt, das das Frontend beim Preisalarm schickt. */
function ausAlarm(produkt) {
  if (!produkt) return null;
  const roh = produkt.produktId || produkt.googleProduktId || produkt.id || '';
  if ((typeof roh === 'string' || typeof roh === 'number') && String(roh) && !PLATZNUMMER.test(String(roh))) return String(roh).slice(0, 80);
  return ausName(produkt.name);
}

module.exports = { festeProduktId, ausAlarm, ausName, nameSchluessel, PLATZNUMMER };
