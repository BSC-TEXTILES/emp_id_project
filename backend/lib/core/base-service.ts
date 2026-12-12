import { writeAudit, type WriteAuditParams } from "../audit";
import { recordError, type RecordErrorInput } from "../error-tracker";
import { BaseRepository } from "./base-repository";

/**
 * Base domain service providing standardized audit logging, error tracking,
 * and repository helpers across business modules.
 */
export abstract class BaseService extends BaseRepository {
  protected async audit(params: WriteAuditParams): Promise<void> {
    await writeAudit(params);
  }

  protected async trackError(input: RecordErrorInput): Promise<void> {
    await recordError(input);
  }
}
