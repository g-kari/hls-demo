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
var displayedLevelIndex = -1; // LEVEL_SWITCHED で確定した「実際に再生中のレベル」
var manualLevelIndex = 0; // 手動固定で選んだレベル（ストリーム切替をまたいで保持）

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
  displayedLevelIndex = -1;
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
    hls.on(Hls.Events.LEVEL_SWITCHED, function (event, data) {
      // 実際に再生へ反映されたレベルはこのイベントの data.level が正
      if (data && typeof data.level === 'number') displayedLevelIndex = data.level;
      updateStats();
    });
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
  var abrMode = document.getElementById('abr-mode');
  levelSelect.innerHTML = '';
  if (!hls || !hls.levels || hls.levels.length === 0) {
    levelSelect.disabled = true;
    return;
  }
  hls.levels.forEach(function (level, i) {
    var opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = (level.height ? level.height + 'p' : '音声のみ') +
      ' / ' + Math.round(level.bitrate / 1000) + ' kbps';
    levelSelect.appendChild(opt);
  });
  var manual = abrMode.value === 'manual';
  // ストリーム切替直後でも、手動モードなら選択欄を有効な状態に戻す
  // （以前は loadStream で disabled にしたまま再有効化されなかった）
  levelSelect.disabled = !manual;
  if (manual) {
    if (manualLevelIndex < 0 || manualLevelIndex >= hls.levels.length) {
      manualLevelIndex = 0;
    }
    levelSelect.value = String(manualLevelIndex);
    // 切替先ストリームにも手動固定を即座に適用する
    hls.currentLevel = manualLevelIndex;
  }
}

document.getElementById('abr-mode').addEventListener('change', function (e) {
  var manual = e.target.value === 'manual';
  var levelSelect = document.getElementById('level-select');
  var hasLevels = !!(hls && hls.levels && hls.levels.length > 0);
  levelSelect.disabled = !manual || engine !== 'hlsjs' || !hasLevels;
  if (hls) {
    if (manual && hasLevels) {
      var idx = parseInt(levelSelect.value, 10);
      if (isNaN(idx)) idx = manualLevelIndex;
      if (idx >= 0 && idx < hls.levels.length) {
        manualLevelIndex = idx;
        hls.currentLevel = idx;
      }
    } else if (!manual) {
      hls.currentLevel = -1; // 自動
    }
  }
  updateStats();
});

document.getElementById('level-select').addEventListener('change', function (e) {
  manualLevelIndex = parseInt(e.target.value, 10);
  if (hls && document.getElementById('abr-mode').value === 'manual') {
    hls.currentLevel = manualLevelIndex;
  }
  updateStats();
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
    // hls.currentLevel は「要求したレベル」で自動時は -1 になるため、
    // 表示は LEVEL_SWITCHED で確定した実レベル（なければ読み込み中レベル）を使う
    var idx = displayedLevelIndex;
    if (idx < 0) idx = hls.loadLevel;
    if (idx >= 0 && hls.levels && hls.levels[idx]) {
      levelEl.textContent = '#' + idx + '（' + hls.levels.length + 'レベル中・' +
        (document.getElementById('abr-mode').value === 'manual' ? '手動固定' : '自動選択') + '）';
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

/* ===== 音声のみHLS =====
   検証済みストリーム（2026-12-09に実リクエストで確認）:
   - いずれもプレイリスト 200、Origin付きリクエストで
     Access-Control-Allow-Origin: * を確認。AACセグメントも 206/200 + CORS を確認。
   - 既定の音声のみストリームは Elephants Dream の音声レンディション単体
     （AACセグメントが個別ファイルのメディアプレイリスト）。
     BipBop gear0 は単一AACファイルへのバイトレンジ方式で、環境によって
     hls.js の変換（特にワーカー経由）が詰まることがあるため、読み込みが
     進まない場合はワーカーなしで自動再試行する。
   - BipBop 音声のみバリアントはマスター内の gear0（CODECS="mp4a.40.2"のみ、映像なし）。 */
var AUDIO_STREAMS = [
  {
    name: 'Elephants Dream 音声レンディション単体（AAC / 音声のみ）',
    url: 'https://cdn.theoplayer.com/video/elephants-dream/en/chunklist_w370587926_b160000_ao_slen_t64RW5nbGlzaA==.m3u8',
    master: false
  },
  {
    name: 'BipBop 音声のみバリアント（AAC-LC / バイトレンジ方式）',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/gear0/prog_index.m3u8',
    master: false
  },
  {
    name: 'BipBop マスター（EXT-X-MEDIA 音声グループ切替つき）',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8',
    master: true
  }
];

var audioEl = document.getElementById('audio');
var audioHls = null;
var audioEngine = 'none'; // 'native' | 'hlsjs' | 'none'

function destroyAudioHls() {
  if (audioHls) {
    audioHls.destroy();
    audioHls = null;
  }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: '音声のみHLSデモ',
      artist: 'HLSクライアント制限デモ',
      album: '検証用サンプルストリーム'
    });
  } catch (e) { /* メタデータ設定失敗時は無視 */ }
}

