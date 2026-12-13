// Lyric analysis: syllables, rhyme families, section parsing. Estimates, tuned for English-like spelling.
(function () {
  const VOW = 'aeiouyàáâãäåèéêëìíîïòóôõöùúûüœæ';
  const words = (line) => (line.toLowerCase().match(/[\p{L}\p{M}']+/gu) || []);
  function syllablesIn(word) {
    const latin = /[a-zÀ-ɏ]/.test(word);
    if (!latin) return Math.max(1, Math.round(word.length / 2));
    let w = word.replace(/'/g, '');
    if (w.length > 3 && /[^aeiouyl]e$/.test(w)) w = w.slice(0, -1);
    const m = w.match(new RegExp('[' + VOW + ']+', 'g'));
    let n = m ? m.length : 1;
    if (/^(ng|m|n)$/.test(w)) n = 1;
    return Math.max(1, n);
  }
  const syllables = (line) => words(line).reduce((a, w) => a + syllablesIn(w), 0);
  function rhymeKey(line) {
    const w = words(line).pop();
    if (!w) return '';
    let s = w.replace(/'/g, '');
    if (s.length > 3 && /[^aeiouy]e$/.test(s)) s = s.slice(0, -1);
    s = s.replace(/ight$/, 'ite').replace(/ck$/, 'k');
    const m = s.match(new RegExp('[' + VOW + ']+[^' + VOW + ']*$'));
    return (m ? m[0] : s.slice(-2)).replace(/(.)\1/g, '$1');
  }
  const HEAD = /^\s*\[([^\]]{1,40})\]\s*$/;
  function parse(text) {
    const sections = []; let cur = null;
    String(text || '').split('\n').forEach((raw, i) => {
      const h = raw.match(HEAD);
      if (h) { cur = { label: h[1].toUpperCase(), start: i, end: i, lines: [] }; sections.push(cur); return; }
      if (!cur) { if (!raw.trim()) return; cur = { label: '', start: i, end: i, lines: [] }; sections.push(cur); }
      cur.lines.push(raw); if (raw.trim()) cur.end = i;
    });
    return sections;
  }
  // Each non-heading line with its syllable count and rhyme family (a family needs two or more lines).
  function analyse(text) {
    const rows = String(text || '').split('\n').map((t) => {
      const head = HEAD.test(t);
      return { text: t, head, blank: !t.trim(), syl: head ? 0 : syllables(t), key: head ? '' : rhymeKey(t), family: -1 };
    });
    const count = {}; rows.forEach((r) => { if (r.key) count[r.key] = (count[r.key] || 0) + 1; });
    const ids = {}; let n = 0;
    rows.forEach((r) => { if (r.key && count[r.key] > 1) { if (!(r.key in ids)) ids[r.key] = n++; r.family = ids[r.key]; } });
    return rows;
  }
  const format = (sections) => sections.map((s) => `[${String(s.label || 'VERSE').toUpperCase().replace(/[\[\]]/g, '')}]\n${(s.lines || []).join('\n').trim()}`).join('\n\n');
  const METALS = ['#f2b84b', '#38d6c4', '#ff6a45', '#c9a7ff', '#9fd86b', '#ff9fb8', '#7fb4ff', '#e8e2d2'];
  window.Lyric = { syllables, rhymeKey, parse, analyse, format, METALS, HEAD };
})();
