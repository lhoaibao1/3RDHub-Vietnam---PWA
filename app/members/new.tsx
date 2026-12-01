import { useEffect, useMemo, useState } from "react"
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native"
import { useRouter } from "expo-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "../../src/api"
import { useAuth } from "../../src/auth"
import { useCan } from "../../src/hooks"
import { TopBar } from "../../src/chrome"
import { Field, Notice } from "../../src/form"
import { FilterButton, PickerSheet } from "../../src/sheet"
import { Button, Card, Empty, Loading, t } from "../../src/ui"
import { Text } from "../../src/text"

// Thêm thành viên trong app (owner, 2026-12-01: "không tạo được user mới"). Cùng API với nút "Thêm thành viên" của web
// (quyền publishers.manage): POST /publishers với đúng bộ khoá web gửi (server từ chối khoá lạ). Trả về
// data.account { existed, invited }: mật khẩu để trống → server gửi thư mời đặt mật khẩu.
// App chỉ tạo các vai trò dưới TeamLead (publisher / dsa / tsa) và chọn TeamLead quản lý trực tiếp; tạo TeamLead / AM
// cần xếp Team · Vùng · Kênh nên làm trên web.
type Role = { id: string; code: string; name: string }
type TenantMember = { id: string; display_name?: string; email?: string; roles?: string[] }
const ROLES_HERE = ["publisher", "dsa", "tsa"]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^(\+?84|0)[1-9][0-9 .]{8,12}$/

