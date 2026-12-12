import { Badge, type BadgeTone } from "@/components/ui/badge";

const TONES: Record<string, BadgeTone> = {
  SUCCESS: "green",
  FAILED: "red",
  DENIED: "red",
  PARTIAL: "amber",
  PENDING: "amber",
};

export function ResultBadge({ result }: { result: string }) {
  return <Badge tone={TONES[result] ?? "slate"}>{result}</Badge>;
}