function populateAudioTracks() {
  var trackSelect = document.getElementById('audio-track-select');
  trackSelect.innerHTML = '';
  if (!audioHls || !audioHls.audioTracks || audioHls.audioTracks.length === 0) {
    trackSelect.disabled = true;
    var opt = document.createElement('option');
    opt.textContent = '切替対象なし';
    trackSelect.appendChild(opt);
    return;
  }
  audioHls.audioTracks.forEach(function (track, i) {
    var o = document.createElement('option');
    o.value = String(i);
    o.textContent = track.name + (track.lang ? '（' + track.lang + '）' : '');
    trackSelect.appendChild(o);
  });
  trackSelect.value = String(audioHls.audioTrack);
  trackSelect.disabled = false;
}

var pendingAudioTrackIndex = -1; // 切替直後、実測表示へ即時反映するための保留中インデックス
var audioRetryUsed = false;
var audioWatchdog = null;

function loadAudioStream(index) {
  audioRetryUsed = false;
  startAudioStream(index, true);
}

function startAudioStream(index, useWorker) {
  var stream = AUDIO_STREAMS[index];
  destroyAudioHls();
  if (audioWatchdog) {
    clearTimeout(audioWatchdog);
    audioWatchdog = null;
  }
  pendingAudioTrackIndex = -1;
  var badge = document.getElementById('audio-engine-badge');
  var trackSelect = document.getElementById('audio-track-select');
  trackSelect.innerHTML = '';
  trackSelect.disabled = true;

  if (window.Hls && Hls.isSupported()) {
    audioEngine = 'hlsjs';
    audioHls = new Hls({ enableWorker: useWorker });
    audioHls.loadSource(stream.url);
    audioHls.attachMedia(audioEl);
    audioHls.on(Hls.Events.MANIFEST_PARSED, function () {
      badge.textContent = '再生方式: hls.js（MSE）';
      badge.className = 'badge live';
      populateAudioTracks();
      updateAudioStats();
    });
    audioHls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function () { populateAudioTracks(); });
    audioHls.on(Hls.Events.AUDIO_TRACK_SWITCHED, function () {
      pendingAudioTrackIndex = -1;
      populateAudioTracks();
      updateAudioStats();
    });
    audioHls.on(Hls.Events.FRAG_BUFFERED, function () { updateAudioStats(); });
    audioHls.on(Hls.Events.ERROR, function (event, data) {
      if (data && data.fatal) {
        if (!audioRetryUsed && useWorker) {
          // ワーカー経由の変換で詰まった場合はワーカーなしで一度だけ作り直す
          audioRetryUsed = true;
          badge.textContent = '読み込みに失敗したため、ワーカーなしで再試行中';
          badge.className = 'badge';
          startAudioStream(index, false);
          return;
        }
        badge.textContent = 'エラー: ' + data.type + ' / ' + data.details;
        badge.className = 'badge';
      }
    });
    // 番犬: 一定時間たってもデータが一切届かない場合はワーカーなしで再試行する
    // （以前はこのまま無言で止まり、再生ボタンも実測も動かなかった）
    audioWatchdog = setTimeout(function () {
      if (audioEngine !== 'hlsjs' || !audioHls) return;
      if (audioEl.readyState === 0 && audioEl.buffered.length === 0) {
        if (!audioRetryUsed && useWorker) {
          audioRetryUsed = true;
          badge.textContent = 'データが届かないため、ワーカーなしで再試行中';
          badge.className = 'badge';
          startAudioStream(index, false);
        } else {
          badge.textContent = 'このストリームはこの環境では読み込めなかった';
          badge.className = 'badge';
        }
      }
    }, 8000);
  } else if (canNativeHls()) {
    audioEngine = 'native';
    audioEl.src = stream.url;
    audioEl.load();
    badge.textContent = '再生方式: ネイティブ（ブラウザ内蔵）';
    badge.className = 'badge live';
  } else {
    audioEngine = 'none';
    badge.textContent = 'このブラウザではHLSを再生できません';
    badge.className = 'badge';
  }
  document.getElementById('astat-engine').textContent =
    audioEngine === 'hlsjs' ? 'hls.js（MSE）' : audioEngine === 'native' ? 'ネイティブ' : '再生不可';
}

