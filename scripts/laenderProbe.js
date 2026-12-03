// ============================================
// SYNORA - Pruefung Laender-Paket (International I1-I3)
// ============================================
// Prueft OHNE Internet, OHNE Datenbank und OHNE Kosten:
//
//   - Das Laender-Paket ist vollstaendig, und nur die Schweiz ist live.
//   - Ein Land, das nicht freigegeben ist, laesst sich weder ueber
//     die Anfrage noch ueber LAENDER_AKTIV einschalten.
//   - Die Suche bekommt fuer CH, DE und AT genau die Werte wie vorher,
//     und fuer USA, Grossbritannien, Frankreich, Italien die richtigen.
//   - In chatController.js steht nirgends mehr ein festes 'CH'.
//
// Aufruf im Ordner synora-backend-main:
//   node scripts/laenderProbe.js
// ============================================

'use strict';

const fs = require('fs');
const path = require('path');

const wurzel = path.join(__dirname, '..');
delete process.env.LAENDER_AKTIV; // gleiche Ausgangslage wie in Railway heute

const L = require(path.join(wurzel, 'src', 'services', 'laender.js'));
const serp = require(path.join(wurzel, 'src', 'services', 'serpApiService.js'));

let ok = 0;
let fehler = 0;
function pruefe(name, bedingung, info) {
  if (bedingung) { ok++; console.log(`  OK      ${name}`); }
  else { fehler++; console.log(`  FEHLER  ${name}${info ? '  -> ' + info : ''}`); }
}
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('\nLaender-Paket');
const codes = Object.keys(L.LAENDER);
pruefe('7 Laender: CH DE AT US GB FR IT', gleich(codes, ['CH', 'DE', 'AT', 'US', 'GB', 'FR', 'IT']), codes.join(' '));
pruefe('nur die Schweiz ist live', gleich(codes.filter((c) => L.LAENDER[c].status === 'live'), ['CH']));
pruefe('jedes Land hat Sprache, Waehrung, Suche, Testhaeuser',
  codes.every((c) => { const p = L.LAENDER[c]; return p.sprache && p.waehrung && p.suche && p.suche.gl && p.suche.hl && p.suche.location && p.testhaeuser.length >= 4; }));
pruefe('Waehrungen', gleich(codes.map((c) => L.LAENDER[c].waehrung), ['CHF', 'EUR', 'EUR', 'USD', 'GBP', 'EUR', 'EUR']));
pruefe('Paket ist schreibgeschuetzt', Object.isFrozen(L.LAENDER) && Object.isFrozen(L.LAENDER.CH) && Object.isFrozen(L.LAENDER.CH.suche));

console.log('\nLand erkennen');
pruefe('"ch" -> CH', L.normalisieren('ch') === 'CH');
pruefe('" de " -> DE', L.normalisieren(' de ') === 'DE');
pruefe('"UK" -> GB', L.normalisieren('UK') === 'GB');
pruefe('"XX" -> nichts', L.normalisieren('XX') === null);
pruefe('Zahl / leer / Objekt -> nichts', L.normalisieren(41) === null && L.normalisieren('') === null && L.normalisieren({}) === null);
pruefe('"<script>" -> nichts', L.normalisieren('<script>') === null);
pruefe('"__proto__" -> nichts', L.normalisieren('__proto__') === null);

console.log('\nFreischaltung');
pruefe('ohne LAENDER_AKTIV: nur CH', gleich(L.aktive(), ['CH']));
console.log('  (Die naechste Zeile mit [laender] ist gewollt: der Test schaltet absichtlich Laender ein, die noch nicht frei sind.)');
process.env.LAENDER_AKTIV = 'CH,DE,US,XX';
pruefe('LAENDER_AKTIV=CH,DE,US,XX: trotzdem nur CH (DE/US nicht freigegeben)', gleich(L.aktive(), ['CH']));
process.env.LAENDER_AKTIV = 'DE';
pruefe('LAENDER_AKTIV=DE: Schweiz bleibt immer erlaubt', gleich(L.aktive(), ['CH']));
delete process.env.LAENDER_AKTIV;

