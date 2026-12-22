// Pictograms above the words (prototype, Catalan and Spanish). Needs the "pictos" folder next to the app.
import { chromium } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const url = process.argv[2] || 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await ctx.addInitScript({ path: 'tests/mock-speech.js' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) failures++; };
const wait = ms => page.waitForTimeout(ms);
const pictos = () => page.evaluate(() => [...document.querySelectorAll('.ProseMirror .pw')].map(e => `${e.textContent}:${e.dataset.picto}`));
const clear = () => page.evaluate(() => window.lecaa.editor.chain().command(({ tr }) => { tr.setMeta('lecaa-system', true); return true; }).setContent('').focus().run());
const cdp = await ctx.newCDPSession(page);
const vkey = async ch => {
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Unidentified', windowsVirtualKeyCode: 229 });
  await cdp.send('Input.insertText', { text: ch });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Unidentified', windowsVirtualKeyCode: 229 });
  await wait(120);
};

await page.goto(url);
await page.waitForFunction(() => document.querySelector('.ProseMirror.pictos-on'));
// Typing fast in the test is not a misuse of the keyboard.
await page.evaluate(() => window.lecaa.settings.update(s => { s.guard.enabled = false; }));
const ed = page.locator('.ProseMirror');
await ed.click();
await clear();

// 1. no pictogram while the word is being typed, one as soon as the space is pressed
await page.keyboard.type('casa', { delay: 80 });
ok((await pictos()).length === 0, 'cap pictograma mentre s’escriu «casa»');
await page.keyboard.type(' ', { delay: 80 });
await wait(100);
ok(JSON.stringify(await pictos()) === '["casa:2317"]', 'pictograma de «casa» en prémer l’espai: ' + JSON.stringify(await pictos()));
const img = await page.evaluate(async () => {
  const el = document.querySelector('.ProseMirror .pw');
  const bg = getComputedStyle(el, '::before').backgroundImage.match(/url\("(.+)"\)/)[1];
  const i = new Image(); i.src = bg; await i.decode().catch(() => {});
  return { w: i.naturalWidth, bg };
});
ok(img.w === 192, 'la imatge del pictograma es carrega: ' + JSON.stringify(img));

// 2. inflected forms, elision, function words, expressions of several words
await clear();
await page.keyboard.type('El nen menja pa amb tomàquet i beu l’aigua de la font. ', { delay: 25 });
await wait(150);
const p2 = await pictos();
ok(p2.some(x => x.startsWith('nen:')) && p2.some(x => x.startsWith('menja:')) && p2.some(x => x.startsWith('pa amb tomàquet:37642'))
  && p2.some(x => x.startsWith('beu:')) && p2.some(x => x.startsWith('l’aigua:2248')) && p2.some(x => x.startsWith('font:')), 'formes flexionades, elisió i expressions: ' + JSON.stringify(p2));
ok(!p2.some(x => /^(El|i|de|la):/.test(x)), 'cap pictograma per a «el», «i», «de», «la»');

// 3. the text does not jump when a pictogram appears: lines keep their height
await clear();
const before = await page.evaluate(() => document.querySelector('.ProseMirror p').getBoundingClientRect().height);
await page.keyboard.type('gos ', { delay: 50 });
const after = await page.evaluate(() => document.querySelector('.ProseMirror p').getBoundingClientRect().height);
ok(Math.abs(before - after) < 1, `la línia no canvia d’alçada en aparèixer el pictograma (${before} → ${after})`);

// 3b. big letters (the size menu, 48 and 72 points): each pictogram fits above its own word, without
// covering the line above or going past the sheet, and the line does not jump when it appears
await page.evaluate(() => window.lecaa.editor.chain().command(({ tr }) => { tr.setMeta('lecaa-system', true); return true; })
  .setContent('<p><span style="font-size: 5.1429em">El cotxe vermell</span></p><p>La nena menja una poma i el gos juga amb la pilota al jardí.</p><p>Text petit <span style="font-size: 3.4286em">gran</span> petit.</p>').run());
