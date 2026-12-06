// ============================================
// SYNORA - Kiara: Live-Test eines Claude-Modells
// ============================================
// Fassung 6.12.2026-1
//
// Die Frage, die dieser Test beantwortet:
//
//   "Kann ich CLAUDE_MODEL_SCHNELL / CLAUDE_MODEL_STARK in Railway auf
//    dieses Modell stellen, ohne dass Kiara Fehler bekommt?"
//
// Er schickt GENAU die Anfrage, die Kiara schickt (gleicher Code,
// gleiche Regeln), mit 3 erfundenen Produkten an das Modell und
// prueft die Antwort:
//   - keine Fehlermeldung der API (z. B. 400 wegen Prefill)
//   - lesbares JSON
//   - nur erlaubte Produkt-IDs
//   - Kosten und Zeit
//
// Kosten: unter 1 Rappen pro Modell. AENDERT NICHTS - keine Datenbank,
// keine Datei, nichts in Railway.
//
// Aufruf im Ordner synora-backend-main:
//   node scripts/claudeModellTest.js                       (Sonnet 5.5)
//   node scripts/claudeModellTest.js claude-haiku-4-5-20251001
//
// Der Schluessel kommt aus der .env und wird NIE angezeigt.
// ============================================

'use strict';

const path = require('path');
try { require('dotenv').config({ path: path.join(__dirname, '..', '.env') }); } catch (_) {}

const claude = require(path.join(__dirname, '..', 'src', 'services', 'claudeService.js'));

const MODELL = process.argv[2] || 'claude-sonnet-5-5';

const PRODUKTE = [
  { id: 'p_01', title: 'Probe-Kopfhoerer A, Over-Ear, Noise Cancelling, 30 h Akku', price: 'CHF 299.00', source: 'Probe-Shop' },
  { id: 'p_02', title: 'Probe-Kopfhoerer B, Over-Ear, Noise Cancelling, 40 h Akku', price: 'CHF 249.00', source: 'Probe-Shop' },
  { id: 'p_03', title: 'Probe-Kopfhoerer C, On-Ear, ohne Noise Cancelling', price: 'CHF 89.00', source: 'Probe-Shop' }
];

(async () => {
  console.log('');
  console.log('Kiara - Live-Test Claude-Modell (aendert nichts)');
  console.log('================================================');
  if (!process.env.CLAUDE_API_KEY) {
    console.log('ABBRUCH: CLAUDE_API_KEY fehlt in der .env');
    process.exit(1);
  }
  const neu = claude.istNeuesModell(MODELL);
  console.log(`Modell: ${MODELL}   (${neu ? 'neues Modell: ohne Prefill, ohne Denken' : 'altes Modell: mit Prefill wie bisher'})`);

  const start = Date.now();
  const r = await claude.getProductRecommendation({
    query: 'Kopfhoerer mit Noise Cancelling fuers Pendeln, bis 300 Franken',
    produkte: PRODUKTE,
    kontext: { land: 'CH', budget: 300, waehrung: 'CHF', zweck: 'Pendeln' },
    modell: MODELL
  });
  const sekunden = ((Date.now() - start) / 1000).toFixed(1);

  let gut = 0;
  let schlecht = 0;
  const pruefe = (name, ok, info = '') => {
    if (ok) { gut++; console.log(`  OK      ${name}`); } else { schlecht++; console.log(`  FEHLER  ${name}${info ? '   (' + info + ')' : ''}`); }
  };

  console.log('');
  pruefe('API antwortet ohne Fehler', r && r.success === true, r && r.error ? String(r.error).slice(0, 200) : '');
  const emp = (r && r.empfehlungen) || [];
  pruefe('Empfehlungen gelesen (JSON ok)', emp.length >= 1, `${emp.length} Empfehlungen`);
  pruefe('keine erfundenen Produkt-IDs', r && r.verworfen === 0, `${r && r.verworfen} verworfen`);
  pruefe('Zusammenfassung vorhanden', !!(r && r.zusammenfassung));

  console.log('');
  if (emp.length) {
    console.log('Antwort (Auszug):');
    emp.slice(0, 3).forEach((e, i) => console.log(`  ${i + 1}. ${e.produkt_id}  ${String(e.begruendung || e.grund || (e.gruende && e.gruende[0]) || '').slice(0, 90)}`));
  }
  const m = (r && r.metrics) || {};
  const rappen = (Number(m.kosten) || 0) * 0.80 * 100;
  console.log(`Zeit: ${sekunden} s | Tokens: ${m.tokensInput || 0} ein, ${m.tokensOutput || 0} aus | Kosten: ca. ${rappen.toFixed(2)} Rp`);

  console.log('');
  console.log('================================================');
  console.log(`  ${gut} OK, ${schlecht} FEHLER`);
  console.log(schlecht === 0
    ? `  ${MODELL} funktioniert mit Kiara. Du kannst es in Railway eintragen.`
    : '  NICHT in Railway eintragen. Bitte die ganze Ausgabe schicken.');
  console.log('');
  process.exit(schlecht === 0 ? 0 : 1);
})().catch((e) => {
  console.log(`ABBRUCH: ${e.message}`);
  process.exit(1);
});
