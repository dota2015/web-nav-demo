import { generateSecMsGecV2, gecFormatOk } from "../shared/tts-gec.mjs";

const token = generateSecMsGecV2(1791888000);
const expected = "492D7694A183A45E-56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876";
if (!gecFormatOk(token)) {
  console.error("format fail", token);
  process.exit(1);
}
if (token !== expected) {
  console.error("vector mismatch\n got", token, "\nwant", expected);
  process.exit(1);
}
const again = generateSecMsGecV2(1791888000 + 299);
if (again !== token) {
  console.error("5-minute window not stable", again);
  process.exit(1);
}
console.log("gec ok", token);
