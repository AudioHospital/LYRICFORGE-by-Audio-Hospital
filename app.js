(function () {
  const { Api, Lyric, Export } = window;
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }
  const toast = (msg, bad) => { const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: bad ? 'alert' : 'status' }, msg); $('#toasts').append(t); while ($('#toasts').children.length > 2) $('#toasts').firstChild.remove(); setTimeout(() => t.remove(), bad ? 7000 : 3200); };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Your browser blocked copying. Select the text instead.', true); } };
  const ask = (title, body, yes) => new Promise((res) => {
    const d = h('dialog', {}, h('h3', {}, title), h('p', {}, body), h('div', { class: 'row' },
      h('button', { onclick: () => d.close('') }, 'Cancel'), h('button', { class: 'hot', onclick: () => d.close('y') }, yes)));
    d.addEventListener('close', () => { d.remove(); res(d.returnValue === 'y'); }); document.body.append(d); d.showModal();
  });
  const askText = (title, value, max) => new Promise((res) => {
    const input = h('input', { value, maxlength: max, 'aria-label': title });
    const d = h('dialog', {}, h('h3', {}, title), h('form', { onsubmit: (e) => { e.preventDefault(); d.close('y'); } }, input,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => d.close('') }, 'Cancel'), h('button', { class: 'hot' }, 'Save'))));
    d.addEventListener('close', () => { d.remove(); res(d.returnValue === 'y' ? input.value.trim() : null); }); document.body.append(d); d.showModal();
  });

  const GENRES = 'Hip-Hop,Rap,Trap,Drill,R&B,Afrobeat,Amapiano,Afro-soul,Pop,Gospel,Soul,Reggae,Dancehall,Country,Rock,Jazz,Alternative,Electronic,Acoustic'.split(',');
  const MOODS = 'Romantic,Heartbroken,Aggressive,Emotional,Inspirational,Dark,Confident,Vulnerable,Nostalgic,Celebratory,Spiritual,Reflective,Melancholic,Hopeful'.split(',');
  const LANGS = 'English,isiZulu,isiXhosa,Sesotho,Setswana,Afrikaans,Spanish,French,Portuguese,Arabic'.split(',');
  const STRUCTURES = ['Verse / Chorus / Verse / Chorus', 'Verse / Hook / Verse / Hook', 'Intro / Verse / Chorus / Bridge / Outro', 'Freestyle', 'Custom'];
  const MODES = [['complete', 'Complete song'], ['hook', 'Hook generator'], ['verse', 'Verse generator'], ['rap', 'Rap engine'], ['love', 'Love song'], ['story', 'Storytelling'], ['freestyle', 'Freestyle'], ['custom', 'Custom']];
  const GOALS = [['rhyme', 'Rhyme patterns'], ['weak', 'Weak lines'], ['flow', 'Flow'], ['story', 'Storytelling'], ['depth', 'Emotional depth'], ['vocab', 'Vocabulary'], ['repeat', 'Less repetition'], ['syllable', 'Syllable balance'], ['chorus', 'Rewrite chorus'], ['altverse', 'Alternative verses'], ['transition', 'Transitions']];
  const CONTROLS = [['perspective', 'Point of view', ['first person', 'third person']], ['vocabulary', 'Vocabulary', ['simple', 'sophisticated']], ['rhyme', 'Rhyme scheme', ['light', 'complex']],
    ['delivery', 'Delivery', ['conversational', 'poetic']], ['length', 'Length', ['short', 'extended']], ['explicit', 'Language', ['clean', 'explicit']]];

  // ---- state (drafts survive reloads) ----
  const S = Api.store.get('lf.state') || {};
  S.form = Object.assign({ mode: 'complete', concept: '', instructions: '', genres: [], moods: [], langs: ['English'], other: '', custom: '', structure: STRUCTURES[0], ownStructure: '', controls: { perspective: 'first person', explicit: 'clean', intensity: '3', depth: '3' } }, S.form);
  S.song = S.song || { id: null, title: 'Untitled', lyrics: '' };
  S.hook = S.hook || { concept: '', phrase: '', lyrics: '', size: 'short', results: [] };
  S.ref = S.ref || { original: '', goals: ['flow'], note: '', changes: [], summary: '' };
  const persist = () => Api.store.set('lf.state', S);
  let busy = null, projects = null;

  const genres = () => [...S.form.genres, S.form.custom.trim()].filter(Boolean).slice(0, 4);
  const language = () => [...S.form.langs, S.form.other.trim()].filter(Boolean).join(' + ');
  const structure = () => S.form.structure === 'Custom' ? S.form.ownStructure.trim() : S.form.structure;
  const styleBody = () => ({ genres: genres(), moods: S.form.moods, language: language(), controls: S.form.controls });

  // One generation at a time; real states only.
  async function run(body, disc) {
    if (busy) return toast('A generation is already running.', true), null;
    if (!Api.user) { try { await Api.ensure(); } catch (e) { toast(e.message, true); location.hash = '#/settings'; return null; } }
    const started = Date.now(), text = h('span', {}, 'Sent. Waiting for the writing engine…'), bar = h('div', { class: 'cutting', role: 'status' }, h('i'), text);
    document.body.append(bar); document.body.classList.add('busy'); disc?.cutting(true);
    const timer = setInterval(() => { text.textContent = `Writing… ${Math.round((Date.now() - started) / 1000)}s`; }, 1000);
    busy = Api.generate(body);
    try { const d = await busy; toast(`Done. ${d.remaining} of ${d.limit} left today.`); return d.result; }
    catch (e) { toast(e.message, true); return null; }
    finally { busy = null; clearInterval(timer); bar.remove(); document.body.classList.remove('busy'); disc?.cutting(false); }
  }

  // ---- saving ----
  let saveTimer = 0;
  const row = () => ({ title: S.song.title.trim().slice(0, 120) || 'Untitled', lyrics: S.song.lyrics.slice(0, 20000), genre: genres().join(', '), mood: S.form.moods.join(', '), language: language() || 'English', structure: structure(), concept: S.form.concept.slice(0, 2000) });
  async function save(note) {
    clearTimeout(saveTimer);
    if (!S.song.lyrics.trim()) return toast('There is nothing to save yet.', true);
    try {
      if (!Api.user) await Api.ensure();
      const sent = row();
      const saved = S.song.id ? await Api.update(S.song.id, { title: sent.title, lyrics: sent.lyrics }) : await Api.create(sent);
      if (!saved) { S.song.id = null; throw new Error('That project no longer exists. Press Save again to keep a new copy.'); }
      S.song.id = saved.id; projects = null; persist();
      if (note) note.textContent = 'Saved ' + new Date().toLocaleTimeString(); else toast('Saved to your projects.');
    } catch (e) { if (note) note.textContent = 'Not saved'; toast('Not saved: ' + e.message, true); }
  }
  const autosave = (note) => { persist(); clearTimeout(saveTimer); if (S.song.id && Api.user) { note.textContent = 'Unsaved changes'; saveTimer = setTimeout(() => save(note), 1800); } else note.textContent = 'Draft kept on this device'; };
  const openSong = (title, lyrics, id = null) => { S.song = { id, title, lyrics }; persist(); location.hash = '#/studio'; };

  // ---- shared controls ----
  function chips(options, selected, onchange, max = 99) {
    return h('div', { class: 'chips' }, options.map((o) => {
      const [value, label] = Array.isArray(o) ? o : [o, o];
      const b = h('button', { type: 'button', 'aria-pressed': String(selected().includes(value)), onclick: () => {
        const cur = selected(), on = cur.includes(value);
        if (!on && cur.length >= max) return toast(`Choose up to ${max}.`, true);
        onchange(on ? cur.filter((x) => x !== value) : [...cur, value]);
        b.setAttribute('aria-pressed', String(!on)); persist();
      } }, label);
      return b;
    }));
  }
  function one(options, value, onchange) {
    const wrap = h('div', { class: 'chips', role: 'group' }, options.map(([v, label]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === value), onclick: (e) => {
      for (const b of wrap.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); onchange(v); persist();
    } }, label)));
    return wrap;
  }
  const field = (label, ...kids) => h('fieldset', {}, h('legend', {}, label), ...kids);
  function text(obj, key, max, attrs = {}, after) {
    const count = h('small', { class: 'count' }), show = () => { count.textContent = `${obj[key].length} / ${max}`; };
    const el = h(attrs.rows ? 'textarea' : 'input', { ...attrs, maxlength: max, value: obj[key], oninput: () => { obj[key] = el.value; show(); persist(); after?.(); } });
    show(); return h('div', { class: 'field' }, el, count);
  }
  const styleControls = () => [
    field('Genre · combine up to 4', chips(GENRES, () => S.form.genres, (v) => { S.form.genres = v; }, 4), text(S.form, 'custom', 40, { placeholder: 'Custom genre', 'aria-label': 'Custom genre' })),
    field('Mood', chips(MOODS, () => S.form.moods, (v) => { S.form.moods = v; }, 4)),
    field('Language · mix for code-switching', chips(LANGS, () => S.form.langs, (v) => { S.form.langs = v; }, 4), text(S.form, 'other', 40, { placeholder: 'Another language', 'aria-label': 'Another language' }))
  ];
  const stage = (kicker, title, sub) => h('header', { class: 'stage' }, h('p', { class: 'kicker' }, kicker), h('h1', {}, title), sub && h('p', { class: 'sub' }, sub));
  const empty = (title, body, action) => h('div', { class: 'empty' }, h('h3', {}, title), h('p', {}, body), action);

  // ---- views ----
  const views = {
    home() {
      const readout = h('p', { class: 'readout', 'aria-live': 'polite' }, 'Type a line. Watch it get cut. Tap a groove to read it back.');
      const canvas = h('canvas', { class: 'disc big', role: 'img', 'aria-label': 'Acetate disc with one groove per line you type' });
      const disc = window.Disc(canvas, { title: () => S.song.title === 'Untitled' ? 'Blank acetate' : S.song.title, onPick: (t, n) => { readout.textContent = `“${t}” — about ${n} syllables`; } });
      const pad = h('textarea', { rows: 4, maxlength: 2000, placeholder: 'Start with a raw thought…\nOne line per groove.', 'aria-label': 'Raw thought', value: S.form.concept, oninput: () => { S.form.concept = pad.value; persist(); disc.set(pad.value); } });
      disc.set(S.form.concept || S.song.lyrics || 'From raw thought\nto lyrical form\nbring the line you caught\nand we cut it warm');
      return h('div', { class: 'home' },
        h('div', {}, h('p', { class: 'kicker' }, 'An Audio Hospital instrument'), h('h1', { class: 'hero' }, 'From raw thought', h('br'), 'to lyrical form.'), pad,
          h('div', { class: 'row' }, h('a', { class: 'btn hot', href: '#/create' }, 'Shape this into a song'), h('a', { class: 'btn', href: '#/refinery' }, 'I already have lyrics')), readout),
        h('div', { class: 'deck' }, canvas));
    },

    create() {
      const F = S.form, c = F.controls;
      const custom = h('div', { hidden: F.mode !== 'custom' }, field('Your instructions', text(F, 'instructions', 800, { rows: 3, placeholder: 'Tell the engine exactly how to write this one.' })));
      const own = h('div', { hidden: F.structure !== 'Custom' }, text(F, 'ownStructure', 200, { placeholder: 'e.g. Hook / Verse / Verse / Hook', 'aria-label': 'Custom structure' }));
      const slider = (key, label) => h('label', { class: 'slider' }, label, h('input', { type: 'range', min: 1, max: 5, value: c[key], oninput: (e) => { c[key] = e.target.value; persist(); } }));
      const go = async (e) => {
        e.preventDefault();
        if (F.concept.trim().length < 8) return toast('Describe your song idea first (at least 8 characters).', true);
        if (F.mode === 'custom' && F.instructions.trim().length < 8) return toast('Add your instructions for a custom creation.', true);
        if (F.structure === 'Custom' && !structure()) return toast('Write your custom structure, or pick one.', true);
        if (S.song.lyrics && !S.song.id && !(await ask('Replace the unsaved draft?', 'The song in the studio has not been saved. A new generation replaces it.', 'Replace it'))) return;
        const r = await run({ task: 'create', mode: F.mode, concept: F.concept, instructions: F.instructions, structure: structure(), ...styleBody() });
        if (!r) return;
        if (r.hooks) { S.hook.results = r.hooks; persist(); location.hash = '#/hooks'; return; }
        openSong(String(r.title || 'Untitled').slice(0, 120), Lyric.format(r.sections));
      };
      return h('form', { class: 'sheet', onsubmit: go }, stage('Create lyrics', 'Load the lathe'),
        field('Engine', one(MODES, F.mode, (v) => { F.mode = v; custom.hidden = v !== 'custom'; })), custom,
        field('Song concept', text(F, 'concept', 2000, { rows: 5, placeholder: 'The idea, story, experience or message.' })),
        ...styleControls(),
        field('Structure', one(STRUCTURES.map((s) => [s, s]), F.structure, (v) => { F.structure = v; own.hidden = v !== 'Custom'; }), own),
        field('Creative controls', h('div', { class: 'grid' }, CONTROLS.map(([k, label, opts]) => h('label', {}, label,
          h('select', { onchange: (e) => { c[k] = e.target.value; persist(); } }, [['', 'Any'], ...opts.map((o) => [o, o])].map(([v, t]) => h('option', { value: v, selected: (c[k] || '') === v }, t))))),
          slider('intensity', 'Emotional intensity'), slider('depth', 'Story depth'))),
        h('p', { class: 'fine' }, 'On the free AI tier Google may use what you send, and human reviewers may read it. Do not include private details.'),
        h('button', { class: 'hot wide gen' }, 'Cut the lyrics'));
    },

    studio() {
      if (!S.song.lyrics) return empty('The lathe is empty', 'Create a song, or start writing by hand.', h('div', { class: 'row' }, h('a', { class: 'btn hot', href: '#/create' }, 'Create a song'),
        h('button', { onclick: () => openSongBlank() }, 'Write by hand')));
      const note = h('small', { class: 'saved', role: 'status' }, S.song.id ? 'Saved project' : 'Draft kept on this device');
      const canvas = h('canvas', { class: 'disc', role: 'img', 'aria-label': 'Disc pressing of this song' });
      const readout = h('p', { class: 'readout' }, 'Bumps are syllables. Matching colours rhyme. Counts are estimates.');
      const disc = window.Disc(canvas, { title: () => S.song.title, onPick: (t, n) => { readout.textContent = `“${t}” · ~${n} syllables`; } });
      const gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' }), tools = h('div', { class: 'sections' });
      const ta = h('textarea', { class: 'lyrics', wrap: 'off', spellcheck: 'true', maxlength: 20000, dir: 'auto', 'aria-label': 'Lyrics', value: S.song.lyrics });
      const count = h('small', { class: 'count' });
      let discTimer = 0;
      const refresh = (slow) => {
        const rows = Lyric.analyse(ta.value);
        gutter.replaceChildren(...rows.map((r) => h('div', { style: r.family >= 0 ? `color:${Lyric.METALS[r.family % 8]}` : '' }, r.head || r.blank ? ' ' : `${r.syl}${r.family >= 0 ? ' ●' : ''}`)));
        ta.rows = Math.max(12, rows.length + 1); count.textContent = `${ta.value.length} / 20000`;
        clearTimeout(discTimer); discTimer = setTimeout(() => disc.set(ta.value), slow ? 500 : 0);
        tools.replaceChildren(...Lyric.parse(ta.value).map((sec) => {
          const body = sec.lines.join('\n').trim(), block = `${sec.label ? `[${sec.label}]\n` : ''}${body}`;
          return h('div', { class: 'sec' }, h('span', {}, sec.label || 'OPENING'), h('button', { onclick: () => copy(block) }, 'Copy'),
            h('button', { class: 'gen', onclick: () => rewrite(block, sec) }, 'Rewrite'));
        }));
      };
      const change = (v) => { S.song.lyrics = v; ta.value = v; refresh(); autosave(note); };
      async function rewrite(block, sec) {
        const r = await run({ task: 'section', lyrics: block, ...styleBody() }, disc);
        if (!r?.lines) return;
        const next = `${sec.label ? `[${sec.label}]\n` : ''}${r.lines.join('\n')}`;
        const d = h('dialog', { class: 'wide-dialog' }, h('h3', {}, 'Compare before replacing'), h('div', { class: 'compare' }, h('pre', { dir: 'auto' }, block), h('pre', { dir: 'auto' }, next)),
          h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Keep mine'), h('button', { onclick: () => copy(next) }, 'Copy new'),
            h('button', { class: 'hot', onclick: () => { if (!S.song.lyrics.includes(block)) toast('The section changed while writing. Use Copy instead.', true); else { change(S.song.lyrics.replace(block, () => next)); d.close(); } } }, 'Replace section')));
        d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
      }
      const regenerate = async () => {
        if (S.form.concept.trim().length < 8) return toast('This song has no saved concept. Add one on Create.', true), location.hash = '#/create';
        if (!(await ask('Regenerate this song?', 'A new version opens as a new unsaved draft. Your saved project stays as it is.', 'Regenerate'))) return;
        if (S.song.id) await save(note);
        const mode = S.form.mode === 'hook' ? 'complete' : S.form.mode;
        const r = await run({ task: 'create', mode, concept: S.form.concept, instructions: S.form.instructions, structure: structure(), ...styleBody() }, disc);
        if (r?.sections) openSong(String(r.title || 'Untitled').slice(0, 120), Lyric.format(r.sections)), render();
      };
      ta.addEventListener('input', () => { S.song.lyrics = ta.value; refresh(true); autosave(note); });
      const title = h('input', { class: 'title', value: S.song.title, maxlength: 120, 'aria-label': 'Song title', oninput: (e) => { S.song.title = e.target.value; disc.set(ta.value); autosave(note); } });
      refresh();
      return h('div', { class: 'studio' },
        h('div', { class: 'paper' }, title, note, h('div', { class: 'editor' }, gutter, ta), count),
        h('aside', {}, canvas, readout,
          h('div', { class: 'row' }, h('button', { class: 'hot', onclick: () => save() }, 'Save project'), h('button', { onclick: () => copy(S.song.lyrics) }, 'Copy all'), h('button', { class: 'gen', onclick: regenerate }, 'Regenerate')),
          h('div', { class: 'row' }, h('button', { onclick: () => Export.txt(S.song.title, S.song.lyrics) }, 'TXT'), h('button', { onclick: () => Export.pdf(S.song.title, S.song.lyrics) }, 'PDF'),
            h('button', { onclick: () => Export.png(S.song.title, disc.image()) }, 'Disc image'), h('button', { onclick: () => { S.ref = { ...S.ref, original: S.song.lyrics, changes: [], summary: '' }; persist(); location.hash = '#/refinery'; } }, 'Refine')),
          h('h3', {}, 'Sections'), tools));
    },

    refinery() {
      const R = S.ref, out = h('div', { class: 'results' });
      const revised = () => R.changes.filter((c) => c.state === 'yes').reduce((t, c) => t.replace(c.original, () => c.revised), R.original);
      const show = () => {
        if (!R.changes.length) return out.replaceChildren(empty(R.summary ? 'No changes suggested' : 'Nothing refined yet', R.summary || 'Your original is never overwritten. Every suggestion arrives separately for you to accept or reject.'));
        const version = h('pre', { dir: 'auto' }, revised());
        out.replaceChildren(h('p', {}, R.summary), ...R.changes.map((c, i) => h('article', { class: 'change ' + c.state },
          h('div', { class: 'compare' }, h('pre', { dir: 'auto' }, c.original), h('pre', { dir: 'auto' }, c.revised)), h('p', { class: 'fine' }, c.reason),
          h('div', { class: 'row' }, [['yes', 'Accept'], ['no', 'Reject']].map(([v, l]) => h('button', { 'aria-pressed': String(c.state === v), onclick: () => { R.changes[i].state = v; persist(); show(); } }, l)), h('button', { onclick: () => copy(c.revised) }, 'Copy')))),
          h('h3', {}, 'Your version, with accepted changes'), h('div', { class: 'compare' }, h('div', {}, h('p', { class: 'kicker' }, 'Original'), h('pre', { dir: 'auto' }, R.original)), h('div', {}, h('p', { class: 'kicker' }, 'Revised'), version)),
          h('div', { class: 'row' }, h('button', { onclick: () => copy(revised()) }, 'Copy revised'), h('button', { class: 'hot', onclick: async () => {
            if (S.song.lyrics && !S.song.id && S.song.lyrics !== R.original && !(await ask('Replace the unsaved draft?', 'The studio holds a different unsaved song.', 'Replace it'))) return;
            openSong(S.song.title === 'Untitled' ? 'Refined song' : `${S.song.title} (refined)`.slice(0, 120), revised()); } }, 'Open revised in studio')));
      };
      const go = async (e) => {
        e.preventDefault();
        if (R.original.trim().length < 12) return toast('Paste at least a couple of lines.', true);
        if (!R.goals.length) return toast('Choose at least one improvement.', true);
        const r = await run({ task: 'refine', lyrics: R.original, goals: R.goals, note: R.note, ...styleBody() });
        if (!r) return;
        const found = (r.changes || []).filter((c) => c.original && c.original !== c.revised && R.original.includes(c.original));
        R.changes = found.map((c) => ({ ...c, state: 'open' })); R.summary = r.summary || 'No usable changes came back.'; persist(); show();
      };
      show();
      return h('div', { class: 'sheet' }, stage('Lyric refinery', 'Assay your lines', 'Your words stay untouched until you say otherwise.'),
        h('form', { onsubmit: go }, field('Your lyrics', text(R, 'original', 6000, { rows: 10, dir: 'auto', placeholder: 'Paste your lyrics' }, () => { if (R.changes.length || R.summary) { R.changes = []; R.summary = ''; show(); } })),
          field('Improve', chips(GOALS, () => R.goals, (v) => { R.goals = v; })), field('Note to the engine (optional)', text(R, 'note', 300, { placeholder: 'Keep the second line exactly as it is' })),
          h('button', { class: 'hot wide gen' }, 'Refine')), out);
    },

    hooks() {
      const H = S.hook, out = h('div', { class: 'hookgrid' });
      const show = () => out.replaceChildren(...(H.results.length ? H.results.map((x) => { const body = (x.lines || []).join('\n');
        return h('article', { class: 'hook' }, h('h3', {}, x.title), h('p', { class: 'fine' }, x.angle), h('pre', { dir: 'auto' }, body),
          h('div', { class: 'row' }, h('button', { onclick: () => copy(body) }, 'Copy'), h('button', { onclick: () => { H.lyrics = body; persist(); render(); toast('Loaded. Press Cut hooks for alternatives.'); } }, 'Rework'),
            h('button', { onclick: async () => { if (S.song.lyrics && !S.song.id && !(await ask('Replace the unsaved draft?', 'The studio holds an unsaved song.', 'Replace it'))) return; openSong(String(x.title || 'Hook').slice(0, 120), `[HOOK]\n${body}`); } }, 'Open in studio'))); })
        : [empty('No hooks yet', 'Start from an idea, an exact phrase, or a hook you want reworked.')]));
      const go = async (e) => {
        e.preventDefault();
        if (!(H.concept + H.phrase + H.lyrics).trim()) return toast('Give an idea, a phrase, or a hook to rework.', true);
        const r = await run({ task: 'hooks', concept: H.concept, phrase: H.phrase, lyrics: H.lyrics, size: H.size, ...styleBody() });
        if (r?.hooks) { H.results = r.hooks; persist(); show(); }
      };
      show();
      return h('div', { class: 'sheet' }, stage('Hook studio', 'Forge the chorus', 'Written hooks and melodic phrasing. No audio is generated.'),
        h('form', { onsubmit: go }, field('Idea', text(H, 'concept', 800, { rows: 3 })), field('Build around this phrase', text(H, 'phrase', 120)), field('Rework an existing hook', text(H, 'lyrics', 1500, { rows: 4, dir: 'auto' })),
          field('Size', one([['short', 'Short'], ['extended', 'Extended']], H.size, (v) => { H.size = v; })), h('details', {}, h('summary', {}, 'Genre, mood and language'), ...styleControls()),
          h('button', { class: 'hot wide gen' }, 'Cut hooks')), out);
    },

    projects() { return shelf('Song projects', 'Your sessions', (list, box) => box.replaceChildren(...list.map((p) => card(p, true)))); },
    library() {
      return shelf('My library', 'The crate', (list, box) => {
        let q = '';
        const groups = h('div', {});
        const draw = () => {
          const hit = list.filter((p) => `${p.title} ${p.lyrics} ${p.genre} ${p.folder}`.toLowerCase().includes(q));
          const by = {}; hit.forEach((p) => (by[p.folder || 'Unfiled'] = by[p.folder || 'Unfiled'] || []).push(p));
          groups.replaceChildren(...(hit.length ? Object.keys(by).sort().map((k) => h('section', {}, h('h3', {}, `${k} · ${by[k].length}`), h('div', { class: 'cards' }, by[k].map((p) => card(p, false))))) : [empty('No match', 'Try another word.')]));
        };
        box.replaceChildren(h('div', { class: 'row' }, h('input', { placeholder: 'Search titles, lines, genres, folders', 'aria-label': 'Search library', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }),
          h('button', { onclick: () => Export.json('lyricforge-library.json', list) }, 'Back up all')), groups);
        draw();
      });
    },

    settings() {
      const usage = h('p', { class: 'fine' }, '');
      const box = h('div', { class: 'sheet' }, stage('Settings', Api.user ? 'Your account' : 'Sign in'));
      if (!Api.ready) box.append(empty('Server not connected', 'The owner of this copy needs to fill in config.js. The steps are in README.md. Writing by hand, rhyme analysis and exports already work.', h('button', { onclick: () => openSongBlank() }, 'Write by hand')));
      else if (!Api.user || Api.guest) {
        if (Api.guest) box.append(h('p', {}, 'You are using LYRICFORGE as a guest. Your songs are saved on this device. Add an email and password to keep them and open them anywhere.'));
        else box.append(h('p', {}, 'No account needed to write. Just start a song. Make an account only when you want your songs on every device.'), h('a', { class: 'btn hot', href: '#/create' }, 'Start writing'));
        const email = h('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'Email' }), pass = h('input', { type: 'password', required: true, minlength: 8, autocomplete: 'current-password', placeholder: 'Password (8+ characters)' });
        const adult = h('input', { type: 'checkbox' });
        const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message, true); } };
        box.append(h('form', { onsubmit: (e) => { e.preventDefault(); act(async () => { await Api.signIn(email.value, pass.value); toast('Signed in.'); location.hash = '#/create'; })(); } },
          email, pass, h('label', { class: 'check' }, adult, 'I am 18 or older and accept the ', h('a', { href: 'legal.html' }, 'terms and privacy policy'), ' (needed to register).'),
          h('div', { class: 'row' }, h('button', { class: 'hot' }, 'Sign in'),
            h('button', { type: 'button', onclick: act(async () => {
              if (!adult.checked) throw new Error('Confirm you are 18+ and accept the terms to register.');
              if (!email.checkValidity() || pass.value.length < 8) throw new Error('Enter a valid email and a password of 8 or more characters.');
              if (Api.guest) { if (await Api.upgrade(email.value, pass.value)) { toast('Saved. Your songs are now on your account.'); render(); } else toast('Check your email to confirm it. Your songs stay safe meanwhile.'); return; }
              if (await Api.signUp(email.value, pass.value)) { toast('Account created.'); location.hash = '#/create'; } else toast('Check your email to confirm the account, then sign in.'); }) }, Api.guest ? 'Keep my songs' : 'Register'),
            h('button', { type: 'button', onclick: act(async () => { if (!email.value || !email.checkValidity()) throw new Error('Enter your email first.'); await Api.recover(email.value); toast('If that account exists, a reset link is on its way.'); }) }, 'Forgot password'))));
      } else {
        const pass = h('input', { type: 'password', minlength: 8, required: true, autocomplete: 'new-password', placeholder: 'New password' });
        const adminLink = h('p', {});
        Api.me().then((m) => { usage.textContent = `${m.used} of ${m.limit} generations used today · ${m.tier} tier · resets 00:00 UTC`; if (m.is_admin) adminLink.append(h('a', { class: 'btn', href: '#/admin' }, 'Administrator area')); }, (e) => { usage.textContent = 'Usage unavailable: ' + e.message; });
        box.append(h('p', {}, Api.user.email || 'Signed in'), usage, adminLink,
          h('form', { onsubmit: async (e) => { e.preventDefault(); try { await Api.password(pass.value); pass.value = ''; toast('Password changed.'); } catch (x) { toast(x.message, true); } } }, field('Change password', pass, h('button', {}, 'Update password'))),
          h('div', { class: 'row' }, h('button', { onclick: async () => { await Api.signOut(); clearLocal(); render(); } }, 'Sign out'),
            h('button', { class: 'danger', onclick: async () => { if (!(await ask('Delete your account?', 'This permanently removes your account, projects and usage history.', 'Delete everything'))) return;
              try { await Api.deleteAccount(); clearLocal(); toast('Account deleted.'); render(); } catch (e) { toast(e.message, true); } } }, 'Delete account')));
      }
      box.append(h('p', {}, h('a', { href: 'legal.html' }, 'Privacy, terms, AI disclosure and originality guidance')));
      return box;
    },

    admin() {
      const box = h('div', { class: 'sheet' }, stage('Administrator', 'Control room'), h('p', { class: 'loading' }, 'Loading…'));
      Api.admin().then((d) => {
        const s = d.settings, inputs = {};
        const num = (k, label) => h('label', {}, label, inputs[k] = h('input', { type: k === 'model' ? 'text' : 'number', value: s[k], required: true }));
        const table = (head, rows) => rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, head.map((x) => h('th', {}, x))), rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, String(x ?? ''))))))) : h('p', { class: 'fine' }, 'Nothing yet.');
        const paused = h('input', { type: 'checkbox', checked: s.paused });
        $('.loading', box).remove();
        box.append(h('p', { class: 'stat' }, `${d.users} registered users`),
          h('h3', {}, 'Generation activity and API usage, last 14 days'), table(['Day (UTC)', 'Requests', 'Failed', 'Tokens in', 'Tokens out'], d.days.map((x) => [x.day, x.total, x.failed, x.input_tokens, x.output_tokens])),
          h('h3', {}, 'Failed requests'), table(['When', 'Type', 'Error'], d.errors.map((x) => [new Date(x.created_at).toLocaleString(), x.generation_type, x.error])),
          h('h3', {}, 'Limits and model'), h('form', { onsubmit: async (e) => {
            e.preventDefault(); const p = { paused: paused.checked }; for (const [k, el] of Object.entries(inputs)) p[k] = k === 'model' ? el.value.trim() : Number(el.value);
            try { await Api.saveSettings(p); toast('Settings saved.'); } catch (x) { toast(x.message, true); } } },
            h('div', { class: 'grid' }, num('model', 'Model ID'), num('daily_limit', 'Free per user per day'), num('pro_daily_limit', 'Pro per user per day'), num('per_minute', 'Per user per minute'), num('global_daily_cap', 'All users per day'), num('max_output_tokens', 'Max output tokens')),
            h('label', { class: 'check' }, paused, 'Pause all generation'), h('button', { class: 'hot' }, 'Save settings')));
      }, (e) => { $('.loading', box).textContent = e.message; });
      return box;
    }
  };

  function clearLocal() { Api.store.set('lf.state', null); S.song = { id: null, title: 'Untitled', lyrics: '' }; S.form.concept = ''; S.ref = { original: '', goals: ['flow'], note: '', changes: [], summary: '' }; S.hook = { concept: '', phrase: '', lyrics: '', size: 'short', results: [] }; projects = null; }
  async function openSongBlank() { if (S.song.lyrics && !S.song.id && !(await ask('Replace the unsaved draft?', 'The studio holds an unsaved song.', 'Replace it'))) return; openSong('Untitled', '[VERSE 1]\n'); render(); }

  function shelf(kicker, title, paint) {
    const box = h('div', {}, h('p', { class: 'loading' }, 'Loading your projects…'));
    const load = async () => {
      try {
        projects = await Api.projects();
        if (!projects.length) box.replaceChildren(empty('No saved songs yet', 'Songs you save appear here.', h('a', { class: 'btn hot', href: '#/create' }, 'Create a song')));
        else paint(projects, box);
      } catch (e) { box.replaceChildren(empty('Could not load your projects', e.message, h('button', { onclick: load }, 'Try again'))); }
    };
    if (!Api.user) box.replaceChildren(empty('No saved songs yet', 'Songs you save appear here. No account needed to start.', h('a', { class: 'btn hot', href: '#/create' }, 'Create a song'), h('a', { class: 'btn', href: '#/settings' }, 'Sign in')));
    else load();
    return h('div', { class: 'sheet wider' }, stage(kicker, title), box);
  }
  function card(p, manage) {
    const act = (fn) => async () => { try { if (await fn()) { projects = null; render(); } } catch (e) { toast(e.message, true); } };
    const sig = Lyric.analyse(p.lyrics).filter((r) => !r.head && !r.blank).slice(0, 40);
    return h('article', { class: 'card' }, h('div', { class: 'sig', 'aria-hidden': 'true' }, sig.map((r) => h('i', { style: `height:${Math.min(100, r.syl * 7)}%;background:${r.family < 0 ? '#77746c' : Lyric.METALS[r.family % 8]}` }))),
      h('h3', {}, p.title), h('p', { class: 'fine' }, [p.genre, p.language, new Date(p.updated_at).toLocaleDateString(), p.folder].filter(Boolean).join(' · ')),
      h('div', { class: 'row' }, h('button', { onclick: async () => { if (S.song.lyrics && !S.song.id && !(await ask('Replace the unsaved draft?', 'The studio holds an unsaved song.', 'Open this one'))) return; S.form.concept = p.concept || ''; openSong(p.title, p.lyrics, p.id); } }, 'Open'),
        manage && h('button', { onclick: act(async () => { const t = await askText('Rename project', p.title, 120); if (!t) return false; await Api.update(p.id, { title: t }); if (S.song.id === p.id) { S.song.title = t; persist(); } return true; }) }, 'Rename'),
        manage && h('button', { onclick: act(async () => { const t = await askText('Folder', p.folder, 60); if (t === null) return false; await Api.update(p.id, { folder: t }); return true; }) }, 'Folder'),
        manage && h('button', { class: 'danger', onclick: act(async () => { if (!(await ask('Delete this project?', `“${p.title}” will be gone for good.`, 'Delete'))) return false; await Api.remove(p.id); if (S.song.id === p.id) { S.song = { id: null, title: 'Untitled', lyrics: '' }; persist(); } return true; }) }, 'Delete')));
  }

  function render() {
    const name = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'home';
    const view = views[name] || views.home;
    $('#view').replaceChildren(view());
    document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === `#/${views[name] ? name : 'home'}`));
  }
  const linked = location.hash.includes('access_token') && Api.fromUrl();
  addEventListener('hashchange', () => { render(); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); });
  addEventListener('offline', () => toast('You are offline. Writing and exports still work.', true));
  document.fonts.ready.then(render);
  if (linked === 'recovery') setTimeout(() => toast('Set a new password below.'), 300);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
