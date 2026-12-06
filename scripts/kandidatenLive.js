// ============================================
// SYNORA - Kandidaten-Recherche, Live-Test (Kiara, Schritt 2)
// Fassung 6.12.2026-3  (zeigt die Suchfrage, die Quellen und was die Nachsuche bekam)
// ============================================
// Die Frage, die dieser Test beantwortet:
//
//   Wie viele Modelle, die unabhaengige Tests empfehlen, sieht Kiara
//   heute gar nicht - weil sie nicht unter den 20 Google-Treffern sind?
//
// Pro Frage:
//   1. die normale Suche wie heute (SerpApi, Schweiz, 20 Treffer)
//   2. gleichzeitig die Recherche (Perplexity, mit Quellen)
//   3. fuer fehlende Modelle hoechstens 4 Nachsuchen in der Schweiz
//
// AENDERT NICHTS. Kein Eingriff in SYNORA, keine Datenbank, keine Datei.
//
// Kosten (5 Fragen): Perplexity rund 3 Rappen, SerpApi hoechstens 25
// Suchen. Der Test bricht ab, wenn weniger als 40 Suchen uebrig sind,
// damit Kiara fuer echte Kunden genug behaelt.
//
// Aufruf im Ordner synora-backend-main:
//   node scripts/kandidatenLive.js        (5 Fragen)
//   node scripts/kandidatenLive.js 2      (nur die ersten 2)
//
// Schluessel werden aus der .env gelesen und NIE angezeigt.
// ============================================

'use strict';

const path = require('path');
try { require('dotenv').config(); } catch (_) {}
const axios = require('axios');

const K = require(path.join(__dirname, '..', 'src', 'services', 'kandidaten.js'));
const serp = require(path.join(__dirname, '..', 'src', 'services', 'serpApiService.js'));

const PERPLEXITY_URL = 'https://api.perplexity.ai/chat/completions';
const PERPLEXITY_MODELL = process.env.PERPLEXITY_MODELL || 'sonar';
const USD_CHF = 0.80;              // Kurs Nov. 2026, gerundet
const SERPAPI_RP_PRO_SUCHE = 1.2;  // Annahme: Developer-Plan, 75 USD / 5000 Suchen
const MIN_SUCHEN_UEBRIG = 40;

// Bedarf so, wie frageVerstehen.js ihn liefern wuerde. Fest eingetragen,
// damit dieser Test nicht vom Test fuer Schritt 1 abhaengt.
const FRAGEN = [
  {
    frage: 'Kopfhörer mit Noise Cancelling bis 400 Franken',
    suchbegriff: 'Noise Cancelling Kopfhörer',
    bedarf: { produkt: 'Kopfhörer', kategorie: 'elektronik.audio', budget: { min: null, max: 400 }, muss: ['Noise Cancelling'], fuerWen: null, zweck: null }
  },
  {
    frage: 'Akku-Staubsauger für die Wohnung, wir haben eine Katze',
    suchbegriff: 'Akku Staubsauger Tierhaare',
    bedarf: { produkt: 'Akku-Staubsauger', kategorie: 'elektronik.haushaltsgeraete', budget: { min: null, max: null }, muss: ['Tierhaare'], fuerWen: null, zweck: 'Wohnung mit Katze' }
  },
  {
    frage: 'Kaffeevollautomat bis 800 Franken, gute Milchschaum',
    suchbegriff: 'Kaffeevollautomat Milchsystem',
    bedarf: { produkt: 'Kaffeevollautomat', kategorie: 'elektronik.haushaltsgeraete', budget: { min: null, max: 800 }, muss: ['Milchschaum'], fuerWen: null, zweck: null }
  },
  {
    frage: 'Monitor 27 Zoll fürs Homeoffice, augenschonend',
    suchbegriff: 'Monitor 27 Zoll',
    bedarf: { produkt: 'Monitor 27 Zoll', kategorie: 'elektronik.monitore', budget: { min: null, max: null }, muss: ['27 Zoll', 'augenschonend'], fuerWen: null, zweck: 'Homeoffice' }
  },
  {
    frage: 'Babyschale fürs Auto ab Geburt, sicher',
    suchbegriff: 'Babyschale i-Size',
    bedarf: { produkt: 'Babyschale', kategorie: 'baby_kind.autositze', budget: { min: null, max: null }, muss: ['ab Geburt'], fuerWen: 'Neugeborenes', zweck: 'Auto' }
  },
  {
    frage: 'Waschmaschine 8 kg, leise und sparsam',
    suchbegriff: 'Waschmaschine 8 kg',
    bedarf: { produkt: 'Waschmaschine', kategorie: 'elektronik.haushaltsgeraete', budget: { min: null, max: null }, muss: ['8 kg', 'leise', 'sparsam'], fuerWen: null, zweck: null }
  }
];

