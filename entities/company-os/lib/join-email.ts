// Server only. The email a join link's form sends (I2.299.4): one button that
// opens the join page's finishing step. Nothing is set up until that button is
// pressed on the page, so a mail scanner that fetches the link spends nothing.
// The logged copy withholds the button (B.15): while its hour lasts the link
// lets whoever holds it join as this address. The workspace is named from the
// organisation's own setting (JOIN_WORKSPACE), never a hard-coded company.
import { PALETTE } from "@/kernel/config/palette";
import { escapeHtml } from "@/kernel/config/html";
import { SIGN_IN_LINK_WITHHELD } from "@/kernel/messaging/sign-in-links";
import { emailButton } from "./access-invite-email";
import { JOIN_EMAIL_HOURS, JOIN_WORKSPACE } from "./join-plan";

export function joinEmail(input: { fullName: string; finishUrl: string }): { subject: string; html: string; logBody: string } {
  const hours = JOIN_EMAIL_HOURS === 1 ? "an hour" : `${JOIN_EMAIL_HOURS} hours`;
  const workspace = JOIN_WORKSPACE ? `${JOIN_WORKSPACE} workspace` : "team workspace";
  const place = JOIN_WORKSPACE ? `the ${escapeHtml(workspace)}` : `your ${workspace}`;
  const body = (button: string) => `
    <p>Hi ${escapeHtml(input.fullName)},</p>
    <p>You asked to join ${place} with this email address. Press the button to finish joining and choose your password.</p>
    ${button}
    <p style="font-size:13px;color:${PALETTE.greyMid};">The link works for ${hours}. If you did not ask to join, ignore this email: nothing is set up until the button is pressed.</p>
  `;
  return {
    subject: `Finish joining ${JOIN_WORKSPACE ? workspace : `your ${workspace}`}`,
    html: body(emailButton(input.finishUrl, "Finish joining")),
    logBody: body(SIGN_IN_LINK_WITHHELD),
  };
}
