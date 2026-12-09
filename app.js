'use strict';

/* ===== ストリーム定義（いずれも公開検証用サンプル、CORS許可を確認済み） ===== */
var STREAMS = [
  {
    name: 'Apple BipBop 16:9（TS / 多ビットレート / 字幕つき）',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8'
  },
  {
    name: 'Apple BipBop Advanced fMP4（CMAF）',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'
  },
  {
    name: 'Mux テストストリーム（Big Buck Bunny / 多ビットレート）',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
  },
  {
    name: 'Unified Streaming Tears of Steel（fMP4）',
    url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8'
  }
];

var video = document.getElementById('video');
var hls = null;
var engine = 'none'; // 'native' | 'hlsjs' | 'none'

function setResult(id, text, cls) {
  var el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = 'result ' + cls;
}

function canNativeHls() {
  var v = document.createElement('video');
  return v.canPlayType('application/vnd.apple.mpegurl') !== '';
}

/* ===== プレイヤー ===== */
function destroyHls() {
  if (hls) {
    hls.destroy();
    hls = null;
  }
}

function loadStream(url) {
  destroyHls();
  var badge = document.getElementById('engine-badge');
  var levelSelect = document.getElementById('level-select');
  levelSelect.innerHTML = '';
  levelSelect.disabled = true;

  if (window.Hls && Hls.isSupported()) {
    engine = 'hlsjs';
    hls = new Hls({ enableWorker: true });
    hls.loadSource(url);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, function () {
      badge.textContent = '再生方式: hls.js（MSE）';
      badge.className = 'badge live';
      populateLevels();
      video.play().catch(function () { /* 自動再生ブロック時はユーザー操作待ち */ });
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, function () { updateStats(); });
    hls.on(Hls.Events.ERROR, function (event, data) {
      if (data && data.fatal) {
        badge.textContent = 'エラー: ' + data.type + ' / ' + data.details;
        badge.className = 'badge';
      }
    });
  } else if (canNativeHls()) {
    engine = 'native';
    video.src = url;
    badge.textContent = '再生方式: ネイティブ（ブラウザ内蔵）';
    badge.className = 'badge live';
    video.addEventListener('loadedmetadata', function () {
      video.play().catch(function () { /* 同上 */ });
    }, { once: true });
  } else {
    engine = 'none';
    badge.textContent = 'このブラウザではHLSを再生できません';
    badge.className = 'badge';
  }
  document.getElementById('stat-engine').textContent =
    engine === 'hlsjs' ? 'hls.js（MSE）' : engine === 'native' ? 'ネイティブ' : '再生不可';
}

function populateLevels() {
  var levelSelect = document.getElementById('level-select');
  levelSelect.innerHTML = '';
  if (!hls) return;
  hls.levels.forEach(function (level, i) {
    var opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = (level.height ? level.height + 'p' : '音声のみ') +
      ' / ' + Math.round(level.bitrate / 1000) + ' kbps';
    levelSelect.appendChild(opt);
  });
}

document.getElementById('abr-mode').addEventListener('change', function (e) {
  var manual = e.target.value === 'manual';
  var levelSelect = document.getElementById('level-select');
  levelSelect.disabled = !manual || engine !== 'hlsjs';
  if (hls) {
    if (manual) {
      hls.currentLevel = parseInt(levelSelect.value || '0', 10);
    } else {
      hls.currentLevel = -1; // 自動
    }
  }
});

document.getElementById('level-select').addEventListener('change', function (e) {
  if (hls && document.getElementById('abr-mode').value === 'manual') {
    hls.currentLevel = parseInt(e.target.value, 10);
  }
});

/* ===== 実測値 ===== */
function fmtBitrate(bps) {
  if (!bps || !isFinite(bps)) return '-';
  return (bps / 1000000).toFixed(2) + ' Mbps';
}

function updateStats() {
  var levelEl = document.getElementById('stat-level');
  var bitrateEl = document.getElementById('stat-bitrate');
  var bwEl = document.getElementById('stat-bandwidth');
  var latencyEl = document.getElementById('stat-latency');

  if (engine === 'hlsjs' && hls) {
    var idx = hls.currentLevel;
    if (idx >= 0 && hls.levels[idx]) {
      levelEl.textContent = '#' + idx + '（' + hls.levels.length + 'レベル中）';
      bitrateEl.textContent = fmtBitrate(hls.levels[idx].bitrate);
    } else {
      levelEl.textContent = '自動選択中';
      bitrateEl.textContent = '-';
    }
    bwEl.textContent = fmtBitrate(hls.bandwidthEstimate);
    latencyEl.textContent = (hls.liveSyncPosition != null && isFinite(hls.latency))
      ? hls.latency.toFixed(1) + ' 秒' : '-（VOD）';
  } else if (engine === 'native') {
    levelEl.textContent = '取得不可（ネイティブ再生）';
    bitrateEl.textContent = '取得不可';
    bwEl.textContent = '取得不可';
    latencyEl.textContent = '取得不可';
  }

  document.getElementById('stat-resolution').textContent =
    video.videoWidth ? video.videoWidth + ' × ' + video.videoHeight : '-';

  var bufferText = '-';
  try {
    if (video.buffered.length > 0) {
      for (var i = 0; i < video.buffered.length; i++) {
        if (video.currentTime >= video.buffered.start(i) && video.currentTime <= video.buffered.end(i)) {
          bufferText = (video.buffered.end(i) - video.currentTime).toFixed(1) + ' 秒';
          break;
        }
      }
    }
  } catch (e) { /* buffered取得失敗時は '-' のまま */ }
  document.getElementById('stat-buffer').textContent = bufferText;

  var dropped = '-';
  if (typeof video.getVideoPlaybackQuality === 'function') {
    var q = video.getVideoPlaybackQuality();
    dropped = q.droppedVideoFrames + ' / ' + q.totalVideoFrames + ' フレーム';
  }
  document.getElementById('stat-dropped').textContent = dropped;

  document.getElementById('stat-state').textContent =
    video.paused ? '停止中' : '再生中（' + video.playbackRate + 'x）';
}

