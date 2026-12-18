// ============================================
// SYNORA - Dienste fuer die Kandidaten-Recherche (Kiara 2.0)
// ============================================
// Gebaut am 6.12.2026.
//
// kandidaten.js ruft Perplexity und SerpApi nicht selbst auf - es
// bekommt diese zwei Funktionen hereingereicht. Hier stehen sie, so
// wie sie im Live-Test (scripts/kandidatenLive.js) gemessen wurden.
//
//   recherche(anweisung, frage)  Perplexity: Text + die WIRKLICH
//                                gelieferten Quellen (search_results)
//   suche(begriff)               SerpApi, Schweiz, 10 Treffer
//   aktiv(land)                  Schalter KANDIDATEN_AKTIV
//
// SCHALTER: Die Recherche laeuft nur, wenn in Railway
//   KANDIDATEN_AKTIV=true
// steht - und nur fuer die Schweiz (die Anweisung in kandidaten.js
// ist heute auf Schweizer Shops zugeschnitten). Ohne Schalter: alles
// wie bisher. So laesst sie sich ohne neuen Code ein- und abschalten.
//
// Schluessel kommen nur aus der Umgebung und werden nie geloggt.
// ============================================

'use strict';

const axios = require('axios');
const serpApiService = require('./serpApiService');

const PERPLEXITY_URL = 'https://api.perplexity.ai/chat/completions';

function aktiv(land) {
  if (String(process.env.KANDIDATEN_AKTIV || '').trim().toLowerCase() !== 'true') return false;
  if (land !== 'CH') return false;
  return !!(process.env.PERPLEXITY_API_KEY && process.env.SERPAPI_KEY);
}

// Kiara-Fix K3: jede Zusatz-Abfrage bucht ihren Stueckpreis bei der
// Kostenbremse. Erst beim Aufruf geladen (keine Kreis-Abhaengigkeit),
// und eine fehlgeschlagene Buchung stoppt nie die Suche.
async function kostenBuchen(art) {
  try { await require('./kostenbremse').einzelBuchen(art); } catch (_) { /* nur zaehlen */ }
}

async function recherche(anweisung, frage) {
  const schluessel = process.env.PERPLEXITY_API_KEY;
  if (!schluessel) throw new Error('PERPLEXITY_API_KEY fehlt');
  const koerper = {
    model: process.env.PERPLEXITY_MODELL || 'sonar',
    messages: [{ role: 'system', content: anweisung }, { role: 'user', content: frage }],
    temperature: 0.1,
    max_tokens: 1500,
    web_search_options: { search_context_size: 'low' }
  };
  // Kiara-Fix K7: gleicher Takt wie das Produktwissen - beide teilen
  // sich das Perplexity-Konto (Tier 0: 1 Anfrage pro Sekunde).
  const takt = require('./perplexityTakt');
  if (!(await takt.warten())) throw new Error('Perplexity-Takt voll - Recherche ausgelassen');
  let antwort;
  try {
    antwort = await axios.post(PERPLEXITY_URL, koerper, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${schluessel}` },
      timeout: 12000
    });
  } catch (e) {
    const status = e.response && e.response.status;
    if (status === 429) takt.bremsen(2000);
    throw new Error(`Perplexity ${status || 'ohne Antwort'}`);
  }
  await kostenBuchen('perplexity');
  const d = antwort.data || {};
  const text = d.choices && d.choices[0] && d.choices[0].message ? d.choices[0].message.content : '';
  let quellen = [];
  if (Array.isArray(d.search_results) && d.search_results.length) {
    quellen = d.search_results.map((r) => ({ url: r && r.url, titel: (r && r.title) || '', auszug: (r && r.snippet) || '' }));
  } else if (Array.isArray(d.citations)) {
    quellen = d.citations.map((url) => ({ url, titel: '' }));
  }
  const u = d.usage || {};
  const kostenUsd = u.cost && typeof u.cost.total_cost === 'number'
    ? u.cost.total_cost
    : ((u.prompt_tokens || 0) + (u.completion_tokens || 0)) / 1e6 + 0.005;
  console.log(`[kandidaten] Recherche: ${quellen.length} Quellen | ca. USD ${kostenUsd.toFixed(4)}`);
  return { text, quellen };
}

async function suche(begriff) {
  const r = await serpApiService.searchProducts(begriff, { land: 'CH', anzahl: 10 });
  if (!r || !r.success) throw new Error((r && r.error) || 'SerpApi ohne Antwort');
  await kostenBuchen('serp');
  return r;
}

module.exports = { aktiv, recherche, suche };