document.getElementById('audio-track-select').addEventListener('change', function (e) {
  var idx = parseInt(e.target.value, 10);
  if (audioHls) {
    pendingAudioTrackIndex = idx;
    audioHls.audioTrack = idx;
  }
  // 切替完了イベントを待たず、実測表示へ即時に反映する
  var tracks = (audioHls && audioHls.audioTracks) || [];
  var t = tracks[idx];
  if (t) {
    document.getElementById('astat-track').textContent = t.name + '（切替中）';
    if (t.bitrate) {
      document.getElementById('astat-bitrate').textContent = fmtBitrate(t.bitrate);
    }
  }
  updateAudioStats();
});

audioEl.addEventListener('play', setupMediaSession);

function updateAudioStats() {
  var trackEl = document.getElementById('astat-track');
  var bitrateEl = document.getElementById('astat-bitrate');
  var latencyEl = document.getElementById('astat-latency');

  if (audioEngine === 'hlsjs' && audioHls) {
    var tracks = audioHls.audioTracks || [];
    // 切替直後は保留中インデックスを優先し、表示が古いトラックに残らないようにする
    var currentIndex = pendingAudioTrackIndex >= 0 ? pendingAudioTrackIndex : audioHls.audioTrack;
    var current = tracks[currentIndex];
    if (current) {
      trackEl.textContent = current.name;
    } else if (audioHls.levels && audioHls.levels.length > 0) {
      trackEl.textContent = '単一トラック（音声のみ）';
    } else {
      trackEl.textContent = '-';
    }
    // 音声のみバリアント単体では levels、グループ再生時は audioTracks 側にビットレートがある
    var br = 0;
    if (current && current.bitrate) br = current.bitrate;
    if (!br && audioHls.levels && audioHls.levels[audioHls.loadLevel]) {
      br = audioHls.levels[audioHls.loadLevel].bitrate;
    }
    if (br) {
      bitrateEl.textContent = fmtBitrate(br);
    } else if (audioHls.bandwidthEstimate) {
      bitrateEl.textContent = fmtBitrate(audioHls.bandwidthEstimate) + '（実測推定）';
    } else {
      bitrateEl.textContent = '-';
    }
    latencyEl.textContent = (audioHls.liveSyncPosition != null && isFinite(audioHls.latency))
      ? audioHls.latency.toFixed(1) + ' 秒' : '-（VOD）';
  } else if (audioEngine === 'native') {
    trackEl.textContent = '取得不可（ネイティブ再生）';
    bitrateEl.textContent = '取得不可';
    latencyEl.textContent = '取得不可';
  }

  var bufferText = '-';
  try {
    if (audioEl.buffered.length > 0) {
      for (var i = 0; i < audioEl.buffered.length; i++) {
        if (audioEl.currentTime >= audioEl.buffered.start(i) && audioEl.currentTime <= audioEl.buffered.end(i)) {
          bufferText = (audioEl.buffered.end(i) - audioEl.currentTime).toFixed(1) + ' 秒';
          break;
        }
      }
    }
  } catch (e) { /* buffered取得失敗時は '-' のまま */ }
  document.getElementById('astat-buffer').textContent = bufferText;
  document.getElementById('astat-state').textContent =
    audioEl.paused ? '停止中' : '再生中（' + audioEl.playbackRate + 'x）';
}

setInterval(updateAudioStats, 500);

/* ===== 音声コーデック判定 ===== */
function codecResult(nativeType, mseType) {
  var a = document.createElement('audio');
  var native = a.canPlayType(nativeType);
  var mseOk = null;
  if (typeof window.MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function' && mseType) {
    mseOk = MediaSource.isTypeSupported(mseType);
  }
  return { native: native, mse: mseOk };
}

function codecText(r) {
  var nativeText = r.native === 'probably' ? '直接再生: 対応（probably）'
    : r.native === 'maybe' ? '直接再生: たぶん対応（maybe）' : '直接再生: 非対応';
  var mseText = r.mse === null ? 'MSE: 判定不可' : r.mse ? 'MSE: 対応' : 'MSE: 非対応';
  return { text: nativeText + ' / ' + mseText, ok: r.native !== '' || r.mse === true };
}

