import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PreviewRow } from "./PreviewRow";

// A page whose URL names one record opens that row's drawer with no click
// (urlNames). The server draws the same row, and it has no document.body to
// portal the drawer into: reaching for one there would fail the whole page.
const draw = (urlNames?: "this") =>
  renderToStaticMarkup(
    <table>
      <tbody>
        <PreviewRow title="Sam Rivera" preview={<p>the detail</p>} urlNames={urlNames}>
          <td>Sam Rivera</td>
        </PreviewRow>
      </tbody>
    </table>,
  );

describe("PreviewRow · a row the URL opens", () => {
  it("draws the same row on the server, and leaves the drawer to the browser", () => {
    const html = draw("this");
    expect(html).toBe(draw());
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain("the detail");
  });
});
