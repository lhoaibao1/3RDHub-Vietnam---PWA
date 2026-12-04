import { Alert, ScrollView, View } from "react-native"
import { Pressable } from "../../src/press"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api, upload } from "../../src/api"
import { appendPhotos, PhotoStrip, pickPhotos } from "../../src/photos"
import { useLocalSearchParams } from "expo-router"
import { lostStatus, useCan, useLost } from "../../src/hooks"
import { prompt } from "../../src/prompt"
import { Button } from "../../src/ui"
import { vnd, when } from "../../src/format"
import { Empty, Loading, t } from "../../src/ui"
import { TopBar } from "../../src/chrome"
import { Chip2, Hero, InfoGroup, InfoRow, Timeline } from "../../src/detail"
import { Text } from "../../src/text"
import { ymdVN } from "./index"

export default function LostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useLost()
  const qc = useQueryClient()
  const add = useMutation({
    mutationFn: async () => {
      const photos = await pickPhotos(8)
      if (!photos.length) return
      const form = new FormData()
      appendPhotos(form, "file", photos)
      await upload(`/api/v1/lost-orders/${id}/files`, form)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["lost"] }),
    onError: (e: Error) => Alert.alert("Chưa tải ảnh lên được", /forbidden|403/i.test(e.message) ? "Chỉ người tạo phiếu hoặc quản trị viên thêm được ảnh." : e.message),
  })
  const can = useCan()
  // Xử lý phiếu như bản web (owner, 2026-12-04: "xử lý báo mất cũng không làm gì được"): PUT /lost-orders/{id} {status, note}.
  // 3RD tiếp nhận → ADV xác nhận / Từ chối (quyền lost_orders.manage hoặc settings.manage);
  // ADV xác nhận → Ghi nhận / Từ chối (chỉ settings.manage).
  const admin = can("settings.manage"), handler = admin || can("lost_orders.manage")
  const act = useMutation({
    mutationFn: (v: { status: string; note: string }) => api(`/api/v1/lost-orders/${id}`, { method: "PUT", body: v }),
    onSuccess: async (_d, v) => { await qc.invalidateQueries({ queryKey: ["lost"] }); Alert.alert(v.status === "rejected" ? "Đã từ chối phiếu" : v.status === "recorded" ? "Đã ghi nhận phiếu" : "Đã xác nhận phiếu") },
    onError: (e: Error) => Alert.alert("Không cập nhật được phiếu", e.message),
  })
  const run = (status: string, label: string, code: string) => void prompt({ title: `${label} phiếu ${code}?`, message: "Ghi chú (không bắt buộc):", ok: label }).then((note) => { if (note !== null) act.mutate({ status, note: note.trim() }) })
  if (q.isPending) return <View style={{ flex: 1 }}><TopBar title="Phiếu báo đơn" /><Loading rows={3} /></View>
  const x = q.data?.find((r) => r.id === id)
  if (!x) return <View style={{ flex: 1 }}><TopBar title="Phiếu báo đơn" /><Empty text="Không tìm thấy phiếu này." icon="document-text-outline" /></View>
  const st = lostStatus(x)
  const files = x.files ?? []
  const steps = [...(x.history ?? [])].reverse()
  const actions: [string, string][] = x.status === "received" && handler ? [["adv_confirmed", "Xác nhận"], ["rejected", "Từ chối"]]
    : x.status === "adv_confirmed" && admin ? [["recorded", "Ghi nhận"], ["rejected", "Từ chối"]] : []
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title="Phiếu báo đơn" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: actions.length ? 130 : 40 }}>
        <Hero>
          <Text style={{ color: "#C9D6F5", fontSize: 12 }}>Phiếu {x.code}</Text>
          <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }} numberOfLines={2}>{x.campaign_name || "Chưa rõ chiến dịch"}</Text>
          <View style={{ flexDirection: "row" }}><Chip2 label={st.label} color={st.color} bg="#fff" /></View>
          {x.sale_amount ? <View><Text style={{ color: "#C9D6F5", fontSize: 12 }}>Giá trị đơn</Text><Text style={{ color: "#fff", fontSize: 30, fontWeight: "800" }}>{vnd(x.sale_amount)}</Text></View> : null}
        </Hero>
        <InfoGroup title="Thông tin đơn">
          <InfoRow first icon="pricetag-outline" color="#7C3AED" label="Mã đơn" value={x.order_code} copy />
          <InfoRow icon="call-outline" color="#15803D" label="SĐT khách hàng" value={x.customer_phone} />
          <InfoRow icon="calendar-outline" color="#2563EB" label="Ngày phát sinh" value={ymdVN(x.occurred_at)} />
          {x.description ? <InfoRow icon="chatbox-ellipses-outline" color="#B45309" label="Mô tả" value={x.description} /> : null}
        </InfoGroup>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginHorizontal: 6 }}>
            <Text style={{ color: t.sub, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6 }}>Ảnh bằng chứng ({files.length}/8)</Text>
            {files.length < 8 ? <Pressable onPress={() => add.mutate()} disabled={add.isPending} hitSlop={8}><Text style={{ color: t.navy2, fontWeight: "700" }}>{add.isPending ? "Đang tải lên…" : "+ Thêm ảnh"}</Text></Pressable> : null}
          </View>
          {files.length ? <PhotoStrip urls={files.map((f) => `/api/v1/lost-orders/${x.id}/files/${f}`)} /> : <Text style={{ color: t.sub, marginLeft: 6 }}>Chưa có ảnh nào. Thêm ảnh chụp màn hình, biên nhận… để đối soát nhanh hơn.</Text>}
        </View>
        <InfoGroup title="Người báo">
          <InfoRow first icon="person-outline" color="#DB2777" label="Thành viên" value={x.reporter_name} sub={x.reporter_code} />
          <InfoRow icon="time-outline" color="#6B7280" label="Ngày báo" value={when(x.created_at)} />
        </InfoGroup>
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.sub, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginLeft: 6 }}>Lịch sử xử lý</Text>
          {steps.length ? <Timeline steps={steps.map((h) => ({ title: h.label || lostStatus({ status: h.status ?? "" }).label, color: lostStatus({ status: h.status ?? "" }).color, note: h.note, sub: [h.by, h.at ? when(h.at) : ""].filter(Boolean).join(" · ") }))} /> : <Text style={{ color: t.sub, marginLeft: 6 }}>Chưa có bước xử lý.</Text>}
        </View>
      </ScrollView>
      {actions.length ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", gap: 10, padding: 16, paddingBottom: 28, backgroundColor: t.card, borderTopWidth: 1, borderTopColor: t.line }}>
          {actions.map(([st, label]) => (
            <View key={st} style={{ flex: st === "rejected" ? 1 : 1.4 }}>
              <Button label={label} kind={st === "rejected" ? "ghost" : "primary"} icon={st === "rejected" ? undefined : "checkmark-circle-outline"} busy={act.isPending && act.variables?.status === st} disabled={act.isPending} onPress={() => run(st, label, x.code)} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}
