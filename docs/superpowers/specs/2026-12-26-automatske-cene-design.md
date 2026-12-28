# Automatsko osvežavanje cena

**Cilj:** cene i datumi ponuda prate najjeftinije letove iz notesa, bez ručnog kucanja.

**Pristup (izabran):** let + fiksni dodatak po destinaciji, zaokruženo na 5 €. Odbačeno: automatska
cena smeštaja (nema izvora podataka) i procenat na let (smeštaj ne zavisi od cene leta).

**Pravila**
- Broj noćenja iz polja `nocenja` ±1 (za 2 noćenja samo +1), sajt sam menja tekst; let najviše 150 €; ako ponuda navodi aviokompaniju, samo njeni letovi; polazak za bar 7 dana.
- Promena veća od 20% se ne objavljuje, već ide u mejl (ručno pokretanje sa `dozvoli_skok` je objavljuje).
- Notes bez letova, neuspela provera aviokompanije ili notes stariji od 3 dana ne menjaju cene.
- Novogodišnje, autobuske i ponude sa `rucno: true` se ne diraju.
- `staraCena` se nikad ne dodaje automatski, a briše se kad se promeni termin ili cena.

**Dodaci** su u GitHub tajni `DODACI`, jer je repo javan. Dok nedostaju, mejl sadrži predlog
(cena na sajtu minus let), a cene se ne menjaju.
