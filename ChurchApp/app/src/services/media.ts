import { useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../firebase';
import type { Attachment } from '../types';

/** A file chosen on this device, not yet uploaded. */
export interface PendingFile {
  type: 'image' | 'audio';
  uri: string;
  name: string;
  contentType: string;
  size?: number;
  width?: number;
  height?: number;
  /** Web only: the browser File object. */
  file?: Blob;
}

/** Large phone photos are shrunk so they load fast on older phones and small data plans. */
const MAX_PHOTO_WIDTH = 1600;

export async function pickPhotos(): Promise<PendingFile[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: 6,
    quality: 1,
  });
  if (res.canceled) return [];
  const out: PendingFile[] = [];
  for (const a of res.assets) {
    const ctx = ImageManipulator.manipulate(a.uri);
    if (a.width > MAX_PHOTO_WIDTH) ctx.resize({ width: MAX_PHOTO_WIDTH });
    const img = await (await ctx.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
    const base = (a.fileName ?? 'photo').replace(/\.[^.]+$/, '');
    out.push({ type: 'image', uri: img.uri, name: `${base}.jpg`, contentType: 'image/jpeg', width: img.width, height: img.height });
  }
  return out;
}

export async function pickAudio(): Promise<PendingFile[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', multiple: false, copyToCacheDirectory: true });
  if (res.canceled) return [];
  return res.assets.map((a) => ({
    type: 'audio' as const,
    uri: a.uri,
    name: a.name,
    contentType: a.mimeType?.startsWith('audio/') ? a.mimeType : 'audio/mpeg',
    size: a.size,
    file: a.file,
  }));
}

const safeName = (name: string) => name.replace(/[^\w.\- ]+/g, '').trim().slice(0, 80) || 'file';

/**
 * Upload files for one message to channels/{channelId}/{messageId}/…
 * (storage.rules: admins only; readable by whoever can read the room).
 */
export async function uploadAttachments(
  channelId: string,
  messageId: string,
  files: PendingFile[],
  onProgress: (fraction: number) => void,
): Promise<Attachment[]> {
  const blobs = await Promise.all(files.map(async (f) => f.file ?? (await (await fetch(f.uri)).blob())));
  const total = blobs.reduce((n, b) => n + b.size, 0) || 1;
  const done = new Array(files.length).fill(0);
  return Promise.all(
    files.map(async (f, i) => {
      const path = `channels/${channelId}/${messageId}/${i + 1}-${safeName(f.name)}`;
      const task = uploadBytesResumable(ref(storage, path), blobs[i], { contentType: f.contentType });
      task.on('state_changed', (s) => {
        done[i] = s.bytesTransferred;
        onProgress(done.reduce((a, b) => a + b, 0) / total);
      });
      await task;
      const a: Attachment = { type: f.type, path, name: f.name, contentType: f.contentType, size: blobs[i].size };
      if (f.width && f.height) Object.assign(a, { width: f.width, height: f.height });
      return a;
    }),
  );
}

const urlCache = new Map<string, string>();

/** Signed-in download URL for a stored file (the request itself is checked by storage.rules). */
export function useFileUrl(path: string) {
  const [url, setUrl] = useState<string | null>(urlCache.get(path) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (urlCache.has(path)) return setUrl(urlCache.get(path)!);
    let live = true;
    getDownloadURL(ref(storage, path))
      .then((u) => {
        urlCache.set(path, u);
        if (live) setUrl(u);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [path]);
  return { url, failed };
}
