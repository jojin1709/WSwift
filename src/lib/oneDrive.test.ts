import { describe, expect, it } from "vitest";
import { isInsideOneDrive, oneDriveWarning, RECOMMENDED_PROJECTS_DIR } from "./oneDrive";

describe("isInsideOneDrive", () => {
  it("detects OneDrive segments in every common form", () => {
    expect(isInsideOneDrive("C:\\Users\\jojin\\OneDrive\\Pictures\\proj")).toBe(true);
    expect(isInsideOneDrive("c:\\users\\jojin\\onedrive - personal\\proj")).toBe(true);
    expect(isInsideOneDrive("C:/Users/jojin/OneDrive/Desktop/proj")).toBe(true);
    expect(isInsideOneDrive("\\\\?\\C:\\Users\\jojin\\OneDrive\\proj")).toBe(true);
    expect(isInsideOneDrive("D:\\OneDrive-Corp\\proj")).toBe(true);
  });

  it("does not flag ordinary local folders", () => {
    expect(isInsideOneDrive("C:\\wswift-projects\\HelloSwift")).toBe(false);
    expect(isInsideOneDrive("C:\\Users\\jojin\\Documents\\proj")).toBe(false);
    expect(isInsideOneDrive("")).toBe(false);
  });
});

describe("oneDriveWarning", () => {
  it("returns a Fix-it AppError recommending the move", () => {
    const warning = oneDriveWarning("C:\\Users\\jojin\\OneDrive\\HelloSwift");
    expect(warning).not.toBeNull();
    expect(warning?.code).toBe("PROJECT_ONEDRIVE");
    expect(warning?.steps.join(" ")).toContain(RECOMMENDED_PROJECTS_DIR);
    expect(warning?.raw).toContain("OneDrive");
  });

  it("returns null for local projects", () => {
    expect(oneDriveWarning("C:\\wswift-projects\\HelloSwift")).toBeNull();
  });
});
