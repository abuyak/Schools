/*
 * Plain-English explanations for the terms a parent cannot be expected to know (value added, Attainment 8, ...), shown on a tap
 * next to the term on the scorecard and in the key-figure tables. WRITTEN BY HAND, ONCE, here: the model never writes them, so they
 * cannot drift or be wrong in one answer and right in another. Both branches use this one list.
 *
 *   re      matches the label that carries the term (a scorecard dimension or note, or the first cell of a table row)
 *   tables  true: also offered next to a table row label (some terms are already explained in the label itself)
 */
window.SS_GLOSSARY = (function () {
  var terms = [
    { id: "p8", name: "Progress 8", tables: true, re: /progress\s*8/i,
      text: "Progress 8 compares a school's GCSE results with those of pupils across England who had the same results at the end of primary school. 0 is average; +0.5 means about half a grade better per subject, and -0.5 about half a grade worse. If the range around the score includes 0, the school cannot be told apart from average." },
    { id: "va", name: "value added", tables: true, re: /value[\s-]*added|\(VA\)|\bVA\b|progress\s+score|a-level\s+progress/i,
      text: "Value added compares pupils' results with students across England who started from the same earlier results (their GCSEs, for A-levels). A score of 0 means exactly as expected, above 0 is better than expected and below 0 is worse. For A-levels the score is in grades per subject entry. If the range around the score includes 0, the school cannot be told apart from average." },
    { id: "a8", name: "Attainment 8", tables: true, re: /attainment\s*8/i,
      text: "Attainment 8 is a pupil's average score across their best eight GCSE-level subjects, with English and maths counting double. Higher is better. The England figure beside it is the national average, for comparison." },
    { id: "ebacc", name: "the EBacc", tables: true, re: /\bEBacc\b/i,
      text: "The EBacc is a set of GCSE subjects: English, maths, sciences, a language, and history or geography. The EBacc figures show how pupils did in those subjects." },
    { id: "em", name: "grade 4+ and 5+ English and maths", tables: true, re: /english\s*(?:&|and)\s*maths/i,
      text: "At GCSE, grade 4 is a standard pass and grade 5 a strong pass. This is the share of pupils reaching that grade in both English and maths." },
    { id: "imd", name: "the deprivation index (IMD)", tables: false, re: /\bIMD\b|multiple\s+deprivation|deprivation\s+decile/i,
      text: "The Index of Multiple Deprivation ranks every neighbourhood in England by how deprived it is. Decile 1 is the most deprived tenth of neighbourhoods and decile 10 the least deprived tenth." },
    { id: "isi", name: "an ISI inspection", tables: false, re: /\bISI\b/i,
      text: "ISI is the Independent Schools Inspectorate. It inspects many independent schools in place of Ofsted, so its judgements use different words from Ofsted's." },
    { id: "absence", name: "persistent absence", tables: false, re: /persistent\s+absence/i,
      text: "A pupil is persistently absent if they miss 10% or more of school sessions, roughly one school day in ten." }
  ];

  // What the five scorecard ratings mean (shown under the scorecard on a tap)
  var ratingKey = [
    ["Strong", "clearly better than is typical on this measure."],
    ["Good", "better than typical."],
    ["Mixed", "typical or middling, or no clear signal either way. It does not mean the school is bad at this."],
    ["Weak", "below what you would hope for."],
    ["?", "not enough data to say."]
  ];

  /** The first term whose label matches `label` and that has not been offered yet (`seen`, an object, is filled in). */
  function find(label, inTable, seen) {
    var s = String(label || "");
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      if (inTable && !t.tables) continue;
      if (seen && seen[t.id]) continue;
      if (t.re.test(s)) { if (seen) seen[t.id] = true; return t; }
    }
    return null;
  }

  return { terms: terms, ratingKey: ratingKey, find: find };
})();
