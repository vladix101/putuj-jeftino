/*
 * Automatsko osvežavanje cena i datuma u ponude.js (poziva ga termini.js).
 *
 *   cena na sajtu = najjeftiniji Wizz Air let iz notesa + fiksni dodatak, zaokruženo na 5 €
 *
 * Dodaci (smeštaj + zarada) su u GitHub tajni DODACI, npr. {"rim": 150, "milano": 160}.
 * Repo je javan: dodatke i cene letova ne upisuj ovde i ne ispisuj ih u log.
 */
'use strict';

var NAJSKUPLJI_LET = 150;     // skuplji letovi (povratno, po osobi) se ne koriste ni za cenu ni za termine
var NAJVECI_SKOK = 0.2;      // veća promena se ne objavljuje sama, već ide upozorenje u mejl
var DANA_UNAPRED = 7;        // ne nudi se let koji poleće za manje od nedelju dana
var NOTES_VAZI_DANA = 3;     // iz starijeg notesa se cene ne menjaju

var MESECI = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];

function pomeri(iso, dana) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + dana * 86400000).toISOString().slice(0, 10);
}

// Isti zapis kao u build.js: "15–18. jan 2027.", "30. jan – 2. feb 2027.", "30. dec 2026 – 2. jan 2027."
function opsegDatuma(od, doo) {
  var a = od.split('-').map(Number), b = doo.split('-').map(Number);
  var kraj = b[2] + '. ' + MESECI[b[1] - 1] + ' ' + b[0] + '.';
  if (a[0] !== b[0]) return a[2] + '. ' + MESECI[a[1] - 1] + ' ' + a[0] + ' – ' + kraj;
  if (a[1] !== b[1]) return a[2] + '. ' + MESECI[a[1] - 1] + ' – ' + kraj;
  return a[2] + '–' + kraj;
}

// Ručno se vode: novogodišnje ponude, autobus, primeri i ponude sa rucno: true
function jeRucna(p) {
  return !!(p.rucno || p.primer || p.prevoz === 'autobus' || p.kategorija === 'novagodina');
}

// Željeni broj noćenja ±1; za 2 i manje samo +1 (isto kao u programu koji pravi notes)
function dozvoljenaNocenja(n) { return n <= 2 ? [n, n + 1] : [n - 1, n, n + 1]; }

function skenerNijeUspeo(r) {
  return r.upozorenja.some(function (u) { return /^Wizz Air nije uspeo/i.test(u); });
}

function citajDodatke(tekst) {
  if (!tekst || !tekst.trim()) return { dodaci: {}, greska: null };
  try {
    var j = JSON.parse(tekst);
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error();
    return { dodaci: j, greska: null };
  } catch (e) {
    return { dodaci: {}, greska: 'Tajna DODACI nije ispravno napisana, pa cene nisu menjane. Primer: {"rim": 150, "milano": 160}' };
  }
}

/*
 * o: { ponude, slug, rezultat, dodaci, danas: "2026-12-27", dozvoliSkok }
 * Vraća { promene: [{id, naziv, staro, novo}], upozorenja: [tekst], predlog: {slug: dodatak} }
 */
