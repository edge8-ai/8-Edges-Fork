// What to do next about an opportunity, as every screen reads it. Working it
// out is row-next's; this is only its shape, so a rule that sorts steps does
// not depend on how one is found.

export type NextStep = {
  /** What to do, in words: "Make the first call". */
  text: string;
  /** The day it is due, or null when nothing is. */
  due: string | null;
  /** A date the customer's contract sets, which no one here can move. */
  hard?: boolean;
  /** Asks whether they are ready: once its day has come it goes above every other must do. */
  confirm?: boolean;
  /** Nobody has been in touch yet. */
  isNew?: boolean;
  /** How a lost one is contacted next: an email only where they agreed to marketing email. */
  how?: "Call" | "Email";
};
