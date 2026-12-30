export function isVideo(url?: string) {
  return !!url && /\.(mp4|webm)$/i.test(url.split(/[?#]/)[0]);
}
