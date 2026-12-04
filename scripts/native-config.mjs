// Cấu hình cho bản cài thật (APK Android, .ipa iOS) và cho bản cập nhật gửi tới chúng (owner, 2026-12-04: "app update
// thông qua API, không cần cài đặt, deploy lên là tự nhảy").
//   node scripts/native-config.mjs [buildNumber]
// - Bật Expo Updates, kênh "app": mỗi lần mở / quay lại app, app hỏi máy chủ Expo, có bản mới thì tải và nạp lại
//   (src/autoupdate.ts). Không cần cài lại file.
// - runtimeVersion cố định NATIVE_RUNTIME (không theo version như Expo Go): bản cập nhật JS chỉ chạy trên bản cài có
//   cùng phần native. Thêm / đổi thư viện native hay nâng SDK Expo → tăng số này, build lại và mọi người cài lại một lần.
// Không động tới app.json trong git: Expo Go (kênh preview / production) vẫn dùng runtime 1.0.0 như cũ.
import fs from "node:fs"

export const NATIVE_RUNTIME = "native-1"
const p = "app.json"
const a = JSON.parse(fs.readFileSync(p, "utf8"))
a.expo.runtimeVersion = NATIVE_RUNTIME
a.expo.updates = { ...(a.expo.updates || {}), enabled: true, checkAutomatically: "ON_LOAD", fallbackToCacheTimeout: 0, requestHeaders: { "expo-channel-name": "app" } }
const run = process.argv[2]
if (run) {
  a.expo.android.versionCode = Number(run)
  a.expo.ios.buildNumber = String(run)
  a.expo.version = a.expo.version.split(".").slice(0, 2).join(".") + "." + run
}
fs.writeFileSync(p, JSON.stringify(a, null, 2))
console.log("native config:", NATIVE_RUNTIME, "channel app", run ? `build ${run}` : "")