// ---------- Perplexity ----------
const kosten = { perplexityUsd: 0, perplexityAnfragen: 0, serpSuchen: 0 };
let letzteRecherche = null; // fuer die Anzeige, warum nichts kam

async function recherche(anweisung, frage) {
  const koerper = {
    model: PERPLEXITY_MODELL,
    messages: [{ role: 'system', content: anweisung }, { role: 'user', content: frage }],
    temperature: 0.1,
    max_tokens: 1500,
    web_search_options: { search_context_size: 'low' }
  };
  let antwort;
  for (let versuch = 1; versuch <= 2; versuch++) {
    try {
      antwort = await axios.post(PERPLEXITY_URL, koerper, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.PERPLEXITY_API_KEY}` },
        timeout: 30000
      });
      break;
    } catch (e) {
      const status = e.response && e.response.status;
      const grund = (e.response && e.response.data && e.response.data.error && e.response.data.error.message) || e.message;
      if (versuch === 1 && (status === 429 || (status >= 500 && status < 600))) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw new Error(`Perplexity ${status || ''}: ${String(grund).slice(0, 160)}`);
    }
  }
  const d = antwort.data || {};
  kosten.perplexityAnfragen += 1;
  const u = d.usage || {};
  if (u.cost && typeof u.cost.total_cost === 'number') {
    kosten.perplexityUsd += u.cost.total_cost;
  } else {
    kosten.perplexityUsd += ((u.prompt_tokens || 0) + (u.completion_tokens || 0)) / 1e6 + 0.005;
  }
  const text = d.choices && d.choices[0] && d.choices[0].message ? d.choices[0].message.content : '';
  let quellen = [];
  if (Array.isArray(d.search_results) && d.search_results.length) {
    quellen = d.search_results.map((r) => ({ url: r.url, titel: r.title || '', auszug: r.snippet || '' }));
  } else if (Array.isArray(d.citations)) {
    quellen = d.citations.map((url) => ({ url, titel: '' }));
  }
  const domains = quellen.map((q) => { try { return new URL(q.url).hostname.replace(/^www\./, ''); } catch (_) { return '?'; } });
  letzteRecherche = { text: String(text || ''), quellen: quellen.length, domains, frage: String(frage || '') };
  return { text, quellen };
}

// ---------- SerpApi ----------
const sucheProtokoll = new Map(); // begriff -> was Google geliefert hat (fuer die Anzeige)

async function suche(begriff) {
  kosten.serpSuchen += 1;
  const r = await serp.searchProducts(begriff, { land: 'CH', anzahl: 10 });
  if (!r || !r.success) {
    sucheProtokoll.set(begriff, { fehler: (r && r.error) || 'SerpApi ohne Antwort' });
    throw new Error((r && r.error) || 'SerpApi ohne Antwort');
  }
  sucheProtokoll.set(begriff, {
    anzahl: (r.produkte || []).length,
    felder: r.rohFelder || null,
    erste: (r.produkte || []).slice(0, 3).map((p) => `${String(p.title || '').slice(0, 45)} | ${p.shop || p.source || '?'}`)
  });
  return r;
}

async function suchenUebrig() {
  try {
    const r = await serp.checkCredits();
    if (r && r.success && r.credits && typeof r.credits.total_searches_left === 'number') return r.credits.total_searches_left;
  } catch (_) { /* unten */ }
  return null;
}

// ---------- Ausgabe ----------
const kurzTitel = (t, n = 62) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const chf = (p) => (typeof p === 'number' ? `CHF ${p.toFixed(2)}` : 'ohne Preis');
const ZEICHEN = { testsieger: 'TESTSIEGER', spartipp: 'SPARTIPP  ', oberklasse: 'OBERKLASSE', solide: 'SOLIDE    ' };

(async () => {
  const anzahl = Math.max(1, Math.min(FRAGEN.length, Number(process.argv[2]) || 5));
  console.log('============================================');
  console.log('Kandidaten-Recherche - Live-Test (aendert nichts)');
  console.log('============================================');
  if (!process.env.PERPLEXITY_API_KEY) { console.log('ABBRUCH: PERPLEXITY_API_KEY fehlt in der .env'); process.exit(1); }
  if (!process.env.SERPAPI_KEY) { console.log('ABBRUCH: SERPAPI_KEY fehlt in der .env'); process.exit(1); }
  console.log(`Perplexity-Modell: ${PERPLEXITY_MODELL}   Fragen: ${anzahl}   (Schluessel werden nicht gezeigt)`);

  const vorher = await suchenUebrig();
  if (vorher === null) {
    console.log('Hinweis: SerpApi-Guthaben liess sich nicht abfragen. Test laeuft trotzdem.');
  } else {
    console.log(`SerpApi: ${vorher} Suchen uebrig`);
    if (vorher < MIN_SUCHEN_UEBRIG) {
      console.log(`ABBRUCH: weniger als ${MIN_SUCHEN_UEBRIG} Suchen uebrig. Die brauchen echte Kunden.`);
      process.exit(1);
    }
  }

  const zusammenfassung = [];

  for (let i = 0; i < anzahl; i++) {
    const { frage, suchbegriff, bedarf } = FRAGEN[i];
    console.log(`\n=== ${i + 1}/${anzahl}  "${frage}"`);

    // Normale Suche wie heute - und Recherche GLEICHZEITIG
    letzteRecherche = null;
    const t0 = Date.now();
    let hauptMs = 0;
    kosten.serpSuchen += 1;
    const haupt = serp.searchProducts(suchbegriff, { land: 'CH', anzahl: 20, maxPreis: bedarf.budget.max || null })
      .then((r) => { hauptMs = Date.now() - t0; return r; });
    const vorhandene = haupt.then((r) => (r && r.success ? r.produkte : []));

    let ergebnis = null;
    try {
      ergebnis = await K.finden(bedarf, frage, {
        recherche, suche, vorhandene, sucheCacheStunden: 0,
        log: (z) => { if (/entfernt|uebersprungen|fehlgeschlagen|keine belegten/.test(z)) console.log('  ' + z); }
      });
    } catch (e) {
      console.log(`  FEHLER im Baustein: ${e.message}`);
    }
    if (letzteRecherche && letzteRecherche.frage) console.log(`Suchfrage an Perplexity: ${letzteRecherche.frage}`);
    const heute = await haupt;
    const gesamtMs = Date.now() - t0;
    const liste = heute && heute.success ? heute.produkte : [];

    console.log(`Heute: ${liste.length} Treffer von Google Shopping (erste 12, ohne Shop-Filter):`);
    liste.slice(0, 12).forEach((p, n) => console.log(`  ${String(n + 1).padStart(2)}. ${kurzTitel(p.title)} | ${chf(p.priceValue)} | ${p.shop || p.source || '?'}`));

    if (!ergebnis) {
      console.log('Recherche: kein Ergebnis -> Kiara wuerde wie bisher arbeiten.');
      if (letzteRecherche) {
        console.log(`  Grund: ${letzteRecherche.quellen} Quellen geliefert. Antwort (Anfang): ${letzteRecherche.text.replace(/\s+/g, ' ').slice(0, 260)}`);
        console.log(`  Quellen: ${letzteRecherche.domains.join(', ') || '-'}`);
      }
      zusammenfassung.push({ frage, belegt: 0, inTop12: 0, inTop20: 0, nachgesucht: 0, fehlt: 0, zusatzMs: Math.max(0, gesamtMs - hauptMs) });
      continue;
    }

    if (letzteRecherche && letzteRecherche.domains) console.log(`Quellen der Recherche: ${letzteRecherche.domains.join(', ')}`);
    const stelle = (angebot) => liste.indexOf(liste.find((p) => p.title === angebot.title && p.priceValue === angebot.priceValue));
    let inTop12 = 0, inTop20 = 0, nachgesucht = 0, fehlt = 0;
    console.log(`Recherche: ${ergebnis.kandidaten.length} belegte Modelle:`);
    for (const k of ergebnis.kandidaten) {
      const q = k.belege.map((b) => b.domain + (b.test ? ' (Test)' : '')).join(', ');
      console.log(`  ${ZEICHEN[k.rolle] || k.rolle}  ${k.name}   Quellen: ${q}`);
      if (k.grund) console.log(`             + ${kurzTitel(k.grund, 110)}`);
      if (k.schwaeche) console.log(`             - ${kurzTitel(k.schwaeche, 110)}`);
      const a = k.angebote[0];
      if (k.herkunft === 'vorhanden') {
        const pos = Math.min(...k.angebote.map(stelle).filter((x) => x >= 0));
        if (pos < 12) inTop12++; else inTop20++;
        console.log(`             = schon da (Platz ${pos + 1} von ${liste.length}): ${chf(a.priceValue)} bei ${a.shop || a.source} | ${kurzTitel(a.title, 50)}`);
      } else if (k.herkunft === 'nachgesucht') {
        nachgesucht++;
        console.log(`             = NEU gefunden: ${chf(a.priceValue)} bei ${a.shop || a.source} | ${kurzTitel(a.title, 50)}${k.ueberBudget ? '  (ueber Budget)' : ''}`);
      } else {
        fehlt++;
        console.log(`             = in der Schweiz nicht gefunden${k.herkunft === 'nicht gesucht' ? ' (nicht gesucht, Limit 4)' : (k.suchbegriff ? ` (gesucht: "${k.suchbegriff}")` : '')}`);
        const sp = k.suchbegriff ? sucheProtokoll.get(k.suchbegriff) : null;
        if (sp && sp.fehler) console.log(`               Google: Fehler - ${String(sp.fehler).slice(0, 120)}`);
        else if (sp) {
          console.log(`               Google: ${sp.anzahl} Treffer${sp.felder ? ' ' + JSON.stringify(sp.felder) : ''}${sp.erste.length ? ' - erste: ' + sp.erste.join(' / ') : ''}`);
        }
      }
    }
    const zusatzMs = Math.max(0, gesamtMs - hauptMs);
    console.log(`Zeit: normale Suche ${(hauptMs / 1000).toFixed(1)} s | Recherche ${(ergebnis.dauer.rechercheMs / 1000).toFixed(1)} s (gleichzeitig) | ` +
      `Nachsuchen ${(ergebnis.dauer.sucheMs / 1000).toFixed(1)} s | Kiara waere ${(zusatzMs / 1000).toFixed(1)} s langsamer`);
    zusammenfassung.push({ frage, belegt: ergebnis.kandidaten.length, inTop12, inTop20, nachgesucht, fehlt, zusatzMs });
  }

  // ---------- Zusammenfassung ----------
  console.log('\n============================================');
  console.log('ZUSAMMENFASSUNG');
  console.log('============================================');
  console.log('belegt = Modelle mit unabhaengiger Quelle | Top12 = sieht Kiara heute | 13-20 = heute meist abgeschnitten');
  console.log('NEU = heute unsichtbar, jetzt mit Schweizer Preis | fehlt = nirgends in der Schweiz gefunden');
  let summe = { belegt: 0, inTop12: 0, inTop20: 0, nachgesucht: 0, fehlt: 0 };
  for (const z of zusammenfassung) {
    console.log(`  ${kurzTitel(z.frage, 44).padEnd(44)} belegt ${z.belegt} | Top12 ${z.inTop12} | 13-20 ${z.inTop20} | NEU ${z.nachgesucht} | fehlt ${z.fehlt} | +${(z.zusatzMs / 1000).toFixed(1)} s`);
    for (const f of Object.keys(summe)) summe[f] += z[f];
  }
  const unsichtbar = summe.inTop20 + summe.nachgesucht;
  console.log(`\nVon ${summe.belegt} empfohlenen Modellen sah Kiara heute nur ${summe.inTop12}. ${unsichtbar} kommen durch die Recherche neu dazu.`);

  const nachher = await suchenUebrig();
  const pRp = kosten.perplexityUsd * USD_CHF * 100;
  const sRp = kosten.serpSuchen * SERPAPI_RP_PRO_SUCHE;
  console.log(`\nKosten: Perplexity ${kosten.perplexityAnfragen} Anfragen = ${pRp.toFixed(2)} Rp | SerpApi ${kosten.serpSuchen} Suchen` +
    (vorher !== null && nachher !== null ? ` (Guthaben ${vorher} -> ${nachher})` : '') +
    ` = ca. ${sRp.toFixed(1)} Rp bei ${SERPAPI_RP_PRO_SUCHE} Rp pro Suche`);
  const proFrageRp = (pRp + (kosten.serpSuchen - anzahl) * SERPAPI_RP_PRO_SUCHE) / anzahl;
  console.log(`Mehrkosten pro Kiara-Suche durch die Recherche: ca. ${proFrageRp.toFixed(1)} Rp (ohne Cache; mit Cache weniger)`);
  console.log('\nBitte die ganze Ausgabe kopieren und schicken.');
  process.exit(0);
})().catch((e) => {
  console.log('ABBRUCH: ' + e.message);
  process.exit(1);
});
