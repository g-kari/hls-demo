'use strict';
const {chromium} = require('playwright');
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const root = resolve(__dirname, '..');
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.mp4':'video/mp4',
  '.m4a':'audio/mp4', '.m4s':'video/iso.segment', '.m3u8':'application/vnd.apple.mpegurl'};
let url;
let browser, server;
before(async () => {
  server = createServer(async (req,res) => {
    try {
      const pathname = new URL(req.url,'http://localhost').pathname;
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + sep)) throw new Error('outside test root');
      const body = await readFile(file);
      res.writeHead(200, {'content-type':types[extname(file)] || 'text/plain','cache-control':'no-store'});
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  url = 'http://127.0.0.1:' + server.address().port + '/';
  browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined, args:['--autoplay-policy=user-gesture-required']});
});
after(async () => { await browser?.close(); server?.close(); });
async function page(run, options) {
  const context = await browser.newContext(options);
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', error => errors.push(error));
  await tab.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort('blockedbyclient'));
  try { await run(tab); assert.deepEqual(errors, []); } finally { await context.close(); }
}
const wait = (tab, id, part) => tab.waitForFunction(([id, part]) => document.getElementById(id)?.textContent?.includes(part), [id,part]);
async function play(tab,id) {
  // Real user activation and the same browser play() path as the native controls.
  await tab.locator(id).click({position:{x:19,y:12}});
  if (await tab.locator(id).evaluate(el => el.paused)) {
    await tab.locator(id).focus();
    await tab.keyboard.press('Space');
  }
  await tab.waitForFunction(id => document.querySelector(id).currentTime > 0.15 && !document.querySelector(id).paused, id, {timeout:7000});
}
test('HD and low variants load; real video advances and manual ABR stays in sync across source changes', () => page(async tab => {
  await tab.goto(url);
  assert.deepEqual(await tab.locator('[id]').evaluateAll(nodes => nodes.map(n=>n.id).filter((x,i,a)=>a.indexOf(x)!==i)),[]);
  await tab.waitForFunction(()=>document.querySelector('#level-select').options.length === 2);
  await tab.selectOption('#abr-mode','manual');
  await tab.selectOption('#level-select','0');
  assert.equal(await tab.locator('#level-select').inputValue(),'0');
  await play(tab,'#video');
  await wait(tab,'stat-resolution','160 × 90');
  await tab.selectOption('#stream-select',{index:2});
  assert.equal(await tab.locator('#abr-mode').inputValue(),'manual');
  assert.equal(await tab.locator('#level-select').isDisabled(),true);
  await tab.selectOption('#stream-select',{index:0});
  await tab.waitForFunction(()=>document.querySelector('#level-select').options.length === 2);
  assert.equal(await tab.locator('#level-select').isEnabled(),true);
  assert.equal(await tab.locator('#level-select').inputValue(),'0');
  await play(tab,'#video');
  await wait(tab,'stat-resolution','160 × 90');
  await tab.selectOption('#abr-mode','auto');
  assert.equal(await tab.locator('#level-select').isDisabled(),true);
}));
test('the original audio button advances the audio-only player, with no duplicate ID exception', () => page(async tab => {
  await tab.goto(url);
  await wait(tab,'audio-engine-badge','プレイリストを取得');
  await tab.locator('#btn-audio-autoplay-test').click();
  await wait(tab,'check-audio-autoplay-click','操作後に再生できた');
  await tab.waitForFunction(()=>{const a=document.querySelector('#audio-player');return a instanceof HTMLAudioElement && a.currentTime > .15;});
  await wait(tab,'astat-state','再生中');
}));
test('three tracks appear; track switch resolves to an explicit hls.js completion event', () => page(async tab => {
  await tab.goto(url);
  await tab.waitForFunction(()=>document.querySelector('#multi-track-list').children.length === 3);
  await tab.waitForFunction(()=>document.querySelector('#multi-track-select').options.length === 3);
  await play(tab,'#multi-video');
  await wait(tab,'check-multi-default','440 Hz');
  await tab.selectOption('#multi-track-select','1');
  await wait(tab,'check-multi-switch','切替完了通知まで');
  assert.match(await tab.locator('#check-multi-switch').innerText(), /\d+ ms/);
  assert.equal(await tab.locator('#multi-track-select').inputValue(),'1');
  await tab.selectOption('#multi-track-select','2');
  await wait(tab,'check-multi-switch','切替完了通知まで');
  assert.equal(await tab.locator('#multi-track-select').inputValue(),'2');
}));
test('fresh-page rejection, clicked playback, and actual inline observation are separate', () => page(async tab => {
  await tab.goto(url);
  await wait(tab,'check-audio-autoplay-load','再生ポリシーにより拒否');
  await tab.locator('#btn-autoplay-test').click();
  await wait(tab,'check-autoplay-muted','ボタン操作後に再生できた');
  await wait(tab,'check-autoplay-sound','ボタン操作後に再生できた');
  await tab.waitForFunction(()=>!document.querySelector('.offscreen-probe'));
  await tab.locator('#btn-inline-test').click();
  await wait(tab,'check-playsinline','全画面化は観測されず');
  await tab.waitForFunction(()=>document.querySelector('#inline-probe').hidden);
}));
test('broken same-origin media and a 404 are not reported as autoplay policy or native playback', () => page(async tab => {
  await tab.route('**/media/probe.mp4', route=>route.fulfill({status:404,body:'error'}));
  await tab.route('**/media/master.m3u8', route=>route.fulfill({status:404,body:'#EXTM3U'}));
  await tab.goto(url);
  await wait(tab,'multi-track-list','取得できません');
  await wait(tab,'multi-engine-badge','配信元から取得できません');
  assert.match(await tab.locator('#check-multi-visibility').innerText(), /確認できず/);
  await tab.locator('#btn-autoplay-test').click();
  await wait(tab,'check-autoplay-sound','ポリシーは未判定');
  assert.equal(await tab.locator('#check-autoplay-sound').evaluate(el=>el.classList.contains('ng')),false);
}));
for (const width of [320,390,1365]) {
  test('No page-level overflow at '+width+' px', () => page(async tab => {
    await tab.goto(url);
    await tab.waitForFunction(()=>document.querySelector('#stream-select').options.length >= 4);
    assert.equal(await tab.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
    assert.equal(await tab.locator('#audio-player').evaluate(el=>Math.round(el.getBoundingClientRect().width) <= el.parentElement.clientWidth),true);
  },{viewport:{width,height:850}}));
}

test('ten independent audio tags: individually play one, then all; count real progress and stop', () => page(async tab => {
  await tab.goto(url);
  assert.equal(await tab.locator('#audio-lab-list audio').count(),10);
  await play(tab,'#audio-lab-list li:first-child audio');
  await wait(tab,'audio-lab-count','ピーク 1');
  await tab.locator('#audio-lab-play').click();
  await wait(tab,'audio-lab-outcome','再生開始 10 / 10');
  await wait(tab,'audio-lab-count','ピーク 10');
  await tab.locator('#audio-lab-stop').click();
  await wait(tab,'audio-lab-outcome','すべて停止');
  assert.equal(await tab.locator('#audio-lab-list audio').evaluateAll(items=>items.filter(e=>!e.paused).length),0);
  assert.match(await tab.locator('#audio-lab-count').innerText(), /進んだ: 0 .*ピーク 10/);
}));
test('ten HLS instances actually progress; switching mode disposes the old elements', () => page(async tab => {
  await tab.goto(url);
  await tab.selectOption('#audio-lab-source','hls');
  await tab.waitForFunction(()=>Array.from(document.querySelectorAll('#audio-lab-list .badge')).every(el=>el.textContent.startsWith('hls.js：')));
  assert.equal(await tab.locator('#audio-lab-list audio').count(),10);
  await tab.locator('#audio-lab-play').click();
  await wait(tab,'audio-lab-outcome','再生開始 10 / 10');
  await wait(tab,'audio-lab-count','ピーク 10');
  const old = await tab.locator('#audio-lab-list audio').first().elementHandle();
  await tab.selectOption('#audio-lab-source','direct');
  assert.equal(await old.evaluate(el=>el.paused && !el.isConnected && !el.hasAttribute('src')),true);
  await wait(tab,'audio-lab-count','ピーク 0');
}));
test('ten-audio report separates policy refusal from unsupported media', () => page(async tab => {
  await tab.addInitScript(()=>{
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      if (this.getAttribute('aria-label') === '音声プレイヤー 3') {
        return Promise.reject(new DOMException('forced browser test','NotAllowedError'));
      }
      if (this.getAttribute('aria-label') === '音声プレイヤー 7') {
        return Promise.reject(new DOMException('forced media test','NotSupportedError'));
      }
      return original.call(this);
    };
  });
  await tab.goto(url);
  await tab.locator('#audio-lab-play').click();
  await wait(tab,'audio-lab-outcome','再生開始 8 / 10、ポリシー拒否 1、その他の失敗・未判定 1');
}));
