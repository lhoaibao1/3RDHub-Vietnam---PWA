import { Alert, Linking, ScrollView, View } from "react-native"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { api } from "../../src/api"
import { prompt } from "../../src/prompt"
import { share } from "../../src/share"
import { Pressable } from "../../src/press"
import { useLocalSearchParams, useRouter } from "expo-router"
import { Ionicons } from "@expo/vector-icons"
import { commissionOf, kycOf, memberState, orderCode, orderStatus, useCampaigns, useCan, useMembers, useOrders } from "../../src/hooks"
import { day, num, vnd, vndShort, when } from "../../src/format"
import { Avatar, Empty, Loading, t } from "../../src/ui"
import { TopBar, tap } from "../../src/chrome"
import { Chip2, Hero, InfoGroup, InfoRow, StatBar } from "../../src/detail"
import { Text } from "../../src/text"
import { shadow } from "../../src/theme"

// Thao tác quản trị trên một thành viên (owner, 2026-12-04), cùng API với bản web, chỉ hiện khi có quyền publishers.manage:
// sửa hồ sơ / vai trò (màn /members/edit), gửi lại email, link đặt lại mật khẩu, tắt 2 lớp, miễn định danh,
// khoá / mở khoá đăng nhập, xoá. Trạng thái đăng nhập và định danh lấy từ GET /publishers/{id}/profile.
type Profile = { login?: { user_id?: string; status?: string } | null; kyc?: { status?: string } | null; kyc_exempt?: boolean }
function AdminActions({ id, name, email }: { id: string; name: string; email?: string }) {
  const router = useRouter()
  const qc = useQueryClient()
  const prof = useQuery({ queryKey: ["publisher-profile", id], queryFn: () => api<{ data: Profile }>(`/api/v1/publishers/${id}/profile`).then((r) => r.data), retry: 0 })
  const p = prof.data
  const locked = p?.login?.status === "locked"
  const refresh = () => Promise.all(["members", "tenant-members", "publisher-profile", "kyc-admin"].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  const confirm = (title: string, msg: string, ok: string, run: () => Promise<unknown>, danger = false) => Alert.alert(title, msg, [
    { text: "Hủy", style: "cancel" },
    { text: ok, style: danger ? "destructive" : "default", onPress: () => void run().catch((e: Error) => Alert.alert("Không thực hiện được", e.message)) },
  ])
  const SENT: Record<string, string> = { verify: "Đã gửi lại email xác nhận đăng ký", welcome: "Đã gửi lại email tài khoản kèm mật khẩu đầu tiên mới", set_password: "Đã gửi email đặt lại mật khẩu" }
  const resend = () => confirm("Gửi lại email", `Gửi lại email cho ${email || name}?`, "Gửi lại", async () => {
    const r = await api<{ data: { sent?: string; email?: string } }>(`/api/v1/publishers/${id}/resend-mail`, { method: "POST", body: {} })
    Alert.alert(SENT[r.data.sent ?? ""] ?? "Đã gửi email", r.data.email)
  })
  const resetLink = () => confirm("Link đặt lại mật khẩu", "Chỉ làm khi đã xác minh đúng người (gọi điện, đối chiếu CCCD). Link dùng một lần, hết hạn sau 30 phút; link cũ (nếu có) hết hiệu lực.", "Tạo link", async () => {
    const r = await api<{ data: { link: string; expires_at?: string } }>(`/api/v1/publishers/${id}/reset-link`, { method: "POST", body: {} })
    const until = r.data.expires_at ? new Date(r.data.expires_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : ""
    Alert.alert("Gửi link này cho thành viên", `${r.data.link}\n\nDùng được tới ${until}. Họ mở link và tự đặt mật khẩu mới.`, [
      { text: "Chép link", onPress: () => void Clipboard.setStringAsync(r.data.link) },
      { text: "Chia sẻ", onPress: () => void share(`Link đặt lại mật khẩu 3RDHub (dùng một lần, hết hạn lúc ${until}): ${r.data.link}`) },
    ])
  })
  const twofa = () => confirm("Tắt xác thực 2 lớp", "Tắt xác thực 2 lớp của thành viên này và đăng xuất họ khỏi mọi thiết bị? Họ sẽ tự bật lại sau.", "Tắt 2 lớp", async () => {
    await api(`/api/v1/publishers/${id}/2fa/reset`, { method: "POST", body: {} }); Alert.alert("Đã tắt xác thực 2 lớp của thành viên")
  }, true)
  const exempt = (on: boolean) => {
    const uid = p?.login?.user_id
    if (!uid) { Alert.alert("Chưa có tài khoản đăng nhập", "Thành viên cần có tài khoản trước khi miễn định danh."); return }
    const go = (note: string) => api(`/api/v1/tenant/kyc/${uid}/exempt`, { method: "POST", body: { exempt: on, note } }).then(async () => { await refresh(); Alert.alert(on ? "Đã miễn định danh" : "Đã bỏ miễn định danh") })
    if (!on) { confirm("Bỏ miễn định danh", "Thành viên sẽ phải làm eKYC khi dùng hệ thống.", "Bỏ miễn", () => go("")); return }
    void prompt({ title: "Miễn định danh", message: "Cho thành viên này dùng hệ thống mà không cần định danh? Có thể bỏ miễn bất cứ lúc nào. Ghi chú (không bắt buộc):", ok: "Miễn định danh" }).then((note) => { if (note !== null) void go(note.trim()).catch((e: Error) => Alert.alert("Không lưu được", e.message)) })
  }
  const lock = () => confirm(locked ? "Mở khóa tài khoản" : "Khóa tài khoản", locked ? `Cho ${name} đăng nhập lại?` : `${name} sẽ không đăng nhập được nữa. Dữ liệu, đơn hàng và hoa hồng vẫn giữ nguyên.`, locked ? "Mở khóa" : "Khóa", async () => {
    await api(`/api/v1/publishers/${id}/access`, { method: "PUT", body: { locked: !locked } }); await refresh(); Alert.alert(locked ? "Đã mở khóa tài khoản" : "Đã khóa tài khoản")
  }, !locked)
  const remove = () => confirm("Xóa thành viên", `Xóa hẳn ${name}${email ? ` (${email})` : ""}? Không hoàn tác được. Nếu thành viên đã có đơn hoặc hoa hồng, hãy Khóa thay vì xóa.`, "Xóa", async () => {
    try { await api(`/api/v1/publishers/${id}`, { method: "DELETE" }) } catch (e) { Alert.alert("Không xóa được", `${e instanceof Error ? e.message : ""}\nHãy dùng Khóa tài khoản thay vì xóa.`); return }
    await refresh(); Alert.alert("Đã xóa thành viên", email); router.back()
  }, true)
  const exempted = !!p?.kyc_exempt, kycApproved = p?.kyc?.status === "approved"
  return (
    <InfoGroup title="Quản trị">
      <InfoRow first icon="create-outline" color={t.navy2} label="Sửa hồ sơ, vai trò, người quản lý" value="Sửa thành viên" onPress={() => { tap(); router.push({ pathname: "/members/edit", params: { id } }) }} />
      <InfoRow icon="mail-unread-outline" color="#2563EB" label="Thư mời / xác nhận / mật khẩu" value="Gửi lại email" onPress={resend} />
      <InfoRow icon="key-outline" color="#B45309" label="Dùng một lần, hết hạn sau 30 phút" value="Tạo link đặt lại mật khẩu" onPress={resetLink} />
      <InfoRow icon="shield-outline" color="#7C3AED" label="Khi thành viên mất máy xác thực" value="Tắt xác thực 2 lớp" onPress={twofa} />
      {exempted ? <InfoRow icon="id-card-outline" color="#0F766E" label="Đang được miễn định danh" value="Bỏ miễn định danh" onPress={() => exempt(false)} />
        : !kycApproved ? <InfoRow icon="id-card-outline" color="#0F766E" label="Dùng hệ thống không cần eKYC" value="Miễn định danh" onPress={() => exempt(true)} /> : null}
      {p?.login ? <InfoRow icon={locked ? "lock-open-outline" : "lock-closed-outline"} color={locked ? t.ok : t.warn} label={locked ? "Tài khoản đang bị khóa" : "Chặn đăng nhập, giữ nguyên dữ liệu"} value={locked ? "Mở khóa tài khoản" : "Khóa tài khoản"} onPress={lock} /> : null}
      <InfoRow icon="trash-outline" color={t.bad} label="Không hoàn tác được" value="Xóa thành viên" valueColor={t.bad} onPress={remove} />
    </InfoGroup>
  )
}

export default function MemberDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const can = useCan()
  const q = useMembers()
  const orders = useOrders()
  const camps = useCampaigns()
  if (q.isPending) return <View style={{ flex: 1 }}><TopBar title="Thành viên" /><Loading rows={3} /></View>
  const m = q.data?.find((x) => x.id === id)
  if (!m) return <View style={{ flex: 1 }}><TopBar title="Thành viên" /><Empty text="Không tìm thấy thành viên này." icon="person-outline" /></View>
  const mine = (orders.data ?? []).filter((o) => o.publisher_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const ok = mine.filter((o) => o.status === "approved" || o.status === "paid")
  const k = kycOf(m.kyc_status), state = memberState(m.status)
  const act = (icon: keyof typeof Ionicons.glyphMap, label: string, url: string) => (
    <Pressable onPress={() => { tap(); void Linking.openURL(url) }} style={({ pressed }) => [{ flex: 1, alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 14, paddingVertical: 10 }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={20} color="#fff" /><Text style={{ color: "#fff", fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  )
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title="Thành viên" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
        <Hero style={{ alignItems: "center" }}>
          <View style={{ padding: 4, borderRadius: 60, backgroundColor: "rgba(255,255,255,0.25)" }}><Avatar url={m.avatar_url} name={m.name} size={84} /></View>
          <Text style={{ color: "#fff", fontSize: 20, fontWeight: "800" }} numberOfLines={1}>{m.name}</Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
            {m.role ? <Chip2 label={m.role} bg={t.gold} /> : null}
            {m.rd_code ? <Chip2 label={`Mã ${m.rd_code}`} /> : null}
            <Chip2 label={k[0]} color={k[1]} bg="#fff" />
            {state ? <Chip2 label={state.label} color={state.tone === "bad" ? t.bad : t.warn} bg="#fff" /> : null}
          </View>
          {m.phone || m.email ? (
            <View style={{ flexDirection: "row", gap: 8, alignSelf: "stretch" }}>
              {m.phone ? act("call", "Gọi", `tel:${m.phone}`) : null}
              {m.phone ? act("chatbubble-ellipses", "Zalo", `https://zalo.me/${m.phone.replace(/\D/g, "")}`) : null}
              {m.email ? act("mail", "Email", `mailto:${m.email}`) : null}
            </View>
          ) : null}
        </Hero>
        <StatBar items={[{ k: "Số đơn", v: num(mine.length) }, { k: "Đơn duyệt", v: num(ok.length), color: t.ok }, { k: "Giá trị đơn", v: vndShort(mine.reduce((a, o) => a + (o.sale_amount || 0), 0)) }, { k: "Hoa hồng", v: vndShort(commissionOf(mine)), color: t.gold }]} />
        <InfoGroup title="Liên hệ">
          <InfoRow first icon="mail-outline" color="#2563EB" label="Email" value={m.email} copy={!!m.email} />
          <InfoRow icon="call-outline" color="#15803D" label="Số điện thoại" value={m.phone} copy={!!m.phone} />
          {m.created_at ? <InfoRow icon="calendar-outline" color="#6B7280" label="Ngày tham gia" value={day(m.created_at)} /> : null}
        </InfoGroup>
        {can("publishers.manage") ? <AdminActions id={m.id} name={m.name} email={m.email} /> : null}
        <InfoGroup title="Tuyến quản lý">
          <InfoRow first icon="people-outline" color="#0F766E" label="Nhóm" value={m.team} />
          <InfoRow icon="map-outline" color="#B45309" label="Khu vực" value={m.region} />
          <InfoRow icon="shield-outline" color="#7C3AED" label="TeamLead" value={m.team_lead_name} />
          <InfoRow icon="briefcase-outline" color={t.navy2} label="AM" value={m.am_name} />
          {m.hod_name ? <InfoRow icon="ribbon-outline" color={t.gold} label="HOD" value={m.hod_name} /> : null}
        </InfoGroup>
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.sub, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginLeft: 6 }}>Đơn gần đây</Text>
          {mine.slice(0, 10).map((o) => {
            const st = orderStatus(o.status)
            return (
              <Pressable key={o.id} onPress={() => { tap(); router.push(`/order/${o.id}`) }} style={({ pressed }) => [{ backgroundColor: t.card, borderRadius: 16, padding: 12, gap: 6, ...shadow }, pressed && { opacity: 0.85 }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ flex: 1, fontWeight: "700", color: t.text }} numberOfLines={1}>{camps.data?.find((c) => c.id === o.campaign_id)?.name || "Đơn hàng"}</Text>
                  <View style={{ backgroundColor: st.soft, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: st.color, fontSize: 11, fontWeight: "700" }}>{st.label}</Text></View>
                </View>
                <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: t.sub, fontSize: 12 }}>{orderCode(o) || "Không có mã"} · {when(o.created_at)}</Text>
                    <Text style={{ color: t.text, fontWeight: "800", fontSize: 17 }}>{vnd(o.sale_amount)}</Text>
                  </View>
                  <Text style={{ color: t.gold, fontWeight: "700", fontSize: 13 }}>HH {vnd(o.publisher_commission)}</Text>
                </View>
              </Pressable>
            )
          })}
          {!mine.length ? <Text style={{ color: t.sub, marginLeft: 6 }}>Thành viên này chưa có đơn.</Text> : null}
        </View>
      </ScrollView>
    </View>
  )
}
