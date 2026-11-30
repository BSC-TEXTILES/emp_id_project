import { Badge } from "./badge";
import { titleCase, statusTone } from "@bsc/backend/lib/format";

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={statusTone(status)}>{label ?? titleCase(status)}</Badge>;
}
