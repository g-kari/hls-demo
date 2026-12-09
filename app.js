'use strict';

const $ = (id) => document.getElementById(id);
const SAMPLE_VIDEO = 'media/master.m3u8';
const SAMPLE_AUDIO = 'media/audio-440.m3u8';
const PROBE = 'media/probe.mp4';
const HLS_TYPE = 'application/vnd.apple.mpegurl';
const STREAMS = [
  ['内蔵テスト映像（fMP4 / 2レベル）', SAMPLE_VIDEO],
  ['Apple BipBop 16:9（TS / 多ビットレート / 字幕）', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8'],
  ['Apple BipBop Advanced（fMP4）', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'],
  ['Mux Big Buck Bunny（TS / 多ビットレート）', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'],
  ['Unified Streaming Tears of Steel（fMP4）', 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8']
];
const AUDIO_STREAMS = [
  ['内蔵テスト音声（AAC-LC / 440 Hz）', SAMPLE_AUDIO],
  ['Elephants Dream 英語音声（AAC）', 'https://cdn.theoplayer.com/video/elephants-dream/en/chunklist_w370587926_b160000_ao_slen_t64RW5nbGlzaA==.m3u8'],
  ['Apple BipBop 音声のみ（AAC-LC / バイトレンジ）', 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/gear0/prog_index.m3u8']
];

function setResult(id, text, state = 'unknown') {
  $(id).textContent = text;
  $(id).className = 'result ' + state;
}

function setOptions(select, entries, placeholder = '取得待ち') {
  select.replaceChildren(...(entries.length ? entries : [['', placeholder]]).map(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }));
}

function mediaSource() {
  return window.ManagedMediaSource || window.MediaSource || window.WebKitMediaSource;
}

function nativeSupport(el) {
  return el.canPlayType(HLS_TYPE) || el.canPlayType('application/x-mpegURL');
}

function hlsSupport() {
  return !!window.Hls?.isSupported();
}

function engineLabel(engine) {
  return { hlsjs: 'hls.js', native: 'ネイティブ', none: '利用不可' }[engine];
}

function bitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return '—';
  return bps < 1e6 ? Math.round(bps / 1000) + ' kbps' : (bps / 1e6).toFixed(2) + ' Mbps';
}

function stateOf(el, status) {
  if (status === 'error') return '再生エラー';
  if (status === 'loading' && el.readyState < 1) return '読み込み中';
  if (el.ended) return '再生終了';
  if (el.paused) return el.currentTime ? '一時停止' : '再生待ち';
  if (el.seeking) return 'シーク中';
  if (el.readyState < 3) return 'バッファ待ち';
  return '再生中（' + el.playbackRate + '×）';
}

function buffered(el) {
  for (let i = 0; i < el.buffered.length; i++) {
    if (el.buffered.start(i) <= el.currentTime && el.currentTime <= el.buffered.end(i)) {
      return (el.buffered.end(i) - el.currentTime).toFixed(1) + ' 秒';
    }
  }
  return el.readyState ? '0.0 秒' : '—';
}

function latency(hls) {
  return Number.isFinite(hls?.liveSyncPosition) && Number.isFinite(hls.latency)
    ? hls.latency.toFixed(1) + ' 秒' : '—';
}

function mediaError(el) {
  return ({
    1: '読み込みを中断しました',
    2: '配信元からデータを取得できません',
    3: '映像・音声をデコードできません',
    4: '形式に非対応、または配信元から取得できません'
  })[el.error?.code] || 'メディアの読み込みに失敗しました';
}

function playbackError(error) {
  if (error?.name === 'NotAllowedError') return ['ブラウザの再生ポリシーにより拒否', 'ng'];
  if (error?.name === 'AbortError') return ['読み込み・再生が中断されました', 'unknown'];
  if (error?.name === 'TimeoutError') return ['時間内に再生できず、許可の有無は未判定', 'unknown'];
  if (error?.name === 'NotSupportedError') return ['形式に非対応、または取得に失敗（ポリシーは未判定）', 'unknown'];
  return ['再生に失敗（ポリシーは未判定）', 'unknown'];
}

// Keep numeric IDs and callbacks local to the active source.
function createPlayer(el, badge, hooks = {}) {
  let hls = null;
  let engine = 'none';
  let status = 'idle';
  let generation = 0;
  let mediaListeners;
  let deadline;
  const api = { el, get hls() { return hls; }, get engine() { return engine; },
    get status() { return status; }, get generation() { return generation; }, load, unload };
  function display(next, detail) {
    if (next !== 'loading') clearTimeout(deadline);
    status = next;
    badge.className = 'badge ' + (next === 'ready' ? 'live' : next === 'error' ? 'error' : '');
    badge.textContent = engineLabel(engine) + '：' + detail;
    hooks.state?.(api);
  }
  function unload() {
    generation++;
    clearTimeout(deadline);
    mediaListeners?.abort();
    hls?.destroy();
    hls = null;
    el.pause();
    el.removeAttribute('src');
    el.load();
    engine = 'none';
    status = 'idle';
  }
  function load(url, preferred = 'auto') {
    unload();
    const current = generation;
    mediaListeners = new AbortController();
    const canHls = hlsSupport();
    const canNative = !!nativeSupport(el);
    engine = preferred === 'native' ? (canNative ? 'native' : 'none')
      : preferred === 'hlsjs' ? (canHls ? 'hlsjs' : 'none')
        : canHls ? 'hlsjs' : canNative ? 'native' : 'none';
    hooks.reset?.(api);
    if (engine === 'none') {
      display('error', window.Hls ? 'この再生方式をブラウザが申告していません' : 'hls.jsを読み込めず、内蔵HLSも利用できません');
      return;
    }
    const sourceIsCurrent = () => current === generation;
    const listen = (event, fn) => el.addEventListener(event, () => {
      if (sourceIsCurrent()) fn();
    }, {signal: mediaListeners.signal});
    display('loading', '読み込み中…');
    deadline = setTimeout(() => {
      if (sourceIsCurrent() && status === 'loading') display('error', '読み込みがタイムアウトしました。別のサンプルか再読み込みを試してください');
    }, 15000);
    listen('loadedmetadata', () => {
      if (status !== 'error') display('ready', 'メディアを読み込みました');
    });
    listen('playing', () => display('ready', '再生開始を確認'));
    listen('error', () => {
      if (el.error) display('error', mediaError(el));
    });
    if (engine === 'native') {
      el.src = url;
      return;
    }

    try {
      const instance = new Hls({ enableWorker: hooks.enableWorker?.(url) ?? true });
      hls = instance;
      const event = (name, fn) => {
        if (Hls.Events[name]) instance.on(Hls.Events[name], (_event, data) => {
          if (sourceIsCurrent()) fn(data);
        });
      };
      event('MANIFEST_PARSED', () => {
        if (status === 'loading') display('ready', 'プレイリストを取得。再生ボタンで確認');
        hooks.manifest?.(api);
      });
      event('ERROR', (data) => {
        if (data?.fatal) {
          display('error', (data.type === 'networkError' ? '配信元から取得できません' : '読み込み・再生に失敗しました') +
            (data.details ? '（' + data.details + '）' : ''));
          instance.stopLoad();
        }
      });
      for (const [eventName, callback] of Object.entries(hooks.events || {})) {
        event(eventName, (data) => callback(api, data));
      }
      instance.attachMedia(el);
      instance.loadSource(url);
    } catch {
      display('error', 'hls.jsを開始できませんでした');
    }
  }
  return api;
}

const videoEl = $('video');
const audioEl = $('audio-player');
const multiEl = $('multi-video');
const levelSelect = $('level-select');
const abrMode = $('abr-mode');
let displayedLevel = -1;
let manualLevel = null;

function displayLevels(player) {
  const levels = player.hls?.levels || [];
  const usable = levels.length > 1 && player.status !== 'error';
  abrMode.disabled = !usable;
  levelSelect.disabled = !usable || abrMode.value !== 'manual';
  const active = displayedLevel;
  setOptions(levelSelect, levels.map((level, i) => [String(i), (level.height ? level.height + 'p' : '音声のみ') +
    ' / ' + bitrate(level.bitrate)]), player.engine === 'native' ? 'ブラウザが選択' : '取得待ち');
  if (levels.length && abrMode.value === 'manual') {
    const matched = manualLevel && levels.findIndex(l => l.height === manualLevel.height && l.bitrate === manualLevel.bitrate);
    const sameHeight = manualLevel?.height && levels.findIndex(l => l.height === manualLevel.height);
    const next = [matched,sameHeight,active,0].find(index => Number.isInteger(index) && index >= 0 && levels[index]);
    levelSelect.value = String(next);
  } else if (levels[active]) {
    levelSelect.value = String(active);
  }
}

const video = createPlayer(videoEl, $('engine-badge'), {
  reset(player) { displayedLevel = -1; displayLevels(player); updateVideoStats(player); },
  manifest(player) {
    displayLevels(player);
    if (abrMode.value === 'manual' && !levelSelect.disabled) {
      player.hls.currentLevel = Number(levelSelect.value);
    }
  },
  state(player) { if (player.status === 'error') displayLevels(player); updateVideoStats(player); },
  events: { LEVEL_SWITCHED(player, data) {
    if (Number.isInteger(data.level)) displayedLevel = data.level;
    if (abrMode.value === 'auto' && data.level >= 0) levelSelect.value = String(data.level);
    updateVideoStats(player);
  } }
});

abrMode.addEventListener('change', () => {
  if (abrMode.disabled || !video.hls) return;
  levelSelect.disabled = abrMode.value !== 'manual';
  const selected = Number(levelSelect.value);
  if (abrMode.value === 'auto') {
    video.hls.currentLevel = -1;
  } else if (levelSelect.value !== '' && video.hls.levels[selected]) {
    manualLevel = video.hls.levels[selected];
    video.hls.currentLevel = selected;
  }
});
levelSelect.addEventListener('change', () => {
  if (video.hls && !levelSelect.disabled && levelSelect.value !== '' && video.hls.levels[Number(levelSelect.value)]) {
    manualLevel = video.hls.levels[Number(levelSelect.value)];
    video.hls.currentLevel = Number(levelSelect.value);
  }
});

function updateVideoStats(player) {
  const hls = player.status === 'error' ? null : player.hls;
  const level = hls?.levels?.[displayedLevel];
  const quality = videoEl.getVideoPlaybackQuality?.();
  $('stat-engine').textContent = engineLabel(player.engine);
  $('stat-level').textContent = level ? (displayedLevel + 1) + ' / ' + hls.levels.length : '—';
  $('stat-bitrate').textContent = bitrate(level?.bitrate);
  $('stat-bandwidth').textContent = videoEl.readyState ? bitrate(hls?.bandwidthEstimate) : '—';
  $('stat-latency').textContent = latency(hls);
  $('stat-resolution').textContent = videoEl.videoWidth ? videoEl.videoWidth + ' × ' + videoEl.videoHeight : '—';
  $('stat-buffer').textContent = buffered(videoEl);
  $('stat-dropped').textContent = quality?.totalVideoFrames
    ? quality.droppedVideoFrames + ' / ' + quality.totalVideoFrames + ' フレーム' : '—';
  $('stat-state').textContent = stateOf(videoEl, player.status);
}

const audio = createPlayer(audioEl, $('audio-engine-badge'), {
  reset: updateAudioStats, state: updateAudioStats,
  // This packed AAC byte-range sample had issues in the worker transmux path.
  enableWorker: (url) => !url.includes('/bipbop_16x9/gear0/')
});
function updateAudioStats(player) {
  $('astat-engine').textContent = engineLabel(player.engine);
  const level = player.hls?.levels?.[player.hls.currentLevel] || player.hls?.levels?.[player.hls.loadLevel];
  $('astat-bitrate').textContent = player.status === 'error' ? '—' : bitrate(level?.bitrate);
  $('astat-buffer').textContent = buffered(audioEl);
  $('astat-latency').textContent = player.status === 'error' ? '—' : latency(player.hls);
  $('astat-state').textContent = stateOf(audioEl, player.status);
}
audioEl.addEventListener('playing', () => {
  if ('mediaSession' in navigator && typeof MediaMetadata === 'function') {
    navigator.mediaSession.metadata = new MediaMetadata({title: $('audio-stream-select').selectedOptions[0]?.textContent || 'HLS音声デモ'});
  }
});

function checkCapabilities() {
  $('ua-string').textContent = navigator.userAgent;
  const native = nativeSupport(videoEl);
  setResult('check-native-hls', native ? 'ブラウザ申告: ' + native + '（再生未確認）' : '対応の申告なし', native ? 'ok' : 'unknown');
  const source = mediaSource();
  setResult('check-mse', source ? source.name : 'APIなし', source ? 'ok' : 'unknown');
  setResult('check-hlsjs', !window.Hls ? 'ライブラリ未読込' : hlsSupport() ? '初期化条件を満たす' : '初期化条件を満たさない', hlsSupport() ? 'ok' : 'unknown');
  const fmp4 = source?.isTypeSupported?.('video/mp4; codecs="avc1.42c01e,mp4a.40.2"');
  setResult('check-fmp4', fmp4 ? 'H.264＋AACのfMP4を申告（実再生は別）' : 'この組み合わせを申告せず', fmp4 ? 'ok' : 'unknown');
  for (const [id, codecs] of [
    ['aaclc', ['mp4a.40.2']], ['heaac', ['mp4a.40.5', 'mp4a.40.29']],
    ['mp3', ['mp4a.40.34']], ['dolby', ['ac-3', 'ec-3']], ['opus', ['opus']], ['flac', ['fLaC']]
  ]) {
    const results = codecs.map((codec) => {
      const type = 'audio/mp4; codecs="' + codec + '"';
      const direct = audioEl.canPlayType(id === 'mp3' ? 'audio/mpeg' : type);
      const mse = source?.isTypeSupported?.(type);
      return [codecs.length > 1 ? codec + ': ' : '', direct, mse];
    });
    setResult('check-codec-' + id, results.map(([prefix, direct, mse]) => prefix + '直接 ' +
      (direct || '申告なし') + ' / MSE ' + (mse === undefined ? '判定不可' : mse ? '対応' : '非対応')).join(' ｜ '),
    results.some(([, direct, mse]) => direct || mse) ? 'ok' : 'unknown');
  }
  setResult('check-mediasession', 'mediaSession' in navigator ? 'APIあり（実際のOS表示は未確認）' : 'APIなし');
  $('playback-engine').querySelector('[value="native"]').disabled = !native;
  $('playback-engine').querySelector('[value="hlsjs"]').disabled = !hlsSupport();
}

async function checkDRM(id, systems, init, legacy) {
  if (!window.isSecureContext) return setResult(id, 'HTTPSが必要：未判定');
  if (typeof navigator.requestMediaKeySystemAccess === 'function') {
    const config = {
      initDataTypes: init,
      audioCapabilities: [{contentType: 'audio/mp4; codecs="mp4a.40.2"'}],
      videoCapabilities: [{contentType: 'video/mp4; codecs="avc1.42c01e"'}]
    };
    for (const system of systems) {
      try {
        await navigator.requestMediaKeySystemAccess(system, [config]);
        setResult(id, 'EMEで構成を受理（ライセンス・再生は未検証）', 'ok');
        return;
      } catch { /* Other key-system identifiers may still work. */ }
    }
  }
  if (legacy) {
    try {
      if (window.WebKitMediaKeys?.isTypeSupported?.('com.apple.fps.1_0', 'video/mp4')) {
        setResult(id, '旧WebKit APIで構成を申告（再生未検証）', 'ok');
        return;
      }
    } catch { /* No confirmed legacy result. */ }
  }
  setResult(id, typeof navigator.requestMediaKeySystemAccess === 'function'
    ? '試した構成は利用不可（DRM再生の可否は未確認）' : '標準EMEを利用できず未判定');
}

function checkDisplay() {
  const pip = typeof videoEl.requestPictureInPicture === 'function' && document.pictureInPictureEnabled;
  const webkitPip = videoEl.webkitSupportsPresentationMode?.('picture-in-picture');
  setResult('check-pip', pip ? '標準APIあり（実行未確認）' : webkitPip ? 'WebKit APIが対応を申告' : '利用できるAPIを確認できず', pip || webkitPip ? 'ok' : 'unknown');
  const fs = document.fullscreenEnabled && typeof videoEl.requestFullscreen === 'function';
  const videoFs = typeof videoEl.webkitEnterFullscreen === 'function';
  setResult('check-fullscreen', fs ? '要素の全画面APIが有効（実行未確認）' :
    videoFs ? 'video専用の全画面APIあり（実行未確認）' : '利用できるAPIを確認できず', fs || videoFs ? 'ok' : 'unknown');
  if ('webkitCurrentPlaybackTargetIsWireless' in videoEl || typeof videoEl.webkitShowPlaybackTargetPicker === 'function') {
    setResult('check-airplay', 'AirPlayイベント待ち（投げ先の有無は未判定）');
    videoEl.addEventListener('webkitplaybacktargetavailabilitychanged', (event) => {
      setResult('check-airplay', event.availability === 'available' ? '投げ先あり（接続は未検証）' :
        event.availability === 'not-available' ? '投げ先が見つからない' : '未判定', event.availability === 'available' ? 'ok' : 'unknown');
    });
  } else {
    setResult('check-airplay', 'このブラウザからは検出不可');
  }
  setResult('check-playsinline', '未計測：下のボタンで確認');
}

function playWithTimeout(el, ms = 8000) {
  let timeout;
  // play() runs synchronously here so click tests retain the browser's user activation.
  try {
    return Promise.race([Promise.resolve(el.play()), new Promise((_resolve, reject) => {
      timeout = setTimeout(() => reject(new DOMException('Playback timeout', 'TimeoutError')), ms);
    })]).finally(() => clearTimeout(timeout));
  } catch (err) {
    return Promise.reject(err);
  }
}

async function probePlayback(id, {muted, audioOnly = false, requireUntouched = false}) {
  const el = document.createElement(audioOnly ? 'audio' : 'video');
  el.className = 'offscreen-probe';
  el.setAttribute('aria-hidden', 'true');
  el.muted = muted;
  el.playsInline = true;
  el.src = audioOnly ? 'media/probe.m4a' : PROBE;
  document.body.append(el);
  const interactedAtStart = navigator.userActivation?.hasBeenActive;
  try {
    await playWithTimeout(el);
    if (requireUntouched && navigator.userActivation?.hasBeenActive) {
      setResult(id, '計測前に操作があったため、自動再生は未判定');
    } else {
      setResult(id, requireUntouched ? (interactedAtStart === undefined ? '再生成功（操作履歴は確認不可）' : '未操作で再生できた') : 'ボタン操作後に再生できた', 'ok');
    }
  } catch (error) {
    setResult(id, ...playbackError(error));
  } finally {
    el.pause();
    el.removeAttribute('src');
    el.load();
    el.remove();
  }
}

$('btn-autoplay-test').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  setResult('check-autoplay-muted', '試行中…');
  setResult('check-autoplay-sound', '試行中…');
  await Promise.all([
    probePlayback('check-autoplay-muted', { muted:true }),
    probePlayback('check-autoplay-sound', { muted:false })
  ]);
  button.disabled = false;
});

$('btn-audio-autoplay-test').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const generation = audio.generation;
  setResult('check-audio-autoplay-click', '試行中…');
  try {
    if (audio.status === 'error') throw new DOMException('Unavailable', 'NotSupportedError');
    await playWithTimeout(audioEl);
    if (generation === audio.generation) setResult('check-audio-autoplay-click', '操作後に再生できた', 'ok');
  } catch (error) {
    if (generation === audio.generation) setResult('check-audio-autoplay-click', ...playbackError(error));
  } finally {
    button.disabled = false;
  }
});

