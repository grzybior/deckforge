// Plik nagrania dopisywany paczkami; nagłówek WAV jest poprawny po każdej paczce (także po awarii).
import { mkdir, open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { RecordFormat } from '../shared/types';

const WAV_LIMIT = 0xffffffff - 44;

function wavHeader(dataBytes: number, rate: number) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataBytes, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

export function recordingName(format: RecordFormat, now: Date, n = 1) {
  const two = (v: number) => String(v).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}`;
  return `deckYT-mix-${stamp}${n > 1 ? `-${n}` : ''}.${format}`;
}

export class RecordingFile {
  private size = 0;
  private constructor(readonly path: string, private handle: FileHandle, private format: RecordFormat, private rate: number) {}

  static async create(dir: string, format: RecordFormat, rate: number, now = new Date()) {
    await mkdir(dir, { recursive: true });
    for (let n = 1; ; n++) {
      const file = path.join(dir, recordingName(format, now, n));
      const handle = await open(file, 'wx').catch((e: NodeJS.ErrnoException) => { if (e.code === 'EEXIST' && n < 100) return null; throw e; });
      if (!handle) continue;
      if (format === 'wav') await handle.write(wavHeader(0, rate), 0, 44, 0);
      return new RecordingFile(file, handle, format, rate);
    }
  }

  async append(bytes: Uint8Array) {
    const start = this.format === 'wav' ? 44 : 0;
    if (this.format === 'wav' && this.size + bytes.length > WAV_LIMIT) throw new Error('Plik WAV osiągnął limit 4 GB.');
    await this.handle.write(bytes, 0, bytes.length, start + this.size);
    this.size += bytes.length;
    if (this.format === 'wav') await this.handle.write(wavHeader(this.size, this.rate), 0, 44, 0);
  }

  close() {
    return this.handle.close();
  }
}
