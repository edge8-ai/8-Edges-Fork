// The Academy's server door: a company's own courses, written as data, checked,
// drafted and published through an AI connector, with films that are read out.
//
// Nothing outside reads it yet; the door carries the course list so it is the
// server barrel every index is (scripts/entity-client-doors.test.mjs). Route
// bodies (api/) are absent on purpose: app/ imports those files directly.
export { visibleCourses } from "./lib/course/list";
