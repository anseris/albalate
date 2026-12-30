import express from "express";
import mongoose from "mongoose";
import { pipeline } from "node:stream/promises";

export const videoTypes = ["video/mp4", "video/webm"];
function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db!, {
    bucketName: "videos",
  });
}

export const uploadVideo = express.Router();
uploadVideo.post(
  "/api/videos",
  express.raw({ type: videoTypes, limit: "50mb" }),
  async (req, res) => {
    const data = req.body;
    const mp4 = req.is("video/mp4");
    if (
      !Buffer.isBuffer(data) ||
      data.length < 16 ||
      !(mp4
        ? data.toString("latin1", 4, 8) === "ftyp"
        : data.readUInt32BE(0) === 0x1a45dfa3 &&
          data.subarray(0, 256).includes("webm"))
    )
      return res.status(400).send("Formato de vídeo no válido.");
    const ext = mp4 ? "mp4" : "webm";
    const stream = bucket().openUploadStream("video." + ext);
    await pipeline([data], stream);
    res.json({ url: "/api/videos/" + stream.id + "." + ext });
  },
);

export const playVideo: express.RequestHandler = async (req, res) => {
  const match = /^([a-f0-9]{24})\.(mp4|webm)$/.exec(String(req.params.id));
  if (!match) return res.sendStatus(404);
  const id = new mongoose.Types.ObjectId(match[1]);
  const store = bucket();
  const file = await store
    .find({ _id: id, filename: "video." + match[2] })
    .next();
  if (!file) return res.sendStatus(404);
  const size = file.length;
  res.set({
    "Content-Type": "video/" + match[2],
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public,max-age=31536000,immutable",
  });
  const range = req.range(size);
  let start = 0,
    end = size;
  if (range === -1)
    return res
      .status(416)
      .set("Content-Range", "bytes */" + size)
      .end();
  if (Array.isArray(range) && range.type === "bytes" && range.length === 1) {
    start = range[0].start;
    end = range[0].end + 1;
    res
      .status(206)
      .set("Content-Range", "bytes " + start + "-" + (end - 1) + "/" + size);
  }
  res.set("Content-Length", String(end - start));
  if (req.method === "HEAD") return res.end();
  try {
    await pipeline(store.openDownloadStream(id, { start, end }), res);
  } catch (error) {
    if (!res.destroyed) throw error;
  }
};