setInterval(updateStats, 500);

/* ===== 対応判定 ===== */
function runCapabilityChecks() {
  document.getElementById('ua-string').textContent = navigator.userAgent;

  // ネイティブHLS
  var probe = document.createElement('video');
  var native = probe.canPlayType('application/vnd.apple.mpegurl');
  setResult('check-native-hls',
    native ? '対応（' + native + '）' : '非対応',
    native ? 'ok' : 'ng');

  // MSE
  var mse = typeof window.MediaSource !== 'undefined';
  setResult('check-mse', mse ? '対応' : '非対応', mse ? 'ok' : 'ng');

  // hls.js
  var hlsOk = typeof window.Hls !== 'undefined' && Hls.isSupported();
  setResult('check-hlsjs', hlsOk ? '動作可能' : '動作不可', hlsOk ? 'ok' : 'ng');

  // fMP4 (MSE目安)
  var fmp4 = false;
  if (mse && typeof MediaSource.isTypeSupported === 'function') {
    fmp4 = MediaSource.isTypeSupported('video/mp4; codecs="avc1.640028, mp4a.40.2"');
  }
  setResult('check-fmp4',
    fmp4 ? 'MSEでfMP4形式を処理可能' : 'MSEでは処理不可（または判定不可）',
    fmp4 ? 'ok' : 'ng');

  runEmeChecks();
  runDisplayChecks();
}

function emeCheck(keySystem, initDataTypes) {
  if (!navigator.requestMediaKeySystemAccess) {
    return Promise.resolve(false);
  }
  var config = [{
    initDataTypes: initDataTypes,
    videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness: '' }],
    audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"', robustness: '' }]
  }];
  return navigator.requestMediaKeySystemAccess(keySystem, config)
    .then(function () { return true; })
    .catch(function () { return false; });
}

function runEmeChecks() {
  if (!navigator.requestMediaKeySystemAccess && !navigator.webkitRequestMediaKeySystemAccess) {
    setResult('check-widevine', 'EME自体が非対応', 'ng');
    setResult('check-playready', 'EME自体が非対応', 'ng');
    setResult('check-fairplay', 'EME自体が非対応', 'ng');
    return;
  }
  emeCheck('com.widevine.alpha', ['cenc']).then(function (ok) {
    setResult('check-widevine', ok ? '対応' : '非対応', ok ? 'ok' : 'ng');
  });
  emeCheck('com.microsoft.playready.recommendation', ['cenc'])
    .then(function (ok) {
      if (ok) return true;
      return emeCheck('com.microsoft.playready', ['cenc']);
    })
    .then(function (ok) {
      setResult('check-playready', ok ? '対応' : '非対応', ok ? 'ok' : 'ng');
    });
  // FairPlay: 標準EMEとWebKit接頭辞の両方を試す
  var fairplayDone = false;
  function fairplayResult(ok) {
    if (fairplayDone) return;
    fairplayDone = true;
    setResult('check-fairplay', ok ? '対応' : '非対応（この方法では判定不可の場合あり）', ok ? 'ok' : 'ng');
  }
  emeCheck('com.apple.fps', ['skd']).then(function (ok) {
    if (ok) { fairplayResult(true); return; }
    emeCheck('com.apple.fps.1_0', ['skd']).then(fairplayResult);
  });
}

