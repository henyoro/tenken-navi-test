# 店舗点検ナビ テスト公開版

- スマホ向けの社内点検ナビの試作です。架空データだけで試してください。実際のV番号やお客様の情報は入力しないでください。
- 点検を完了した記録は、その端末のブラウザの中にだけ保存されます（ほかの人とは共有されません）。
- 「Excel記録」画面から、記録をExcelファイル（.xlsx）でダウンロードできます。
- 点検内容は定期点検マニュアル VSS-MNT-001 Rev.1.0（2025/12/25）をもとにしています。技術承認・配布承認は確認中です。
- Excel出力には SheetJS Community Edition 0.18.5（Apache License 2.0、vendor/SheetJS-LICENSE.txt）を使っています。

## 画面操作テスト

架空データだけを使い、スマホ幅（375px・390px）とPC幅（1280px）で、受付・重大な異常での中断・途中保存と再開・完了・Excel出力を確かめます。

```
npm i -D playwright && npx playwright install chromium   # 初回のみ
node tests/e2e.test.js                                   # 幅を変える場合: WIDTHS=390 node tests/e2e.test.js
```

ダウンロードしたExcelは `tests/out/` に保存されます（リポジトリには含めません）。
