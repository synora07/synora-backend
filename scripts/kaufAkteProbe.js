// ============================================
// SYNORA - Prueflauf Garantie-Akte (Kiara Stufe 3, Baustein K1)
// ============================================
// Prueft gegen eine ECHTE MongoDB:
//
//   - keine Abfrage ohne userId (Besitzerpflicht)
//   - nur mit Login, nur Kiara Plus (solange KAUFAKTE_NUR_PLUS gilt)
//   - Person A sieht und aendert nie die Kaeufe von Person B
//   - "Hast du es gekauft?" geht nur mit einem EIGENEN, geklickten Klick,
//     und derselbe Klick ergibt nie zwei Kaeufe
//   - Nachfrage nach etwa drei Monaten: genau einmal, auch bei vielen
//     gleichzeitigen Anfragen; nicht zu frueh, nicht nach sechs Monaten
//   - Garantie-Erinnerung: genau einmal, nur mit bekannter Garantiedauer
//   - Hilfe: Schweiz ohne gesetzliches Rueckgaberecht, EU mit 14 Tagen
//   - Limit, Aendern, Loeschen
//
// SICHER: Der Lauf benutzt eine EIGENE Datenbank namens
// "synora_kauf_probe" auf deinem Cluster - nicht die echte. Er prueft den
// Namen, bevor er irgendetwas schreibt, und loescht diese eine Datenbank
// am Anfang und am Ende. Echte Daten werden nicht beruehrt. Er benutzt
// einen eigenen Zufalls-Schluessel fuer die Logins.
//
// Aufruf im Ordner synora-backend-main:
//   node scripts/kaufAkteProbe.js
// ============================================

'use strict';

const path = require('path');
const crypto = require('crypto');
try { require('dotenv').config({ path: path.join(__dirname, '..', '.env') }); } catch (_) {}

// Test-Werte - NACH dotenv setzen, damit sie gewinnen.
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.KAUFAKTE_NUR_PLUS = 'true';
process.env.KAUFAKTE_MAX = '8';
delete process.env.KAUFAKTE_NACHFRAGE_AB_TAGE;
delete process.env.KAUFAKTE_NACHFRAGE_BIS_TAGE;
delete process.env.KAUFAKTE_GARANTIE_VOR_TAGE;

const PROBE_DB = 'synora_kauf_probe';
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');

const wurzel = path.join(__dirname, '..');
const User = require(path.join(wurzel, 'src', 'models', 'User.js'));
const ProduktKlick = require(path.join(wurzel, 'src', 'models', 'ProduktKlick.js'));
const Kauf = require(path.join(wurzel, 'src', 'models', 'Kauf.js'));
const akte = require(path.join(wurzel, 'src', 'services', 'kaufAkte.js'));
const routen = require(path.join(wurzel, 'src', 'routes', 'kaeufe.js'));

let gut = 0;
let schlecht = 0;
function pruefe(name, bedingung, info = '') {
  if (bedingung) { gut++; console.log(`  OK      ${name}`); }
  else { schlecht++; console.log(`  FEHLER  ${name}${info ? '   (' + info + ')' : ''}`); }
}
async function wirdAbgelehnt(versprechen) {
  try { await versprechen; return false; } catch (_) { return true; }
}
const TAG = 24 * 60 * 60 * 1000;
const vorTagen = (n) => new Date(Date.now() - n * TAG);

async function datenbankLeeren() {
  if (mongoose.connection.db.databaseName !== PROBE_DB) {
    throw new Error(`Sicherheitsstopp: verbunden mit "${mongoose.connection.db.databaseName}" statt "${PROBE_DB}"`);
  }
  await mongoose.connection.db.dropDatabase();
}

