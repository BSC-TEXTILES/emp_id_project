import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { BaseService } from "../core/base-service";
import { STORAGE_ROOT } from "../storage";
import {
  processUniversalImage,
  saveUniversalImageFiles,
  type ProcessedUniversalImage,
} from "./universal-image";
import { validateAndNormalizePhoto, photoThumbnail, type NormalizedPhoto } from "../security/image-optimizer";

export type DedupImageMatch = {
  id: number;
  imageCode: string;
  originalPath: string;
  thumbnailPath: string | null;
  webpPath: string | null;
  width: number;
  height: number;
  fileSize: number;
  mimeType: string;
  format: string;
};

/**
 * Centralized OOP service for image validation, WebP/AVIF compression,
 * SHA-256 deduplication, on-demand thumbnails, and safe derivative cleanup.
 */
export class ImageOptimizationService extends BaseService {
  async processUpload(
    input: Buffer,
    originalFileName = "image",
    options?: { maxBytes?: number },
  ): Promise<ProcessedUniversalImage & { contentHash: string }> {
    const processed = await processUniversalImage(input, originalFileName, options);
    return {
      ...processed,
      contentHash: this.computeSha256(input),
    };
  }

  async saveDerivatives(
    processed: ProcessedUniversalImage,
    moduleName = "general",
    recordId = "default",
  ): Promise<{ originalPath: string; thumbnailPath: string | null; webpPath: string | null }> {
    return saveUniversalImageFiles(processed, moduleName, recordId);
  }

  async normalizeEmployeePhoto(
    file: File | { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> },
    maxBytes?: number,
  ): Promise<NormalizedPhoto> {
    return validateAndNormalizePhoto(file, {
      maxBytes,
      maxDimension: 2000,
      jpegQuality: 85,
      webpQuality: 85,
    });
  }

  async getThumbnail(storedPath: string, source: Buffer, size: number): Promise<Buffer> {
    return photoThumbnail(storedPath, source, size);
  }

  async toAvifBuffer(source: Buffer, maxDimension = 1600, quality = 60): Promise<Buffer> {
    return sharp(source, { failOn: "none" })
      .rotate()
      .resize(maxDimension, maxDimension, { fit: "inside", withoutEnlargement: true })
      .avif({ quality, effort: 4 })
      .toBuffer();
  }

  /**
   * Safely deletes unreferenced image files from disk.
   * Never removes a file path still referenced by universal_images or employee_photos.
   */
  async safeDeleteUnreferencedFiles(relativePaths: Array<string | null | undefined>): Promise<number> {
    const unique = Array.from(new Set(relativePaths.filter((p): p is string => Boolean(p && p.trim()))));
    let removed = 0;

    for (const rel of unique) {
      const clean = rel.replace(/^[/\\]+/, "").replace(/\\/g, "/");
      const [inUniversal, inEmpPhoto] = await Promise.all([
        this.db.universalImage.count({
          where: { OR: [{ originalPath: clean }, { thumbnailPath: clean }, { webpPath: clean }], isArchived: false },
        }),
        this.db.employeePhoto.count({ where: { filePath: clean } }),
      ]);

      if (inUniversal > 0 || inEmpPhoto > 0) continue;

      const abs = path.resolve(STORAGE_ROOT, clean);
      if (!abs.startsWith(STORAGE_ROOT + path.sep)) continue;
      await fs.unlink(abs).then(() => { removed++; }).catch(() => undefined);
    }

    return removed;
  }
}

export const imageService = new ImageOptimizationService();
