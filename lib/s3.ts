import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Private bucket: nothing is public, the player gets short-lived signed links.
const s3 = new S3Client({ region: process.env.AWS_REGION });
const Bucket = process.env.VIDEO_BUCKET!;
const EXPIRES = 3600;

const key = (code: string) => `videos/${code}.mp4`;

export async function hasVideo(code: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket, Key: key(code) }));
    return true;
  } catch {
    return false;
  }
}

export async function putVideo(code: string, body: Buffer): Promise<void> {
  await s3.send(new PutObjectCommand({ Bucket, Key: key(code), Body: body, ContentType: "video/mp4" }));
}

export async function deleteVideo(code: string): Promise<void> {
  await s3.send(new DeleteObjectCommand({ Bucket, Key: key(code) }));
}

/** Signed link for playback. S3 answers Range requests itself, so seeking works. */
export function playUrl(code: string): Promise<string> {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key(code) }), { expiresIn: EXPIRES });
}

/** Signed link the browser uploads a file to directly (the file never passes through the server). */
export function uploadUrl(code: string): Promise<string> {
  return getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: key(code), ContentType: "video/mp4" }), {
    expiresIn: 900,
  });
}
