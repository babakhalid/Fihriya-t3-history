import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

function normalizeConfiguredBaseDir(fihriyaHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(fihriyaHome)) {
    return Option.none();
  }
  const trimmed = fihriyaHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly fihriyaHome: Option.Option<string>;
}): string {
  return Option.getOrElse(normalizeConfiguredBaseDir(input.fihriyaHome), () =>
    input.joinPath(input.homeDirectory, ".fihriya-app"),
  );
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly fihriyaHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.fihriyaHome));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
