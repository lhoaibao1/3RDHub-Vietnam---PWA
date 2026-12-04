import { useEffect, useRef, useState } from "react"
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, View } from "react-native"
import * as Clipboard from "expo-clipboard"
import { Ionicons } from "@expo/vector-icons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api, ApiError, raw } from "../src/api"
import { useAuth } from "../src/auth"
import { useAiStatus } from "../src/hooks"
import { GlassButton, TopBar, tap } from "../src/chrome"
import { Pressable } from "../src/press"
import { PickerSheet } from "../src/sheet"
import { Text, TextInput } from "../src/text"
import { Empty, ErrorBox, Loading, t } from "../src/ui"
import { sheet, shadow } from "../src/theme"
import { L } from "../src/i18n"

// Trợ lý AI "Ember" của HUB trong app (owner, 2026-12-04: "thiếu con AI của t"). Cùng API với khung chat của web:
//   GET  /tenant/ai/status         → { enabled, configured, persona { name, greeting } }
//   GET  /tenant/ai/conversations  → [{ id, title, mode }]      GET/DELETE /tenant/ai/conversations/{id}
//   POST /tenant/ai/chat { thread_id, message, mode, campaign_id, voice, stream } → { thread_id, message }
// Câu trả lời dạng luồng (text/event-stream: delta / done / error) hay JSON đều đọc được; app đọc cả câu một lần.
// Chưa làm: nói chuyện bằng giọng (ghi âm + đọc to) và tải báo cáo Excel, hai việc đó vẫn ở bản web.
type Source = { kind?: string; label?: string; url?: string }
type Msg = { role: "user" | "assistant"; content: string; sources?: Source[]; created_at?: number | string }
type Thread = { id: string; title: string; mode?: string }
type Reply = { thread_id: string; message: Msg }

const MODES = [
  { key: "coach", label: "Lên đơn & traffic", icon: "rocket-outline", sub: "Hiểu offer, chọn đúng khách hàng, lên kế hoạch ra đơn." },
  { key: "analytics", label: "Phân tích", icon: "analytics-outline", sub: "Đọc số liệu của bạn và tìm việc cần cải thiện." },
  { key: "support", label: "Tư vấn & hỗ trợ", icon: "chatbubbles-outline", sub: "Hướng dẫn HUB, kịch bản tư vấn và chăm sóc khách." },
] as const


async function ask(body: { thread_id: string; message: string; mode: string; campaign_id: string; voice: boolean; stream: boolean }): Promise<Reply> {
  const res = await raw("/api/v1/tenant/ai/chat", body)
  const text = await res.text()
  if (!res.ok) {
    let m = ""
    try { m = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? "" } catch {}
    throw new ApiError(res.status, "ai", m || "Chưa kết nối được trợ lý.")
  }
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) return (JSON.parse(text) as { data: Reply }).data
  // Luồng SSE đã nhận đủ: ghép các đoạn "delta", lấy gói "done".
  let done: Reply | null = null, acc = ""
  for (const block of text.split("\n\n")) {
    const ev = block.match(/^event: (.+)$/m)?.[1]
    const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n")
    if (!data) continue
    const j = JSON.parse(data) as { text?: string; content?: string; message?: string | Msg; error?: string; thread_id?: string }
    if (ev === "delta") acc += j.text || j.content || ""
    if (ev === "error") throw new Error((typeof j.message === "string" ? j.message : "") || j.error || "Trợ lý chưa trả lời được.")
    if (ev === "done") done = j as Reply
  }
  if (!done) throw new Error("Kết nối bị ngắt. Bạn gửi lại câu hỏi nhé.")
  if (!done.message?.content && acc) done.message = { role: "assistant", content: acc, sources: done.message?.sources }
  return done
}

