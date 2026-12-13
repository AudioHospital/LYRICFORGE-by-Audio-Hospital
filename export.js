// TXT, PDF and pressing-image export. The PDF is rendered with the browser's own fonts, so every language prints.
(function () {
  const safe = (t) => (t || 'lyrics').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 60) || 'lyrics';
  function download(name, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function pages(title, text) {
    const W = 1240, H = 1754, M = 120, out = []; let c, g, y;
    const page = () => {
      c = document.createElement('canvas'); c.width = W; c.height = H; g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#777'; g.font = '20px sans-serif';
      g.fillText('LYRICFORGE by Audio Hospital · AI-assisted draft, review before release', M, H - 60); y = M; out.push(c);
    };
    const write = (line, font, lh, colour) => {
      g.font = font; const parts = []; let cur = '';
      line.split(/(\s+)/).forEach((w) => { if (cur && g.measureText(cur + w).width > W - 2 * M) { parts.push(cur); cur = w.trimStart(); } else cur += w; });
      parts.push(cur);
      parts.forEach((p) => {
        if (y + lh > H - 120) page();
        g.font = font; g.fillStyle = colour; const rtl = /[֐-ࣿ]/.test(p);
        g.direction = rtl ? 'rtl' : 'ltr'; g.textAlign = 'start'; g.fillText(p, rtl ? W - M : M, y + lh * .75); y += lh;
      });
    };
    page(); write(title, '600 52px serif', 80, '#111'); y += 20;
    text.split('\n').forEach((l) => {
      if (window.Lyric.HEAD.test(l)) { y += 14; write(l.trim(), '700 24px sans-serif', 44, '#8a6420'); }
      else if (!l.trim()) y += 22; else write(l, '30px serif', 46, '#111');
    });
    return out;
  }
  function pdf(title, text) {
    const imgs = pages(title, text).map((c) => Uint8Array.from(atob(c.toDataURL('image/jpeg', .92).split(',')[1]), (x) => x.charCodeAt(0)));
    const enc = new TextEncoder(), chunks = [], offsets = []; let len = 0;
    const put = (d) => { const b = typeof d === 'string' ? enc.encode(d) : d; chunks.push(b); len += b.length; };
    const obj = (n, head, stream) => { offsets[n] = len; put(`${n} 0 obj\n${head}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
    put('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${imgs.length} /Kids [${imgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
    imgs.forEach((img, i) => {
      const p = 3 + i * 3, draw = 'q 595 0 0 842 0 0 cm /I Do Q';
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${p + 1} 0 R /Resources << /XObject << /I ${p + 2} 0 R >> >> >>`);
      obj(p + 1, `<< /Length ${draw.length} >>`, draw);
      obj(p + 2, `<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>`, img);
    });
    const xref = len, n = 3 + imgs.length * 3;
    put(`xref\n0 ${n}\n0000000000 65535 f \n`);
    for (let i = 1; i < n; i++) put(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    download(safe(title) + '.pdf', new Blob(chunks, { type: 'application/pdf' }));
  }
  window.Export = {
    pdf,
    txt: (title, text) => download(safe(title) + '.txt', new Blob([`${title}\n\n${text}\n`], { type: 'text/plain;charset=utf-8' })),
    png: (title, canvas) => canvas.toBlob((b) => download(safe(title) + ' pressing.png', b), 'image/png'),
    json: (name, data) => download(name, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  };
})();