(async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) { console.log('\nMONGODB_URI fehlt in der .env.\n'); process.exit(1); }
  if (typeof fetch !== 'function') { console.log('\nDieser Prueflauf braucht Node 18 oder neuer (node -v).\n'); process.exit(1); }

  let server = null;
  console.log('');
  console.log('SYNORA - Garantie-Akte Prueflauf K1');
  console.log('===================================');
  console.log(`Datenbank: ${PROBE_DB} (eigene Pruef-Datenbank, nicht die echte)`);

  try {
    await mongoose.connect(uri, { dbName: PROBE_DB, serverSelectionTimeoutMS: 15000 });
    await datenbankLeeren();
    await User.syncIndexes();
    await ProduktKlick.syncIndexes();
    await Kauf.syncIndexes();

    // ---------- Personen ----------
    const mail = (n) => `${n}@kauf-probe.synora.li`;
    const u = {};
    for (const n of ['a', 'b', 'frei', 'voll']) {
      u[n] = await User.create({ email: mail(n), password: 'Probe-Passwort-2026!x' });
    }
    // Die Stufe setzt im echten Betrieb NUR der Server (stufeSetzen.js).
    // Hier setzt sie der Prueflauf direkt in der Pruef-Datenbank.
    for (const n of ['a', 'b', 'voll']) await User.updateOne({ _id: u[n]._id }, { $set: { stufe: 'kiara_plus' } });
    const token = (n) => jwt.sign({ userId: u[n]._id, email: u[n].email }, process.env.JWT_SECRET, { expiresIn: '10m' });

    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/kaeufe', routen);
    server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    const basis = `http://127.0.0.1:${server.address().port}/api/kaeufe`;
    async function weg(methode, pfad, wer, body) {
      const kopf = { 'Content-Type': 'application/json' };
      if (wer) kopf.Authorization = `Bearer ${token(wer)}`;
      const r = await fetch(basis + pfad, { method: methode, headers: kopf, body: body === undefined ? undefined : JSON.stringify(body) });
      let daten = null;
      try { daten = await r.json(); } catch (_) {}
      return { status: r.status, daten };
    }

    // ---------- 1. Besitzerpflicht ----------
    console.log('\n1. Keine Abfrage ohne userId');
    const fremd = new mongoose.Types.ObjectId();
    pruefe('find({}) wird abgelehnt', await wirdAbgelehnt(Kauf.find({})));
    pruefe('userId mit $exists wird abgelehnt', await wirdAbgelehnt(Kauf.findOne({ userId: { $exists: true } })));
    pruefe('userId mit $in wird abgelehnt', await wirdAbgelehnt(Kauf.find({ userId: { $in: [fremd] } })));
    pruefe('countDocuments ohne userId wird abgelehnt', await wirdAbgelehnt(Kauf.countDocuments({ status: 'aktiv' })));
    pruefe('userId aendern wird abgelehnt', await wirdAbgelehnt(Kauf.updateOne({ userId: fremd }, { $set: { userId: new mongoose.Types.ObjectId() } })));
    pruefe('Aggregation ohne $match userId wird abgelehnt', await wirdAbgelehnt(Kauf.aggregate([{ $match: {} }])));
    pruefe('find mit eigener userId geht', !(await wirdAbgelehnt(Kauf.find({ userId: fremd }))));

    // ---------- 2. Zugang ----------
    console.log('\n2. Zugang');
    pruefe('ohne Login -> 401', (await weg('GET', '/', null)).status === 401);
    const frei = await weg('GET', '/', 'frei');
    pruefe('Gratis-Konto -> 403 NUR_PLUS', frei.status === 403 && frei.daten && frei.daten.code === 'NUR_PLUS');
    pruefe('Kiara Plus -> 200, leere Akte', (await weg('GET', '/', 'a')).status === 200);

    // ---------- 3. Von Hand eintragen ----------
    console.log('\n3. Kauf von Hand eintragen');
    const neu = await weg('POST', '/', 'a', {
      produkt: 'Sony WH-1000XM6', shop: 'Digitec', url: 'https://www.digitec.ch/de/s1/product/123',
      preis: "389.00", kaufdatum: vorTagen(10).toISOString(), garantieMonate: 24, userId: String(u.b._id)
    });
    pruefe('gueltiger Kauf -> 201', neu.status === 201 && neu.daten && neu.daten.kauf, JSON.stringify(neu.daten));
    const kaufA = neu.daten && neu.daten.kauf;
    pruefe('Waehrung CHF aus dem Laender-Paket', kaufA && kaufA.preis && kaufA.preis.waehrung === 'CHF' && kaufA.preis.betrag === 389);
    pruefe('userId im Body wird ignoriert (Kauf gehoert A)', (await Kauf.countDocuments({ userId: u.a._id })) === 1 && (await Kauf.countDocuments({ userId: u.b._id })) === 0);
    pruefe('Garantie-Ende = Kaufdatum + 24 Monate', kaufA && new Date(kaufA.garantieEnde).getUTCFullYear() === vorTagen(10).getUTCFullYear() + 2);
    const falsch = [
      { produkt: 'X', shop: 'Digitec' },
      { produkt: 'Laptop', shop: '' },
      { produkt: 'Laptop', shop: 'Brack', kaufdatum: new Date(Date.now() + 5 * TAG).toISOString() },
      { produkt: 'Laptop', shop: 'Brack', preis: -5 },
      { produkt: 'Laptop', shop: 'Brack', garantieMonate: 200 },
      { produkt: 'Laptop', shop: 'Brack', garantieMonate: 1.5 },
      { produkt: 'Laptop', shop: 'Brack', url: 'javascript:alert(1)' },
      { produkt: { $ne: 1 }, shop: 'Brack' }
    ];
    let abgelehnt = 0;
    for (const f of falsch) if ((await weg('POST', '/', 'a', f)).status === 400) abgelehnt++;
    pruefe(`${falsch.length} ungueltige Eingaben -> alle 400`, abgelehnt === falsch.length, `${abgelehnt}/${falsch.length}`);

    // ---------- 4. Hast du es gekauft? ----------
    console.log('\n4. "Hast du es gekauft?" aus einem Klick');
    const klick = (id, nutzer, klicks) => ProduktKlick.create({
      kurzId: id, token: 'tok', nutzer, klicks, produktName: 'Dyson V15 Detect', angezeigterPreisWert: 599,
      angezeigterShop: 'Fust', gewaehlterShop: { name: 'Fust', url: 'https://www.fust.ch/v15', preis: 579, land: 'CH' }
    });
    await klick('klickA1', u.a._id, 1);
    await klick('klickA0', u.a._id, 0);
    await klick('klickB1', u.b._id, 2);
    const k1 = await weg('POST', '/aus-klick', 'a', { klick: 'klickA1', garantieMonate: 24 });
    pruefe('eigener Klick -> 201, Daten aus dem Klick', k1.status === 201 && k1.daten.kauf.shop === 'Fust' && k1.daten.kauf.preis.betrag === 579 && k1.daten.kauf.quelle === 'klick', JSON.stringify(k1.daten));
    const k2 = await weg('POST', '/aus-klick', 'a', { klick: 'klickA1' });
    pruefe('derselbe Klick nochmals -> 200, derselbe Kauf', k2.status === 200 && k2.daten.neu === false && k2.daten.kauf.id === k1.daten.kauf.id);
    const parallel = await Promise.all(Array.from({ length: 6 }, () => weg('POST', '/aus-klick', 'b', { klick: 'klickB1' })));
    pruefe('6 gleichzeitig mit demselben Klick -> genau 1 Kauf', (await Kauf.countDocuments({ userId: u.b._id })) === 1 && parallel.every((r) => r.status === 200 || r.status === 201));
    pruefe('fremder Klick -> 404', (await weg('POST', '/aus-klick', 'a', { klick: 'klickB1' })).status === 404);
    pruefe('nie geklickter Klick -> 404', (await weg('POST', '/aus-klick', 'a', { klick: 'klickA0' })).status === 404);
    pruefe('unsinnige Klick-ID -> 404', (await weg('POST', '/aus-klick', 'a', { klick: { $gt: '' } })).status === 404);

    // ---------- 5. Trennung ----------
    console.log('\n5. Person B sieht nichts von Person A');
    const listeB = await weg('GET', '/', 'b');
    pruefe('Liste B enthaelt keinen Kauf von A', listeB.status === 200 && !listeB.daten.kaeufe.some((k) => k.id === kaufA.id));
    pruefe('B: Hilfe zu Kauf von A -> 404', (await weg('GET', `/${kaufA.id}/hilfe`, 'b')).status === 404);
    pruefe('B: Antwort auf Kauf von A -> 404', (await weg('POST', `/${kaufA.id}/antwort`, 'b', { antwort: 'zufrieden' })).status === 404);
    pruefe('B: Kauf von A aendern -> 404', (await weg('PATCH', `/${kaufA.id}`, 'b', { status: 'zurueckgegeben' })).status === 404);
    pruefe('B: Kauf von A loeschen -> 404', (await weg('DELETE', `/${kaufA.id}`, 'b')).status === 404);
    pruefe('Kauf von A ist unveraendert da', (await Kauf.countDocuments({ userId: u.a._id, status: 'aktiv' })) === 2);
    pruefe('kaputte ID -> 404', (await weg('GET', '/abc/hilfe', 'a')).status === 404);

    // ---------- 6. Nachfrage nach etwa drei Monaten ----------
    console.log('\n6. "Bist du zufrieden?" - nach etwa drei Monaten, genau einmal');
    const leg = (n, tage, extra = {}) => Kauf.create({ userId: u[n]._id, quelle: 'manuell', produkt: { name: `Probe ${tage} Tage` }, shop: { name: 'Brack' }, kaufdatum: vorTagen(tage), ...extra });
    await Kauf.deleteMany({ userId: u.b._id });
    await leg('b', 30);
    await leg('b', 200);
    const drei = await leg('b', 92);
    const o1 = await weg('GET', '/offen', 'b');
    pruefe('Kauf von vor 92 Tagen wird nachgefragt', o1.status === 200 && o1.daten.nachfrage && o1.daten.nachfrage.id === String(drei._id), JSON.stringify(o1.daten));
    const o2 = await weg('GET', '/offen', 'b');
    pruefe('beim naechsten Besuch nicht nochmals', o2.daten.nachfrage === null);
    pruefe('30 Tage und 200 Tage: nie nachgefragt', (await Kauf.countDocuments({ userId: u.b._id, 'nachfrage.gestelltAm': { $ne: null } })) === 1);
    const vier = await leg('b', 100);
    const viele = await Promise.all(Array.from({ length: 10 }, () => weg('GET', '/offen', 'b')));
    const treffer = viele.filter((r) => r.daten && r.daten.nachfrage && r.daten.nachfrage.id === String(vier._id)).length;
    pruefe('10 Fenster gleichzeitig -> genau 1 bekommt die Frage', treffer === 1, `${treffer}`);
    const ant = await weg('POST', `/${String(drei._id)}/antwort`, 'b', { antwort: 'unzufrieden', kommentar: 'Akku haelt nur noch 2 Stunden' });
    pruefe('Antwort "unzufrieden" gespeichert', ant.status === 200 && ant.daten.kauf.nachfrage.antwort === 'unzufrieden' && /Akku/.test(ant.daten.kauf.nachfrage.kommentar));
    pruefe('ungueltige Antwort -> 400', (await weg('POST', `/${String(drei._id)}/antwort`, 'b', { antwort: 'super' })).status === 400);
    const zurueck = await leg('b', 95, { status: 'zurueckgegeben' });
    const o3 = await weg('GET', '/offen', 'b');
    pruefe('zurueckgegebener Kauf wird nicht nachgefragt', !o3.daten.nachfrage || o3.daten.nachfrage.id !== String(zurueck._id));

    // ---------- 7. Garantie-Erinnerung ----------
    console.log('\n7. Garantie laeuft ab - Erinnerung genau einmal');
    await Kauf.deleteMany({ userId: u.b._id });
    const bald = await leg('b', 24 * 30.4 - 15, { garantieMonate: 24 });     // endet in rund 15 Tagen
    await leg('b', 24 * 30.4 - 15);                                           // Garantie unbekannt
    await leg('b', 24 * 30.4 - 90, { garantieMonate: 24 });                   // endet erst in rund 90 Tagen
    await leg('b', 24 * 30.4 + 20, { garantieMonate: 24 });                   // schon abgelaufen
    const g1 = await weg('GET', '/offen', 'b');
    pruefe('nur der Kauf mit Ende in ~15 Tagen wird erinnert', g1.daten.garantie.length === 1 && g1.daten.garantie[0].id === String(bald._id), JSON.stringify(g1.daten.garantie.map((g) => g.produkt)));
    const g2 = await weg('GET', '/offen', 'b');
    pruefe('beim naechsten Besuch nicht nochmals', g2.daten.garantie.length === 0);
    const pg = await weg('PATCH', `/${String(bald._id)}`, 'b', { garantieMonate: 25 });
    pruefe('Garantiedauer geaendert -> Erinnerung wieder moeglich', pg.status === 200 && (await Kauf.findOne({ userId: u.b._id, _id: bald._id }).lean()).garantie.erinnertAm === null);

    // ---------- 8. Hilfe bei Problemen ----------
    console.log('\n8. Hilfe: Rueckgabe, Umtausch, Reklamation');
    const h1 = await weg('GET', `/${kaufA.id}/hilfe`, 'a');
    const t1 = h1.daten ? h1.daten.schritte.join(' ') : '';
    pruefe('Schweiz: kein gesetzliches Rueckgaberecht', h1.status === 200 && /kein allgemeines gesetzliches/.test(t1));
    pruefe('Schweiz: Mangel sofort melden (Art. 201 OR)', /Art\. 201 OR/.test(t1));
    pruefe('Vorlage nennt Produkt und Shop', h1.daten && /Sony WH-1000XM6/.test(h1.daten.vorlage.betreff) && /Digitec/.test(h1.daten.vorlage.text));
    pruefe('Quellen sind amtlich (admin.ch / ch.ch)', h1.daten && h1.daten.quellen.every((q) => /admin\.ch|ch\.ch/.test(q)));
    const de = await Kauf.create({ userId: u.a._id, quelle: 'manuell', produkt: { name: 'Bosch Waschmaschine' }, shop: { name: 'Otto' }, land: 'DE', kaufdatum: vorTagen(5) });
    const h2 = await weg('GET', `/${String(de._id)}/hilfe`, 'a');
    pruefe('Deutschland (EU): 14 Tage Widerruf ab Lieferung', h2.status === 200 && /14 Tagen/.test(h2.daten.schritte.join(' ')) && /Lieferung/.test(h2.daten.schritte.join(' ')));
    const us = await Kauf.create({ userId: u.a._id, quelle: 'manuell', produkt: { name: 'Laptop' }, shop: { name: 'Best Buy' }, land: 'US', kaufdatum: vorTagen(5) });
    const h3 = await weg('GET', `/${String(us._id)}/hilfe`, 'a');
    pruefe('USA: Regeln noch nicht hinterlegt (nichts geraten)', h3.status === 200 && /noch nicht hinterlegt/.test(h3.daten.schritte.join(' ')) && h3.daten.quellen.length === 0);

    // ---------- 9. Aendern, Limit, Loeschen ----------
    console.log('\n9. Aendern, Limit, Loeschen');
    const pa = await weg('PATCH', `/${kaufA.id}`, 'a', { status: 'reklamiert', notiz: 'Bügel knackt' });
    pruefe('Status und Notiz aendern', pa.status === 200 && pa.daten.kauf.status === 'reklamiert' && pa.daten.kauf.notiz === 'Bügel knackt');
    pruefe('ungueltiger Status -> 400', (await weg('PATCH', `/${kaufA.id}`, 'a', { status: 'verloren' })).status === 400);
    pruefe('leere Aenderung -> 400', (await weg('PATCH', `/${kaufA.id}`, 'a', {})).status === 400);
    for (let i = 0; i < 8; i++) await weg('POST', '/', 'voll', { produkt: `Artikel ${i}`, shop: 'Brack' });
    const zuviel = await weg('POST', '/', 'voll', { produkt: 'Artikel 9', shop: 'Brack' });
    pruefe('Limit 8 erreicht -> 409 LIMIT', zuviel.status === 409 && zuviel.daten.code === 'LIMIT');
    const del = await weg('DELETE', `/${kaufA.id}`, 'a');
    pruefe('loeschen -> geloescht', del.status === 200 && (await Kauf.countDocuments({ userId: u.a._id, _id: kaufA.id })) === 0);
    pruefe('nochmals loeschen -> 404', (await weg('DELETE', `/${kaufA.id}`, 'a')).status === 404);

    // ---------- 10. Rechnen ohne Datenbank ----------
    console.log('\n10. Kalender');
    pruefe('31.1.2026 + 1 Monat = 28.2.2026', akte.plusMonate(new Date('2026-01-31T10:00:00Z'), 1).toISOString().slice(0, 10) === '2026-02-28');
    pruefe('31.1.2028 + 1 Monat = 29.2.2028 (Schaltjahr)', akte.plusMonate(new Date('2028-01-31T10:00:00Z'), 1).toISOString().slice(0, 10) === '2028-02-29');
    pruefe('15.3.2026 + 24 Monate = 15.3.2028', akte.plusMonate(new Date('2026-03-15T10:00:00Z'), 24).toISOString().slice(0, 10) === '2028-03-15');
  } catch (e) {
    schlecht++;
    console.log(`\nABBRUCH IM PRUEFLAUF: ${e.message}`);
  } finally {
    try { if (server) await new Promise((ok) => server.close(ok)); } catch (_) {}
    try { if (mongoose.connection.readyState === 1) await datenbankLeeren(); } catch (e) { console.log('Aufraeumen: ' + e.message); }
    try { await mongoose.disconnect(); } catch (_) {}
  }

  console.log(`\n${gut} OK, ${schlecht} FEHLER`);
  if (schlecht) console.log('Bitte die ganze Ausgabe schicken.');
  else console.log('Die Pruef-Datenbank ist wieder geloescht.');
  process.exit(schlecht ? 1 : 0);
})();
