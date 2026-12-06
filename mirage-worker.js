// Runs Cactus Mirage (WebAssembly) off the main thread.
// Messages in:  {type:'init'} | {type:'describe', id, rgb:Uint8Array, width, height}
// Messages out: {type:'progress', loaded, total} | {type:'ready'} | {type:'result', id, ms, data} | {type:'error', message}
importScripts('cactus.js');

let M = null;
let outPtr = 0;
const OUT_CAP = 4 << 20;
let optsPtr = 0;
const OPTIONS = JSON.stringify({
  sections: ['objects', 'text'],
  fields: ['bbox', 'score', 'mask']
});

function cstr(s) {
  const b = new TextEncoder().encode(s + '\0');
  const p = M._malloc(b.length);
  M.HEAPU8.set(b, p);
  return p;
}

async function fetchWithProgress(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load ' + url + ' (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || 21611043;
  if (!res.body || !res.body.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    postMessage({ type: 'progress', loaded: buf.length, total: buf.length });
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0, last = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (loaded - last > 400000) { last = loaded; postMessage({ type: 'progress', loaded, total }); }
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  postMessage({ type: 'progress', loaded, total: loaded });
  return out;
}

async function init() {
  M = await createCactus({});
  const cact = await fetchWithProgress('mirage-model.wasm');
  const p = M._malloc(cact.length);
  M.HEAPU8.set(cact, p);
  const r = M._cactus_load(p, BigInt(cact.length));
  if (r < 0) throw new Error(M.UTF8ToString(M._cactus_last_error()));
  if (!(M._cactus_models() & 4)) throw new Error('Model file is not Mirage');
  outPtr = M._malloc(OUT_CAP);
  optsPtr = cstr(OPTIONS);
  postMessage({ type: 'ready' });
}

function describe(msg) {
  const { rgb, width, height, id } = msg;
  const ip = M._malloc(rgb.length);
  M.HEAPU8.set(rgb, ip);
  const t = performance.now();
  const code = M._cactus_describe(ip, width, height, optsPtr, 0, 0, outPtr, OUT_CAP);
  const ms = Math.round(performance.now() - t);
  M._free(ip);
  if (code < 0) throw new Error(M.UTF8ToString(M._cactus_last_error()));
  const data = JSON.parse(M.UTF8ToString(outPtr));
  postMessage({ type: 'result', id, ms, width, height, data });
}

onmessage = async (e) => {
  try {
    if (e.data.type === 'init') await init();
    else if (e.data.type === 'describe') describe(e.data);
  } catch (err) {
    postMessage({ type: 'error', id: e.data.id, message: String(err && err.message || err) });
  }
};
