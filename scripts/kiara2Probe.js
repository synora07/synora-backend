// ============================================
// SYNORA - Pruefung Kiara 2.0 (ohne Internet, ohne Datenbank, ohne Kosten)
// ============================================
// Prueft die neuen Teile, bevor sie live gehen:
//
//   - Kandidaten-Recherche einbauen: Testurteil an vorhandene Treffer,
//     nachgesuchte Angebote dazu, nichts doppelt, Original unveraendert
//   - Getestete Produkte kommen sicher in die Auswahl (hoechstens 6)
//   - Rollen: Platz 1 "Beste Wahl", Platz 2/3 je Rolle hoechstens einmal,
//     ab Platz 4 kompakt
//   - Prompt: Regeln V, W, X, Testurteil-Zeile, bis zu 7 Empfehlungen
//   - Faktenpruefung: "laut rtings.com" bleibt stehen, wenn rtings.com
//     wirklich die Testquelle ist - ein fremder Shop wird weiter gestrichen
//   - Schalter KANDIDATEN_AKTIV: aus = alles wie bisher
//
// Aufruf im Ordner synora-backend-main:
//   node scripts/kiara2Probe.js
// ============================================

'use strict';

const path = require('path');
const wurzel = path.join(__dirname, '..');
const A = require(path.join(wurzel, 'src', 'services', 'kiaraAuswahl.js'));
const D = require(path.join(wurzel, 'src', 'services', 'rechercheDienste.js'));
const C = require(path.join(wurzel, 'src', 'services', 'claudeService.js'));
const F = require(path.join(wurzel, 'src', 'services', 'faktenpruefung.js'));

let ok = 0;
let fehler = 0;
function pruefe(name, bedingung, info) {
  if (bedingung) { ok++; console.log(`  OK      ${name}`); }
  else { fehler++; console.log(`  FEHLER  ${name}${info ? '  -> ' + info : ''}`); }
}

const P = (title, priceValue, source) => ({ title, priceValue, price: `CHF ${priceValue.toFixed(2)}`, source });
const kandidat = (name, rolle, angebote, belege) => ({
  name, rolle, grund: 'Beste Geräuschunterdrückung im Test', schwaeche: 'nicht faltbar',
  belege: belege || [{ domain: 'rtings.com', url: 'https://www.rtings.com/x', test: true }], angebote
});

console.log('\nEinbauen');
const gefunden = [P('Sony WH-1000XM6 Schwarz', 389, 'Digitec'), P('JBL Tune 770NC', 99, 'Brack')];
const ergebnis = {
  kandidaten: [
    kandidat('Sony WH-1000XM6', 'testsieger', [{ ...gefunden[0], ausRecherche: true, kandidat: 'Sony WH-1000XM6', rolle: 'testsieger' }]),
    kandidat('Bose QuietComfort Ultra', 'oberklasse', [{ ...P('Bose QuietComfort Ultra Headphones', 349, 'Galaxus'), ausRecherche: true, kandidat: 'Bose', rolle: 'oberklasse' }],
      [{ domain: 'techradar.com', url: 'https://www.techradar.com/y', test: true }]),
    kandidat('Ohne Quelle', 'solide', [P('Irgendwas', 50, 'Shop')], [])
  ]
};
const e = A.einbauen(gefunden, ergebnis);
pruefe('vorhandener Treffer bekommt Testurteil', e.liste[0].testurteil && e.liste[0].testurteil.rolle === 'testsieger' && e.markiert === 1);
pruefe('nachgesuchtes Angebot kommt dazu', e.neu === 1 && e.liste.length === 3 && e.liste[2].title.startsWith('Bose'));
pruefe('Kandidat ohne Quelle wird nicht eingebaut', !e.liste.some((p) => p.title === 'Irgendwas'));
pruefe('interne Felder (ausRecherche, kandidat, rolle) nicht am Angebot', !('ausRecherche' in e.liste[2]) && !('rolle' in e.liste[2]));
pruefe('Original-Liste bleibt unveraendert (Cache!)', !gefunden[0].testurteil && gefunden.length === 2);
pruefe('ohne Recherche: dieselbe Liste', A.einbauen(gefunden, null).liste === gefunden);
const zweimal = A.einbauen(e.liste, ergebnis);
pruefe('zweimal einbauen: nichts doppelt', zweimal.liste.length === 3 && zweimal.neu === 0);

console.log('\nZusammenfassen und Auswahl');
const a1 = { title: 'X', priceValue: 10 };
const a2 = { title: 'X', priceValue: 12, testurteil: { prio: 0, quellen: [{ domain: 'test.de' }] } };
A.uebertragen(a2, a1);
pruefe('Testurteil geht beim Zusammenfassen nicht verloren', a1.testurteil && a1.testurteil.prio === 0);
const viele = [];
for (let i = 0; i < 9; i++) viele.push({ title: 'T' + i, priceValue: 100 + i, testurteil: { prio: 8 - i, quellen: [{ domain: 'a.ch' }] } });
for (let i = 0; i < 10; i++) viele.push({ title: 'N' + i, priceValue: 50 + i });
const waehlen = (liste, budget, anzahl) => liste.slice(0, anzahl);
const auswahl = A.mitVorrang(viele, waehlen, null, 12);
pruefe('6 sichere Plaetze fuer Getestete, in Reihenfolge der Recherche', auswahl.slice(0, 6).map((p) => p.title).join() === 'T8,T7,T6,T5,T4,T3');
pruefe('insgesamt 12', auswahl.length === 12);
pruefe('ohne Testurteile: genau die bisherige Auswahl', JSON.stringify(A.mitVorrang(viele.slice(9), waehlen, null, 12)) === JSON.stringify(waehlen(viele.slice(9), null, 12)));

