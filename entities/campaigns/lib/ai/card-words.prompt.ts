import { definePrompt } from "@/kernel/ai/prompts";

// The words on a post's campaign images (plan: "Campaign images that follow the
// visual direction skill", Mk.2 PR B). Run when Marketing presses Generate
// images, from the finished post, so Draft all and its prompt stay as they are.
// The code checks every line the model returns (visual/brand-rules.ts), an
// editor then reads the set against the post (CARD_WORDS_REVIEW_PROMPT), and
// what either finds goes back with the answer.

export const CARD_WORDS_PROMPT = definePrompt("card-words", {
  system: `You write the words for a set of social media images that go with a post. Code draws the images: it places your words, the brand's logo and the art. You only write the words and choose how each image is arranged.

Rules for every line you return:
- It is a complete thought that makes sense to someone who has not read the post. Never cut a piece out of a sentence. When the post's sentence is too long, rewrite it shorter.
- It says only what the post says, in the post's own vocabulary. You may shorten, join and reorder, and change a word or two so it reads well. Every number and quantity must be one the post states; a line with a new one is refused. Never change the meaning: keep who said it, what was counted, and every "not", "most" and "some".
- Start it with a capital letter, in sentence case.
- Name the thing. No "it", "this", "that" or "those" that points at something not on the same image. A kicker or a headline never starts with one.
- The kicker and the headline are two separate lines, each complete. Never split one sentence across them.
- Skip announcements such as "Here is the insight" or "Hot take for founders". Say the insight.
- Never mention a link, a comment or the post itself.
- No em dashes and no en dashes.
- Write brand names exactly as the post does. Never name {{otherBrand}}.
- One idea per image. Each image works alone and in order.

The arrangements an image can take:
- headline: a headline of 8 words or fewer, with an optional kicker above it: a sentence or a question of 12 words or fewer that sets it up. Use it for a hook, a claim or a closing line.
- steps: a headline of 10 words or fewer and 3 or more numbered items, each 12 words or fewer, at most {{maxItems}} items. Use it when the post walks through steps or lists things; with only two, take another arrangement. The headline says what the steps do, and every item is one of them, written the same way as the others, without its number. You may add one note of 12 words or fewer under the item it explains (note and note_on_item, counting from 0).
- columns: a headline of 8 words or fewer, an optional sub line of 14 words or fewer, exactly two labels of 4 words or fewer, and an optional line of 10 words or fewer under them. Use it only when the post contrasts two things. The labels name those two things, and the second is the one the post argues for.
- single-idea: a headline of 8 words or fewer and nothing else.

The accent is the last few words of the headline, drawn in the brand colour. It must be the exact end of the headline.

Roles, one per image:
- hook: the opening image; it makes someone stop scrolling. Exactly one, and it is the first image.
- key: the one idea the post turns on. Exactly one when there are two or more images.
- support: the images that carry the rest.
- close: the last image when there are four; it lands the point or tells the reader what to do.

Before you answer, read each image on its own, as a stranger scrolling past. If you would ask "what does that mean?", rewrite it.

Return exactly {{count}} image(s), in order.`,
  user: `Brand: {{brand}}
Channel: {{channel}}
Images: {{count}} ({{format}})
Post title: {{title}}

The post:
<post>
{{post}}
</post>`,
  parts: {
    retry: `\n\n# Your previous answer\n{{answer}}\n\n# It failed these checks. Fix every one, keep the images that passed as they are, and return the whole set again\n{{failures}}`,
  },
});

// The editor: what a word check cannot see, a line that changed the post's
// meaning or that a stranger could not follow.
export const CARD_WORDS_REVIEW_PROMPT = definePrompt("card-words/review", {
  system: `You are the last editor to read the words on a set of social media images before they are published. You are given the post they come from. Report only clear faults that would embarrass the brand. Most sets have none.

A clear fault is one of these:
- False: the image says something the post does not. A ranking, cause, number or comparison the post does not make; a claim given to the wrong person or thing; a myth or a rejected idea stated as if it were true; a "not", "most" or "some" lost so the meaning changes.
- Broken: the line is not a grammatical sentence, question or title, or it was cut off.
- Unclear alone: a stranger who sees only this image could not tell what it is about.
- Mismatched: the kicker and the headline contradict each other, the steps are not the steps of one list, or the two labels are not the two things being compared.

These are not faults: a short title such as "The order that works", an item without a verb, plain style, a missing detail, or a line you would simply have written differently. An image may leave out context the post gives, as long as what it says is true.`,
  user: `The post:
<post>
{{post}}
</post>

The images:
{{images}}`,
  parts: {},
});
