const crypto = require("crypto");

function sha256Hex(bufferOrString) {
  return crypto.createHash("sha256").update(bufferOrString).digest("hex");
}

function makeTextFixture(label) {
  const text = `BKSDA Drive E2E Browser Smoke\nLabel: ${label}\n`;
  const buf = Buffer.from(text, "utf8");
  return {
    filename: `smoke_single_${Date.now()}.txt`,
    mime: "text/plain",
    buffer: buf,
    base64: buf.toString("base64"),
    size: buf.length,
    sha256: sha256Hex(buf),
  };
}

function makeBinaryFixture(bytes = 65536, seed = "e2e-mp") {
  // Deterministic ASCII hex buffer + .txt avoids host download managers (e.g. IDM) hijacking .bin GETs in Chromium.
  const hexChunk = crypto.createHash("sha256").update(seed).digest("hex");
  const repeats = Math.ceil(bytes / hexChunk.length);
  const out = Buffer.from(hexChunk.repeat(repeats).slice(0, bytes), "utf8");
  return {
    filename: `smoke_multipart_${Date.now()}.txt`,
    mime: "text/plain",
    buffer: out,
    base64: out.toString("base64"),
    size: out.length,
    sha256: sha256Hex(out),
  };
}

module.exports = {
  sha256Hex,
  makeTextFixture,
  makeBinaryFixture,
};
