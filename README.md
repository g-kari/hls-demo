# HLSクライアント制限デモ

HLSストリーミングを再生するときに、ブラウザとOSの組み合わせで変わる「クライアント側の制限」を、その場で判定して可視化する静的デモサイトです。

## 確認できる制限

| 区分 | 項目 | 判定方法 |
|---|---|---|
| 取得・再生方式 | ネイティブHLS再生 | `canPlayType('application/vnd.apple.mpegurl')` |
| 取得・再生方式 | MSE対応 | `window.MediaSource` の有無 |
| 取得・再生方式 | hls.js動作可否 | `Hls.isSupported()` |
| 取得・再生方式 | fMP4 / CMAF | `MediaSource.isTypeSupported()` |
| DRM | Widevine / PlayReady / FairPlay | `navigator.requestMediaKeySystemAccess()` |
| 再生ポリシー | ミュート自動再生 / 音あり自動再生 | 実際に再生を試行して結果を表示 |
| 表示 | Picture-in-Picture | 標準APIとiOS独自方式の両方を判定 |
| 表示 | 全画面表示 | 要素全画面とiPhoneのvideo専用全画面を区別 |
| 表示 | AirPlay | WebKit独自イベント（検出できる環境のみ） |
| 表示 | playsinline | iPhoneでの強制全画面化の有無をテスト再生で確認 |

再生中は、現在のABRレベル・解像度・ビットレート・推定帯域・バッファ残量・ドロップフレーム数も実測表示します（取得できる項目は再生方式によって変わります）。

## 使い方

静的ファイルだけのサイトです。任意の静的ホスティングに置くか、ローカルで簡易サーバーを立てて開いてください。

```sh
python3 -m http.server 8000
# http://localhost:8000 を開く
```

再生するストリームは Apple / Mux / Unified Streaming が検証用に公開しているサンプルです。

## 構成

- `index.html` — ページ本体
- `style.css` — スタイル
- `app.js` — プレイヤーと判定ロジック（hls.js は CDN から読み込み）
