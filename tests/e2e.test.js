// 店舗点検ナビ テスト公開版の画面操作テスト（架空データのみ）
// 実行: node tests/e2e.test.js        （Playwright と Chromium が必要。npm i -D playwright / npx playwright install chromium）
// 幅を指定: WIDTHS=375,390,1280 node tests/e2e.test.js
// GitHub Pages と同じファイルを、ネットワークに出さずにブラウザへ渡して動かします。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const XLSX = require('../vendor/xlsx.full.min.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'out');
const WIDTHS = (process.env.WIDTHS || '375,390,1280').split(',').map(Number);
const TOTAL = 34;
let pass = 0, fail = 0;
const results = [];
const ok = (cond, name) => { (cond ? pass++ : fail++); results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };

async function newCtx(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, acceptDownloads: true });
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.hostname !== 't.local') return r.abort();
    const f = path.join(ROOT, decodeURIComponent(u.pathname.slice(1)) || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    const type = f.endsWith('.json') ? 'application/json; charset=utf-8' : f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    r.fulfill({ body: fs.readFileSync(f), contentType: type });
  });
  return ctx;
}
async function open(ctx, errs) {
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://t.local/');
  await p.waitForFunction(() => document.querySelector('#screen') && document.querySelector('#screen').textContent.length > 0);
  await p.waitForTimeout(400);
  return p;
}
const isWorker = async p => p.evaluate(() => document.body.classList.contains('worker'));
async function toWorker(p) { if (!(await isWorker(p))) await p.click('[data-mode="worker"]'); }
async function receive(p, v, r) {
  await p.fill('#vin', v); await p.click('#show');
  await p.fill('#rno', r); await p.click('#go');
  await p.click('#tomenu'); await p.click('#m0'); await p.click('#startl');
}
// 項目の中の確認ポイント（①②…）をすべてOKにする
async function cpAllOk(p) {
  await p.evaluate(() => { for (let k = 0; k < 40; k++) { const c = [...document.querySelectorAll('.cp')].find(x => !x.querySelector('.cpb button.on')); if (!c) break; c.querySelector('.cpb button[data-c="OK"]').click(); } });
}
async function judge(p, no, val, memo) {
  await p.click(`.ilist button[data-no="${no}"]`);
  if (['OK', '要調整', '要修理・交換'].includes(val)) await cpAllOk(p);
  await p.click(`.jud button[data-o="${val}"]`);
  if (memo !== undefined) await p.fill('#memo', memo);
  if (await p.$('#nx')) { if (!(await p.isDisabled('#nx'))) { await p.click('#back'); return; } }
  await p.click('#back');
}
const text = p => p.textContent('#screen');
const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const drafts = p => p.evaluate(() => JSON.parse(localStorage.getItem('tenkenNaviDrafts') || '{}'));

