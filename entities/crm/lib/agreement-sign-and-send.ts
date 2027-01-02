import { sendAgreement, signAgreementForEdge8 } from "./agreement-signing";

/**
 * Signs for Edge8 and sends in one step: an agreement Edge8 has signed goes
 * straight to its signer. The signature stands if the send fails; the
 * agreement then stays "Signed by Edge8, not sent" and the caller says why.
 */
export async function signForEdge8AndSend(
  input: Parameters<typeof signAgreementForEdge8>[0] & { origin: string },
): Promise<{ ok: true; sent: Awaited<ReturnType<typeof sendAgreement>> } | { ok: false; error: string }> {
  const signed = await signAgreementForEdge8(input);
  if (!signed.ok) return signed;
  const sent = await sendAgreement({ agreementId: input.agreementId, sentBy: input.signer.email, origin: input.origin }).catch((e) => {
    console.error(`[crm/agreements] sending ${input.agreementId} after signing threw:`, e);
    return { ok: false as const, error: "Something went wrong while sending." };
  });
  return { ok: true, sent };
}
