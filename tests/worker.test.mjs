import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

test('Worker serves the exact source files, proper MIME, and media byte ranges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hls-worker-'));
  try {
    const bundle = join(dir,'worker.mjs');
    execFileSync(process.execPath,['scripts/build-worker.mjs',bundle]);
    const {default:worker} = await import(pathToFileURL(bundle));
    const get = (path,init) => worker.fetch(new Request('https://hls.example'+path,init));
    for (const file of ['index.html','app.js','style.css','vendor/hls.min.js','vendor/hls-LICENSE.txt',
        ...(await readdir('media')).map(name=>'media/'+name)]) {
      const response = await get('/'+file);
      assert.equal(response.status,200,file);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(file),file);
    }
    assert.match((await get('/media/master.m3u8')).headers.get('content-type'),/mpegurl/);
    assert.equal((await get('/media/probe.m4a')).headers.get('content-type'),'audio/mp4');
    const response = await get('/media/probe.mp4',{headers:{range:'bytes=2-9'}});
    assert.equal(response.status,206);
    assert.match(response.headers.get('content-range'),/^bytes 2-9\/\d+$/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),(await readFile('media/probe.mp4')).subarray(2,10));
    assert.equal((await get('/media/probe.mp4',{headers:{range:'bytes=99999999-'}})).status,416);
    assert.equal((await get('/',{method:'HEAD'})).body,null);
    assert.equal((await get('/',{method:'POST'})).status,405);
    assert.equal((await get('/constructor')).status,404);
    assert.equal((await get('/package.json')).status,404);
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
});