function runAudioCodecChecks() {
  var defs = [
    ['check-codec-aaclc', 'audio/mp4; codecs="mp4a.40.2"', 'audio/mp4; codecs="mp4a.40.2"'],
    ['check-codec-heaac', 'audio/mp4; codecs="mp4a.40.5"', 'audio/mp4; codecs="mp4a.40.5"'],
    ['check-codec-mp3', 'audio/mpeg', 'audio/mp4; codecs="mp4a.40.34"'],
    ['check-codec-dolby', 'audio/mp4; codecs="ec-3"', 'audio/mp4; codecs="ec-3"'],
    ['check-codec-opus', 'audio/mp4; codecs="opus"', 'audio/mp4; codecs="opus"'],
    ['check-codec-flac', 'audio/mp4; codecs="flac"', 'audio/mp4; codecs="flac"']
  ];
  defs.forEach(function (d) {
    var r = codecText(codecResult(d[1], d[2]));
    setResult(d[0], r.text, r.ok ? 'ok' : 'ng');
  });
  // AC-3単体も結果に含めるため、Dolby行はEC-3優先で判定し注記は文面側に任せる
  var ms = 'mediaSession' in navigator;
  setResult('check-mediasession',
    ms ? '対応（再生時にメタデータを設定する）' : '非対応',
    ms ? 'ok' : 'ng');
}

/* ===== 音声の自動再生テスト（読み込み直後） ===== */
function tryAudioAutoplayOnLoad() {
  setResult('check-audio-autoplay-load', '試行中', 'unknown pulse');
  var testAudio = document.createElement('audio');
  testAudio.style.display = 'none';
  document.body.appendChild(testAudio);
  var testHls = null;
  var done = false;
  var finish = function (ok) {
    if (done) return;
    done = true;
    try { testAudio.pause(); } catch (e) { /* noop */ }
    if (testHls) testHls.destroy();
    testAudio.remove();
    setResult('check-audio-autoplay-load',
      ok ? '再生できた（この環境では許可）' : 'ブロックされた（ユーザー操作が必要）',
      ok ? 'ok' : 'ng');
  };
  var attempt = function () {
    testAudio.play().then(function () { finish(true); }).catch(function () { finish(false); });
  };
  if (window.Hls && Hls.isSupported()) {
    testHls = new Hls();
    testHls.loadSource(AUDIO_STREAMS[0].url);
    testHls.attachMedia(testAudio);
    testHls.on(Hls.Events.MANIFEST_PARSED, attempt);
    testHls.on(Hls.Events.ERROR, function () { finish(false); });
  } else if (canNativeHls()) {
    testAudio.src = AUDIO_STREAMS[0].url;
    testAudio.addEventListener('loadedmetadata', attempt, { once: true });
    testAudio.addEventListener('error', function () { finish(false); }, { once: true });
  } else {
    finish(false);
  }
  setTimeout(function () { finish(false); }, 8000);
}

document.getElementById('btn-audio-autoplay-test').addEventListener('click', function () {
  setResult('check-audio-autoplay-click', '試行中', 'unknown pulse');
  // play() の Promise は、データ未到達だと解決も拒否もされないことがあるため、
  // タイムアウトと競合させて「試行中」のまま止まらないようにする
  var settled = false;
  var timer = setTimeout(function () {
    if (settled) return;
    settled = true;
    setResult('check-audio-autoplay-click',
      '再生開始の応答がなかった（データ未到達か、再生がブロックされた可能性）', 'ng');
  }, 5000);
  var p = audioEl.play();
  if (p && typeof p.then === 'function') {
    p.then(function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setResult('check-audio-autoplay-click', '再生できた（操作をきっかけに許可）', 'ok');
      document.getElementById('audio-autoplay-note').textContent =
        'テスト完了。操作をきっかけにした再生は、表示直後の自動再生より許可されやすい。';
    }).catch(function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setResult('check-audio-autoplay-click', 'ブロックされた', 'ng');
    });
  } else {
    settled = true;
    clearTimeout(timer);
    setResult('check-audio-autoplay-click', '再生を開始した', 'ok');
  }
});

/* ===== 多数音声トラックのデモ =====
   検証済みストリーム（2026-12-09に実リクエストで確認）:
   THEOplayer公開 Elephants Dream。マスター 200 + CORS *、
   音声レンディションのプレイリスト 200 + CORS *、AACセグメント 200。
   音声グループ "aac" に3トラック（en DEFAULT / es AUTOSELECT / en コメンタリー）。 */
