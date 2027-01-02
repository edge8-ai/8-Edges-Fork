import { afterEach, describe, expect, it, vi } from "vitest";

// I2.299.4. The join email names the organisation from its own setting and
// nothing else (fork safety: a default is how one company's name reaches
// another's instance), and its button is the invitation email's button.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function emailWith(orgName: string) {
  vi.stubEnv("NEXT_PUBLIC_ORG_NAME", orgName);
  vi.resetModules();
  const { joinEmail } = await import("./join-email");
  return joinEmail({ fullName: "Jordan Lee", finishUrl: "https://app.example.com/team/join/t?finish=s" });
}

describe("joinEmail", () => {
  it("names the organisation's team workspace", async () => {
    const mail = await emailWith("Acme Inc");
    expect(mail.subject).toBe("Finish joining Acme Inc Team workspace");
    expect(mail.html).toContain("You asked to join the Acme Inc Team workspace with this email address.");
  });

  it("says only 'your team workspace' when the organisation's name is not set", async () => {
    const mail = await emailWith("");
    expect(mail.subject).toBe("Finish joining your team workspace");
    expect(mail.html).toContain("You asked to join your team workspace with this email address.");
    expect(`${mail.subject} ${mail.html}`).not.toMatch(/edge8/i);
  });

  it("carries the same button an invitation email does, and withholds it from the log", async () => {
    const mail = await emailWith("Acme Inc");
    const { emailButton } = await import("./access-invite-email");
    expect(mail.html).toContain(emailButton("https://app.example.com/team/join/t?finish=s", "Finish joining"));
    expect(mail.logBody).not.toContain("finish=");
  });
});
