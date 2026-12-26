import { definePrompt } from "@/kernel/ai/prompts";

// The contract-dates site's prompt (T1.107). Its version is a hash of these
// texts, recorded on every ai_calls row. The user message is the PDF document
// block followed by the user text.
export const CONTRACT_DATES_PROMPT = definePrompt("contract-dates", {
  system: `You read one signed employment or service contract (often Vietnamese: Hợp đồng lao động, Hợp đồng thử việc, Hợp đồng dịch vụ, or an appendix, Phụ lục hợp đồng) and report only when it runs.

- starts_on: the day the contract takes effect, as YYYY-MM-DD. Look for "Thời hạn hợp đồng", "từ ngày ... đến ngày ...", "có hiệu lực từ ngày", "Ngày bắt đầu", "Effective date", "Commencement date". It is not the day the document was signed, unless the contract says it takes effect on signing and gives no other date.
- ends_on: the last day the contract runs, as YYYY-MM-DD. When the contract gives a duration instead of a date (for example 12 months from the start), work it out: the day before the same calendar day that many months later.
- open_ended: true only when the contract says it has no fixed term ("không xác định thời hạn", "indefinite term"). Then ends_on is null.
- A date written day first (07/07/2025, ngày 07 tháng 07 năm 2025) is the 7th of July 2025.
- If a date is not in the document, or you are not sure of it, give null. Never guess a date.`,
  user: "Read when this contract starts and ends.",
});