pruefe('Anfrage will DE, DE nicht live -> CH', L.ausAnfrage({ body: { land: 'DE' } }) === 'CH');
pruefe('Konto sagt AT, AT nicht live -> CH', L.ausAnfrage({ body: {}, user: { settings: { country: 'AT' } } }) === 'CH');
pruefe('kaputte Anfrage -> CH', L.ausAnfrage(null) === 'CH' && L.ausAnfrage({}) === 'CH' && L.ausAnfrage({ body: 'x' }) === 'CH');
pruefe('Angriff im Feld land -> CH', L.ausAnfrage({ body: { land: { $ne: 1 } } }) === 'CH' && L.ausAnfrage({ body: { land: 'CH; drop' } }) === 'CH');
// Die reine Auswahl, so wie sie laeuft, sobald ein Land live ist:
pruefe('spaeter: Anfrage DE, erlaubt CH+DE -> DE', L.waehlen(['de', 'AT'], ['CH', 'DE']) === 'DE');
pruefe('spaeter: Anfrage leer, Konto AT, erlaubt CH+AT -> AT', L.waehlen([undefined, 'AT'], ['CH', 'AT']) === 'AT');
pruefe('spaeter: Anfrage hat Vorrang vor Konto', L.waehlen(['CH', 'DE'], ['CH', 'DE']) === 'CH');
pruefe('spaeter: nicht erlaubtes Land -> CH', L.waehlen(['US'], ['CH', 'DE']) === 'CH');

console.log('\nSuche pro Land (SerpApi-Parameter)');
const p = (land) => serp.buildSearchParams('laptop', { land }, 'SCHLUESSEL');
const kurz = (x) => ({ gl: x.gl, hl: x.hl, location: x.location });
pruefe('CH wie bisher', gleich(kurz(p('CH')), { gl: 'ch', hl: 'de', location: 'Switzerland' }));
pruefe('DE wie bisher', gleich(kurz(p('DE')), { gl: 'de', hl: 'de', location: 'Germany' }));
pruefe('AT wie bisher', gleich(kurz(p('AT')), { gl: 'at', hl: 'de', location: 'Austria' }));
pruefe('USA', gleich(kurz(p('US')), { gl: 'us', hl: 'en', location: 'United States' }));
pruefe('Grossbritannien', gleich(kurz(p('GB')), { gl: 'uk', hl: 'en', location: 'United Kingdom' }));
pruefe('Frankreich', gleich(kurz(p('FR')), { gl: 'fr', hl: 'fr', location: 'France' }));
pruefe('Italien', gleich(kurz(p('IT')), { gl: 'it', hl: 'it', location: 'Italy' }));
pruefe('unbekannt -> Schweiz wie bisher', gleich(kurz(p('ZZ')), kurz(p('CH'))) && gleich(kurz(p(undefined)), kurz(p('CH'))));
const voll = serp.buildSearchParams('laptop', { land: 'CH', anzahl: 50, maxPreis: 400 }, 'SCHLUESSEL');
pruefe('Rest unveraendert (engine, q, num hoechstens 40, max_price)',
  voll.engine === 'google_shopping' && voll.q === 'laptop' && voll.num === 40 && voll.max_price === 400 && voll.api_key === 'SCHLUESSEL');
pruefe('Schluessel bleibt nur im Parameter, nicht im Paket', !JSON.stringify(L.LAENDER).includes('SCHLUESSEL'));

console.log('\nchatController.js');
const kontroller = fs.readFileSync(path.join(wurzel, 'src', 'controllers', 'chatController.js'), 'utf8');
pruefe("kein festes land: 'CH' mehr", !/land:\s*'CH'/.test(kontroller));
pruefe('Land kommt aus laender.ausAnfrage(req)', kontroller.includes('const land = laender.ausAnfrage(req);'));
pruefe('Cache-Schluessel mit Land', kontroller.includes('cache.schluesselBauen(begriff, budget, land)'));
pruefe('Waehrung aus dem Paket', kontroller.includes('waehrung: laender.waehrung(land)'));
pruefe('Preisverlauf nur fuer CH', kontroller.includes("if (land === 'CH') {"));

console.log(`\n${ok} OK, ${fehler} FEHLER`);
if (fehler) console.log('Bitte die ganze Ausgabe schicken.');
process.exit(fehler ? 1 : 0);