/** Hiện câu trả lời dạng markdown đơn giản: tiêu đề, gạch đầu dòng, số thứ tự, **đậm**, bảng | a | b |. */
function Rich({ text, color }: { text: string; color: string }) {
  const bold = (line: string, key: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g)
    return <Text key={key} selectable style={{ color, fontSize: 15, lineHeight: 22 }}>{parts.map((p, i) => (/^\*\*[^*]+\*\*$/.test(p) ? <Text key={i} style={{ fontWeight: "800" }}>{p.slice(2, -2)}</Text> : p.replace(/`/g, "")))}</Text>
  }
  const lines = text.replace(/\r/g, "").split("\n")
  const out: React.ReactNode[] = []
  lines.forEach((l, i) => {
    const k = String(i)
    if (!l.trim()) { out.push(<View key={k} style={{ height: 6 }} />); return }
    if (/^\s*\|?\s*:?-{3,}/.test(l)) return // dòng kẻ của bảng
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const cells = l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())
      out.push(<View key={k} style={{ flexDirection: "row", gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.line, paddingVertical: 4 }}>{cells.map((c, j) => <View key={j} style={{ flex: 1 }}>{bold(c, `${k}-${j}`)}</View>)}</View>)
      return
    }
    const h = l.match(/^#{1,6}\s+(.*)$/)
    if (h) { out.push(<Text key={k} style={{ color, fontWeight: "800", fontSize: 16, marginTop: 4 }}>{h[1]!.replace(/\*\*/g, "")}</Text>); return }
    const b = l.match(/^\s*[-*•]\s+(.*)$/)
    if (b) { out.push(<View key={k} style={{ flexDirection: "row", gap: 6, paddingLeft: 4 }}><Text style={{ color, fontSize: 15, lineHeight: 22 }}>•</Text><View style={{ flex: 1 }}>{bold(b[1]!, k)}</View></View>); return }
    const n = l.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (n) { out.push(<View key={k} style={{ flexDirection: "row", gap: 6, paddingLeft: 4 }}><Text style={{ color, fontSize: 15, lineHeight: 22, fontWeight: "700" }}>{n[1]}.</Text><View style={{ flex: 1 }}>{bold(n[2]!, k)}</View></View>); return }
    const q = l.match(/^>\s?(.*)$/)
    if (q) { out.push(<View key={k} style={{ borderLeftWidth: 3, borderLeftColor: t.gold, paddingLeft: 8 }}>{bold(q[1]!, k)}</View>); return }
    out.push(bold(l, k))
  })
  return <View style={{ gap: 2 }}>{out}</View>
}

export default function Assistant() {
  const insets = useSafeAreaInsets()
  const qc = useQueryClient()
  const { user } = useAuth()
  const status = useAiStatus()
  const on = !!(status.data?.enabled && status.data?.configured)
  const threads = useQuery({ queryKey: ["ai-threads"], queryFn: () => api<{ data: Thread[] }>("/api/v1/tenant/ai/conversations").then((r) => r.data ?? []), enabled: on })
  const camps = useQuery({ queryKey: ["campaigns-ai"], queryFn: () => api<{ data: { id: string; name: string; status?: string }[] }>("/api/v1/campaigns").then((r) => (r.data ?? []).filter((c) => c.status !== "archived")), enabled: on, retry: 0 })
  const [mode, setMode] = useState<string>("coach")
  const [campaign, setCampaign] = useState("")
  const [thread, setThread] = useState("")
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState("")
  const [pick, setPick] = useState<"" | "history" | "campaign">("")
  const list = useRef<FlatList<Msg>>(null)
  const name = status.data?.persona?.name || "Ember"
  useEffect(() => { const id = setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80); return () => clearTimeout(id) }, [msgs.length, busy])

  const fresh = (m = mode) => { if (busy) return; tap(); setThread(""); setMsgs([]); setError(""); setMode(m) }
  const open = async (id: string) => {
    setPick(""); setOpening(true); setError("")
    try {
      const r = await api<{ data: Msg[] }>(`/api/v1/tenant/ai/conversations/${id}`)
      setThread(id); setMsgs(r.data ?? []); setMode(threads.data?.find((x) => x.id === id)?.mode || "coach")
    } catch (e) { setError(e instanceof Error ? e.message : "Không mở được lịch sử.") } finally { setOpening(false) }
  }
  const remove = (x: Thread) => Alert.alert("Xóa cuộc trò chuyện này?", x.title, [{ text: "Hủy", style: "cancel" }, {
    text: "Xóa", style: "destructive", onPress: () => void api(`/api/v1/tenant/ai/conversations/${x.id}`, { method: "DELETE" }).then(() => { if (thread === x.id) fresh(); void threads.refetch() }, (e: Error) => Alert.alert("Không xóa được", e.message)),
  }])
  const send = async (text = input) => {
    const m = text.trim()
    if (!m || busy) return
    tap(); setError(""); setInput(""); setBusy(true)
    setMsgs((v) => [...v, { role: "user", content: m, created_at: Date.now() }])
    try {
      const r = await ask({ thread_id: thread, message: m, mode, campaign_id: campaign, voice: false, stream: false })
      setThread(r.thread_id); setMsgs((v) => [...v, r.message])
      if (r.message.sources?.some((s) => s.kind === "tracking_link")) void qc.invalidateQueries({ queryKey: ["links"] })
      void threads.refetch()
    } catch (e) {
      setMsgs((v) => v.slice(0, -1)); setInput(m)
      setError(e instanceof Error ? e.message : "Chưa gửi được câu hỏi.")
    } finally { setBusy(false) }
  }
  const source = (s: Source) => {
    tap()
    if (!s.url) return
    if (s.kind === "tracking_link") { void Clipboard.setStringAsync(s.url); Alert.alert("Đã chép link", s.url); return }
    if (s.kind === "web" && /^https?:/.test(s.url)) { void Linking.openURL(s.url); return }
    Alert.alert("Mở trên bản web", "Báo cáo Excel tải được trên bản web của HUB.")
  }

  const current = threads.data?.find((y) => y.id === thread)
  const historyBtn = on ? (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {current ? <GlassButton icon="trash-outline" onPress={() => remove(current)} /> : null}
      <GlassButton icon="time-outline" onPress={() => { tap(); setPick("history") }} />
      <GlassButton icon="create-outline" onPress={() => fresh()} />
    </View>
  ) : undefined
  if (status.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Trợ lý AI" /><Loading rows={3} /></View>
  if (status.isError) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Trợ lý AI" /><ErrorBox error={status.error} retry={() => status.refetch()} /></View>
  if (!on) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Trợ lý AI" /><Empty text={status.data?.enabled === false ? "Trợ lý AI chưa được bật cho đơn vị của bạn. Quản trị viên bật trong Cài đặt → AI trên bản web." : "Trợ lý AI chưa được cấu hình. Báo quản trị viên kiểm tra Cài đặt → AI trên bản web."} icon="sparkles-outline" /></View>

  const campName = camps.data?.find((c) => c.id === campaign)?.name
  const me = user?.display_name || "Bạn"
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title={L(`Trợ lý ${name}`)} right={historyBtn} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <FlatList
          ref={list}
          data={msgs}
          keyExtractor={(_, i) => String(i)}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
          ListHeaderComponent={
            <View style={{ gap: 10, marginBottom: 4 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {MODES.map((x) => (
                  <Pressable key={x.key} onPress={() => (msgs.length ? fresh(x.key) : setMode(x.key))} style={[s.mode, mode === x.key && { backgroundColor: t.solid, borderColor: t.solid }]}>
                    <Ionicons name={x.icon} size={15} color={mode === x.key ? "#fff" : t.navy} />
                    <Text style={{ color: mode === x.key ? "#fff" : t.text, fontWeight: "700", fontSize: 13 }}>{x.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {camps.data?.length ? (
                <Pressable onPress={() => { tap(); setPick("campaign") }} style={s.camp}>
                  <Ionicons name="megaphone-outline" size={15} color={t.sub} />
                  <Text style={{ flex: 1, color: t.text, fontSize: 13 }} numberOfLines={1}>{campName || "Mọi chiến dịch"}</Text>
                  <Ionicons name="chevron-down" size={15} color={t.sub} />
                </Pressable>
              ) : null}
            </View>
          }
          ListEmptyComponent={opening ? <Loading rows={2} /> : (
            <View style={{ alignItems: "center", gap: 12, paddingTop: 30, paddingHorizontal: 12 }}>
              <View style={s.logo}><Ionicons name="sparkles" size={30} color="#fff" /></View>
              <Text style={{ color: t.text, fontWeight: "800", fontSize: 18, textAlign: "center" }}>{status.data?.persona?.greeting || `${name} đây. Giao việc đi, rồi làm cho tới nơi nhé!`}</Text>
              <Text style={{ color: t.sub, textAlign: "center" }}>{MODES.find((x) => x.key === mode)?.sub}</Text>
              <View style={{ gap: 8, alignSelf: "stretch", marginTop: 6 }}>
                {(mode === "analytics" ? ["Tuần này tôi ra bao nhiêu đơn, tỉ lệ duyệt thế nào?", "Chiến dịch nào đang hiệu quả nhất với tôi?"]
                  : mode === "support" ? ["Kịch bản tư vấn khách mở thẻ tín dụng", "Hướng dẫn tôi rút tiền hoa hồng"]
                  : ["Gợi ý offer dễ ra đơn cho người mới", "Lên kế hoạch ra 10 đơn trong tuần này"]).map((q) => (
                  <Pressable key={q} onPress={() => void send(q)} style={s.suggest}><Text style={{ color: t.text, fontSize: 14 }}>{q}</Text><Ionicons name="arrow-forward" size={15} color={t.sub} /></Pressable>
                ))}
              </View>
            </View>
          )}
          renderItem={({ item: m }) => {
            const mine = m.role === "user"
            return (
              <View style={{ alignItems: mine ? "flex-end" : "flex-start", gap: 4 }}>
                <Text style={{ color: t.sub, fontSize: 11, marginHorizontal: 6 }}>{mine ? me : name}</Text>
                <Pressable onLongPress={() => { void Clipboard.setStringAsync(m.content); Alert.alert("Đã sao chép") }} style={[s.bubble, mine ? s.mine : s.theirs]}>
                  {mine ? <Text selectable style={{ color: "#fff", fontSize: 15, lineHeight: 22 }}>{m.content}</Text> : <Rich text={m.content} color={t.text} />}
                </Pressable>
                {!mine && m.sources?.length ? (
                  <View style={{ gap: 6, maxWidth: "92%" }}>
                    {m.sources.filter((x) => x.url).map((x, i) => (
                      <Pressable key={`${x.url}-${i}`} onPress={() => source(x)} style={s.source}>
                        <Ionicons name={x.kind === "tracking_link" ? "link-outline" : x.kind === "download" ? "download-outline" : "globe-outline"} size={15} color={t.navy} />
                        <Text style={{ flex: 1, color: t.text, fontSize: 13 }} numberOfLines={1}>{x.label || x.url}</Text>
                        <Text style={{ color: t.navy2, fontSize: 12, fontWeight: "700" }}>{x.kind === "tracking_link" ? "Chép" : "Mở"}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            )
          }}
          ListFooterComponent={busy ? <View style={[s.bubble, s.theirs, { flexDirection: "row", gap: 8, alignItems: "center", alignSelf: "flex-start", marginTop: 12 }]}><ActivityIndicator color={t.navy} size="small" /><Text style={{ color: t.sub }}>{name} đang trả lời…</Text></View> : undefined}
        />
        {error ? <View style={s.err}><Ionicons name="alert-circle" size={16} color={t.bad} /><Text style={{ color: t.bad, flex: 1 }}>{error}</Text></View> : null}
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput style={s.input} placeholder={L(`Hỏi ${name}…`)} placeholderTextColor={t.sub} value={input} onChangeText={setInput} multiline maxLength={4000} />
          <Pressable onPress={() => void send()} disabled={busy || !input.trim()} style={[s.send, (busy || !input.trim()) && { opacity: 0.4 }]}><Ionicons name="arrow-up" size={20} color="#fff" /></Pressable>
        </View>
      </KeyboardAvoidingView>
      <PickerSheet open={pick === "campaign"} title="Chiến dịch" value={campaign}
        options={[{ value: "", label: "Mọi chiến dịch" }, ...(camps.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        onPick={setCampaign} onClose={() => setPick("")} />
      <PickerSheet open={pick === "history"} title="Cuộc trò chuyện" value={thread}
        options={[{ value: "__new", label: "+ Cuộc trò chuyện mới" }, ...(threads.data ?? []).map((x) => ({ value: x.id, label: x.title || "Không tên", sub: MODES.find((m) => m.key === x.mode)?.label }))]}
        onPick={(v) => { if (v === "__new") { setPick(""); fresh() } else void open(v) }} onClose={() => setPick("")} />
    </View>
  )
}

const s = sheet(() => StyleSheet.create({
  mode: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: t.card, borderWidth: 1, borderColor: t.line },
  camp: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: t.card, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12, borderWidth: 1, borderColor: t.line },
  logo: { width: 64, height: 64, borderRadius: 32, backgroundColor: t.gold, alignItems: "center", justifyContent: "center" },
  suggest: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "space-between", backgroundColor: t.card, borderRadius: 14, padding: 12, ...shadow },
  bubble: { maxWidth: "92%", borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14 },
  mine: { backgroundColor: t.solid, borderBottomRightRadius: 6 },
  theirs: { backgroundColor: t.card, borderBottomLeftRadius: 6, ...shadow },
  source: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: t.card, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: t.line },
  err: { flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: t.badSoft, borderRadius: 10, padding: 10, marginHorizontal: 16, marginBottom: 6 },
  bar: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, backgroundColor: t.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
  input: { flex: 1, minHeight: 42, maxHeight: 120, backgroundColor: t.bg, borderRadius: 21, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontSize: 15, color: t.text },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: t.gold, alignItems: "center", justifyContent: "center" },
}))
