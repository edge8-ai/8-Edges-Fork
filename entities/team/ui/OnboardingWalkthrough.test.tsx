import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: unknown }) => <a href={href}>{children as never}</a> }));

import { OnboardingWalkthrough } from "./OnboardingWalkthrough";

// O1.167. The tour links to pages, so it may only name the ones its reader can
// open: a contractor has no Time off page.

const tour = (timeOffHref: string | null) =>
  renderToStaticMarkup(<OnboardingWalkthrough name="Sam" startOpen timeOffHref={timeOffHref} onFinish={async () => ({ ok: true })} />);
const stepsIn = (html: string) => html.match(/admin-team-tour-dot[ "]/g)?.length;

describe("OnboardingWalkthrough", () => {
  it("tells an employee about time off, in the welcome and as a step", () => {
    const html = tour("/team/time-off");
    expect(html).toContain("time off, your profile");
    expect(stepsIn(html)).toBe(6);
  });

  it("leaves time off out for someone who cannot open the page", () => {
    const html = tour(null);
    expect(html).not.toContain("time off");
    expect(stepsIn(html)).toBe(5);
  });
});
