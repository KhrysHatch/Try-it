import { Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { YOUTUBE_CHANNEL_ID, db } from './config.js';
import { parseYouTubeFeed } from './parse.js';

/**
 * Copy the newest videos from the church channel into Firestore. Uses
 * YouTube's public RSS feed, so no API key is needed. The feed lists the
 * latest 15 uploads; older ones stay in Firestore once imported.
 */
export async function refreshVideos() {
  const channelId = YOUTUBE_CHANNEL_ID.value();
  if (!channelId) return logger.info('YOUTUBE_CHANNEL_ID not set; skipping');
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  if (!res.ok) throw new Error(`YouTube feed returned ${res.status}`);
  const videos = parseYouTubeFeed(await res.text());
  const batch = db.batch();
  for (const v of videos) {
    batch.set(db.collection('videos').doc(v.id), { ...v, publishedAt: Timestamp.fromDate(v.publishedAt) });
  }
  await batch.commit();
  logger.info(`Imported ${videos.length} videos`);
}
