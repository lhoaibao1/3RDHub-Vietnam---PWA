import { Platform, StyleSheet } from "react-native"
import { useRouter } from "expo-router"
import { Ionicons } from "@expo/vector-icons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Pressable } from "./press"
import { tap } from "./chrome"
import { useAiStatus } from "./hooks"
import { sheet, shadow, t } from "./theme"

// Nút nổi mở trợ lý AI Ember (owner, 2026-12-04: "Trợ lý AI phải là icon trên màn hình"), giống bong bóng chat của
// web. Nằm góc phải trên thanh tab ở mọi tab; chỉ hiện khi đơn vị đã bật và cấu hình AI.
export function AiFab() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const ai = useAiStatus()
  if (!(ai.data?.enabled && ai.data?.configured)) return null
  // Khoảng trên thanh tab: thanh gốc iOS / Android ~ 49–80 điểm cộng vùng an toàn; thanh web cao 68 (+ cách đáy 10).
  const bottom = Platform.OS === "web" ? Math.max(10, insets.bottom) + 68 + 14 : insets.bottom + (Platform.OS === "ios" ? 66 : 92)
  return (
    <Pressable accessibilityLabel="Trợ lý AI" onPress={() => { tap(); router.push("/ai") }} style={({ pressed }) => [s.fab, { bottom }, pressed && { transform: [{ scale: 0.94 }] }]}>
      <Ionicons name="sparkles" size={26} color="#fff" />
    </Pressable>
  )
}
const s = sheet(() => StyleSheet.create({
  fab: { position: "absolute", right: 16, width: 58, height: 58, borderRadius: 29, backgroundColor: t.gold, alignItems: "center", justifyContent: "center", ...shadow, shadowOpacity: 0.28, shadowRadius: 12, elevation: 6, zIndex: 20 },
}))