const inlineEl = $('inline-test-video');
let inlineSession;
let inlineObservation;
function stopInline() {
  inlineSession?.abort();
  clearTimeout(inlineObservation);
  inlineEl.pause();
  inlineEl.removeAttribute('src');
  inlineEl.load();
  $('inline-probe').hidden = true;
}
$('btn-inline-close').addEventListener('click', stopInline);
$('btn-inline-test').addEventListener('click', async () => {
  stopInline();
  const signal = (inlineSession = new AbortController()).signal;
  let entered = false;
  let manual = false;
  const noteFullscreen = () => {
    if (!manual && (inlineEl.webkitDisplayingFullscreen || inlineEl.webkitPresentationMode === 'fullscreen' ||
       document.fullscreenElement === inlineEl)) {
      entered = true;
      setResult('check-playsinline', '属性なしで再生開始時に全画面へ移行', 'ok');
    }
  };
  inlineEl.addEventListener('webkitbeginfullscreen', () => {
    if (!manual) {
      entered = true;
      setResult('check-playsinline', '属性なしで再生開始時に全画面へ移行', 'ok');
    }
  }, {signal});
  inlineEl.addEventListener('webkitpresentationmodechanged', noteFullscreen, {signal});
  document.addEventListener('fullscreenchange', noteFullscreen, {signal});
  inlineEl.addEventListener('ended', stopInline, {once:true, signal});
  $('inline-probe').hidden = false;
  inlineEl.src = PROBE;
  setResult('check-playsinline', '属性なしで試行中…');
  try {
    await playWithTimeout(inlineEl);
    if (signal.aborted) return;
    noteFullscreen();
    inlineObservation = setTimeout(() => {
      if (!entered) setResult('check-playsinline', '属性なしの試行で、再生開始時の全画面化は観測されず', 'ok');
      manual = true;
    }, 400);
  } catch (error) {
    if (!signal.aborted) {
      setResult('check-playsinline', ...playbackError(error));
      stopInline();
    }
  }
});

