import { Router } from "express";
import path from "node:path";
import { readStoredFile, verifyStorageSignature } from "./storage";

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export const localStorageRouter = Router();

localStorageRouter.get("/api/storage/*", async (req, res) => {
  const relKey = (req.params as Record<string, string>)["0"];
  const expires = typeof req.query.expires === "string" ? req.query.expires : "";
  const signature = typeof req.query.signature === "string" ? req.query.signature : "";
  try {
    const key = verifyStorageSignature(relKey, expires, signature);
    const data = await readStoredFile(key);
    const type = CONTENT_TYPES[path.extname(key).toLowerCase()] || "application/octet-stream";
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Length", data.byteLength);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Disposition", type.startsWith("image/") ? "inline" : "attachment");
    res.send(data);
  } catch {
    res.status(404).json({ error: "Stored file not found." });
  }
});
