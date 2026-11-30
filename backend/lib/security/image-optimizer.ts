/**
 * Enterprise Image Optimization for Profile Photos
 * Generates optimized versions (thumbnails, WebP) for employee photos.
 */

import sharp from "sharp";
import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import { STORAGE_ROOT } from "../storage";

export interface OptimizedImage {
  original: { buffer: Buffer; width: number; height: number; format: string };
  thumbnail: { buffer: Buffer; width: number; height: number; format: string; path: string };
  webp: { buffer: Buffer; width: number; height: number; format: string; path: string };
  avatar: { buffer: Buffer; width: number; height: number; format: string; path: string };
  metadata: {
    originalWidth: number;
    originalHeight: number;
    originalFormat: string;
    originalSize: number;
  };
}

export interface ImageOptimizationOptions {
  thumbnailSize?: number; // max dimension
  avatarSize?: number; // square crop size
  webpQuality?: number; // 1-100
  jpegQuality?: number; // 1-100
  pngQuality?: number; // 0-9 (compression level)
  maxOriginalDimension?: number; // resize if larger
}

/**
 * Optimizes an uploaded image for use as employee profile photo.
 * Generates multiple variants: thumbnail, WebP, and avatar (square crop).
 */
export async function optimizeProfilePhoto(
  buffer: Buffer,
  options: ImageOptimizationOptions = {},
): Promise<OptimizedImage> {
  const {
    thumbnailSize = 300,
    avatarSize = 128,
    webpQuality = 80,
    jpegQuality = 85,
    pngQuality = 8,
    maxOriginalDimension = 2000,
  } = options;

  // Get original metadata
  const originalImage = sharp(buffer);
  const metadata = await originalImage.metadata();
  const originalWidth = metadata.width ?? 0;
  const originalHeight = metadata.height ?? 0;
  const originalFormat = metadata.format ?? "unknown";
  const originalSize = buffer.length;

  // Resize original if too large
  let workingBuffer = buffer;
  if (originalWidth > maxOriginalDimension || originalHeight > maxOriginalDimension) {
    workingBuffer = await originalImage
      .resize(maxOriginalDimension, maxOriginalDimension, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .toBuffer();
  }

  // 1. Generate thumbnail (maintains aspect ratio, max dimension)
  const thumbnailBuffer = await sharp(workingBuffer)
    .resize(thumbnailSize, thumbnailSize, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: jpegQuality, progressive: true })
    .toBuffer();

  // 2. Generate WebP version (full size, optimized)
  const webpBuffer = await sharp(workingBuffer)
    .webp({ quality: webpQuality, effort: 4 })
    .toBuffer();

  // 3. Generate avatar (square crop, centered on face if possible)
  const avatarBuffer = await sharp(workingBuffer)
    .resize(avatarSize, avatarSize, {
      fit: "cover",
      position: sharp.strategy.entropy, // Focus on most interesting area (face)
    })
    .jpeg({ quality: jpegQuality, progressive: true })
    .toBuffer();

  // 4. Generate safe filenames
  const token = crypto.randomBytes(12).toString("hex");
  const timestamp = Date.now();

  const thumbnailPath = `photos/optimized/${timestamp}_${token}_thumb.jpg`;
  const webpPath = `photos/optimized/${timestamp}_${token}.webp`;
  const avatarPath = `photos/optimized/${timestamp}_${token}_avatar.jpg`;

  // 5. Save optimized versions
  const thumbnailAbs = path.join(STORAGE_ROOT, thumbnailPath);
  const webpAbs = path.join(STORAGE_ROOT, webpPath);
  const avatarAbs = path.join(STORAGE_ROOT, avatarPath);

  await fs.mkdir(path.dirname(thumbnailAbs), { recursive: true });

  await Promise.all([
    fs.writeFile(thumbnailAbs, thumbnailBuffer, { mode: 0o600 }),
    fs.writeFile(webpAbs, webpBuffer, { mode: 0o600 }),
    fs.writeFile(avatarAbs, avatarBuffer, { mode: 0o600 }),
  ]);

  return {
    original: {
      buffer: workingBuffer,
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: originalFormat,
    },
    thumbnail: {
      buffer: thumbnailBuffer,
      width: Math.min(originalWidth, thumbnailSize),
      height: Math.min(originalHeight, thumbnailSize),
      format: "jpeg",
      path: thumbnailPath,
    },
    webp: {
      buffer: webpBuffer,
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: "webp",
      path: webpPath,
    },
    avatar: {
      buffer: avatarBuffer,
      width: avatarSize,
      height: avatarSize,
      format: "jpeg",
      path: avatarPath,
    },
    metadata: {
      originalWidth,
      originalHeight,
      originalFormat,
      originalSize,
    },
  };
}

/**
 * Validates and optimizes an uploaded image in one step.
 * Combines security validation with image optimization.
 */
export async function validateAndOptimizeProfilePhoto(
  file: File | { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> },
  options: ImageOptimizationOptions & { maxBytes?: number } = {},
): Promise<OptimizedImage> {
  const { maxBytes = 15 * 1024 * 1024, ...optOptions } = options;

  if (!file) throw new Error("No file provided for upload");
  if (file.size === 0) throw new Error("The uploaded file is empty (0 bytes)");
  if (file.size > maxBytes) {
    throw new Error(`File exceeds the maximum permitted size of ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }

  // Read buffer
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0) throw new Error("File buffer is empty");

  // Validate using sharp (will throw if not a valid image)
  const image = sharp(buffer);
  const metadata = await image.metadata();

  // Check if it's a valid image format
  if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
    throw new Error("Unsupported image format. Only JPEG, PNG, and WebP are allowed for profile photos.");
  }

  // Check dimensions
  if (!metadata.width || !metadata.height) {
    throw new Error("Invalid image: could not determine dimensions");
  }

  if (metadata.width < 50 || metadata.height < 50) {
    throw new Error("Image resolution too small. Minimum is 50x50px.");
  }

  if (metadata.width > 10000 || metadata.height > 10000) {
    throw new Error("Image resolution too large. Maximum is 10000x10000px.");
  }

  // Check for suspicious file size vs dimensions ratio
  const expectedMinSize = metadata.width * metadata.height * 0.1; // rough estimate
  if (buffer.length < expectedMinSize) {
    throw new Error("File size suspiciously small for given dimensions. Possible corrupted or malicious file.");
  }

  // Optimize
  return optimizeProfilePhoto(buffer, optOptions);
}

/**
 * Deletes optimized image variants when original is deleted.
 */
export async function deleteOptimizedImages(paths: string[]): Promise<void> {
  for (const relativePath of paths) {
    try {
      const absolute = path.resolve(STORAGE_ROOT, relativePath);
      if (absolute.startsWith(STORAGE_ROOT + path.sep)) {
        await fs.rm(absolute, { force: true });
      }
    } catch {
      // Ignore individual file deletion failures
    }
  }
}

/**
 * Generates a placeholder SVG avatar when no photo is available.
 */
export function generatePlaceholderAvatar(name: string, size: number = 128): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
    .replace(/[^A-Z0-9]/g, "") || "?";

  const bgColors = [
    "#3b82f6", // blue
    "#10b981", // emerald
    "#f59e0b", // amber
    "#ef4444", // red
    "#8b5cf6", // violet
    "#ec4899", // pink
    "#06b6d4", // cyan
    "#84cc16", // lime
  ];

  const colorIndex = name.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0) % bgColors.length;
  const bgColor = bgColors[colorIndex];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="${bgColor}"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size * 0.35}" font-weight="700" fill="#ffffff">${initials}</text>
  </svg>`;
}