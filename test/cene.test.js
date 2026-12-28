// Pokretanje: node --test
'use strict';
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs'), os = require('os'), path = require('path');
var vm = require('vm');
var { execFileSync } = require('child_process');
var C = require('../cene.js');

var slug = function (s) { return s.toLowerCase(); };
function let_(cena, polazak, povratak, noci, avio) {
  return { cena: cena, polazak: polazak, povratak: povratak, noci: noci, aviokompanija: avio || 'Wizz Air' };
}
function ponuda(x) {
  return Object.assign({ id: 'rim-1', destinacija: 'Rim', kategorija: 'grad', datum: '15–18. jan 2027.', trajanje: '3 noćenja', cena: 240 }, x);
}
function racunaj(p, letovi, x) {
  return C.izracunaj(Object.assign({
    ponude: [p], slug: slug, dodaci: { rim: 180 }, danas: '2026-12-27',
    rezultat: { generisano: '27.12.2026 08:00', upozorenja: [], destinacije: { rim: { letovi: letovi } } }
  }, x));
}

test('najjeftiniji let + dodatak, zaokruženo na 5, preko granice meseca', function () {
  var r = racunaj(ponuda(), [let_(20, '2027-01-20', '2027-01-25', 5), let_(48.2, '2027-01-30', '2027-02-02', 3), let_(70, '2027-01-15', '2027-01-18', 3)]);
  assert.deepEqual(r.promene[0].novo, { cena: 230, datum: '30. jan – 2. feb 2027.', noci: 3 });
});
test('gleda samo navedenu aviokompaniju', function () {
  var r = racunaj(ponuda({ avioKompanija: 'Air Serbia' }), [let_(20, '2027-01-20', '2027-01-23', 3), let_(80, '2027-01-21', '2027-01-24', 3, 'Air Serbia')]);
  assert.equal(r.promene[0].novo.cena, 260);
});
test('skok preko 20% se ne objavljuje bez dozvole', function () {
  var l = [let_(120, '2027-01-20', '2027-01-23', 3)];
  var r = racunaj(ponuda(), l);
  assert.equal(r.promene.length, 0);
  assert.match(r.upozorenja[0], /20%/);
  assert.equal(racunaj(ponuda(), l, { dozvoliSkok: true }).promene[0].novo.cena, 300);
});
test('bez dodatka samo predlaže', function () {
  var r = racunaj(ponuda(), [let_(60, '2027-01-20', '2027-01-23', 3)], { dodaci: {} });
  assert.deepEqual([r.promene.length, r.predlog], [0, { rim: 180 }]);
});
test('ručne ponude se ne diraju', function () {
  [{ rucno: true }, { kategorija: 'novagodina' }, { prevoz: 'autobus' }].forEach(function (x) {
    assert.deepEqual(racunaj(ponuda(x), [let_(30, '2027-01-20', '2027-01-23', 3)]), { promene: [], upozorenja: [], predlog: {} });
  });
});
test('let za manje od 7 dana se ne nudi', function () {
  assert.equal(racunaj(ponuda(), [let_(50, '2027-01-02', '2027-01-05', 3)]).promene.length, 0);
});
test('jednako povoljan termin sa sajta ostaje', function () {
  assert.equal(racunaj(ponuda(), [let_(59, '2027-01-20', '2027-01-23', 3), let_(60, '2027-01-15', '2027-01-18', 3)]).promene.length, 0);
});
test('neuspela provera i star notes ne menjaju cene', function () {
  var d = { rim: { letovi: [let_(50, '2027-01-20', '2027-01-23', 3)] } };
  assert.equal(racunaj(ponuda(), [], { rezultat: { generisano: '27.12.2026 08:00', upozorenja: ['Wizz Air nije uspeo: x'], destinacije: d } }).promene.length, 0);
  assert.equal(racunaj(ponuda(), [], { rezultat: { generisano: '20.12.2026 08:00', upozorenja: [], destinacije: d } }).promene.length, 0);
});
test('neispravna tajna daje grešku, a ne pad', function () {
  assert.ok(C.citajDodatke('{rim: 1}').greska);
  assert.equal(C.citajDodatke('').greska, null);
});

test('sme jedna noć manje ili više, a preko 150 € ne', function () {
  var r = racunaj(ponuda({ nocenja: 3, trajanje: '4 noćenja' }), [let_(30, '2027-01-10', '2027-01-15', 5), let_(50, '2027-01-20', '2027-01-22', 2)]);
  assert.deepEqual(r.promene[0].novo, { cena: 230, datum: '20–22. jan 2027.', noci: 2 });
  assert.equal(racunaj(ponuda(), [let_(151, '2027-01-20', '2027-01-23', 3)], { dozvoliSkok: true }).promene.length, 0);
});
test('pri istoj ceni prednost ima željeni broj noćenja', function () {
  var r = racunaj(ponuda(), [let_(50, '2027-01-20', '2027-01-22', 2), let_(50, '2027-01-21', '2027-01-24', 3)]);
  assert.equal(r.promene[0].novo.noci, 3);
});
test('broj noćenja se menja u svim tekstovima, a polje nocenja ostaje', function () {
  var t = fs.readFileSync(path.join(__dirname, '../ponude.js'), 'utf8');
  var o = { window: {} }; vm.runInNewContext(t, o);
  o.window.PONUDE.forEach(function (p) {
    var n = { window: {} };
    vm.runInNewContext(C.primeni(t, [{ id: p.id, novo: { cena: 199, datum: 'x', noci: 6 } }]), n);
    var q = n.window.PONUDE.find(function (z) { return z.id === p.id; });
    assert.equal(q.trajanje, '6 noćenja');
    assert.match(q.detalji, /^Šest noćenja/);
    assert.match(q.ukljuceno.join(), /6 noćenja/);
    assert.equal(q.nocenja, p.nocenja);
    assert.doesNotMatch(JSON.stringify(q), /[2-5] noćenja/);
  });
});

