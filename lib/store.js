import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const local = !process.env.VERCEL && Boolean(process.env.EVITE_DEV);
const folder = process.env.EVITE_DATA_DIR || '.data';

async function blob() {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    throw new Error('Private Blob storage is required');
  }
  return import('@vercel/blob');
}

export async function read(key) {
  if (local) {
    try {
      return JSON.parse(await readFile(join(folder, key), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  const result = await (await blob()).get(key, { access: 'private', useCache: false });
  if (!result) return null;
  if (result.statusCode !== 200) throw new Error('Could not read private record');
  return new Response(result.stream).json();
}

export async function save(key, value) {
  if (local) {
    const target = join(folder, key);
    await mkdir(join(target, '..'), { recursive: true, mode: 0o700 });
    const temporary = target + '.' + randomUUID();
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, target);
    return;
  }
  await (await blob()).put(key, JSON.stringify(value), {
    access: 'private', allowOverwrite: true, contentType: 'application/json',
  });
}

export async function responses() {
  if (local) {
    const names = await readdir(join(folder, 'responses')).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    return Promise.all(names.filter(name => name.endsWith('.json')).map(name => read('responses/' + name)));
  }
  const storage = await blob();
  const records = [];
  let cursor;
  do {
    const page = await storage.list({ prefix: 'responses/', cursor, limit: 50 });
    records.push(...await Promise.all(page.blobs.map(item => read(item.pathname))));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return records.filter(Boolean);
}
