/**
 * macOS 설치용 앱과 .dmg를 release 폴더에 만든다. macOS에서만 쓴다.
 * 사용: yarn dist:mac
 *
 * Apple 인증서 없이 임시 서명만 한다. Apple Silicon은 서명이 없는 앱을 실행하지 않는다.
 * 인증서로 서명하고 공증하려면 packager의 osxSign, osxNotarize를 쓰고 codesign 줄을 지운다.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { packager } from "@electron/packager";

if (process.platform !== "darwin") throw new Error("macOS에서만 만들 수 있습니다.");

const NAME = "Encoder for Google Photo";
const root = path.resolve(import.meta.dirname, "..");
const release = path.join(root, "release");
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const run = (command, args) => execFileSync(command, args, { stdio: "inherit" });

const [appDir] = await packager({
  dir: root,
  out: release,
  overwrite: true,
  name: NAME,
  platform: "darwin",
  arch: process.arch,
  appBundleId: "com.skylogin.encoder-for-google-photo",
  appCategoryType: "public.app-category.video",
  asar: true,
  // main은 Node와 Electron 내장 모듈만 쓰고, 화면은 vite가 묶는다. 만든 파일만 넣는다.
  prune: false,
  ignore: (file) => file !== "" && !/^\/(dist(\/|$)|package\.json$)/.test(file)
});
const app = path.join(appDir, `${NAME}.app`);
run("codesign", ["--force", "--deep", "--sign", "-", app]);
run("codesign", ["--verify", "--deep", "--strict", app]);

// 열었을 때 응용 프로그램 폴더로 끌어다 놓을 수 있게 바로 가기를 함께 넣는다.
const staging = fs.mkdtempSync(path.join(os.tmpdir(), "encoder-dmg-"));
const dmg = path.join(release, `${NAME}-${version}-${process.arch}.dmg`);
try {
  run("ditto", [app, path.join(staging, `${NAME}.app`)]);
  fs.symlinkSync("/Applications", path.join(staging, "Applications"));
  run("hdiutil", ["create", "-quiet", "-ov", "-format", "UDZO", "-volname", NAME, "-srcfolder", staging, dmg]);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
console.log(`만든 파일: ${dmg}`);
