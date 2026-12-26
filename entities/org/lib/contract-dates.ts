// Reads the start and end dates from an uploaded contract PDF (T1.107): one
// model read, before anything is stored. It is a suggestion, never a decision:
// the admin sees the dates in the check panel and saves what they confirm. A
// date the model gives that is not a real date, or an end before the start,
// is dropped rather than shown, so the panel never starts from a wrong value.
//
// Class S: a contract carries a person's name, ID number and pay, so the read
// runs on api.anthropic.com only. The `fast` tier because it runs once per
// upload.
import { z } from "zod/v4";
import { aiSite } from "@/kernel/ai/gateway";
import type { AiDataClass } from "@/kernel/ai/routing";
import { jsonSchemaFor, readStructuredOutput } from "@/kernel/ai/response";
import { isIsoDate, type DatesRead } from "./contracts-shared";
import { CONTRACT_DATES_PROMPT } from "./contract-dates.prompt";

export const CONTRACT_DATES_CLASS: AiDataClass = "S";
const AI = aiSite({ site: "contract-dates", dataClass: CONTRACT_DATES_CLASS, tier: "fast" });

/** The model's answer. */
export const ContractDatesReading = z.object({
  starts_on: z.string().nullable().describe("The day the contract takes effect, YYYY-MM-DD. null if absent or unsure."),
  ends_on: z.string().nullable().describe("The last day the contract runs, YYYY-MM-DD. null if open-ended, absent or unsure."),
  open_ended: z.boolean().describe("True only when the contract states it has no fixed term."),
});
export type ContractDatesReadingType = z.infer<typeof ContractDatesReading>;

const READ_SCHEMA = jsonSchemaFor(ContractDatesReading);

/** A DatesRead as it comes back from the browser with the save. */
export const DatesReadSchema = z.object({
  startsOn: z.string().nullable(),
  endsOn: z.string().nullable(),
  openEnded: z.boolean(),
  read: z.boolean(),
});

/** Nothing read: the panel starts empty and the admin types the dates. */
export const NOTHING_READ: DatesRead = { startsOn: null, endsOn: null, openEnded: false, read: false };

/**
 * The model's answer as the panel may start from it. Pure. A value that is not
 * a calendar date becomes null; an end before the start drops the end; an
 * open-ended contract has no end. `read` is true when a date survived or the
 * contract says it has no fixed term, which is an answer too.
 */
export function datesFromReading(r: ContractDatesReadingType): DatesRead {
  const startsOn = isIsoDate(r.starts_on) ? r.starts_on : null;
  let endsOn = !r.open_ended && isIsoDate(r.ends_on) ? r.ends_on : null;
  if (startsOn && endsOn && endsOn < startsOn) endsOn = null;
  return { startsOn, endsOn, openEnded: r.open_ended, read: startsOn !== null || endsOn !== null || r.open_ended };
}

/**
 * One read of one contract PDF. Never refuses: a reader that is not set up, a
 * failed call or an answer that does not parse all come back as nothing read,
 * because the admin can always type the dates from the document.
 */
export async function readContractDates(bytes: Uint8Array): Promise<DatesRead> {
  const llm = AI.clientIfConfigured();
  if (!llm) return NOTHING_READ;
  try {
    const response = await llm.messages.create({
      prompt: CONTRACT_DATES_PROMPT,
      model: AI.model,
      max_tokens: 400,
      system: CONTRACT_DATES_PROMPT.system,
      output_config: { format: { type: "json_schema", schema: READ_SCHEMA } },
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
            { type: "text", text: CONTRACT_DATES_PROMPT.user },
          ],
        },
      ],
    });
    const out = readStructuredOutput(AI.site, AI.model, response, ContractDatesReading, "The model declined to read this contract.");
    if (out.ok) return datesFromReading(out.data);
    console.error("[contract-dates]", out.error);
  } catch (e) {
    console.error("[contract-dates]", e instanceof Error ? e.message : e);
  }
  return NOTHING_READ;
}