function izracunaj(o) {
  var ishod = { promene: [], upozorenja: [], predlog: {} };
  var r = o.rezultat;
  var g = (r.generisano || '').match(/^(\d\d)\.(\d\d)\.(\d{4})/);

  if (skenerNijeUspeo(r)) {
    ishod.upozorenja.push('Provera Wizz Air letova nije uspela, pa cene nisu menjane.');
    return ishod;
  }
  if (!g || pomeri(g[3] + '-' + g[2] + '-' + g[1], NOTES_VAZI_DANA) < o.danas) {
    ishod.upozorenja.push('Notes je stariji od ' + NOTES_VAZI_DANA + ' dana, pa cene nisu menjane.');
    return ishod;
  }

  o.ponude.forEach(function (p) {
    if (jeRucna(p)) return;
    var s = o.slug(p.destinacija);
    var noci = p.nocenja || parseInt(p.trajanje, 10);
    var dozvoljena = dozvoljenaNocenja(noci);
    var letovi = ((r.destinacije[s] || {}).letovi || []).filter(function (x) {
      return x.cena > 0 && x.cena <= NAJSKUPLJI_LET && dozvoljena.indexOf(x.noci) !== -1 && x.polazak >= pomeri(o.danas, DANA_UNAPRED) &&
        (!p.avioKompanija || x.aviokompanija.toLowerCase() === p.avioKompanija.toLowerCase());
    }).sort(function (a, b) { return a.cena - b.cena || (a.polazak < b.polazak ? -1 : 1); });

    if (!letovi.length) {
      ishod.upozorenja.push(p.destinacija + ': u notesu nema odgovarajućeg leta do ' + NAJSKUPLJI_LET + ' € (' + dozvoljena[0] + '–' + dozvoljena[dozvoljena.length - 1] + ' noćenja' +
        (p.avioKompanija ? ', ' + p.avioKompanija : '') + '), ostaje ' + p.cena + ' €, ' + p.datum);
      return;
    }

    var dodatak = o.dodaci[s];
    if (typeof dodatak !== 'number' || !isFinite(dodatak) || dodatak < 0) {
      ishod.predlog[s] = Math.max(0, Math.round(p.cena - letovi[0].cena));
      return;
    }

    function cenaZa(x) { return Math.round((x.cena + dodatak) / 5) * 5; }
    var nova = cenaZa(letovi[0]);
    // Među letovima koji daju istu cenu na sajtu: prvo termin koji je već na sajtu
    // (da se ne menja bez potrebe), pa željeni broj noćenja, pa najjeftiniji
    var isti = letovi.filter(function (x) { return cenaZa(x) === nova; });
    var let_ = isti.filter(function (x) { return opsegDatuma(x.polazak, x.povratak) === p.datum; })[0] ||
      isti.filter(function (x) { return x.noci === noci; })[0] || isti[0];
    var datum = opsegDatuma(let_.polazak, let_.povratak);
    if (nova === p.cena && datum === p.datum) return;

    if (!o.dozvoliSkok && Math.abs(nova - p.cena) / p.cena > NAJVECI_SKOK) {
      ishod.upozorenja.push(p.destinacija + ': nova cena bi bila ' + nova + ' € (sada ' + p.cena + ' €), ' + datum +
        ' Promena je veća od 20%, pa nije objavljena.');
      return;
    }
    ishod.promene.push({
      id: p.id, naziv: p.destinacija,
      staro: { cena: p.cena, datum: p.datum }, novo: { cena: nova, datum: datum, noci: let_.noci }
    });
  });
  return ishod;
}

var BROJEVI = { 1: 'Jedno', 2: 'Dva', 3: 'Tri', 4: 'Četiri', 5: 'Pet', 6: 'Šest', 7: 'Sedam', 8: 'Osam' };

// Menja datum, cenu i broj noćenja u bloku te ponude (i briše staraCena, jer se odnosila na prethodni termin)
function primeni(tekst, promene) {
  promene.forEach(function (x) {
    var pocetak = tekst.indexOf('id: "' + x.id + '"');
    var kraj = tekst.indexOf('\n  }', pocetak);
    if (pocetak < 0 || kraj < 0) throw new Error('Ponuda ' + x.id + ' nije pronađena u ponude.js');
    var blok = tekst.slice(pocetak, kraj);
    if (!/^\s*datum: "[^"]*"/m.test(blok) || !/^\s*cena: \d+/m.test(blok)) throw new Error('Ponuda ' + x.id + ' nema polja datum i cena');
    blok = blok
      .replace(/^(\s*datum: )"[^"]*"/m, function (_, a) { return a + '"' + x.novo.datum + '"'; })
      .replace(/^(\s*cena: )\d+(\.\d+)?/m, function (_, a) { return a + x.novo.cena; })
      .replace(/\d+ noćenja/g, x.novo.noci + ' noćenja')
      .replace(/^(\s*detalji: ")(Dva|Tri|Četiri|Pet|Šest|Sedam|Osam) noćenja/m, function (_, a) { return a + BROJEVI[x.novo.noci] + ' noćenja'; })
      .replace(/^[ \t]*staraCena:.*\n/m, '');
    tekst = tekst.slice(0, pocetak) + blok + tekst.slice(kraj);
  });
  return tekst;
}

module.exports = { NAJSKUPLJI_LET: NAJSKUPLJI_LET, izracunaj: izracunaj, primeni: primeni, citajDodatke: citajDodatke, skenerNijeUspeo: skenerNijeUspeo, opsegDatuma: opsegDatuma };