console.log('\nRollen');
const r = (preise) => A.rollenSetzen(preise.map((p, i) => ({ id: 'p' + i, priceValue: p, bewertetVonKi: true })));
const r1 = r([389, 349, 229, 46, 60, 74, 88]);
pruefe('Platz 1 = beste_wahl', r1[0].rolle === 'beste_wahl');
pruefe('zwei guenstigere: nur der guenstigste heisst "guenstiger"', r1[2].rolle === 'guenstiger' && r1[1].rolle === 'alternative');
pruefe('ab Platz 4 kompakt, ohne Rolle', r1.slice(3).every((p) => p.kompakt && p.rolle === null) && r1.slice(0, 3).every((p) => !p.kompakt));
const r2 = r([200, 150, 300]);
pruefe('guenstiger und mehr', r2[1].rolle === 'guenstiger' && r2[2].rolle === 'mehr');
const r3 = A.rollenSetzen([{ priceValue: 10, bewertetVonKi: false }, { priceValue: 9, bewertetVonKi: false }]);
pruefe('ungepruefte Treffer (Notfall) bekommen keine Rolle', r3.every((p) => p.rolle === null && !p.kompakt));

console.log('\nPrompt');
const regeln = C.SYSTEM_PROMPT;
pruefe('Regel V (Testurteil) steht drin', /V\) TESTURTEIL/.test(regeln));
pruefe('Regel W (bis zu sieben) steht drin', /W\) BIS ZU SIEBEN EMPFEHLUNGEN/.test(regeln));
pruefe('Regel X (Entscheidungshilfe) steht drin', /X\) ENTSCHEIDUNGSHILFE/.test(regeln));
pruefe('Antwortformat mit nichtFuer und entscheidungshilfe', /"nichtFuer"/.test(regeln) && /"entscheidungshilfe"/.test(regeln));
const prompt = C.buildUserPrompt('Kopfhörer bis 400', [{ ...e.liste[0], id: 'p_01', shopStufe: 1 }, { ...e.liste[1], id: 'p_02', shopStufe: 1 }], null, { land: 'CH', budget: 400, waehrung: 'CHF' });
pruefe('Testurteil-Zeile beim getesteten Produkt', /\[p_01\][\s\S]*TESTURTEIL: Testsieger laut rtings\.com/.test(prompt));
pruefe('keine Testurteil-Zeile beim ungetesteten', !/\[p_02\][^[]*TESTURTEIL/.test(prompt));
pruefe('Schlusszeile: bis zu 7', /bis zu 7 Empfehlungen/.test(prompt) && !/maximal 3 Empfehlungen/.test(prompt));
const json = C.parseClaudeResponse({ content: [{ text: JSON.stringify({ empfehlungen: [{ rang: 1, produkt_id: 'p_01', nichtFuer: 'Nicht für Sport' }], entscheidungshilfe: 'Nimm p_01, wenn ...' }).slice(1) }] });
pruefe('Antwort mit neuen Feldern wird gelesen', json.entscheidungshilfe === 'Nimm p_01, wenn ...' && json.empfehlungen[0].nichtFuer === 'Nicht für Sport');

console.log('\nFaktenpruefung');
const mitTest = { ...e.liste[0], testurteilText: A.testurteilZeile(e.liste[0]) };
const t1 = F.saetzePruefen(['Testsieger laut rtings.com, passt zum Pendeln'], mitTest);
pruefe('"laut rtings.com" bleibt, wenn es die Testquelle ist', t1.behalten.length === 1, JSON.stringify(t1.entfernt));
const t2 = F.saetzePruefen(['Günstiger bei brack.ch'], mitTest);
pruefe('ein fremder Shop wird weiter gestrichen', t2.behalten.length === 0);
const ohneTest = { ...gefunden[1] };
const t3 = F.saetzePruefen(['Testsieger laut rtings.com'], ohneTest);
pruefe('ohne Testurteil wird "rtings.com" gestrichen', t3.behalten.length === 0);

console.log('\nSchalter');
const vorher = { a: process.env.KANDIDATEN_AKTIV, p: process.env.PERPLEXITY_API_KEY, s: process.env.SERPAPI_KEY };
process.env.PERPLEXITY_API_KEY = 'x'; process.env.SERPAPI_KEY = 'y';
delete process.env.KANDIDATEN_AKTIV;
pruefe('ohne KANDIDATEN_AKTIV: aus', D.aktiv('CH') === false);
process.env.KANDIDATEN_AKTIV = 'true';
pruefe('KANDIDATEN_AKTIV=true: an fuer die Schweiz', D.aktiv('CH') === true);
pruefe('... aber nicht fuer andere Laender', D.aktiv('DE') === false);
process.env.KANDIDATEN_AKTIV = 'ja';
pruefe('nur genau "true" schaltet ein', D.aktiv('CH') === false);
for (const [k, v] of [['KANDIDATEN_AKTIV', vorher.a], ['PERPLEXITY_API_KEY', vorher.p], ['SERPAPI_KEY', vorher.s]]) {
  if (v === undefined) delete process.env[k]; else process.env[k] = v;
}

console.log(`\n${ok} OK, ${fehler} FEHLER`);
if (fehler) console.log('Bitte die ganze Ausgabe schicken.');
process.exit(fehler ? 1 : 0);
