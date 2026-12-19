export type ChangeGroup =
  | "Added"
  | "Changed"
  | "Fixed"
  | "Performance"
  | "Removed"
  | "Security"
  | "Docs";

export interface RawCommit {
  hash: string;
  shortHash: string;
  subject: string;
  body: string;
}

export interface ParsedCommit extends RawCommit {
  type: string | null;
  scope: string | null;
  description: string;
  breaking: boolean;
  breakingNotes: string[];
  group: ChangeGroup | null;
}

export interface ChangelogSection {
  title: ChangeGroup;
  commits: ParsedCommit[];
}