var MULTI_URL = 'https://cdn.theoplayer.com/video/elephants-dream/playlist.m3u8';
var multiEl = document.getElementById('multi-audio');
var multiHls = null;
var switchStartedAt = 0;
var switchWaiting = false;
var switchPending = false;

multiEl.addEventListener('waiting', function () {
  if (switchPending) switchWaiting = true;
});
multiEl.addEventListener('playing', function () {
  finishSwitchMeasurement();
});

function finishSwitchMeasurement() {
  if (!switchPending) return;
  switchPending = false;
  var elapsed = Math.round(performance.now() - switchStartedAt);
  setResult('check-multi-switch',
    '切替反映まで約 ' + elapsed + ' ms（再バッファ: ' + (switchWaiting ? 'あり' : 'なし') + '）',
    'ok');
}

function populateMultiTracks() {
  var select = document.getElementById('multi-track-select');
  if (!multiHls) return;
  var tracks = multiHls.audioTracks || [];
  select.innerHTML = '';
  tracks.forEach(function (track, i) {
    var o = document.createElement('option');
    o.value = String(i);
    o.textContent = track.name + (track.lang ? '（' + track.lang + '）' : '');
    select.appendChild(o);
  });
  if (tracks.length > 0) {
    var cur = multiHls.audioTrack;
    select.value = String(cur >= 0 && cur < tracks.length ? cur : 0);
  }
  // 選択肢が1つだけなら切り替える意味がないので disabled のままにする
  select.disabled = tracks.length < 2;
}

function renderManifestTrackList() {
  var list = document.getElementById('multi-track-list');
  fetch(MULTI_URL).then(function (res) { return res.text(); }).then(function (text) {
    var items = [];
    text.split('\n').forEach(function (line) {
      if (line.indexOf('#EXT-X-MEDIA:') !== 0) return;
      if (!/TYPE=AUDIO/.test(line)) return;
      function attr(name) {
        var m = line.match(new RegExp(name + '="([^"]*)"'));
        return m ? m[1] : null;
      }
      var name = attr('NAME') || '(名前なし)';
      var lang = attr('LANGUAGE') || '-';
      var def = /DEFAULT=YES/.test(line) ? 'YES' : 'NO';
      var auto = /AUTOSELECT=YES/.test(line) ? 'YES' : 'NO';
      items.push(name + ' — LANGUAGE=' + lang + ' / DEFAULT=' + def + ' / AUTOSELECT=' + auto);
    });
    list.innerHTML = '';
    if (items.length === 0) {
      var li0 = document.createElement('li');
      li0.textContent = '音声トラックが見つからなかった';
      list.appendChild(li0);
      return;
    }
    items.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = t;
      list.appendChild(li);
    });
  }).catch(function () {
    list.innerHTML = '';
    var li = document.createElement('li');
    li.textContent = 'マニフェストの取得に失敗した';
    list.appendChild(li);
  });
}

var multiDefaultChecked = false;

