import type { PropertySource } from "@/entities/property/lib/source";
import { propertyMe } from "./propertyme";

/** The system this deployment reads. A second adapter puts the choice between them here. */
export const source: PropertySource = propertyMe;