await wait(200);
const big = await page.evaluate(() => {
  const sheet = document.querySelector('.page').getBoundingClientRect();
  const boxes = [...document.querySelectorAll('.ProseMirror .pw')].map(el => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el, '::before');
    const w = parseFloat(cs.width), bottom = r.bottom - parseFloat(cs.bottom);
    return { word: el.dataset.word, text: r, pic: { left: r.left + r.width / 2 - w / 2, right: r.left + r.width / 2 + w / 2, top: bottom - parseFloat(cs.height), bottom } };
  });
  const out = boxes.filter(b => b.pic.top < sheet.top || b.pic.left < sheet.left || b.pic.right > sheet.right).map(b => b.word);
  const over = [];
  for (const a of boxes) for (const b of boxes) {
    if (a !== b && a.pic.left < b.text.right && a.pic.right > b.text.left && a.pic.top < b.text.bottom && a.pic.bottom > b.text.top) over.push(`${a.word}>${b.word}`);
  }
  return { n: boxes.length, out, over };
});
ok(big.n >= 9 && !big.out.length && !big.over.length, 'amb lletra gran, cada pictograma cap damunt de la seva paraula sense tapar la línia de dalt ni sortir del full: ' + JSON.stringify(big));
await clear();
await page.evaluate(() => window.lecaa.editor.chain().focus().setFontSize('5.1429em').run());
await page.keyboard.type('gat', { delay: 50 });
const bigBefore = await page.evaluate(() => document.querySelector('.ProseMirror p').getBoundingClientRect().height);
await page.keyboard.type(' ', { delay: 50 });
await wait(100);
const bigAfter = await page.evaluate(() => document.querySelector('.ProseMirror p').getBoundingClientRect().height);
ok((await pictos()).some(x => x.startsWith('gat:')) && Math.abs(bigBefore - bigAfter) < 1, `amb lletra de 72 punts, la línia tampoc canvia d’alçada (${bigBefore} → ${bigAfter})`);
await page.evaluate(() => window.lecaa.editor.chain().focus().unsetFontSize().run());

// 4. the Android-style on-screen keyboard (no key, only text) also gets pictograms
await clear();
for (const c of 'sol ') await vkey(c);
ok((await pictos()).some(x => x.startsWith('sol:')), 'teclat en pantalla del sistema: ' + JSON.stringify(await pictos()));

// 4b. keyboards that compose each word (Gboard)
await clear();
for (const word of ['gat', 'blau']) {
  let t = '';
  for (const c of word) { t += c; await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length }); await wait(120); }
  await cdp.send('Input.insertText', { text: t });
  await wait(80);
  await vkey(' ');
}
ok(JSON.stringify((await pictos()).map(x => x.split(':')[0])) === '["gat","blau"]' && await page.evaluate(() => window.lecaa.editor.getText()) === 'gat blau ', 'teclat que compon les paraules: ' + JSON.stringify(await pictos()));

// 5. tapping the pictogram offers others; the choice is kept for that word, in that place
await page.keyboard.type('casa ', { delay: 30 });
const box = await page.evaluate(() => { const r = [...document.querySelectorAll('.ProseMirror .pw')].pop().getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 15 }; });
await page.mouse.click(box.x, box.y);
await wait(300);
const opts = await page.evaluate(() => [...document.querySelectorAll('.picto-chooser .picto-option')].length);
ok(opts >= 2, `en tocar el pictograma s’obre el selector amb ${opts} opcions`);
await page.screenshot({ path: 'test-results/pictos-selector.png' });
await page.click('.picto-chooser .picto-option:nth-child(2)');
await wait(150);
ok((await pictos()).some(x => x === 'casa:6964'), 'la tria es manté: ' + JSON.stringify(await pictos()));
ok(await page.evaluate(() => !JSON.parse(localStorage.getItem('lecaa-docs:pictos:ca') || '{}').casa && JSON.stringify(window.lecaa.editor.getJSON()).includes('"id":6964')), 'la tria es desa al document, per a aquell lloc');
await page.click('.ProseMirror .pw[data-word="casa"]', { position: { x: 10, y: -15 } }).catch(() => {});
await wait(200);
await page.click('.picto-chooser .row button:last-child');
await wait(150);

