import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COURSE_FILES } from "../../content/courses";
import { flyingAKite, kiteRepair } from "./__fixtures__/courses";
import { checkCourse, checkHtml } from "./check";
import { Course } from "./schema";

const media = (slug: string) => (file: string) => existsSync(path.join(process.cwd(), "public/academy", slug, file));

describe("every course written in the app's code", () => {
  it("passes every check, with its media in public/academy/<slug>/, and has a slug of its own", () => {
    const slugs = COURSE_FILES.map((c) => (c as { slug: string }).slug);
    COURSE_FILES.forEach((c, i) => expect(checkCourse(c, media(slugs[i])), slugs[i]).toEqual([]));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("checkCourse", () => {
  // Loose on purpose: each case breaks a sound course in one way the types would not allow.
  const base = () => JSON.parse(JSON.stringify(flyingAKite));

  it("has nothing to say about a sound course", () => {
    for (const course of [flyingAKite, kiteRepair]) expect(checkCourse(course, () => false)).toEqual([]);
  });

  it("says where a multiple-choice answer points past the options", () => {
    const c = base();
    const quiz = c.modules[1].steps.find((s: { type: string }) => s.type === "quiz");
    quiz.questions.find((q: { open?: boolean }) => !q.open).correct = 9;
    expect(checkCourse(c).join("\n")).toContain("correct points past the last option");
  });

  it("wants exactly one of film, video or pending on a watch step", () => {
    const c = base();
    c.modules[0].steps[0] = { type: "watch", title: "Two things", film: "why-kites-fly", pending: true };
    expect(checkCourse(c).join("\n")).toContain("exactly one of film, video or pending");
  });

  it("finds a film that is not there, a module with a skill and no quiz, and a key used twice", () => {
    const c = base();
    c.modules[0].steps[0].film = "nope";
    c.modules[1].steps = c.modules[1].steps.filter((s: { type: string }) => s.type !== "quiz");
    c.modules[2].key = c.modules[3].key;
    const out = checkCourse(c).join("\n");
    expect(out).toContain('shows the film "nope"');
    expect(out).toContain("teaches a skill but has no quiz");
    expect(out).toContain(`two modules have the key "${c.modules[3].key}"`);
  });

  it("checks a course's own film: shown somewhere, and its narration in step with its cards", () => {
    const c = base();
    c.films = {
      "how-to-launch": {
        title: "How to launch",
        cards: [
          { title: "How to launch", dark: true, say: "How to launch." },
          { title: "Walk backwards", body: "Slowly, into the wind.", say: "Walk backwards, slowly, into the wind." },
        ],
        audio: { file: "film-how-to-launch.mp3", starts: [0, 0], duration: 8 },
      },
    };
    const out = checkCourse(c, () => false).join("\n");
    expect(out).toContain('the film "how-to-launch" is not shown in any step');
    expect(out).toContain("must begin at 0, go up");
    expect(out).toContain("film-how-to-launch.mp3, which is not in the course's media folder");
  });

  it("refuses a field it does not know, so a typo is caught", () => {
    const c = base();
    c.modules[0].titel = "x";
    expect(Course.safeParse(c).success).toBe(false);
  });
});

describe("checkHtml", () => {
  it("passes notes written with the tags and classes the screens style", () => {
    expect(checkHtml('<div class="two"><div class="card dark"><h4>A</h4><ul><li>b</li></ul></div></div><ul id="modlist"></ul><p class="callout">c<br></p>')).toEqual([]);
  });

  it("refuses a script, a picture, a style it does not know, a link, and a tag left open", () => {
    expect(checkHtml("<script>x</script>").join()).toContain("script");
    expect(checkHtml('<img src="a.png">').join()).toContain("picture");
    expect(checkHtml('<p class="big">x</p>').join()).toContain('the class "big"');
    expect(checkHtml('<a href="x">y</a>').join()).toContain("<a>");
    expect(checkHtml('<p onclick="x">y</p>').join()).toContain("onclick");
    expect(checkHtml("<div><p>x</p>").join()).toContain("leaves <div> open");
  });
});
