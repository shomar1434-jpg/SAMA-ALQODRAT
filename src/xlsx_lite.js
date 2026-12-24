/* =====================================================================
   قراءة وكتابة ملفات Excel (‎.xlsx) في المتصفح بلا مكتبة خارجية (الخطوة DB).
   readXlsx: أول ورقة في الملف ← مصفوفة صفوف من النصوص (فك الضغط بـ DecompressionStream الأصلية).
   writeXlsx: ورقة واحدة من اليمين إلى اليسار بصف عناوين مثبّت وعريض ← Blob (ضغط «مخزَّن» مع CRC32).
   الصيغ القديمة (‎.xls) غير مدعومة؛ يُحفظ الملف بصيغة xlsx أو CSV.
   ===================================================================== */
const enc = new TextEncoder(), dec = new TextDecoder('utf-8');
const u16 = (b, o) => b[o] | (b[o + 1] << 8), u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const xesc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

async function inflate(bytes){
  if(typeof DecompressionStream === 'undefined') throw new Error('المتصفح لا يدعم قراءة ملفات Excel؛ احفظ الملف بصيغة CSV');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
/* محتوى الأرشيف: اسم ← بايتات (عند الطلب) */
export async function unzip(buf){
  const b = new Uint8Array(buf); let e = -1;
  for(let i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) if(u32(b, i) === 0x06054b50){ e = i; break; }
  if(e < 0) throw new Error('الملف ليس ملف Excel صالحًا (xlsx)');
  const n = u16(b, e + 10); let p = u32(b, e + 16); const files = {};
  for(let k = 0; k < n; k++){
    if(u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl)), start = off + 30 + u16(b, off + 26) + u16(b, off + 28);
    files[name] = () => { const raw = b.subarray(start, start + csize); return method === 0 ? Promise.resolve(raw.slice()) : method === 8 ? inflate(raw) : Promise.reject(new Error('ضغط غير مدعوم في الملف')); };
    p += 46 + nl + xl + cl;
  }
  return files;
}
const colIdx = letters => [...letters].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
const textOf = xml => [...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');
/* أول ورقة ← صفوف نصية */
export async function readXlsx(buf){
  const Z = await unzip(buf), get = async n => Z[n] ? dec.decode(await Z[n]()) : '';
  if(!Z['xl/workbook.xml']) throw new Error('الملف ليس ملف Excel صالحًا (xlsx)');
  const sst = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]));
  const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
  const rid = (wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/) || [])[1];
  let target = rid && (rels.match(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1];
  if(target) target = target.replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/');
  if(!target || !Z[target]) target = Object.keys(Z).filter(k => /^xl\/worksheets\/sheet\d*\.xml$/.test(k)).sort()[0];
  if(!target) throw new Error('لا توجد ورقة في الملف');
  const xml = await get(target), rows = [];
  for(const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)){
    const ri = (+(rm[1].match(/\br="(\d+)"/) || [])[1] || rows.length + 1) - 1, row = [];
    let next = 0;
    for(const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
      const at = cm[1], ref = (at.match(/\br="([A-Z]+)\d+"/) || [])[1], ci = ref ? colIdx(ref) : next, t = (at.match(/\bt="(\w+)"/) || [])[1], body = cm[2] || '';
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      row[ci] = t === 's' ? (sst[+v] ?? '') : t === 'inlineStr' ? textOf(body) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v != null ? unesc(v) : '';
      next = ci + 1;
    }
    rows[ri] = Array.from(row, x => x ?? '');
  }
  return Array.from(rows, r => r || []);
}

/* ---------- الكتابة ---------- */
let CRC;
const crc32 = b => { if(!CRC){ CRC = new Uint32Array(256); for(let n = 0; n < 256; n++){ let c = n; for(let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xFFFFFFFF; for(let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zip(files){
  const parts = [], cen = []; let off = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for(const [name, data] of files){
    const nb = enc.encode(name), db = typeof data === 'string' ? enc.encode(data) : data, crc = crc32(db);
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, db.length, 4], [22, db.length, 4], [26, nb.length, 2], [28, 0, 2]]
      .forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    parts.push(new Uint8Array(h.buffer), nb, db);
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, db.length, 4], [24, db.length, 4], [28, nb.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
      .forEach(([o, v, s]) => s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    cen.push(new Uint8Array(c.buffer), nb);
    off += 30 + nb.length + db.length;
  }
  const size = cen.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, off, 4]].forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const colName = i => { let s = ''; i++; while(i > 0){ const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
/* rows: مصفوفات؛ الأرقام تُكتب أرقامًا، وغيرها نصوصًا. الصف الأول عناوين عريضة مثبّتة */
export function writeXlsx(rows, sheet = 'Sheet1'){
  const widths = [];
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = colName(ci) + (ri + 1), s = ri === 0 ? ' s="1"' : ''; widths[ci] = Math.max(widths[ci] || 8, Math.min(48, String(v ?? '').length + 2));
    return typeof v === 'number' && isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : v == null || v === '' ? '' : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`; }).join('')}</row>`).join('');
  const ws = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData></worksheet>`;
  const name = xesc(String(sheet).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ['xl/worksheets/sheet1.xml', ws]]);
}