export default function NewMember() {
  const router = useRouter()
  const qc = useQueryClient()
  const can = useCan()
  const { user } = useAuth()
  const on = can("publishers.manage")
  const roles = useQuery({ queryKey: ["tenant-roles"], queryFn: () => api<{ data: Role[] }>("/api/v1/tenant/roles").then((r) => r.data ?? []), enabled: on })
  const members = useQuery({ queryKey: ["tenant-members"], queryFn: () => api<{ data: TenantMember[] }>("/api/v1/tenant/members").then((r) => r.data ?? []), enabled: on })
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", role: "", manager: "" })
  const [pick, setPick] = useState<"" | "role" | "manager">("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [tried, setTried] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }))

  const roleList = useMemo(() => (roles.data ?? []).filter((r) => ROLES_HERE.includes(r.code)), [roles.data])
  const codeOf = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r.code])), [roles.data])
  const leads = useMemo(() => (members.data ?? []).filter((m) => (m.roles ?? []).some((id) => codeOf.get(id) === "team_lead"))
    .sort((a, b) => (a.display_name || a.email || "").localeCompare(b.display_name || b.email || "", "vi")), [members.data, codeOf])
  // Mặc định: vai trò Publisher; TeamLead = chính mình nếu mình là TeamLead.
  useEffect(() => { if (!f.role && roleList.length) setF((x) => ({ ...x, role: roleList.find((r) => r.code === "publisher")?.id ?? roleList[0]!.id })) }, [roleList, f.role])
  useEffect(() => { const mine = leads.find((m) => m.email && m.email === user?.email); if (mine && !f.manager) setF((x) => ({ ...x, manager: mine.id })) }, [leads, user?.email]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!on) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Thêm thành viên" /><Empty text="Bạn chưa có quyền tạo thành viên. Dùng Mời CTV để gửi link đăng ký cho người mới." icon="lock-closed-outline" /></View>
  if (roles.isPending || members.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Thêm thành viên" /><Loading /></View>

  const err = {
    name: !f.name.trim() ? "Hãy nhập họ tên" : "",
    email: !EMAIL.test(f.email.trim()) ? "Email không hợp lệ" : "",
    phone: f.phone.trim() && !PHONE.test(f.phone.trim()) ? "Số điện thoại không hợp lệ" : "",
    password: f.password && f.password.length < 8 ? "Mật khẩu tối thiểu 8 ký tự" : "",
    role: !f.role ? "Hãy chọn vai trò" : "",
  }
  const bad = Object.values(err).some(Boolean)
  const roleName = roleList.find((r) => r.id === f.role)?.name ?? ""
  const lead = leads.find((m) => m.id === f.manager)
  const submit = async () => {
    setTried(true); setError("")
    if (bad) return
    setBusy(true)
    try {
      const r = await api<{ data: { account?: { existed?: boolean; invited?: boolean } } }>("/api/v1/publishers", {
        method: "POST",
        body: { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), role_id: f.role, manager_id: f.manager, advertiser_id: "", member_code: "", password: f.password, address: "", group_code: "", postback_url: "" },
      })
      await Promise.all([qc.invalidateQueries({ queryKey: ["members"] }), qc.invalidateQueries({ queryKey: ["tenant-members"] })])
      const a = r.data?.account
      Alert.alert("Đã tạo thành viên", a?.existed ? "Email này đã có tài khoản đăng nhập, giữ nguyên vai trò cũ."
        : a?.invited ? "Đã gửi thư mời đặt mật khẩu tới email của thành viên."
        : f.password ? "Thành viên đăng nhập bằng email và mật khẩu bạn vừa đặt." : "Chưa gửi được thư mời. Báo quản trị viên kiểm tra cài đặt email.")
      router.back()
    } catch (e) { setError(e instanceof Error ? e.message : "Không tạo được thành viên.") } finally { setBusy(false) }
  }
  const show = (k: keyof typeof err) => (tried ? err[k] : "")
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title="Thêm thành viên" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Card style={{ gap: 12 }}>
            <Field icon="person-outline" label="Họ tên *" placeholder="Nguyễn Văn A" value={f.name} onChangeText={set("name")} error={show("name")} />
            <Field icon="mail-outline" label="Email *" placeholder="email@vidu.com" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={show("email")} />
            <Field icon="call-outline" label="Số điện thoại" placeholder="09xx xxx xxx" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" error={show("phone")} />
            <View style={{ gap: 6 }}>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 13 }}>Vai trò *</Text>
              <View style={{ flexDirection: "row" }}><FilterButton label="Chọn vai trò" value={roleName} active={!!f.role} onPress={() => setPick("role")} /></View>
              {show("role") ? <Text style={{ color: t.bad, fontSize: 12 }}>{err.role}</Text> : null}
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ color: t.text, fontWeight: "700", fontSize: 13 }}>TeamLead quản lý trực tiếp</Text>
              <View style={{ flexDirection: "row" }}><FilterButton label="Không có TeamLead" value={lead?.display_name || lead?.email} active={!!f.manager} onPress={() => setPick("manager")} /></View>
            </View>
            <Field icon="key-outline" label="Mật khẩu ban đầu" placeholder="Để trống: gửi thư mời đặt mật khẩu qua email" value={f.password} onChangeText={set("password")} secure autoCapitalize="none" error={show("password")} />
          </Card>
          <Text style={{ color: t.sub, fontSize: 12, lineHeight: 17 }}>Tạo TeamLead, AM hoặc xếp Team · Vùng · Kênh vui lòng làm trên bản web. Hồ sơ định danh, ngân hàng thành viên tự bổ sung trong app.</Text>
          {error ? <Notice text={error} /> : null}
          <Button label="Tạo thành viên" icon="person-add-outline" busy={busy} onPress={() => void submit()} />
        </ScrollView>
      </KeyboardAvoidingView>
      <PickerSheet open={pick === "role"} title="Vai trò" value={f.role} options={roleList.map((r) => ({ value: r.id, label: r.name }))} onPick={set("role")} onClose={() => setPick("")} />
      <PickerSheet open={pick === "manager"} title="TeamLead quản lý" value={f.manager}
        options={[{ value: "", label: "Không có TeamLead" }, ...leads.map((m) => ({ value: m.id, label: m.display_name || m.email || "—", sub: m.email }))]}
        onPick={set("manager")} onClose={() => setPick("")} />
    </View>
  )
}
