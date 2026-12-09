import {readFile, readdir, writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {extname} from 'node:path';

const dest = process.argv[2];
if (!dest) throw new Error('Usage: node scripts/build-worker.mjs /path/to/worker.mjs');
const files = ['index.html','app.js','style.css','vendor/hls.min.js','vendor/hls-LICENSE.txt',
  ...(await readdir(new URL('../media/', import.meta.url))).sort().map(name => 'media/' + name)];
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8',
  '.m3u8':'application/vnd.apple.mpegurl','.mp4':'video/mp4','.m4a':'audio/mp4','.m4s':'video/iso.segment'};
const assets = Object.fromEntries(await Promise.all(files.map(async file => {
  const bytes = await readFile(new URL('../' + file, import.meta.url));
  const compressed = gzipSync(bytes, {level:9});
  const gzip = compressed.length < bytes.length;
  return ['/' + file, {type: types[extname(file)], size:bytes.length, gzip,
    data:(gzip ? compressed : bytes).toString('base64')}];
})));
const source = `const FILES = ${JSON.stringify(assets)};
` + String.raw`
export default {
  async fetch(request) {
    const pathname = new URL(request.url).pathname;
    const key = pathname === '/' ? '/index.html' : pathname;
    const file = Object.hasOwn(FILES,key) ? FILES[key] : null;
    if (!file) return new Response('Not Found', {status:404});
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {status:405, headers:{allow:'GET, HEAD'}});
    }
    const headers = new Headers({'content-type':file.type,'accept-ranges':'bytes',
      'cache-control':'public, max-age=300','x-content-type-options':'nosniff'});
    let status = 200, start = 0, end = file.size - 1;
    const range = request.method === 'GET' && request.headers.get('range');
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && (match[1] || match[2])) {
        if (match[1]) {
          start = Number(match[1]);
          if (match[2]) end = Math.min(end, Number(match[2]));
        } else {
          start = Math.max(0, file.size - Number(match[2]));
        }
        if (start > end || !Number.isSafeInteger(start)) {
          headers.set('content-range','bytes */' + file.size);
          return new Response(null,{status:416,headers});
        }
        status = 206;
        headers.set('content-range','bytes ' + start + '-' + end + '/' + file.size);
      }
    }
    headers.set('content-length',String(end - start + 1));
    if (request.method === 'HEAD') return new Response(null,{headers});
    const bytes = Uint8Array.from(atob(file.data),char => char.charCodeAt(0));
    const data = file.gzip
      ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
      : bytes;
    return new Response(status === 206 ? data.subarray(start,end + 1) : data,{status,headers});
  }
};`;
await writeFile(dest,source);