async function run(browser, W) {
  const errs = [];
  const tag = s => `[${W}px] ${s}`;

  // ---- C. V番号の入力（全角小文字・半角・空欄・重複）
  {
    const ctx = await newCtx(browser, W); const p = await open(ctx, errs); await toWorker(p);
    ok(await p.isDisabled('#show'), tag('C 空欄では「受付番号の入力へ」を押せない'));
    await p.fill('#vin', 'ｖ０００１２３'); await p.click('#show');
    ok(!!(await p.$('#rno')), tag('C 全角小文字のV番号で1回のクリックで受付欄へ進む'));
    ok((await text(p)).includes('V000123'), tag('C 正規化した番号（V000123）で扱われる'));
    await p.click('#back'); await p.fill('#vin', 'V000456'); await p.click('#show');
    ok(!!(await p.$('#rno')), tag('C 半角入力も1回で受付欄へ進む'));
    await p.fill('#rno', 'R-20261203-001'); await p.click('#go');
    ok((await text(p)).includes('この受付番号はすでに使われています'), tag('C 重複した受付番号は警告して進めない'));
    ok(await noOverflow(p), tag('C 横スクロールが出ない'));
    await ctx.close();
  }

  // ---- A. 重大な異常 → 保存して中断 → 進めない → 再読み込みでも残る
  {
    const ctx = await newCtx(browser, W); const p = await open(ctx, errs); await toWorker(p);
    await receive(p, 'V000888', 'R-20261204-301');
    await p.click('.ilist button[data-no="6"]'); await p.click('.jud button[data-o="要修理・交換"]');
    await p.check('#crit');
    ok(!(await p.$('#nx')), tag('A 重大な異常ありでは「判定して次の項目へ」が出ない'));
    ok(await p.isDisabled('#halt'), tag('A 備考が空のあいだは「保存して中断」できない'));
    await p.fill('#memo', '端子に溶融跡（架空）');
    ok(!(await p.isDisabled('#halt')), tag('A 備考を入れると「異常の記録を保存して中断する」を押せる'));
    await p.click('#halt');
    let t = await text(p);
    ok(t.includes('この点検は中断中です'), tag('A 保存後、一覧に中断中と表示'));
    ok(t.includes('未決') && !/解除する<\/button>|解除する」/.test(t), tag('A 解除の操作は出さず、未決と表示'));
    ok(await p.isDisabled('.ilist button[data-no="7"]'), tag('A ほかの項目（7）へ進めない'));
    ok(await p.isDisabled('#fin'), tag('A 点検の完了ボタンは押せない'));
    ok(!(await p.$('#allok')), tag('A 試作用の一括OKも出ない'));
    await p.click('.ilist button[data-no="6"]');
    ok(await p.isDisabled('#crit'), tag('A 中断後はチェックを外して解除できない'));
    ok(await p.isDisabled('.jud button[data-o="OK"]'), tag('A 中断後は判定を変更できない'));
    await p.click('#back');
    await p.reload(); await p.waitForTimeout(600);
    t = await text(p);
    ok(t.includes('この点検は中断中です') && t.includes('R-20261204-301'), tag('A 再読み込み後も中断が残る'));
    ok(await p.isDisabled('#fin'), tag('A 再読み込み後も完了できない'));
    await p.close();
    const p2 = await open(ctx, errs);
    ok((await text(p2)).includes('この点検は中断中です'), tag('A タブを閉じて開き直しても中断が残る'));
    ok(await noOverflow(p2), tag('A 横スクロールが出ない'));
    await ctx.close();
  }

  // ---- B. 途中保存と再開、同じV番号・別受付の独立
  {
    const ctx = await newCtx(browser, W); const p = await open(ctx, errs); await toWorker(p);
    await receive(p, 'V000123', 'R-20261204-401');
    await judge(p, 1, 'OK');
    await judge(p, 2, '要調整', 'ロック浅い（架空）');
    await judge(p, 3, '対象外', '装備なし（架空）');
    await p.reload(); await p.waitForTimeout(600);
    let t = await text(p);
    ok(t.includes('前回の続きから再開しました') && t.includes('判定済み 3 / 34'), tag('B 再読み込みで一覧に戻り、判定3件が残る'));
    await p.click('.ilist button[data-no="2"]');
    ok((await p.inputValue('#memo')) === 'ロック浅い（架空）', tag('B 備考も残る'));
    await p.click('#back');
    await p.close();
    const p2 = await open(ctx, errs);
    ok((await text(p2)).includes('判定済み 3 / 34'), tag('B タブを閉じて開き直しても再開できる'));
    // 同じ車両で別の受付
    await p2.click('#other');
    await receive(p2, 'V000123', 'R-20261204-402');
    await judge(p2, 1, '要修理・交換', '別回の指摘（架空）');
    const d = await drafts(p2);
    ok(d['R-20261204-401'] && d['R-20261204-402'], tag('B 同じV番号の2つの受付が別の途中記録になる'));
    ok(d['R-20261204-401'].res['1'] === 'OK' && d['R-20261204-402'].res['1'] === '要修理・交換', tag('B 片方の判定がもう片方を上書きしない'));
    ok(Object.keys(d['R-20261204-401'].res).length === 3 && Object.keys(d['R-20261204-402'].res).length === 1, tag('B 判定件数もそれぞれ独立'));
    await p2.click('#other');
    t = await text(p2);
    ok(t.includes('途中の点検（この端末）') && t.includes('R-20261204-401') && t.includes('R-20261204-402'), tag('B 受付画面に途中の点検が2件並ぶ'));
    await p2.click('[data-resume="R-20261204-401"]');
    ok((await text(p2)).includes('判定済み 3 / 34'), tag('B 一覧から選んだ途中の点検を再開できる'));
    await p2.click('#other'); await p2.fill('#vin', 'V000123'); await p2.click('#show'); await p2.fill('#rno', 'R-20261204-401'); await p2.click('#go');
    ok((await text(p2)).includes('この受付番号はすでに使われています'), tag('B 途中の点検と同じ受付番号では新しく始められない'));
    ok(await noOverflow(p2), tag('B 横スクロールが出ない'));
    await ctx.close();
  }

  // ---- D. 33/34では完了できない → 34件目で完了。件数表示とExcel
  {
    const ctx = await newCtx(browser, W); const p = await open(ctx, errs); await toWorker(p);
    await receive(p, 'V000999', 'R-20261204-501');
    await judge(p, 5, '対象外');
    for (let no = 1; no <= 33; no++) if (no !== 5) await judge(p, no, 'OK');
    ok(await p.isDisabled('#fin'), tag('D 理由のない「対象外」が残っていると完了できない'));
    await judge(p, 5, '対象外', 'ソーラーベンチレーター非装備（架空）');
    ok(await p.isDisabled('#fin') && (await text(p)).includes('判定済み 33 / 34'), tag('D 33/34では完了できない'));
    await judge(p, 34, 'OK');
    ok(!(await p.isDisabled('#fin')), tag('D 34件目を入れると完了できる'));
    await p.click('#fin'); await p.waitForTimeout(400);
    let t = await text(p);
    const line = '全34項目／実施33件／対象外1件';
    ok(t.includes(line), tag('D 結果画面に「全34項目／実施33件／対象外1件」'));
    ok(!t.includes('全32項目'), tag('D 結果画面に「全32項目」が出ない'));
    ok(t.includes('マスターデータに保存しました'), tag('D 完了時に記録が保存される'));
    const d = await drafts(p);
    ok(!d['R-20261204-501'], tag('D 完了した点検は途中記録から外れる'));
    await p.fill('#staff', '山田（架空）');
    await p.click('#rep');
    const rep = await p.textContent('#rbody');
    ok(rep.includes(line) && !rep.includes('全32項目'), tag('D 作業レポートの件数表示'));
    await p.click('#tMan');
    const man = await p.textContent('#rbody');
    ok(man.includes(line) && !man.includes('全32項目を') && man.includes('今回実施した33項目を'), tag('D お客様説明の定型文が「今回実施した33項目」になる'));
    await p.click('#rclose');
    const copied = await p.evaluate(async () => { let got = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async s => { got = s; } } }); document.getElementById('copy').click(); await new Promise(r => setTimeout(r, 50)); return got; });
    ok(copied.includes(line) && !copied.includes('全32項目'), tag('D コピー文面の件数表示'));
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#xl')]);
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `w${W}_${dl.suggestedFilename()}`);
    await dl.saveAs(file);
    const wb = XLSX.read(fs.readFileSync(file));
    const rec = XLSX.utils.sheet_to_json(wb.Sheets['点検記録']);
    const det = XLSX.utils.sheet_to_json(wb.Sheets['点検明細']);
    const cus = XLSX.utils.sheet_to_json(wb.Sheets['お客様説明']);
    ok(rec.length === 1 && det.length === TOTAL, tag(`D Excel：記録1件・明細${TOTAL}件（実際 ${rec.length}・${det.length}）`));
    ok(rec[0] && rec[0]['OK'] === 33 && rec[0]['対象外'] === 1 && rec[0]['未実施'] === 0 && rec[0]['完了可否'] === '完了可', tag('D Excel：OK33・対象外1・完了可'));
    ok(det.filter(x => x['判定'] === '対象外').length === 1 && det.find(x => x['判定'] === '対象外')['理由・備考'], tag('D Excel明細：対象外1件に理由がある'));
    const c34 = cus.find(x => x['項目No'] === 34) || {};
    ok(String(c34['説明の文例（定型文）']).includes('今回実施した33項目') && !JSON.stringify(cus).includes('全32項目'), tag('D Excelのお客様説明に「全32項目」が出ない'));
    // 試作内の記録台帳にも1件
    await p.click('[data-mode="sheet"]');
    ok((await p.textContent('#sstate')).includes('1件'), tag('D Excel記録画面に1件'));
    ok(await noOverflow(p), tag('D 横スクロールが出ない'));
    await ctx.close();
  }
  // ---- E. 確認ポイントごとの OK／NG／再調整（項目の中のチェック）
  {
    const ctx = await newCtx(browser, W); const p = await open(ctx, errs); await toWorker(p);
    const flat = async sel => (await p.textContent(sel)).replace(/\s/g, '');
    await receive(p, 'V000777', 'R-20261205-601');
    await p.click('.ilist button[data-no="1"]');
    const n = await p.$$eval('.cp', a => a.length);
    ok(n === 4, tag(`E 項目1に確認ポイントが4か所（実際 ${n}）`));
    ok((await flat('#cpbar')).includes('NG0件再調整0件未チェック4件'), tag('E 上部に「NG 0件・再調整 0件・未チェック 4件」'));
    await p.click('.jud button[data-o="OK"]');
    ok(!(await p.$('.jud button.on')), tag('E 未チェックが残るとOKを選べない'));
    ok((await p.textContent('#cpwarn')).includes('まだ「OK」にできません') && (await p.$$('#cpwarn [data-jump]')).length === 4, tag('E 理由と、該当箇所へ移動するボタン4つが出る'));
    await p.click('#cpwarn [data-jump="2"]'); await p.waitForTimeout(800);
    ok(await p.evaluate(() => { const r = document.getElementById('cp2').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }), tag('E 移動ボタンで該当の確認ポイントが画面に入る'));
    await p.click('#cp0 .cpb button[data-c="OK"]');
    await p.click('#cp1 .cpb button[data-c="NG"]');
    await p.click('#cp2 .cpb button[data-c="再調整"]');
    await p.click('#cp3 .cpb button[data-c="OK"]');
    ok((await flat('#cpbar')).includes('NG1件再調整1件未チェック0件'), tag('E 件数表示が NG1・再調整1・未チェック0 になる'));
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('cpbar')).position === 'sticky'), tag('E 件数表示はスクロールしても上に残る（sticky）'));
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2)); await p.waitForTimeout(200);
    ok(await p.evaluate(() => { const r = document.getElementById('cpbar').getBoundingClientRect(); return r.top >= -1 && r.top < 20; }), tag('E 下へスクロールしても件数表示が画面上部に見えている'));
    await p.click('.jud button[data-o="OK"]');
    ok(!(await p.$('.jud button.on')) && (await p.textContent('#cpwarn')).includes('NG 1件'), tag('E NGが残るとOKを選べない'));
    await p.click('.jud button[data-o="要調整"]');
    ok(await p.isDisabled('#nx'), tag('E 再調整のメモが空だと確定できない'));
    ok((await p.textContent('#cpwarn')).includes('再調整のメモが未入力'), tag('E メモ未入力の案内が出る'));
    await p.fill('#cpm2', 'リヤバンパー固定ボルトを増し締め（架空）');
    await p.fill('#cpm1', 'スカート前端のビス脱落（架空）');
    ok(!(await p.isDisabled('#nx')), tag('E メモを入れると「要調整」で確定できる'));
    await p.click('#nx');
    await p.click('#back');
    ok((await text(p)).includes('確認 4/4 ・NG 1 ・再調整 1'), tag('E 一覧に確認ポイントの件数が出る'));
    await p.reload(); await p.waitForTimeout(600);
    await p.click('.ilist button[data-no="1"]');
    ok((await p.inputValue('#cpm2')) === 'リヤバンパー固定ボルトを増し締め（架空）' && !!(await p.$('#cp1 .cpb button.on[data-c="NG"]')), tag('E 途中保存でNG・再調整とメモが残る'));
    await p.click('#back');
    await judge(p, 2, 'OK');
    await p.click('.ilist button[data-no="2"]'); await p.click('#cp0 .cpb button[data-c="NG"]');
    ok(await p.isDisabled('#nx') && (await p.textContent('#cpwarn')).includes('まだ「OK」で確定できません'), tag('E OK判定のあとでNGにすると確定できない'));
    await p.click('#cp0 .cpb button[data-c="OK"]');
    await p.click('#back');
    await p.click('.ilist button[data-no="30"]');
    ok(!(await p.$('.cp')) && (await text(p)).includes('確認ポイントごとのチェックはありません'), tag('E 項目30（手順番号なし）は項目全体で判定'));
    await p.click('#back');
    await p.click('#allok');
    ok(!(await p.isDisabled('#fin')), tag('E 試作用の一括OKで確認ポイントも埋まり完了できる'));
    await p.click('#fin'); await p.waitForTimeout(400);
    const t = await text(p);
    ok(t.includes('確認ポイントのNG・再調整') && t.includes('リヤバンパー固定ボルトを増し締め（架空）') && t.includes('NG 1件 ／ 再調整 1件'), tag('E 結果画面にNG・再調整とメモが出る'));
    await p.click('#rep');
    const rep = await p.textContent('#rbody');
    ok(rep.includes('再調整：③ リヤバンパーの固定状態確認（リヤバンパー固定ボルトを増し締め（架空））') && rep.includes('NG 1件'), tag('E 作業レポートに確認ポイントの結果とメモ'));
    await p.click('#tMan');
    ok((await p.textContent('#rbody')).includes('スカート前端のビス脱落（架空）'), tag('E お客様説明マニュアルにも出る'));
    await p.click('#rclose');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#xl')]);
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, `w${W}_E_${dl.suggestedFilename()}`);
    await dl.saveAs(file);
    const wb = XLSX.read(fs.readFileSync(file));
    const cp = wb.Sheets['確認ポイント'] ? XLSX.utils.sheet_to_json(wb.Sheets['確認ポイント']) : [];
    const adj = cp.find(x => x['結果'] === '再調整'), ng = cp.find(x => x['結果'] === 'NG');
    ok(cp.length > 100 && adj && adj['メモ'] === 'リヤバンパー固定ボルトを増し締め（架空）' && ng && ng['項目No'] === 1, tag(`E Excel「確認ポイント」シートに全行とメモ（${cp.length}行）`));
    await p.click('[data-mode="sheet"]'); await p.click('.xltabs button[data-sh="2"]');
    ok((await p.textContent('#xlgrid')).includes('リヤバンパー固定ボルトを増し締め（架空）'), tag('E Excel記録画面の「確認ポイント」タブにも出る'));
    ok(await noOverflow(p), tag('E 横スクロールが出ない'));
    await ctx.close();
  }
  ok(errs.length === 0, tag('ページのJavaScriptエラーなし' + (errs.length ? '：' + errs.join(' / ') : '')));
}

(async () => {
  const browser = await chromium.launch();
  for (const W of WIDTHS) await run(browser, W);
  await browser.close();
  console.log(results.join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