/* Ceo tok nad kopijom projekta */
function projekat() {
  var d = fs.mkdtempSync(path.join(os.tmpdir(), 'letovi-'));
  ['termini.js', 'cene.js', 'ponude.js'].forEach(function (f) { fs.copyFileSync(path.join(__dirname, '..', f), path.join(d, f)); });
  fs.mkdirSync(path.join(d, '_letovi'));
  fs.writeFileSync(path.join(d, '_letovi/termini.json'), '{"destinacije":{"rim":[{"stari":1}],"nica":[{"stari":1}]}}');
  return d;
}
function pokreni(d, notes, env) {
  fs.writeFileSync(path.join(d, 'n.txt'), notes);
  return execFileSync('node', ['termini.js', 'n.txt'], { cwd: d, encoding: 'utf8', env: Object.assign({}, process.env, env) });
}
function tacke(iso) { return iso.split('-').reverse().join('.'); }
var danas = new Date().toISOString().slice(0, 10);
function dan(n) { return new Date(Date.parse(danas) + n * 86400000).toISOString().slice(0, 10); }
var ZAGLAVLJE = 'NAJJEFTINIJI LETOVI IZ BEOGRADA\nGenerisano: ' + tacke(danas) + ' 08:00\nPeriod polaska: x\n';

test('ceo tok: menja samo tu ponudu, ne ispisuje cene u log', function () {
  var d = projekat();
  var pre = fs.readFileSync(path.join(d, 'ponude.js'), 'utf8');
  var stara = { window: {} }; vm.runInNewContext(pre, stara);
  var rim = stara.window.PONUDE.find(function (p) { return p.destinacija === 'Rim'; });
  var red = ' 1. 61.37 EUR | ' + parseInt(rim.trajanje, 10) + ' noć. | Wizz Air | BEG-FCO | pet ' + tacke(dan(20)) + ' 06:00 -> pon ' + tacke(dan(20 + parseInt(rim.trajanje, 10))) + ' 09:00\n';
  var log = pokreni(d, ZAGLAVLJE + 'RIM — 3 noćenja\n' + red, { DODACI: JSON.stringify({ rim: rim.cena - 71 }) });
  assert.doesNotMatch(log, /61/);
  var nova = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(d, 'ponude.js'), 'utf8'), nova);
  nova.window.PONUDE.forEach(function (p, i) {
    var s = JSON.parse(JSON.stringify(stara.window.PONUDE[i]));
    if (p.destinacija === 'Rim') {
      assert.equal(p.cena, Math.round((rim.cena - 71 + 61.37) / 5) * 5);
      s.cena = p.cena; s.datum = C.opsegDatuma(dan(20), dan(20 + parseInt(rim.trajanje, 10))); delete s.staraCena;
    }
    assert.deepEqual(JSON.parse(JSON.stringify(p)), s);
  });
  assert.match(fs.readFileSync(path.join(d, '_letovi/izvestaj.html'), 'utf8'), /Promenjeno na sajtu/);
});
test('ceo tok: prazan notes ne briše termine ni cene', function () {
  var d = projekat();
  var pre = ['ponude.js', '_letovi/termini.json'].map(function (f) { return fs.readFileSync(path.join(d, f), 'utf8'); });
  pokreni(d, ZAGLAVLJE + 'RIM — 3 noćenja\n nema letova\nUpozorenja:\n - Wizz Air nije uspeo: ERR\n', { DODACI: '{"rim":180}' });
  assert.deepEqual(['ponude.js', '_letovi/termini.json'].map(function (f) { return fs.readFileSync(path.join(d, f), 'utf8'); }), pre);
  assert.ok(fs.existsSync(path.join(d, '_letovi/notes.sha256')));
  assert.match(fs.readFileSync(path.join(d, '_letovi/izvestaj.html'), 'utf8'), /nema nijednog leta/);
});
test('letovi za grad bez ponude ne pripisuju se prethodnom gradu', function () {
  var T = require('../termini.js');
  var red = ' 1. 40.00 EUR | 3 noć. | Wizz Air | BEG-XXX | pet 15.01.2027 06:00 -> pon 18.01.2027 09:00\n';
  var r = T.parsiraj(ZAGLAVLJE + 'RIM — 3 noćenja\n' + red + 'NEPOZNAT GRAD — 3 noćenja\n' + red);
  assert.equal(r.destinacije.rim.letovi.length, 1);
});
test('Air Serbia letovi iz notesa se preskaču', function () {
  var T = require('../termini.js');
  var red = function (a) { return ' 1. 40.00 EUR | 3 noć. (+1) | ' + a + ' | BEG-XXX | pet 15.01.2027 06:00 -> pon 18.01.2027 09:00 | napomena\n'; };
  var r = T.parsiraj(ZAGLAVLJE + 'RIM — 3 noćenja\n' + red('Air Serbia') + red('Wizz Air'));
  assert.deepEqual(r.destinacije.rim.letovi.map(function (x) { return x.aviokompanija; }), ['Wizz Air']);
});
