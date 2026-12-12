import crypto from "node:crypto";
import { db } from "../db";
import type { MysqlClient } from "../../database/mysql-client";
import { HttpError } from "../http";

export type PaginationParams = {
  page?: number;
  pageSize?: number;
  maxPageSize?: number;
};

export type PaginationMeta = {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
};

/**
 * Shared abstract repository encapsulating database access, transactions,
 * pagination normalization, and content hashing.
 */
export abstract class BaseRepository {
  protected readonly db = db;

  protected normalizePagination(params: PaginationParams): PaginationMeta {
    const max = params.maxPageSize ?? 1000;
    const page = Math.max(1, Math.floor(Number(params.page ?? 1) || 1));
    const pageSize = Math.min(max, Math.max(1, Math.floor(Number(params.pageSize ?? 25) || 25)));
    return {
      page,
      pageSize,
      skip: (page - 1) * pageSize,
      take: pageSize,
    };
  }

  protected computeSha256(input: Buffer | string): string {
    return crypto.createHash("sha256").update(input).digest("hex");
  }

  protected async runInTransaction<T>(fn: (tx: MysqlClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn);
  }

  protected assertFound<T>(record: T | null | undefined, message = "Record not found"): T {
    if (record == null) {
      throw new HttpError(404, message);
    }
    return record;
  }
}
