import { describe, expect, it } from "vitest";
import { photoReadFailure, photoReadOutput } from "./photoOutput";

describe("PHOTO_READ_FORMAT / photoReadOutput", () => {

  it("reads the JSON of the reply's text", () => {
    const r = photoReadOutput({ stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: '{"rows":[{"item":"CF","dept":"Cut","qty":3,"sure":true}],"note":"ok"}' }] });
    expect(r).toEqual({ rows: [{ item: "CF", dept: "Cut", qty: 3, sure: true }], note: "ok" });
  });

  it("trusts nothing from a refusal, a cut-off reply, or text that is not a JSON object", () => {
    expect(photoReadOutput({ stop_reason: "refusal", content: [{ type: "text", text: '{"rows":[]}' }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"rows":[{"item":' }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "end_turn", content: [{ type: "text", text: "[1,2]" }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "end_turn", content: [] })).toBeNull();
  });
});

describe("photoReadFailure", () => {
  it("names the cause instead of always saying try again", () => {
    expect(photoReadFailure(400, '400 {"type":"error","error":{"type":"invalid_request_error","message":"tool_choice: type \\"tool\\" is not supported"}}')).toMatch(/refused the request \(tool_choice/);
    expect(photoReadFailure(401, "")).toMatch(/API key/);
    expect(photoReadFailure(529, "")).toMatch(/busy/);
    expect(photoReadFailure(500, "")).toMatch(/busy/);
    expect(photoReadFailure(undefined, "fetch failed")).toMatch(/could not be reached/);
    expect(photoReadFailure(404, "")).toMatch(/error 404/);
  });
});
