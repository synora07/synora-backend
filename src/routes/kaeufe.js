// ============================================
// SYNORA - Wege fuer die Garantie-Akte (Kiara Stufe 3, Baustein K1)
// ============================================
// Gebaut am 3.12.2026.
//
//   GET    /api/kaeufe              eigene Kaeufe
//   POST   /api/kaeufe              Kauf von Hand eintragen
//   POST   /api/kaeufe/aus-klick    "Hast du es gekauft?" - Ja  { klick, kaufdatum?, garantieMonate? }
//   GET    /api/kaeufe/offen        beim Wiederkommen: eine Nachfrage + Garantie-Erinnerungen
//   GET    /api/kaeufe/:id/hilfe    Rueckgabe, Umtausch, Reklamation + Vorlage
//   POST   /api/kaeufe/:id/antwort  "Bist du zufrieden?"  { antwort, kommentar? }
//   PATCH  /api/kaeufe/:id          Status, Garantie, Datum, Preis, Notiz
//   DELETE /api/kaeufe/:id          wirklich loeschen
//
// Jeder Weg verlangt Login. Die userId kommt IMMER aus dem Login,
// nie aus der Anfrage - eine userId im Body wird nicht beachtet.
// Solange KAUFAKTE_NUR_PLUS nicht "false" ist: nur Kiara Plus.
// ============================================

'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const akte = require('../services/kaufAkte');

const router = express.Router();

function zugang(req, res, next) {
  if (!req.user || !req.user._id) {
    // Token gueltig, aber Datenbank gerade nicht erreichbar
    return res.status(503).json({ error: 'Die Akte ist gerade nicht erreichbar. Bitte spaeter nochmals.', code: 'DB_NICHT_BEREIT' });
  }
  if (akte.konfig().nurPlus && !akte.istPlus(req.user)) {
    return res.status(403).json({ error: 'Die Garantie-Akte gehoert zu Kiara Plus.', code: 'NUR_PLUS' });
  }
  next();
}

router.use(requireAuth, zugang);

function antwortFehler(res, e, wo) {
  if (e && e.status && e.code) return res.status(e.status).json({ error: e.message, code: e.code });
  if (e && e.name === 'ValidationError') return res.status(400).json({ error: 'Eingabe ungueltig', code: 'UNGUELTIG' });
  console.error(`[kaeufe] ${wo}:`, e && e.message);
  return res.status(500).json({ error: 'Das hat nicht geklappt. Bitte nochmals versuchen.', code: 'FEHLER' });
}

router.get('/', async (req, res) => {
  try { res.json({ kaeufe: await akte.liste(req.user._id) }); }
  catch (e) { antwortFehler(res, e, 'liste'); }
});

router.post('/', async (req, res) => {
  try { res.status(201).json({ kauf: await akte.anlegen(req.user._id, req.body) }); }
  catch (e) { antwortFehler(res, e, 'anlegen'); }
});

router.post('/aus-klick', async (req, res) => {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const r = await akte.ausKlick(req.user._id, b.klick, { kaufdatum: b.kaufdatum, garantieMonate: b.garantieMonate });
    res.status(r.neu ? 201 : 200).json({ kauf: r.kauf, neu: r.neu });
  } catch (e) { antwortFehler(res, e, 'aus-klick'); }
});

router.get('/offen', async (req, res) => {
  try { res.json(await akte.offen(req.user._id)); }
  catch (e) { antwortFehler(res, e, 'offen'); }
});

router.get('/:id/hilfe', async (req, res) => {
  try { res.json(await akte.hilfe(req.user._id, req.params.id)); }
  catch (e) { antwortFehler(res, e, 'hilfe'); }
});

router.post('/:id/antwort', async (req, res) => {
  try { res.json({ kauf: await akte.antworten(req.user._id, req.params.id, req.body) }); }
  catch (e) { antwortFehler(res, e, 'antwort'); }
});

router.patch('/:id', async (req, res) => {
  try { res.json({ kauf: await akte.aendern(req.user._id, req.params.id, req.body) }); }
  catch (e) { antwortFehler(res, e, 'aendern'); }
});

router.delete('/:id', async (req, res) => {
  try { await akte.loeschen(req.user._id, req.params.id); res.json({ geloescht: true }); }
  catch (e) { antwortFehler(res, e, 'loeschen'); }
});

module.exports = router;
