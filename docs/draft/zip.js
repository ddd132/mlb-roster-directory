const text = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let bits = index;
  for (let i = 0; i < 8; i++) bits = (bits >>> 1) ^ (bits & 1 ? 0xedb88320 : 0);
  return bits;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

// The game store already uses single-member GZIP. ZIP can reuse its DEFLATE stream and checksum.
function gzipPayload(buffer) {
  const bytes = new Uint8Array(buffer);
  const data = new DataView(buffer);
  if (bytes.length < 18 || bytes[0] !== 31 || bytes[1] !== 139 || bytes[2] !== 8 || bytes[3] & 0xe0) {
    throw new Error("戰報的壓縮資料有誤。");
  }
  const flags = bytes[3], footer = bytes.length - 8;
  let start = 10;
  if (flags & 4) start += 2 + data.getUint16(start, true);
  for (const flag of [8, 16]) {
    if (!(flags & flag)) continue;
    const end = bytes.indexOf(0, start);
    start = end < 0 ? footer : end + 1;
  }
  if (flags & 2) start += 2;
  if (start >= footer) throw new Error("戰報的壓縮資料有誤。");
  return { bytes: bytes.subarray(start, footer), size: data.getUint32(footer + 4, true),
    crc: data.getUint32(footer, true), method: 8 };
}

export function makeZip(date = new Date()) {
  const body = [], directory = [];
  let offset = 0, directorySize = 0;
  const dosDate = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const u16 = (data, offset, value) => data.setUint16(offset, value, true);
  const u32 = (data, offset, value) => data.setUint32(offset, value, true);

  function add(name, content) {
    const filename = text.encode(name);
    const plain = typeof content === "string" ? text.encode(content) : null;
    const { bytes, size, crc, method } = plain ? { bytes: plain, size: plain.length, crc: crc32(plain), method: 0 }
      : gzipPayload(content.gzip);
    const local = new DataView(new ArrayBuffer(30));
    const central = new DataView(new ArrayBuffer(46));
    u32(local, 0, 0x04034b50);
    u32(central, 0, 0x02014b50);
    u16(central, 4, 20);
    for (const [header, start] of [[local, 4], [central, 6]]) {
      u16(header, start, 20);
      u16(header, start + 2, 0x0800); // UTF-8 filenames.
      u16(header, start + 4, method);
      u16(header, start + 6, dosTime);
      u16(header, start + 8, dosDate);
      u32(header, start + 10, crc);
      u32(header, start + 14, bytes.length);
      u32(header, start + 18, size);
      u16(header, start + 22, filename.length);
    }
    u32(central, 42, offset);
    body.push(local.buffer, filename, bytes);
    directory.push(central.buffer, filename);
    offset += local.byteLength + filename.length + bytes.length;
    directorySize += central.byteLength + filename.length;
  }

  return { add, blob() {
    const count = directory.length / 2;
    if (offset + directorySize >= 0xffffffff || count >= 0xffff) throw new Error("結果檔太大，無法打包成 ZIP。");
    const end = new DataView(new ArrayBuffer(22));
    u32(end, 0, 0x06054b50);
    u16(end, 8, count);
    u16(end, 10, count);
    u32(end, 12, directorySize);
    u32(end, 16, offset);
    return new Blob([...body, ...directory, end.buffer], { type: "application/zip" });
  } };
}
