# tool-portal

どのAIで作業する時も守る、共通のルールです。

- このリポジトリは公開される。鍵・個人情報・ツールの中身を書かない
- 外部ライブラリを使わず、素のHTML・CSS・JSだけで書く。画面とコメントは短い日本語。スマホ（幅375px）で使えるようにする
- 次の守りを弱めない: 枠に allow-same-origin を付けない、枠から外への通信を許さない、読み込んだ文字をこの画面のHTMLとして扱わない（textContent を使う）、鍵をGitHub以外に送らない
- 変えたら `node test.mjs` を通す
- 置き場の形（`index.json` と `tools/年-月/<id>/index.html`）は、ハーネスの `lib/shelf.mjs` が決めている