// 5b. "Sense pictograma" is for that place only, and the pictogram can be chosen again (Marc, 4/12/2026)
await clear();
await page.keyboard.type('gat i gat ', { delay: 30 });
await wait(150);
const tapPicto = async (sel, n = 0) => {
  const r = await page.evaluate(([sel, n]) => { const r = document.querySelectorAll(sel)[n].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 15 }; }, [sel, n]);
  await page.mouse.click(r.x, r.y);
  await wait(250);
};
await tapPicto('.ProseMirror .pw[data-word="gat"]', 0);
ok(await page.evaluate(() => !document.querySelector('.picto-always input').checked), 'per defecte la tria és només per a aquell lloc');
await page.click('.picto-chooser .row button:first-child'); // Sense pictograma
await wait(150);
ok(JSON.stringify((await pictos()).map(x => x.split(':')[0])) === '["gat"]', '«Sense pictograma» treu només el d’aquell lloc: ' + JSON.stringify(await pictos()));
ok(await page.evaluate(() => !JSON.parse(localStorage.getItem('lecaa-docs:pictos:ca') || '{}').gat), 'no es desa com a tria per a cada vegada');
ok(await page.evaluate(() => JSON.stringify(window.lecaa.editor.getJSON()).includes('"pictoChoice"')), 'la tria va dins del document');
// the caret on the word: an empty frame above it, that opens the chooser again
await page.evaluate(() => window.lecaa.editor.commands.setTextSelection(2));
await wait(150);
ok(await page.evaluate(() => { const el = document.querySelector('.ProseMirror .pw-none.pw-here'); return !!el && getComputedStyle(el, '::before').borderStyle === 'dashed'; }), 'amb el cursor a la paraula hi surt un requadre buit');
await page.screenshot({ path: 'test-results/pictos-recupera.png' });
await tapPicto('.ProseMirror .pw-none.pw-here');
ok(await page.locator('.picto-chooser').count() === 1, 'el requadre buit obre el selector');
await page.click('.picto-chooser .picto-usual');
await wait(150);
ok((await pictos()).filter(x => x.startsWith('gat:')).length === 2 && !(await page.evaluate(() => JSON.stringify(window.lecaa.editor.getJSON()).includes('"pictoChoice"'))), '«Torna al de sempre» el recupera');
// "every time": a choice for the word, on this device, that can be forgotten in the settings
await tapPicto('.ProseMirror .pw[data-word="gat"]', 1);
await page.check('.picto-always input');
await page.click('.picto-chooser .row button:first-child');
await wait(150);
ok((await pictos()).length === 0 && await page.evaluate(() => JSON.parse(localStorage.getItem('lecaa-docs:pictos:ca')).gat === 0), 'amb «cada vegada» s’aplica a totes');
await page.evaluate(() => window.lecaa.editor.commands.setTextSelection(2));
await wait(150);
ok(await page.locator('.ProseMirror .pw-none.pw-here').count() === 1, 'també es pot recuperar quan és per a cada vegada');
await page.click('[aria-label="Configuració"]');
await page.waitForSelector('.drawer');
const forget = page.locator('.picto-choices button');
if (await forget.count()) {
  ok(await forget.getAttribute('aria-disabled') === 'false', 'a la configuració es poden esborrar les tries');
  await forget.click();
  await wait(150);
} else {
  ok(false, 'falta el botó de la configuració per esborrar les tries');
  await page.evaluate(() => localStorage.removeItem('lecaa-docs:pictos:ca'));
}
await page.keyboard.press('Escape');
await wait(200);
ok(await page.evaluate(() => !localStorage.getItem('lecaa-docs:pictos:ca')) && (await pictos()).length === 2, 'en esborrar-les tornen els pictogrames: ' + JSON.stringify(await pictos()));
await ed.click();

// 6. the toolbar button turns them off and on, and it matches the settings
const btn = page.locator('.toolbar button[aria-label="Pictogrames damunt de les paraules"]');
ok(await btn.getAttribute('aria-pressed') === 'true', 'botó de la barra d’eines premut');
await btn.click();
await wait(150);
ok(!(await page.evaluate(() => document.querySelector('.ProseMirror').classList.contains('pictos-on'))) && (await pictos()).length === 0
  && await page.evaluate(() => window.lecaa.settings.value.pictos.enabled === false), 'el botó els desactiva');
await btn.click();
await wait(150);
ok((await pictos()).length > 0 && await btn.getAttribute('aria-pressed') === 'true', 'el botó els torna a activar');

