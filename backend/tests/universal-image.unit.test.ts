import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  detectUniversalImageFormat,
  processUniversalImage,
  sanitizeSvg,
} from "../lib/images/universal-image";

describe("Universal Image Format Detection", () => {
  it("detects standard & modern raster formats from magic bytes", () => {
    expect(
      detectUniversalImageFormat(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "photo.jpg")?.spec.format,
    ).toBe("jpg");

    expect(
      detectUniversalImageFormat(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "photo.png",
      )?.spec.format,
    ).toBe("png");

    const apngBuf = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("acTL", "ascii"),
    ]);
    const apng = detectUniversalImageFormat(apngBuf, "anim.png");
    expect(apng?.spec.format).toBe("apng");
    expect(apng?.isAnimated).toBe(true);

    expect(
      detectUniversalImageFormat(Buffer.from("GIF89a\x01\x00\x01\x00", "binary"), "anim.gif")?.spec
        .format,
    ).toBe("gif");

    expect(
      detectUniversalImageFormat(Buffer.from("RIFF\x00\x00\x00\x00WEBP", "ascii"), "pic.webp")
        ?.spec.format,
    ).toBe("webp");

    expect(
      detectUniversalImageFormat(Buffer.from("BM\x00\x00\x00\x00", "ascii"), "pic.bmp")?.spec.format,
    ).toBe("bmp");

    expect(
      detectUniversalImageFormat(Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00]), "fav.ico")
        ?.spec.format,
    ).toBe("ico");
  });

  it("detects HEIC, HEIF, AVIF, TIFF, and Camera RAW formats", () => {
    const ftyp = (brand: string) =>
      Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from(`ftyp${brand}`, "ascii")]);

    expect(detectUniversalImageFormat(ftyp("avif"), "img.avif")?.spec.format).toBe("avif");
    expect(detectUniversalImageFormat(ftyp("heic"), "img.heic")?.spec.format).toBe("heic");
    expect(detectUniversalImageFormat(ftyp("mif1"), "img.heif")?.spec.format).toBe("heif");
    expect(detectUniversalImageFormat(ftyp("crx "), "raw.cr3")?.spec.format).toBe("cr3");

    const tiffHeader = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
    expect(detectUniversalImageFormat(tiffHeader, "scan.tiff")?.spec.format).toBe("tiff");
    expect(detectUniversalImageFormat(tiffHeader, "shot.dng")?.spec.format).toBe("dng");
    expect(detectUniversalImageFormat(tiffHeader, "shot.nef")?.spec.format).toBe("nef");
    expect(detectUniversalImageFormat(tiffHeader, "shot.arw")?.spec.format).toBe("arw");

    const cr2Header = Buffer.concat([tiffHeader, Buffer.from("CR\x02\x00", "ascii")]);
    expect(detectUniversalImageFormat(cr2Header, "shot.cr2")?.spec.format).toBe("cr2");

    const rafHeader = Buffer.from("FUJIFILMCCD-RAW 0201", "ascii");
    expect(detectUniversalImageFormat(rafHeader, "shot.raf")?.spec.format).toBe("raf");
  });
});

describe("SVG Sanitization", () => {
  it("accepts clean SVG and strips comments", () => {
    const clean = sanitizeSvg(
      Buffer.from('<!-- comment --><svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50"/></svg>'),
    ).toString("utf8");
    expect(clean).toContain("<svg");
    expect(clean).not.toContain("<!-- comment -->");
  });

  it("rejects SVGs with scripts, event handlers, or javascript URIs", () => {
    expect(() =>
      sanitizeSvg(Buffer.from('<svg><script>alert(1)</script></svg>')),
    ).toThrow(/script/i);

    expect(() =>
      sanitizeSvg(Buffer.from('<svg onload="alert(1)"></svg>')),
    ).toThrow(/event handler/i);

    expect(() =>
      sanitizeSvg(Buffer.from('<svg><a href="javascript:alert(1)">x</a></svg>')),
    ).toThrow(/scriptable URI/i);
  });
});

describe("Universal Image Processing", () => {
  it("processes a PNG image into thumbnail and WebP while preserving aspect ratio", async () => {
    const pngBuffer = await sharp({
      create: {
        width: 800,
        height: 400,
        channels: 3,
        background: { r: 16, g: 85, b: 160 },
      },
    })
      .png()
      .toBuffer();

    const result = await processUniversalImage(pngBuffer, "banner.png");
    expect(result.format).toBe("png");
    expect(result.width).toBe(800);
    expect(result.height).toBe(400);
    expect(result.thumbnailBuffer).not.toBeNull();
    expect(result.webpBuffer).not.toBeNull();

    const thumbMeta = await sharp(result.thumbnailBuffer!).metadata();
    expect(thumbMeta.width).toBe(480);
    expect(thumbMeta.height).toBe(240);
  });

  it("preserves RAW files gracefully even when raster decoder is unavailable", async () => {
    const fakeDng = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const result = await processUniversalImage(fakeDng, "camera_shot.dng");
    expect(result.format).toBe("dng");
    expect(result.originalBuffer.equals(fakeDng)).toBe(true);
  });
});