function runMultiChecks() {
  // デフォルトトラックの選ばれ方（hls.jsの初期選択を実測、判定は初回のみ）
  if (!multiDefaultChecked && multiHls && multiHls.audioTracks && multiHls.audioTracks.length > 0) {
    multiDefaultChecked = true;
    var tracks = multiHls.audioTracks;
    var initial = tracks[multiHls.audioTrack];
    var defaultTrack = null;
    tracks.forEach(function (t) { if (t.default) defaultTrack = t; });
    var langs = (navigator.languages && navigator.languages.length)
      ? navigator.languages : [navigator.language];
    var langMatch = null;
    tracks.forEach(function (t) {
      if (langMatch || !t.lang) return;
      for (var i = 0; i < langs.length; i++) {
        if (t.lang.toLowerCase() === String(langs[i]).toLowerCase().split('-')[0] && t.autoselect) {
          langMatch = t;
          break;
        }
      }
    });
    var reason = '理由は特定できず';
    if (initial && defaultTrack && initial === defaultTrack) {
      reason = 'DEFAULT=YESのトラックがそのまま選ばれた';
    } else if (initial && langMatch && initial === langMatch) {
      reason = '端末の言語（' + langs[0] + '）と一致するAUTOSELECTトラックが選ばれた';
    }
    setResult('check-multi-default',
      '初期選択: ' + (initial ? initial.name : '不明') + '。' + reason +
      '（端末の言語設定: ' + langs.join(', ') + '）',
      'ok');
  } else if (!multiHls && canNativeHls()) {
    setResult('check-multi-default',
      'ネイティブ再生では初期選択トラックをJavaScriptから取得できない（OS側が決定）', 'unknown');
  }

  // 見え方: hls.js の列挙可否と、メディア要素の audioTracks API 有無
  var viaHls = (multiHls && multiHls.audioTracks) ? multiHls.audioTracks.length : 0;
  var elemTracks = ('audioTracks' in multiEl && multiEl.audioTracks)
    ? multiEl.audioTracks.length : null;
  if (viaHls > 0) {
    setResult('check-multi-visibility',
      'hls.js経由: ' + viaHls + '件を列挙・切替可能' +
      (elemTracks !== null ? ' / audio要素のaudioTracks: ' + elemTracks + '件' : ' / audio要素のaudioTracks: なし'),
      'ok');
  } else if (elemTracks !== null && elemTracks > 0) {
    setResult('check-multi-visibility',
      'audio要素のaudioTracksで ' + elemTracks + ' 件見える（ブラウザ独自）', 'ok');
  } else {
    setResult('check-multi-visibility',
      'JavaScriptからは一覧を取得できない（ネイティブ再生。切替はOSの音声メニュー側）', 'unknown');
  }
}

function loadMultiStream() {
  var badge = document.getElementById('multi-engine-badge');
  var select = document.getElementById('multi-track-select');
  if (window.Hls && Hls.isSupported()) {
    multiHls = new Hls({ enableWorker: true });
    multiHls.loadSource(MULTI_URL);
    multiHls.attachMedia(multiEl);
    multiHls.on(Hls.Events.MANIFEST_PARSED, function () {
      badge.textContent = '再生方式: hls.js（MSE）';
      badge.className = 'badge live';
      // この時点では hls.audioTracks（グループ内トラック）はまだ空。
      // 一覧は AUDIO_TRACKS_UPDATED で初めて揃うため、ここでは埋めない。
    });
    multiHls.on(Hls.Events.AUDIO_TRACKS_UPDATED, function () {
      populateMultiTracks();
      runMultiChecks();
    });
    multiHls.on(Hls.Events.AUDIO_TRACK_SWITCHED, function () {
      populateMultiTracks();
      // 再生が止まらず waiting/playing が来ない切替でも、反映時点で計測を確定する
      finishSwitchMeasurement();
    });
    multiHls.on(Hls.Events.ERROR, function (event, data) {
      if (data && data.fatal) {
        badge.textContent = 'エラー: ' + data.type + ' / ' + data.details;
        badge.className = 'badge';
      }
    });
  } else if (canNativeHls()) {
    multiEl.src = MULTI_URL;
    badge.textContent = '再生方式: ネイティブ（切替はOSの音声メニュー側）';
    badge.className = 'badge live';
    multiEl.addEventListener('loadedmetadata', function () { runMultiChecks(); }, { once: true });
  } else {
    badge.textContent = 'このブラウザではHLSを再生できません';
    badge.className = 'badge';
  }
  renderManifestTrackList();
}

document.getElementById('multi-track-select').addEventListener('change', function (e) {
  if (!multiHls) return;
  switchStartedAt = performance.now();
  switchWaiting = false;
  switchPending = true;
  setResult('check-multi-switch', '切替中', 'unknown pulse');
  multiHls.audioTrack = parseInt(e.target.value, 10);
  if (multiEl.paused) {
    // 停止中は playing が来ないため、AUDIO_TRACK_SWITCHED でも確定しなければ打ち切る
    setTimeout(function () {
      if (!switchPending) return;
      switchPending = false;
      var elapsed = Math.round(performance.now() - switchStartedAt);
      setResult('check-multi-switch',
        '停止中のため反映時間は未計測（再生開始後に切替が反映される。経過 ' + elapsed + ' ms時点）',
        'unknown');
    }, 4000);
  }
});

function initAudio() {
  var select = document.getElementById('audio-stream-select');
  AUDIO_STREAMS.forEach(function (s, i) {
    var opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = s.name;
    select.appendChild(opt);
  });
  select.addEventListener('change', function () {
    loadAudioStream(parseInt(select.value, 10));
  });
  runAudioCodecChecks();
  loadAudioStream(0);
  tryAudioAutoplayOnLoad();
}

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
  initAudio();
  loadMultiStream();
})();