const multiSelect = $('multi-track-select');
let initialTrack;
let switchProbe;
let switchTimer;
function trackLabel(track) { return (track.name || '名称なし') + (track.lang ? '（' + track.lang + '）' : ''); }
function renderTracks(player) {
  const tracks = player.hls?.audioTracks || [];
  setOptions(multiSelect, tracks.map((track, index) => [String(index), trackLabel(track)]), '切替一覧なし');
  multiSelect.disabled = tracks.length < 2 || player.status === 'error';
  if (tracks[player.hls?.audioTrack]) multiSelect.value = String(player.hls.audioTrack);
  if (player.engine === 'hlsjs' && player.status !== 'error') {
    setResult('check-multi-visibility', tracks.length ? 'hls.js が ' + tracks.length + ' トラックを列挙' : 'トラック一覧の取得待ち', tracks.length ? 'ok' : 'unknown');
  } else if (player.engine === 'native') {
    const count = multiEl.audioTracks?.length;
    setResult('check-multi-visibility', count ? '内蔵プレイヤーが ' + count + ' 件を公開（切替は標準コントロール）' : 'このページでは内蔵再生の一覧を取得できず');
  } else {
    setResult('check-multi-visibility', '読み込み・再生経路を確認できず');
  }
}
function endSwitch(message, state) {
  clearTimeout(switchTimer);
  switchProbe = null;
  setResult('check-multi-switch', message, state);
}
const multi = createPlayer(multiEl, $('multi-engine-badge'), {
  reset(player) {
    initialTrack = undefined;
    endSwitch('未実行');
    setResult('check-multi-default', '初期トラックの通知待ち');
    renderTracks(player);
  },
  manifest: renderTracks,
  state(player) {
    if (player.status === 'error') {
      endSwitch('再生エラーのため未計測');
      if (initialTrack === undefined) setResult('check-multi-default', '再生エラーのため未確認');
    }
    renderTracks(player);
  },
  events: {
    AUDIO_TRACKS_UPDATED: renderTracks,
    AUDIO_TRACK_SWITCHED(player, {id}) {
      const track = player.hls.audioTracks[id];
      if (!track) return;
      if (!initialTrack && !switchProbe) {
        initialTrack = track;
        setResult('check-multi-default', '最初の切替完了通知: ' + trackLabel(track) +
          (track.default ? ' / マニフェストの DEFAULT=YES' : ''), 'ok');
      }
      if (switchProbe && switchProbe.id === id) {
        const elapsed = Math.round(performance.now() - switchProbe.start);
        endSwitch(switchProbe.paused ? '切替完了通知あり（再生停止中のため時間は未計測）' :
          '切替完了通知まで ' + elapsed + ' ms / 待機イベント ' + (switchProbe.waiting ? 'あり' : 'なし'), 'ok');
      }
      renderTracks(player);
    }
  }
});
multiEl.addEventListener('loadedmetadata', () => {
  if (multi.engine !== 'native') return;
  const tracks = multiEl.audioTracks;
  const first = tracks && Array.from(tracks).find((track) => track.enabled);
  setResult('check-multi-default', first ? '内蔵プレイヤーの選択: ' + (first.label || first.language || '名称なし') :
    '内蔵プレイヤーの初期選択は取得できず', first ? 'ok' : 'unknown');
  renderTracks(multi);
});
multiEl.addEventListener('waiting', () => { if (switchProbe) switchProbe.waiting = true; });
multiSelect.addEventListener('change', () => {
  if (!multi.hls || multiSelect.disabled || multiSelect.value === '') return;
  const id = Number(multiSelect.value);
  if (!multi.hls.audioTracks[id] || id === multi.hls.audioTrack) return;
  endSwitch('切替通知を待っています…');
  switchProbe = {id, start:performance.now(), waiting:false, paused:multiEl.paused};
  switchTimer = setTimeout(() => endSwitch('時間内に切替完了通知を確認できず'), 8000);
  multi.hls.audioTrack = id;
});

