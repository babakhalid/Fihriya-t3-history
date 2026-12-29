import { AUDIO_CPP_VERSION } from "@fihriya/audio-cpp";
import { expect, it } from "@effect/vitest";

// Another project publishes these files, so the names are not ours to change.
it("asks audio.cpp for a release that exists", () => {
  expect(AUDIO_CPP_VERSION).toMatch(/^t3-\d{4}\./);
});
