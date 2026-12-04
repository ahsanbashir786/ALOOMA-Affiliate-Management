/** Follow-up kinds and how two follow-ups count as the same piece of work. Safe to use on the client. */
export const FU_KINDS = ["fresh_video", "reconnect", "review_video"] as const;
export type FollowUpKind = (typeof FU_KINDS)[number];
export const FU_LABEL: Record<FollowUpKind, string> = { fresh_video: "Fresh Video", reconnect: "Reconnect", review_video: "Review Video" };

/**
 * The same opportunity = the same kind of ask, creator and product (and, for a video review, the same video).
 * Only one follow-up per key can be open; a different ask or a different product gets its own.
 */
export function sameKey(kind: FollowUpKind, username: string, productKey: string, videoId?: string | null): string {
  return [kind, username.toLowerCase(), productKey, kind === "review_video" ? videoId ?? "" : ""].join("|");
}
