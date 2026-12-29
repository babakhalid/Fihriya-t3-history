import type { ResearchRole } from "@fihriya/contracts/research";
import { msg } from "gt-react";
import { BookOpenIcon, PenLineIcon, ScanSearchIcon, type LucideIcon } from "lucide-react";

export const ROLE_COPY: Record<
  ResearchRole,
  { readonly icon: LucideIcon; readonly name: string; readonly job: string }
> = {
  author: {
    icon: PenLineIcon,
    name: msg("Author"),
    job: msg("Reads the sources and writes the paper"),
  },
  reviewer: {
    icon: ScanSearchIcon,
    name: msg("Reviewer"),
    job: msg("Checks every claim on a separate copy"),
  },
  librarian: {
    icon: BookOpenIcon,
    name: msg("Librarian"),
    job: msg("Searches, retrieves and files the sources"),
  },
};
