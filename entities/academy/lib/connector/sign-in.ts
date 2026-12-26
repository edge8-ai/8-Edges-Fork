// Where the connector's sign-in is, for an MCP client that has none yet. The
// document itself (RFC 9728) is built in kernel/mcp/sign-in.ts, which every
// connector shares; next.config.mjs serves it at RESOURCE_METADATA_PATH.
import { metadataPath, resourceMetadata as metadataFor } from "@/kernel/mcp/sign-in";

const CONNECTOR_PATH = "/api/academy/mcp";

/** The document's address, from the app's origin. */
export const RESOURCE_METADATA_PATH = metadataPath(CONNECTOR_PATH);

/** The protected-resource metadata document for the connector at `origin`. */
export const resourceMetadata = (origin: string) => metadataFor(origin, { path: CONNECTOR_PATH, name: "Academy" });
