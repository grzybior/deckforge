// Minimalny ZIP (deflate, nazwy UTF-8) bez zależności; otwiera go też Eksplorator Windows.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ZipEntry { name: string; data: Buffer }
const MAX_ENTRY = 200 * 1024 * 1024;
const MAX_TOTAL = 500 * 1024 * 1024;

export function zip(entries: ZipEntry[], now = new Date()): Buffer {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'), packed = deflateRawSync(e.data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(8, 4);
    common.writeUInt16LE(time, 6); common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(e.data), 10); common.writeUInt32LE(packed.length, 14); common.writeUInt32LE(e.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(4); local.writeUInt32LE(0x04034b50);
    parts.push(local, common, name, packed);
    const head = Buffer.alloc(6); head.writeUInt32LE(0x02014b50); head.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(head, common, tail, name);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export function unzip(buf: Buffer): ZipEntry[] {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('To nie jest archiwum ZIP.');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16), total = 0;
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Uszkodzone archiwum ZIP.');
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), packed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLength = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    // Compress-Archive z Windows zapisuje ukośniki wsteczne
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength).replace(/\\/g, '/');
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (name.endsWith('/')) continue;
    total += size;
    if (size > MAX_ENTRY || total > MAX_TOTAL) throw new Error('Archiwum jest za duże.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packed);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : null;
    if (!data || data.length !== size || crc32(data) !== crc) throw new Error(`Uszkodzony plik w archiwum: ${name}`);
    out.push({ name, data });
  }
  return out;
}

/** Wypakowuje jeden plik (np. ffmpeg.exe z paczki buildów) bez rozpakowywania reszty archiwum. */
export function extractOne(buf: Buffer, match: (name: string) => boolean, max: number): Buffer | null {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('To nie jest archiwum ZIP.');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Uszkodzone archiwum ZIP.');
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), packed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLength = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength).replace(/\\/g, '/');
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (name.endsWith('/') || !match(name)) continue;
    if (size > max) throw new Error('Plik w archiwum jest za duży.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packed);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: max }) : null;
    if (!data || data.length !== size || crc32(data) !== crc) throw new Error(`Uszkodzony plik w archiwum: ${name}`);
    return data;
  }
  return null;
}