// 6b. pictograms that fade after a few seconds, or that only show on the word that is touched;
// the saved documents still get all of them
const opacityOf = w => page.evaluate(w => {
  const el = document.querySelector(`.ProseMirror .pw[data-word="${w}"]`);
  return el ? Math.round(Number(getComputedStyle(el, '::before').opacity) * 100) / 100 : -1;
}, w);
await page.evaluate(() => window.lecaa.settings.update(s => { s.pictos.show = 'fade'; s.pictos.fadeSeconds = 1; }));
await clear();
await page.keyboard.type('gat ', { delay: 80 });
await wait(300);
const fade = { start: await opacityOf('gat') };
await wait(2000);
fade.end = await opacityOf('gat');
await page.keyboard.type('gos ', { delay: 80 });
await wait(300);
fade.whileTyping = await opacityOf('gat');
fade.next = await opacityOf('gos');
await page.evaluate(() => window.lecaa.editor.commands.setTextSelection(2));
await wait(300);
fade.touched = await opacityOf('gat');
ok(fade.start > 0.9 && fade.end < 0.1 && fade.whileTyping < 0.1 && fade.next > 0.9 && fade.touched > 0.9,
  '«Uns segons»: el pictograma s’esvaeix, no torna en escriure les paraules següents i torna en tocar la paraula: ' + JSON.stringify(fade));
await page.evaluate(() => window.lecaa.settings.update(s => { s.pictos.show = 'caret'; }));
await page.evaluate(() => window.lecaa.editor.commands.focus('end'));
await wait(300);
const caretMode = { end: [await opacityOf('gat'), await opacityOf('gos')] };
await page.evaluate(() => window.lecaa.editor.commands.setTextSelection(6));
await wait(300);
caretMode.onGos = [await opacityOf('gat'), await opacityOf('gos')];
ok(caretMode.end.every(o => o === 0) && caretMode.onGos[0] === 0 && caretMode.onGos[1] === 1,
  '«Només en tocar la paraula»: només es veu el pictograma de la paraula del cursor: ' + JSON.stringify(caretMode));
