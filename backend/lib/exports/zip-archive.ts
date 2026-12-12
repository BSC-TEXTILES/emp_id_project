import type { Readable, Writable } from "node:stream";

/** The parts of an archiver ZIP stream the export routes use. */
export type ZipArchiveStream = Readable & {
  append(source: Buffer | Readable | string, data: { name: string; date?: Date }): ZipArchiveStream;
  finalize(): Promise<void>;
  pipe<T extends Writable>(destination: T): T;
  on(event: string, listener: (...args: any[]) => void): ZipArchiveStream;
};

/**
 * Creates a ZIP archive stream. archiver 8 is an ES module that exports a
 * `ZipArchive` class and no default export; archiver ≤ 7 exported a
 * `archiver(format, options)` factory. Both are supported.
 */
export async function createZipArchive(level = 6): Promise<ZipArchiveStream> {
  const mod = (await import("archiver")) as unknown as {
    ZipArchive?: new (options: { zlib: { level: number } }) => ZipArchiveStream;
    default?: (format: string, options: { zlib: { level: number } }) => ZipArchiveStream;
  };
  const options = { zlib: { level } };
  if (typeof mod.ZipArchive === "function") return new mod.ZipArchive(options);
  if (typeof mod.default === "function") return mod.default("zip", options);
  throw new Error("ZIP archiver module is unavailable");
}
