import { useEffect, useMemo, useState } from "react"
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "../../src/api"
import { useCan } from "../../src/hooks"
import { TopBar } from "../../src/chrome"
import { Field, Notice } from "../../src/form"
import { FilterButton, PickerSheet } from "../../src/sheet"
import { Button, Card, Empty, ErrorBox, Loading, t } from "../../src/ui"
import { Text } from "../../src/text"

// Sửa thành viên (owner, 2026-12-04: "thành viên không tạo được, không sửa được, thiếu phân quyền"). Cùng API với hộp
// "Sửa thành viên" của web: GET /publishers/{id} rồi PUT /publishers/{id} với đúng bộ khoá web gửi (server từ chối khoá
// lạ). Có vai trò thì gửi kèm role_id + manager_id + advertiser_id; đã có tài khoản thì gửi lại danh sách leads cũ để
// không làm mất cấp dưới của TeamLead / AM. group_code (Team · Vùng · Kênh) và postback_url giữ nguyên giá trị cũ.
type Pub = Record<string, unknown> & { rd_code?: string; account?: { role_id?: string; manager_id?: string; advertiser_id?: string; member_id?: string; leads?: { id: string }[] } | null }
type Role = { id: string; code: string; name: string }
type TenantMember = { id: string; display_name?: string; email?: string; roles?: string[] }
const KEYS = ["name", "email", "status", "group_code", "postback_url", "phone", "id_number", "date_of_birth", "id_issue_date", "id_issue_place", "address", "tax_code", "bank_name", "bank_account_number", "bank_account_name"] as const
type Form = Record<(typeof KEYS)[number] | "role_id" | "manager_id" | "advertiser_id", string>
// Ai quản lý trực tiếp vai trò nào (giống web).
const MANAGER_OF: Record<string, string> = { publisher: "team_lead", dsa: "team_lead", tsa: "team_lead", team_lead: "am", am: "hod" }
const STATUS = [{ value: "approved", label: "Đang hoạt động" }, { value: "pending", label: "Chờ duyệt" }, { value: "disabled", label: "Ngừng hoạt động" }]
const DATE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function EditMember() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const qc = useQueryClient()
  const can = useCan()
  const on = can("publishers.manage")
  const pub = useQuery({ queryKey: ["publisher", id], queryFn: () => api<{ data: Pub }>(`/api/v1/publishers/${id}`).then((r) => r.data), enabled: on && !!id })
  const roles = useQuery({ queryKey: ["tenant-roles"], queryFn: () => api<{ data: Role[] }>("/api/v1/tenant/roles").then((r) => r.data ?? []), enabled: on })
  const members = useQuery({ queryKey: ["tenant-members"], queryFn: () => api<{ data: TenantMember[] }>("/api/v1/tenant/members").then((r) => r.data ?? []), enabled: on })
  const [f, setF] = useState<Form | null>(null)
  const [pick, setPick] = useState<"" | "role" | "manager" | "status">("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const d = pub.data
    if (!d || f) return
    const x = Object.fromEntries(KEYS.map((k) => [k, String(d[k] ?? "")])) as Form
    x.role_id = d.account?.role_id ?? ""; x.manager_id = d.account?.manager_id ?? ""; x.advertiser_id = d.account?.advertiser_id ?? ""
    setF(x)
  }, [pub.data, f])
  const codeOf = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r.code])), [roles.data])
  const roleCode = f ? codeOf.get(f.role_id) ?? "" : ""
  const bossRole = MANAGER_OF[roleCode]
  const bosses = useMemo(() => (members.data ?? []).filter((m) => m.id !== pub.data?.account?.member_id && (m.roles ?? []).some((r) => codeOf.get(r) === bossRole))
    .sort((a, b) => (a.display_name || a.email || "").localeCompare(b.display_name || b.email || "", "vi")), [members.data, codeOf, bossRole, pub.data])

  const title = "Sửa thành viên"
  if (!on) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title={title} /><Empty text="Bạn chưa có quyền sửa thành viên." icon="lock-closed-outline" /></View>
  if (pub.isError) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title={title} /><ErrorBox error={pub.error} retry={() => pub.refetch()} /></View>
  if (!f || roles.isPending || members.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title={title} /><Loading /></View>

  const set = (k: keyof Form) => (v: string) => setF((x) => (x ? { ...x, [k]: v } : x))
  const account = pub.data?.account
  const err = {
    name: !f.name.trim() ? "Hãy nhập họ tên" : "",
    email: !EMAIL.test(f.email.trim()) ? "Email không hợp lệ" : "",
    date_of_birth: f.date_of_birth && !DATE.test(f.date_of_birth) ? "Dạng NNNN-TT-NN, vd 1995-08-21" : "",
    id_issue_date: f.id_issue_date && !DATE.test(f.id_issue_date) ? "Dạng NNNN-TT-NN, vd 2021-04-10" : "",
  }
  const save = async () => {
    setError("")
    if (Object.values(err).some(Boolean)) { setError("Kiểm tra lại các ô báo đỏ."); return }
    setBusy(true)
    try {
      const body: Record<string, unknown> = Object.fromEntries(KEYS.map((k) => [k, f[k].trim()]))
      if (f.role_id) Object.assign(body, { role_id: f.role_id, manager_id: bossRole ? f.manager_id : "", advertiser_id: f.advertiser_id })
      if (account) body.leads = (account.leads ?? []).map((l) => l.id)
      await api(`/api/v1/publishers/${id}`, { method: "PUT", body })
      await Promise.all(["members", "tenant-members", "publisher", "publisher-profile"].map((k) => qc.invalidateQueries({ queryKey: [k] })))
      Alert.alert(account ? "Đã lưu thành viên" : "Đã lưu và tạo tài khoản đăng nhập", account ? undefined : "Đã gửi thư mời đặt mật khẩu.")
      router.back()
    } catch (e) { setError(e instanceof Error ? e.message : "Không lưu được.") } finally { setBusy(false) }
  }
  const boss = members.data?.find((m) => m.id === f.manager_id)
  const head = (s: string) => <Text style={{ color: t.sub, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginLeft: 6 }}>{s}</Text>
  const pickRow = (label: string, empty: string, value: string | undefined, on: boolean, k: "role" | "manager" | "status") => (
    <View style={{ gap: 6 }}>
      <Text style={{ color: t.text, fontWeight: "700", fontSize: 13 }}>{label}</Text>
      <View style={{ flexDirection: "row" }}><FilterButton label={empty} value={value} active={on} onPress={() => setPick(k)} /></View>
    </View>
  )
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title={title} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {head("Tài khoản")}
          <Card style={{ gap: 12 }}>
            <Field icon="person-outline" label="Họ và tên *" value={f.name} onChangeText={set("name")} error={err.name} />
            <Field icon="mail-outline" label="Email đăng nhập *" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={err.email} />
            {account && f.email.trim() !== String(pub.data?.email ?? "") ? <Notice tone="warn" text="Đổi email sẽ đổi luôn email đăng nhập của người này. Họ đăng nhập bằng email mới, mật khẩu giữ nguyên." /> : null}
            <Field icon="call-outline" label="Số điện thoại" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" />
            {pickRow("Trạng thái", "Chọn trạng thái", STATUS.find((x) => x.value === f.status)?.label, true, "status")}
            {pickRow("Vai trò (phân quyền)", "Chưa gán vai trò", roles.data?.find((r) => r.id === f.role_id)?.name, !!f.role_id, "role")}
            {bossRole ? pickRow(bossRole === "team_lead" ? "TeamLead quản lý trực tiếp" : bossRole === "am" ? "AM quản lý trực tiếp" : "HOD quản lý trực tiếp", "Chưa có người quản lý", boss?.display_name || boss?.email, !!f.manager_id, "manager") : null}
            {!account ? <Notice tone="warn" text="Thành viên này chưa có tài khoản đăng nhập. Chọn vai trò rồi lưu để tạo tài khoản và gửi thư mời đặt mật khẩu." /> : null}
          </Card>
          {head("Định danh")}
          <Card style={{ gap: 12 }}>
            <Field icon="id-card-outline" label="Số CCCD" value={f.id_number} onChangeText={set("id_number")} keyboardType="number-pad" maxLength={12} />
            <Field icon="gift-outline" label="Ngày sinh" placeholder="1995-08-21" value={f.date_of_birth} onChangeText={set("date_of_birth")} autoCapitalize="none" error={err.date_of_birth} />
            <Field icon="calendar-outline" label="Ngày cấp" placeholder="2021-04-10" value={f.id_issue_date} onChangeText={set("id_issue_date")} autoCapitalize="none" error={err.id_issue_date} />
            <Field icon="business-outline" label="Nơi cấp" value={f.id_issue_place} onChangeText={set("id_issue_place")} />
            <Field icon="location-outline" label="Địa chỉ thường trú" value={f.address} onChangeText={set("address")} multiline />
          </Card>
          {head("Thanh toán")}
          <Card style={{ gap: 12 }}>
            <Field icon="business-outline" label="Ngân hàng" value={f.bank_name} onChangeText={set("bank_name")} />
            <Field icon="card-outline" label="Số tài khoản" value={f.bank_account_number} onChangeText={set("bank_account_number")} keyboardType="number-pad" />
            <Field icon="person-circle-outline" label="Chủ tài khoản" placeholder="VIẾT HOA KHÔNG DẤU" value={f.bank_account_name} onChangeText={set("bank_account_name")} autoCapitalize="characters" />
            <Field icon="receipt-outline" label="Mã số thuế" value={f.tax_code} onChangeText={set("tax_code")} keyboardType="number-pad" />
          </Card>
          <Text style={{ color: t.sub, fontSize: 12, lineHeight: 17, marginHorizontal: 6 }}>Xếp Team · Vùng · Kênh và cấp dưới của TeamLead / AM vẫn làm trên bản web; app giữ nguyên các giá trị đó khi lưu.</Text>
          {error ? <Notice text={error} /> : null}
          <Button label="Lưu thay đổi" icon="checkmark-circle-outline" busy={busy} onPress={() => void save()} />
        </ScrollView>
      </KeyboardAvoidingView>
      <PickerSheet open={pick === "status"} title="Trạng thái" value={f.status} options={STATUS} onPick={set("status")} onClose={() => setPick("")} />
      <PickerSheet open={pick === "role"} title="Vai trò" value={f.role_id} options={[{ value: "", label: "Chưa gán" }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))]}
        onPick={(v) => setF((x) => (x ? { ...x, role_id: v, manager_id: MANAGER_OF[codeOf.get(v) ?? ""] === bossRole ? x.manager_id : "" } : x))} onClose={() => setPick("")} />
      <PickerSheet open={pick === "manager"} title="Người quản lý" value={f.manager_id}
        options={[{ value: "", label: "Chưa có người quản lý" }, ...bosses.map((m) => ({ value: m.id, label: m.display_name || m.email || "—", sub: m.email }))]}
        onPick={set("manager_id")} onClose={() => setPick("")} />
    </View>
  )
}
