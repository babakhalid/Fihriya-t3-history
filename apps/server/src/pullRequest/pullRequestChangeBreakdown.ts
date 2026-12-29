import type { PullRequestChangeBreakdown } from "@fihriya/contracts/pullRequest";
import { summarizeChangedFiles } from "@fihriya/shared/changedFileKind";
import type { ProviderFileStats } from "@fihriya/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
