import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const screen = () => read("apps/mobile/app/(app)/project/[id]/walkthrough-record.tsx");

describe("dual camera in walkthroughs", () => {
  it("is offered only on a walkthrough, on a phone that can run both cameras", () => {
    expect(screen()).toContain("const canDual = !siteVideo && supportsDualCamera();");
    expect(screen()).toContain("{canDual ? (");
  });

  it("does not break builds made before the native half existed", () => {
    expect(read("apps/mobile/src/lib/dual-camera.ts")).toContain("requireOptionalNativeModule");
  });

  it("is not a mode of the ordinary camera", () => {
    expect(read("apps/mobile/src/components/CameraModeRow.tsx")).not.toContain('"dual"');
  });

  it("cannot be switched during a recording", () => {
    expect(screen()).toContain('disabled={stage !== "idle" || swapping}');
  });

  it("goes back to the back camera, and says so, when both will not run", () => {
    const failed = screen().slice(screen().indexOf("Dual camera failed"));
    expect(failed).toMatch(/switchCamera\(false\);\s*showNotice\(/);
  });

  it("answers to the names the recorder calls on either camera", () => {
    const module = read(
      "apps/mobile/modules/everlumen-dual-camera/ios/EverlumenDualCameraModule.swift",
    );
    for (const name of ["recordAsync", "stopRecording", "takePictureAsync"]) {
      expect(module).toContain(`AsyncFunction("${name}")`);
    }
  });
});