const hiddenGat = await page.evaluate(() => { const r = document.querySelector('.ProseMirror .pw[data-word="gat"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 15 }; });
await page.mouse.click(hiddenGat.x, hiddenGat.y);
await wait(300);
ok(!(await page.locator('.picto-chooser').count()), 'un pictograma amagat no obre el selector');
await page.keyboard.press('Escape');
fs.mkdirSync('test-results', { recursive: true });
const [dlHidden] = await Promise.all([page.waitForEvent('download'), page.click('[aria-label="Desa com a .docx"]')]);
await dlHidden.saveAs('test-results/pictos-amagats.docx');
const hiddenMedia = execSync('unzip -l test-results/pictos-amagats.docx').toString().split('\n').filter(l => /word\/media\/.+\.png/.test(l)).length;
ok(hiddenMedia >= 2, 'el .docx porta els pictogrames encara que a la pantalla estiguin amagats: ' + hiddenMedia);
await page.click('[aria-label="Configuració"]');
await page.waitForSelector('.drawer');
const radios = await page.evaluate(() => [...document.querySelectorAll('.drawer input[name="picto-show"]')].map(r => r.value + (r.checked ? '*' : '')));
await page.click('.drawer input[name="picto-show"][value="fade"]');
await wait(300);
const fadeRange = await page.locator('.drawer input[type="range"][aria-valuetext="1 s"]').isVisible();
const focusKept = await page.evaluate(() => document.activeElement?.matches('input[name="picto-show"][value="fade"]'));
await page.click('.drawer input[name="picto-show"][value="always"]');
await wait(200);
ok(JSON.stringify(radios) === '["always","fade","caret*"]' && fadeRange && focusKept && await page.evaluate(() => window.lecaa.settings.value.pictos.show === 'always'),
  'la configuració ofereix les tres maneres de veure’ls i el temps abans d’esvair-se, i el focus es queda a l’opció triada: ' + JSON.stringify({ radios, fadeRange, focusKept }));
await page.keyboard.press('Escape');
await wait(200);
await ed.click();

// 6c. black and white (Marc, 22/12/2026): ARASAAC's own version, chosen in the settings; the chooser
// offers the same version. The few that ARASAAC has only in colour are there in colour.
await clear();
await page.keyboard.type('casa ', { delay: 60 });
await page.click('[aria-label="Configuració"]');
await page.waitForSelector('.drawer');
const styles = await page.evaluate(() => [...document.querySelectorAll('.drawer input[name="picto-style"]')].map(r => r.value + (r.checked ? '*' : '')));
await page.click('.drawer input[name="picto-style"][value="bn"]');
await wait(300);
await page.keyboard.press('Escape');
await wait(200);
const bn = await page.evaluate(async () => {
  const el = document.querySelector('.ProseMirror .pw');
  const bg = getComputedStyle(el, '::before').backgroundImage.match(/url\("(.+)"\)/)[1];
  const i = new Image(); i.src = bg; await i.decode().catch(() => {});
  // Every visible pixel is grey: red, green and blue are (almost) the same.
  const c = document.createElement('canvas'); c.width = c.height = i.naturalWidth || 1;
  const g = c.getContext('2d'); g.drawImage(i, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let colour = 0, ink = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 32) { ink++; if (Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]) > 12) colour++; }
  return { bg: bg.replace(location.origin, ''), w: i.naturalWidth, ink, colour, setting: window.lecaa.settings.value.pictos.style };
});
ok(JSON.stringify(styles) === '["color*","bn"]' && /\/pictos\/bn\/2317\.png$/.test(bn.bg) && bn.w === 192 && bn.ink > 500 && bn.colour === 0 && bn.setting === 'bn',
  'en blanc i negre, el pictograma de «casa» és la versió en grisos d’ARASAAC: ' + JSON.stringify({ styles, ...bn }));
const bnBox = await page.evaluate(() => { const r = document.querySelector('.ProseMirror .pw').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 15 }; });
await page.mouse.click(bnBox.x, bnBox.y);
await page.waitForSelector('.picto-chooser');
const chooserBn = await page.evaluate(() => [...document.querySelectorAll('.picto-chooser img')].every(i => i.src.includes('/pictos/bn/')));
ok(chooserBn, 'el selector també ofereix els pictogrames en blanc i negre');
await page.keyboard.press('Escape');
await page.evaluate(() => window.lecaa.settings.update(s => { s.pictos.style = 'color'; }));
await wait(200);
ok((await page.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror .pw'), '::before').backgroundImage)).includes('/pictos/img/2317.png'), 'i es pot tornar al color');
await ed.click();

// 7. the document itself does not change (no pictograms in the saved content)
ok(!JSON.stringify(await page.evaluate(() => window.lecaa.editor.getJSON())).includes('picto'), 'el document desat no conté pictogrames');

// a picture of a longer text
await clear();
await page.evaluate(() => window.lecaa.settings.update(s => { s.docFontSize = 26; }));
await page.keyboard.type('Avui he anat a l’escola amb la mare. He jugat a pilota amb els meus amics i després hem menjat una poma. ', { delay: 10 });
await page.keyboard.type('Demà anirem a la platja', { delay: 10 });
await wait(400);
await page.screenshot({ path: 'test-results/pictos.png' });

// 9. the saved documents get the pictograms above the words, as on screen
await clear();
await page.evaluate(() => window.lecaa.editor.commands.setContent(
  '<h1>El meu dia</h1><p>Avui he menjat <strong>pa amb tomàquet</strong> a casa, amb la mare.</p>'
  + '<ul><li><p>gat</p></li><li><p>gos</p></li></ul><p style="text-align: center">Bona nit</p>'));
await page.evaluate(() => { window.lecaa.editor.commands.focus('end'); });
await wait(200);
const shown = (await pictos()).map(x => x.split(':')[1]);
fs.mkdirSync('test-results', { recursive: true });
const [dlDocx] = await Promise.all([page.waitForEvent('download'), page.click('[aria-label="Desa com a .docx"]')]);
await dlDocx.saveAs('test-results/pictos.docx');
const docXml = execSync('unzip -p test-results/pictos.docx word/document.xml').toString();
const media = execSync('unzip -l test-results/pictos.docx').toString().split('\n').filter(l => /word\/media\/.+\.png/.test(l)).length;
const words = [...docXml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => m[1]).join(' ');
// ARASAAC's citation in the footer of each page (none when the pictograms are not saved).
const footerOf = file => { try { return execSync(`unzip -p ${file} 'word/footer*.xml'`).toString(); } catch { return ''; } };
const credited = footerOf('test-results/pictos.docx').includes('Autor dels pictogrames: Sergio Palao. Origen: ARASAAC (https://arasaac.org). Llicència: CC (BY-NC-SA). Propietat: Govern d’Aragó (Espanya).');
// On screen the last word waits for the caret to leave it; the saved document has all of them.
// Each line is two paragraphs, pictograms and words, with a centred tab stop per word.
// The single file opened from the disk cannot read the pictures: it saves the text alone and says so.
const fromFile = url.startsWith('file:');
const stops = (docXml.match(/<w:tab w:val="center"/g) || []).length;
const hasWords = list => list.every(w => words.includes(w));
if (fromFile) {
  ok(media === 0 && !stops && !credited && hasWords(['El meu dia', 'casa, amb la mare.', 'gat', 'Bona nit']) && (await page.textContent('.toast')).includes('Sense pictogrames'),
    'des del fitxer obert al disc, el .docx es desa sense pictogrames i ho diu');
} else {
  ok(media >= shown.length && stops >= 20 && hasWords(['El', 'meu', 'dia', 'pa amb tomàquet', 'casa,', '•', 'gat', 'Bona', 'nit'])
    && docXml.includes('<w:b/>') && !docXml.includes('<w:tbl>'),
    `el .docx porta els pictogrames damunt de les paraules: ${media} imatges, ${stops} tabuladors centrats, ` + JSON.stringify(words.slice(0, 80)));
  ok(credited, 'el .docx cita els pictogrames com demana ARASAAC, al peu de pàgina');
}
const [dlPdf] = await Promise.all([page.waitForEvent('download'), page.click('[aria-label="Desa com a PDF"]')]);
await dlPdf.saveAs('test-results/pictos.pdf');
// pdfimages -list: page, num, type, width, height… (the 1×1 ones are the room of words without a pictogram)
const pdfImages = execSync('pdfimages -list test-results/pictos.pdf').toString().trim().split('\n').slice(2)
  .map(l => l.trim().split(/\s+/)).filter(c => c[2] === 'image' && c[3] !== '1').length;
const pdfText = execSync('pdftotext test-results/pictos.pdf -').toString().replace(/\s+/g, ' ');
ok((fromFile ? pdfImages === 0 : pdfImages >= shown.length) && ['El', 'meu', 'dia', 'pa amb tomàquet', 'casa,', 'gat', 'gos', 'Bona', 'nit'].every(w => pdfText.includes(w))
  && pdfText.includes('Autor dels pictogrames: Sergio Palao. Origen: ARASAAC') === !fromFile,
  `el PDF porta ${fromFile ? 'només el text' : 'els pictogrames damunt de les paraules'} (${pdfImages} imatges) i el text seleccionable: ` + JSON.stringify(pdfText.trim().slice(0, 80)));
// without pictograms on screen, the documents have none
await btn.click();
const [dlPlain] = await Promise.all([page.waitForEvent('download'), page.click('[aria-label="Desa com a .docx"]')]);
await dlPlain.saveAs('test-results/sense-pictos.docx');
const plainXml = execSync('unzip -p test-results/sense-pictos.docx word/document.xml').toString();
ok(!plainXml.includes('<w:tabs>') && !/word\/media/.test(execSync('unzip -l test-results/sense-pictos.docx').toString()) && plainXml.includes('<w:numPr>') && !footerOf('test-results/sense-pictos.docx'), 'amb els pictogrames desactivats, el .docx és el de sempre');
await btn.click();
await wait(150);
// The printed page cites them too, below the text.
await page.emulateMedia({ media: 'print' });
const printed = await page.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror'), '::after').content);
await page.emulateMedia({ media: 'screen' });
ok(printed.includes('Sergio Palao') && printed.includes('BY-NC-SA'), 'en imprimir, la pàgina cita els pictogrames: ' + printed.slice(0, 60));
// And the settings and «Sobre LECAA Docs».
await page.click('[aria-label="Configuració"]');
await wait(300);
const inSettings = await page.evaluate(() => document.querySelector('.drawer .picto-credit')?.textContent ?? '');
await page.keyboard.press('Escape');
await page.evaluate(() => document.querySelector('.drawer-backdrop')?.click());
await page.click('[aria-label="Sobre LECAA Docs"]');
await wait(300);
const about = await page.evaluate(() => ({ text: document.querySelector('dialog .picto-credit')?.textContent ?? '', links: [...document.querySelectorAll('dialog .picto-credit a')].map(a => a.href) }));
await page.keyboard.press('Escape');
ok(inSettings.includes('Sergio Palao') && about.text.includes('Sergio Palao') && about.text.includes('sense finalitat comercial')
  && about.links.includes('https://creativecommons.org/licenses/by-nc-sa/4.0/') && about.links.includes('https://arasaac.org/terms-of-use'),
  'la configuració i «Sobre LECAA Docs» citen els pictogrames i enllacen la llicència i les condicions d’ARASAAC');

// 8. Spanish: its own index, the same pictograms and toolbar button
const requested = [];
page.on('request', r => { if (r.url().includes('/pictos/index-')) requested.push(new URL(r.url()).pathname.split('/').pop()); });
await page.evaluate(() => localStorage.setItem('lecaa-docs:lang', 'es'));
await page.reload();
await page.waitForFunction(() => document.querySelector('.ProseMirror.pictos-on') && window.lecaa);
await page.evaluate(() => window.lecaa.settings.update(s => { s.guard.enabled = false; }));
await ed.click();
await clear();
await page.keyboard.type('Los perros comen pan con tomate. Yo como ', { delay: 30 });
await wait(200);
const esPictos = await pictos();
const has = w => esPictos.some(p => p.startsWith(w + ':'));
ok(await page.isVisible('.toolbar button[aria-label="Pictogramas encima de las palabras"]')
  && has('perros') && esPictos.includes('comen:2349') && has('pan con tomate') && has('Yo') && esPictos.includes('como:12313') && !has('Los'),
  'en castellà: «perros», «comen» (comer), «pan con tomate», «como»; «los» no: ' + JSON.stringify(esPictos));
ok(JSON.stringify(requested) === '["index-es.js"]', 'en castellà només es carrega l’índex castellà: ' + JSON.stringify(requested));
// «como» is a keyword and also a form of «comer»: the chooser offers both
const como = await page.evaluate(() => { const r = document.querySelector('.ProseMirror .pw[data-word="como"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 15 }; });
await page.mouse.click(como.x, como.y);
await page.waitForSelector('.picto-chooser');
const comoIds = await page.evaluate(() => [...document.querySelectorAll('.picto-chooser .picto-option img')].map(i => i.getAttribute('src').match(/(\d+)\.png/)[1]));
ok(comoIds[0] === '12313' && comoIds.includes('2349'), 'el selector de «como» també ofereix «comer»: ' + JSON.stringify(comoIds.slice(0, 5)));
await page.check('.picto-always input');
await page.click('.picto-chooser .picto-option img[src$="/2349.png"]');
await wait(150);
ok((await pictos()).includes('como:2349') && await page.evaluate(() => JSON.parse(localStorage.getItem('lecaa-docs:pictos:es')).como === 2349 && !JSON.parse(localStorage.getItem('lecaa-docs:pictos:ca') || '{}').como),
  'la tria en castellà es desa a part de la catalana');
await page.evaluate(() => localStorage.setItem('lecaa-docs:lang', 'ca'));

// 9. The single file sent alone, without the "pictos" folder: no notice each time it opens, the
// button shows them off and, when pressed, says what is missing.
if (fs.existsSync('dist-single/index.html')) {
  const alone = await ctx.newPage();
  await alone.goto('file://' + fs.realpathSync('dist-single/index.html'));
  await alone.waitForFunction(() => window.lecaa);
  await alone.waitForTimeout(800);
  const start = await alone.evaluate(() => ({ toast: document.querySelector('.toast')?.textContent ?? '', pressed: document.querySelector('[aria-label="Pictogrames damunt de les paraules"]').getAttribute('aria-pressed'), on: document.querySelector('.ProseMirror').classList.contains('pictos-on') }));
  await alone.click('[aria-label="Pictogrames damunt de les paraules"]');
  await alone.waitForTimeout(500);
  const after = await alone.evaluate(() => ({ toast: document.querySelector('.toast')?.textContent ?? '', pressed: document.querySelector('[aria-label="Pictogrames damunt de les paraules"]').getAttribute('aria-pressed') }));
  ok(!start.toast && start.pressed === 'false' && !start.on && /carpeta «pictos»/.test(after.toast) && after.pressed === 'false',
    'el fitxer únic sense la carpeta de pictogrames s’obre sense avisos i ho explica en prémer el botó: ' + JSON.stringify({ start, after }));
  await alone.close();
}

ok(errors.length === 0, 'cap error a la consola: ' + JSON.stringify(errors));
await browser.close();
console.log(failures ? `${failures} errors` : 'Tot correcte');
process.exit(failures ? 1 : 0);
