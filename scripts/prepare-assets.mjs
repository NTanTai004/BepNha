// v1.5 retired image OCR. The directory below contained generated build
// outputs only (gitignored), not an upload or private user-data directory.
// Remove stale scanner assets even when upgrading by overwriting old source.
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
await rm(resolve("public","ocr"),{recursive:true,force:true});
