/** Follow-up kinds and how two follow-ups count as the same piece of work. Safe to use on the client. */
/** The asks a product opportunity can create. */
export const OPP_KINDS = ["fresh_video", "reconnect", "review_video"] as const;
/** Everything that can be in Today's Work as a follow-up: the asks, and the Check progress task scheduled by a logged contact. */
export const FU_KINDS = [...OPP_KINDS, "check_progress"] as const;
export type FollowUpKind = (typeof FU_KINDS)[number];
export const FU_LABEL: Record<FollowUpKind, string> = { fresh_video: "Fresh Video", reconnect: "Reconnect", review_video: "Review Video", check_progress: "Check Progress" };

/**
 * The same opportunity = the same kind of ask, creator and product (and, for a video review, the same video).
 * Only one follow-up per key can be open; a different ask or a different product gets its own.
 */
export function sameKey(kind: FollowUpKind, username: string, productKey: string, videoId?: string | null): string {
  if (kind === "check_progress") throw new Error("A check is keyed by the ask it checks");
  return [kind, username.toLowerCase(), productKey, kind === "review_video" ? videoId ?? "" : ""].join("|");
}
