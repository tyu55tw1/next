// 很小的 zip（不壓縮、只打包），備份檔用。照片本來就是 JPEG，再壓也小不了多少。
const T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8, c = 0xFFFFFFFF) { for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return c; }
const enc = new TextEncoder();

/** files: [{name, blob}] → zip Blob。onProgress(0..1) */
export async function makeZip(files, onProgress) {
  const parts = [], central = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const name = enc.encode(f.name);
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const crc = (crc32(data) ^ 0xFFFFFFFF) >>> 0;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, name, f.blob);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
    if (onProgress) onProgress((i + 1) / files.length);
  }
  const cdSize = central.reduce((s, p) => s + (p.byteLength || p.length), 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}

/** 讀 zip（只支援不壓縮的，也就是這個 App 自己做的備份檔）→ Map(name → Blob) */
export async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65558);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('這不是讀書筆記的備份檔');
  const count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('備份檔壞掉了');
    const method = cd.getUint16(p + 10, true), size = cd.getUint32(p + 20, true), nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), cmtLen = cd.getUint16(p + 32, true), lho = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    if (method !== 0) throw new Error('備份檔被壓縮過了，請用 App 匯出的原始檔');
    const lh = new DataView(await blob.slice(lho, lho + 30).arrayBuffer());
    const start = lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    out.set(name, blob.slice(start, start + size));
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

// ---- 1.1 加：讀一般的 zip（Word .docx、PowerPoint .pptx 其實都是 zip，裡面的檔案大多用 deflate 壓縮）----
// 不用第三方套件：手機有內建解壓（DecompressionStream）就用內建的，沒有就用下面自己寫的解壓。

/** 列出 zip 裡的檔案 → Map(name → {method, csize, usize, lho, flags}) */
export async function listZip(blob) {
  const tailLen = Math.min(blob.size, 65558);
  if (tailLen < 22) throw new Error('檔案壞掉了或不是這種格式');
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('檔案壞掉了或不是這種格式');
  const count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  if (cdOff + cdSize > blob.size) throw new Error('檔案壞掉了或不完整');
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map();
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('檔案壞掉了');
    const flags = cd.getUint16(p + 8, true), method = cd.getUint16(p + 10, true), csize = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), cmtLen = cd.getUint16(p + 32, true), lho = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    out.set(name, { method, csize, usize, lho, flags });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  out.blob = blob;
  return out;
}

/** 拿出 zip 裡的一個檔案（解壓好）→ Blob；沒有這個檔回 null */
export async function zipEntry(list, name, type = '') {
  const e = list.get(name);
  if (!e) return null;
  if (e.flags & 1) throw new Error('檔案有密碼保護，請先取消密碼再匯入');
  const blob = list.blob;
  const lh = new DataView(await blob.slice(e.lho, e.lho + 30).arrayBuffer());
  if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('檔案壞掉了');
  const start = e.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  const raw = blob.slice(start, start + e.csize);
  if (e.method === 0) return new Blob([raw], { type });
  if (e.method !== 8) throw new Error('檔案用了不支援的壓縮方式');
  return new Blob([await inflate(raw, e.usize)], { type });
}

let nativeInflate = null;
function hasNativeInflate() {
  if (nativeInflate === null) { try { new DecompressionStream('deflate-raw'); nativeInflate = true; } catch (e) { nativeInflate = false; } }
  return nativeInflate;
}
async function inflate(raw, usize) {
  if (hasNativeInflate()) {
    try { return new Uint8Array(await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    catch (e) { /* 內建的解不開就換自己的 */ }
  }
  return inflateRaw(new Uint8Array(await raw.arrayBuffer()), usize);
}

// 自己寫的 deflate 解壓（RFC 1951）
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function huff(lens) {
  const counts = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(lens.length);
  for (let i = 0; i < lens.length; i++) counts[lens[i]]++;
  counts[0] = 0;
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  for (let i = 0; i < lens.length; i++) if (lens[i]) symbols[offs[lens[i]]++] = i;
  return { counts, symbols };
}
let FIXED = null;
export function inflateRaw(src, usize = 0) {
  let out = new Uint8Array(Math.max(usize, src.length * 4, 1024)), op = 0;
  let ip = 0, bitbuf = 0, bitcnt = 0;
  const bad = () => { throw new Error('檔案壞掉了（解壓失敗）'); };
  const need = n => { if (op + n > out.length) { const b = new Uint8Array(Math.max(out.length * 2, op + n)); b.set(out.subarray(0, op)); out = b; } };
  const bits = n => {
    while (bitcnt < n) { if (ip >= src.length) bad(); bitbuf |= src[ip++] << bitcnt; bitcnt += 8; }
    const v = bitbuf & ((1 << n) - 1); bitbuf >>>= n; bitcnt -= n; return v;
  };
  const decode = h => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    bad();
  };
  if (!FIXED) {
    const l = new Uint8Array(288); l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
    FIXED = { lit: huff(l), dist: huff(new Uint8Array(30).fill(5)) };
  }
  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitbuf = 0; bitcnt = 0;
      if (ip + 4 > src.length) bad();
      const len = src[ip] | (src[ip + 1] << 8), nlen = src[ip + 2] | (src[ip + 3] << 8);
      ip += 4;
      if ((len ^ 0xFFFF) !== nlen || ip + len > src.length) bad();
      need(len); out.set(src.subarray(ip, ip + len), op); op += len; ip += len;
      continue;
    }
    let lit, dist;
    if (type === 1) { lit = FIXED.lit; dist = FIXED.dist; }
    else if (type === 2) {
      const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
      const cl = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) cl[CLORD[i]] = bits(3);
      const clh = huff(cl);
      const lens = new Uint8Array(hlit + hdist);
      for (let i = 0; i < hlit + hdist;) {
        const sym = decode(clh);
        if (sym < 16) lens[i++] = sym;
        else {
          let rep = 0, val = 0;
          if (sym === 16) { if (!i) bad(); val = lens[i - 1]; rep = 3 + bits(2); }
          else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          if (i + rep > hlit + hdist) bad();
          lens.fill(val, i, i + rep); i += rep;
        }
      }
      lit = huff(lens.subarray(0, hlit)); dist = huff(lens.subarray(hlit));
    } else bad();
    for (;;) {
      let sym = decode(lit);
      if (sym < 256) { need(1); out[op++] = sym; continue; }
      if (sym === 256) break;
      sym -= 257;
      if (sym >= 29) bad();
      const len = LBASE[sym] + bits(LEXT[sym]);
      const ds = decode(dist);
      if (ds >= 30) bad();
      const d = DBASE[ds] + bits(DEXT[ds]);
      if (d > op) bad();
      need(len);
      for (let k = 0; k < len; k++, op++) out[op] = out[op - d];
    }
  }
  return out.subarray(0, op);
}
