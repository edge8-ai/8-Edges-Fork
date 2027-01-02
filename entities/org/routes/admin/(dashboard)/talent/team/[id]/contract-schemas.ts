import { z } from "zod";
import { contractDatesRefusal } from "@/entities/org/lib/contracts-shared";

// The inputs of the contract actions (T1.107, T1.110), parsed right after each
// action's guard and before anything is written. The ids come from the card's
// own buttons, so a failure means a stale page or a hand-made request. The path
// of an uploaded PDF is checked by the store, which knows the ones it gives out.

const teamMemberId = z.string().uuid("That team member was not found. Reload the page.");
const contractId = z.string().uuid("That contract was not found. Reload the page.");

export const ContractInput = z.object({ teamMemberId, contractId });

export const ContractUploadInput = z.object({
  teamMemberId,
  path: z.string().default(""),
  filename: z.string().default(""),
  /** The contract this PDF replaces; absent for a new one. */
  replaces: contractId.optional(),
});

/** The dates as either panel posts them. A disabled end date is not posted at all. */
export const ContractDatesInput = z
  .object({ starts_on: z.string().trim().default(""), ends_on: z.string().trim().default(""), open_ended: z.string().optional() })
  .transform((f) => ({ startsOn: f.starts_on, endsOn: f.open_ended === "on" ? null : f.ends_on }))
  .superRefine((dates, ctx) => {
    const refusal = contractDatesRefusal(dates.startsOn, dates.endsOn);
    if (refusal) ctx.addIssue({ code: z.ZodIssueCode.custom, message: refusal });
  });
