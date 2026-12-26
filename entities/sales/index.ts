// Sales' server door: a company's own sales pipeline, worked the way that
// company sells. How it sells is a document (lib/profile.ts); the deal, its
// stage and its owner are crm's, read and moved through crm's door.
//
// Nothing outside reads it yet; the door carries Today so it is the server
// barrel every index is (scripts/entity-client-doors.test.mjs).
export { loadToday } from "./data/today";