function runDisplayChecks() {
  var v = document.createElement('video');

  // PiP
  var pipStandard = typeof v.requestPictureInPicture === 'function' &&
    typeof document.pictureInPictureEnabled !== 'undefined';
  var pipWebkit = typeof v.webkitSupportsPresentationMode === 'function' &&
    v.webkitSupportsPresentationMode('picture-in-picture');
  if (pipStandard && document.pictureInPictureEnabled) {
    setResult('check-pip', '対応（標準API）', 'ok');
  } else if (pipWebkit) {
    setResult('check-pip', '対応（iOS独自方式）', 'ok');
  } else {
    setResult('check-pip', '非対応', 'ng');
  }

  // 全画面
  var fsStandard = typeof v.requestFullscreen === 'function';
  var fsWebkitVideo = typeof v.webkitEnterFullscreen === 'function';
  if (fsStandard) {
    setResult('check-fullscreen', '対応（要素の全画面化が可能）', 'ok');
  } else if (fsWebkitVideo) {
    setResult('check-fullscreen', 'video専用全画面のみ（iPhone方式）', 'ok');
  } else {
    setResult('check-fullscreen', '非対応', 'ng');
  }

  // AirPlay: WebKitの独自イベントでしか判定できない
  if (typeof v.webkitPlaybackTargetAvailabilityChanged !== 'undefined' ||
      'webkitCurrentPlaybackTargetIsWireless' in v) {
    setResult('check-airplay', '判定待ち（投げ先の有無はイベントで通知される）', 'unknown');
    v.addEventListener('webkitplaybacktargetavailabilitychanged', function (e) {
      setResult('check-airplay',
        e.availability === 'available' ? '投げ先あり' : '投げ先なし（検出は可能）',
        e.availability === 'available' ? 'ok' : 'unknown');
    });
  } else {
    setResult('check-airplay', '検出不可（Apple系ブラウザ以外では判定手段なし）', 'unknown');
  }

  // playsinline
  var isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) {
    setResult('check-playsinline',
      'この端末では属性なし動画は再生時に全画面化する（下のテストで確認可能）', 'unknown');
  } else {
    setResult('check-playsinline',
      'この端末では強制全画面化は起きない（iPhone Safari特有の制限）', 'unknown');
  }
}

/* ===== 自動再生テスト ===== */
function tryAutoplay(muted) {
  return new Promise(function (resolve) {
    var testVideo = document.createElement('video');
    testVideo.muted = muted;
    testVideo.playsInline = true;
    testVideo.style.display = 'none';
    document.body.appendChild(testVideo);
    var testHls = null;
    var cleanup = function () {
      if (testHls) testHls.destroy();
      testVideo.remove();
    };
    var attempt = function () {
      testVideo.play().then(function () {
        cleanup();
        resolve(true);
      }).catch(function () {
        cleanup();
        resolve(false);
      });
    };
    if (window.Hls && Hls.isSupported()) {
      testHls = new Hls();
      testHls.loadSource(STREAMS[0].url);
      testHls.attachMedia(testVideo);
      testHls.on(Hls.Events.MANIFEST_PARSED, attempt);
      testHls.on(Hls.Events.ERROR, function () { cleanup(); resolve(false); });
    } else if (canNativeHls()) {
      testVideo.src = STREAMS[0].url;
      testVideo.addEventListener('loadedmetadata', attempt, { once: true });
      testVideo.addEventListener('error', function () { cleanup(); resolve(false); }, { once: true });
    } else {
      cleanup();
      resolve(false);
    }
    setTimeout(function () { cleanup(); resolve(false); }, 8000);
  });
}

document.getElementById('btn-autoplay-test').addEventListener('click', function () {
  setResult('check-autoplay-muted', '試行中', 'unknown pulse');
  setResult('check-autoplay-sound', '試行中', 'unknown pulse');
  tryAutoplay(true).then(function (mutedOk) {
    setResult('check-autoplay-muted',
      mutedOk ? '再生できた（許可）' : 'ブロックされた',
      mutedOk ? 'ok' : 'ng');
    return tryAutoplay(false);
  }).then(function (soundOk) {
    setResult('check-autoplay-sound',
      soundOk ? '再生できた（このページでは許可）' : 'ブロックされた（ユーザー操作が必要）',
      soundOk ? 'ok' : 'ng');
    document.getElementById('autoplay-note').textContent =
      'テスト完了。再読み込みすると、操作履歴の条件が変わり結果が変わることがある。';
  });
});

/* ===== playsinlineテスト ===== */
document.getElementById('btn-inline-test').addEventListener('click', function () {
  var testVideo = document.getElementById('inline-test-video');
  if (window.Hls && Hls.isSupported() && !canNativeHls()) {
    var tmpHls = new Hls();
    tmpHls.loadSource(STREAMS[0].url);
    tmpHls.attachMedia(testVideo);
    tmpHls.on(Hls.Events.MANIFEST_PARSED, function () {
      testVideo.play().catch(function () { /* ブロック時は無視 */ });
    });
  } else {
    testVideo.src = STREAMS[0].url;
    testVideo.play().catch(function () { /* ブロック時は無視 */ });
  }
});

/* ===== 初期化 ===== */
(function init() {
  var select = document.getElementById('stream-select');
  STREAMS.forEach(function (s, i) {
    var opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = s.name;
    select.appendChild(opt);
  });
  select.addEventListener('change', function () {
    loadStream(STREAMS[parseInt(select.value, 10)].url);
  });
  runCapabilityChecks();
  loadStream(STREAMS[0].url);
})();
