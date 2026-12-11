// Unit tests for the Overcharge Shipping Fee rule. Run: npx tsx scripts/test-overcharge.ts
// The cases are real orders from the TikTok income statement of 26 Oct – 09 Nov 2026 (amounts as they appear there).
import { judge, STATUSES, STATUS_LABEL, volumetricKg, weekEnd, weekStart } from "../src/lib/overcharge/detect";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) pass++; else fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  → ${detail}` : ""}`); };

// A normal order: the seller pays only the SST. Actual 9.01, platform discount 7, customer 1.5 → seller 0.51 = 9.01 × 6 / 106.
const ok1 = judge({ actual: 9.01, seller: 0.51 });
check("seller fee equal to the SST is not an overcharge", !ok1.overcharged && ok1.sst === 0.51 && ok1.extra === 0, JSON.stringify(ok1));
const ok2 = judge({ actual: 9.01, discount: 7, customer: 1.5 });
check("seller fee worked out from actual − discount − customer gives the same answer", !ok2.overcharged && ok2.sellerFee === 0.51, JSON.stringify(ok2));
const ok3 = judge({ actual: 6.25, seller: 0.35 });
check("RM 6.25 shipping, seller RM 0.35 = its SST", !ok3.overcharged && ok3.sst === 0.35, JSON.stringify(ok3));

// Overcharged orders from the file.
const o1 = judge({ actual: 187.77, seller: 162.77 });
check("RM 187.77 shipping, seller pays 162.77 → claim 152.14 (SST 10.63 is not claimed)", o1.overcharged && o1.extra === 152.14 && o1.sst === 10.63, JSON.stringify(o1));
const o2 = judge({ actual: 13.04, seller: 13.04 });
check("seller pays the whole RM 13.04 → claim 12.30", o2.overcharged && o2.extra === 12.3 && o2.sst === 0.74, JSON.stringify(o2));
const o3 = judge({ actual: 124.77, discount: 25, customer: 66.2 });
check("seller fee from the parts: 124.77 − 25 − 66.2 = 33.57 → claim 26.51", o3.overcharged && o3.sellerFee === 33.57 && o3.extra === 26.51, JSON.stringify(o3));

// Edges.
check("a difference of 2 sen or less is rounding", !judge({ actual: 9.01, seller: 0.53 }).overcharged && judge({ actual: 9.01, seller: 0.54 }).overcharged);
check("no shipping charge at all is never an overcharge", !judge({ actual: 0, seller: 0 }).overcharged && !judge({ actual: 0 }).overcharged);
check("a credit (passed as 0) is never a charge", !judge({ actual: 0, seller: Math.max(0, -3) }).overcharged);
check("the claim is never negative", judge({ actual: 20, seller: 0 }).extra === 0);
check("a different SST rate is respected (8%)", judge({ actual: 10.8, seller: 0.8 }, 0.08).overcharged === false && judge({ actual: 10.8, seller: 2 }, 0.08).extra === 1.2);

// Weeks run Monday to Sunday.
check("Monday is its own week start", weekStart("2026-11-09") === "2026-11-09");
check("Sunday belongs to the week that began on the Monday before", weekStart("2026-11-08") === "2026-11-02");
check("slashes work and the week crosses a month end", weekStart("2026/11/01") === "2026-10-26");
check("the week ends on Sunday", weekEnd("2026-11-09") === "2026-11-15");
check("a bad date is refused", (() => { try { weekStart("soon"); return false; } catch { return true; } })());

check("volumetric weight uses length × width × height ÷ 5000", volumetricKg(20, 15, 10) === 0.6 && volumetricKg(50, 40, 30) === 12);
check("the three statuses, in order, with their names", STATUSES.join() === "new,case_submitted,approved" && STATUS_LABEL.case_submitted === "Case Submitted" && STATUS_LABEL.approved === "Approved");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