async function renderManifest() {
  try {
    const res = await fetch(SAMPLE_VIDEO, {signal: AbortSignal.timeout(8000)});
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const manifest = await res.text();
    if (!manifest.trimStart().startsWith('#EXTM3U')) throw new Error('HLS playlist expected');
    const rows = manifest.split(/\r?\n/).filter((line) => /^#EXT-X-MEDIA:TYPE=AUDIO,/.test(line)).map((line) => {
      const attr = (name) => line.match(new RegExp('(?:^|[,:])' + name + '=(?:"([^"]*)"|([^,]*))'))?.slice(1).find((item) => item !== undefined);
      return (attr('NAME') || '名称なし') + ' / LANGUAGE=' + (attr('LANGUAGE') || '—') +
        ' / DEFAULT=' + (attr('DEFAULT') || 'NO') + ' / AUTOSELECT=' + (attr('AUTOSELECT') || 'NO');
    });
    setManifestRows(rows.length ? rows : ['音声トラックは記載されていません']);
  } catch {
    setManifestRows(['プレイリストを取得できません']);
  }
}
function setManifestRows(rows) {
  $('multi-track-list').replaceChildren(...rows.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
}

function setupStreamSelector(id, streams, player, engineSelect) {
  const select = $(id);
  setOptions(select, streams.map(([name, url]) => [url, name]));
  const load = () => {
    if (player === audio) setResult('check-audio-autoplay-click', '未実行');
    player.load(select.value, engineSelect?.value);
  };
  select.addEventListener('change', load);
  engineSelect?.addEventListener('change', load);
  return load;
}

checkCapabilities();
checkDisplay();
void checkDRM('check-widevine', ['com.widevine.alpha'], ['cenc']);
void checkDRM('check-playready', ['com.microsoft.playready.recommendation', 'com.microsoft.playready'], ['cenc']);
void checkDRM('check-fairplay', ['com.apple.fps'], ['sinf', 'skd'], true);
setupStreamSelector('stream-select', STREAMS, video, $('playback-engine'))();
setupStreamSelector('audio-stream-select', AUDIO_STREAMS, audio)();
multi.load(SAMPLE_VIDEO);
void renderManifest();
// Test an actual audio-containing file without waiting on anyone else's CDN.
setResult('check-audio-autoplay-load', '試行中…');
void probePlayback('check-audio-autoplay-load', { muted:false, audioOnly:true, requireUntouched:true });
setInterval(() => { updateVideoStats(video); updateAudioStats(audio); }, 500);

(() => {
  const host = $('audio-lab-list');
  const source = $('audio-lab-source');
  const playAll = $('audio-lab-play');
  const output = $('audio-lab-outcome');
  const count = $('audio-lab-count');
  const directURL = 'media/parallel-audio.m4a';
  let slots = [];
  let batch = 0;
  let peak = 0;

  function status(slot, label) {
    if (slot.state.textContent !== label) slot.state.textContent = label;
  }

  function measure() {
    // Compare playheads on successive ticks; not just how many play() calls resolved.
    let moving = 0;
    for (const slot of slots) {
      const el = slot.el;
      const progressed = el.currentTime > slot.previous + 0.005;
      if (progressed && !el.paused && !el.seeking && !el.ended) moving++;
      slot.previous = el.currentTime;
      if (!el.error && !slot.failure && !slot.stopped && (!slot.player || slot.player.status !== 'error')) {
        if (el.ended) status(slot,'再生終了');
        else if (!el.paused && !el.seeking && (progressed || el.readyState >= 3)) status(slot,'再生中');
        else if (!el.paused && !el.seeking) status(slot,'バッファ待ち');
        else if (el.paused && el.currentTime > 0) status(slot,'一時停止');
        else if (el.readyState >= 1) status(slot,'再生待ち');
      }
      const pos = el.currentTime.toFixed(1) + ' 秒';
      if (slot.time.textContent !== pos) slot.time.textContent = pos;
    }
    peak = Math.max(peak,moving);
    const message = '同時に進んだ: ' + moving + ' / 10（ピーク ' + peak + '）';
    if (count.textContent !== message) count.textContent = message;
  }

  function reset() {
    batch++;
    playAll.disabled = false;
    peak = 0;
    slots.forEach(({el,player}) => {
      if (player) player.unload();
      else {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    });
    host.replaceChildren();
    slots = [];
    for (let i = 1; i <= 10; i++) {
      const li = document.createElement('li');
      const heading = document.createElement('p');
      const title = document.createElement('strong');
      title.textContent = 'プレイヤー ' + i;
      const time = document.createElement('span');
      time.className = 'lab-time';
      time.textContent = '0.0 秒';
      heading.append(title,time);
      const el = document.createElement('audio');
      el.controls = true;
      el.preload = 'none';
      el.setAttribute('aria-label','音声プレイヤー ' + i);
      const state = document.createElement('span');
      state.className = 'note lab-state';
      state.textContent = '未読み込み';
      const engine = document.createElement('span');
      engine.className = 'badge';
      li.append(heading, el, state, engine);
      host.append(li);
      const slot = {el,state,engine,time,previous:0,player:null,failure:false,stopped:false};
      slots.push(slot);
      el.addEventListener('play', () => { slot.failure=false; slot.stopped=false; status(slot,'再生開始待ち'); });
      el.addEventListener('error', () => status(slot,mediaError(el)));
      if (source.value === 'hls') {
        slot.player = createPlayer(el,engine,{
          state(player) {
            if (player.status === 'error') status(slot,'読み込み・再生に失敗');
            if (player.status === 'loading') status(slot,'読み込み中');
            if (player.status === 'ready' && el.paused) status(slot,'再生待ち');
          }
        });
        slot.player.load(SAMPLE_AUDIO);
      } else {
        engine.textContent = 'AAC直再生';
        el.src = directURL;
      }
    }
    output.textContent = '一斉再生：未実行';
    measure();
  }

  source.addEventListener('change', reset);
  $('audio-lab-stop').addEventListener('click', () => {
    batch++;
    for (const slot of slots) {
      slot.stopped=true;
      slot.el.pause();
      if (slot.el.readyState) slot.el.currentTime = 0;
      if (!slot.el.error && (!slot.player || slot.player.status !== 'error')) status(slot,'停止');
    }
    playAll.disabled = false;
    output.textContent = 'すべて停止（ピークは保持）';
    measure();
  });
  playAll.addEventListener('click', async () => {
    const current = ++batch;
    peak = 0;
    playAll.disabled = true;
    output.textContent = '10個に同時に再生を要求しました…';
    const results = await Promise.all(slots.map(async slot => {
      try {
        slot.failure = false;
        slot.stopped = false;
        if (slot.el.ended) slot.el.currentTime = 0;
        if (slot.player?.status === 'error') throw new DOMException('Unavailable','NotSupportedError');
        await playWithTimeout(slot.el);
        return 'ok';
      } catch (error) {
        if (batch === current) {
          slot.failure=true;
          status(slot,playbackError(error)[0]);
        }
        return error?.name === 'NotAllowedError' ? 'policy' : 'unknown';
      }
    }));
    if (batch !== current) return;
    const total = kind => results.filter(result => result === kind).length;
    output.textContent = '再生開始 ' + total('ok') + ' / 10、ポリシー拒否 ' + total('policy') +
      '、その他の失敗・未判定 ' + total('unknown');
    playAll.disabled = false;
  });
  reset();
  setInterval(measure,250);
})();
