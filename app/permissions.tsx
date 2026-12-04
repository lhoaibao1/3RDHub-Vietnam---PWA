import { useEffect, useMemo, useState } from "react"
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native"
import { useQuery } from "@tanstack/react-query"
import { api, ApiError } from "../src/api"
import { useCan } from "../src/hooks"
import { TopBar, tap } from "../src/chrome"
import { Pressable } from "../src/press"
import { FilterButton, PickerSheet } from "../src/sheet"
import { Notice } from "../src/form"
import { Button, Card, Empty, ErrorBox, Loading, PullRefresh, t } from "../src/ui"
import { Text } from "../src/text"
import { sheet } from "../src/theme"

// Phân quyền (owner, 2026-12-04: "thiếu luôn cả phân quyền"). Giống trang Phân quyền của web, quyền rbac.manage:
//   GET /tenant/roles → [{id, code, name, scope, permissions[], locked}]   PUT /tenant/roles/{id} {scope, permissions}
//   GET /tenant/members → [{id, display_name, email, roles[], overrides{perm: allow|deny}}]
//   PUT /tenant/members/{id}/roles {role_ids}   PUT /tenant/members/{id}/overrides {overrides}
//   GET /tenant/permissions → mọi khoá quyền đơn vị đang có.
type Role = { id: string; code: string; name: string; scope?: string; permissions: string[]; locked?: boolean }
type Member = { id: string; display_name?: string; email?: string; roles?: string[]; overrides?: Record<string, "allow" | "deny"> }
const GROUPS: { label: string; keys: [string, string][] }[] = [
  { label: "Chiến dịch", keys: [["campaigns.read", "Xem chiến dịch"], ["campaigns.manage", "Quản lý chiến dịch"]] },
  { label: "Advertiser và dự án", keys: [["advertisers.read", "Xem Advertiser"], ["advertisers.manage", "Quản lý Advertiser"], ["projects.read", "Xem dự án"], ["projects.manage", "Quản lý dự án"]] },
  { label: "Publisher", keys: [["publishers.read", "Xem Publisher"], ["publishers.manage", "Quản lý Publisher"]] },
  { label: "Link và tích hợp", keys: [["tracking.manage", "Tạo link"], ["postback.manage", "Quản lý postback"], ["integrations.manage", "Tích hợp dự án"]] },
  { label: "Số liệu", keys: [["clicks.read", "Xem click"], ["conversions.read", "Xem đơn hàng"], ["leads.read", "Xem lead, báo mất đơn"], ["fe_leads.read", "Xem Lead FE Credit"], ["leads.manage", "Xử lý lead (đổi trạng thái)"], ["lost_orders.manage", "Xử lý báo mất đơn (ADV xác nhận / từ chối)"], ["reports.read", "Xem báo cáo"]] },
  { label: "Tài chính", keys: [["reconcile.read", "Xem Đối soát (lead đã duyệt và thanh toán hoa hồng)"], ["reconcile.assign", "Gán Publisher trên Đối soát"], ["finance.read", "Xem hoa hồng"], ["finance.manage", "Quản lý hoa hồng"], ["commission.pricing", "Khoán hoa hồng (đặt giá cho từng người)"], ["commission.split", "Chia hoa hồng cho người dưới mình"], ["wallet.withdraw", "Xem số dư và rút tiền của mình"], ["payments.manage", "Quản lý thanh toán"], ["doisoat.access", "Vào App Đối soát"]] },
  { label: "Hệ thống", keys: [["members.read", "Xem thành viên"], ["members.manage", "Quản lý thành viên"], ["rbac.manage", "Phân quyền"], ["settings.manage", "Cài đặt, giao diện"], ["notifications.read", "Xem thông báo"], ["audit.read", "Xem nhật ký"]] },
]
const HIDDEN = new Set(["api_licenses.manage", "usage.read"])
const SCOPES = [{ value: "SELF", label: "Của mình" }, { value: "TEAM", label: "Nhóm" }, { value: "LINE", label: "Tuyến" }, { value: "DEPARTMENT", label: "Phòng ban" }, { value: "TENANT", label: "Toàn bộ" }]
const same = (a: Record<string, string>, b: Record<string, string>) => Object.entries(a).sort().join() === Object.entries(b).sort().join()

export default function Permissions() {
  const can = useCan()
  const on = can("rbac.manage")
  const q = useQuery({
    queryKey: ["rbac"], enabled: on,
    queryFn: async () => {
      const [r, m, p] = await Promise.all([api<{ data: Role[] }>("/api/v1/tenant/roles"), api<{ data: Member[] }>("/api/v1/tenant/members"), api<{ data: string[] }>("/api/v1/tenant/permissions")])
      return { roles: r.data ?? [], members: m.data ?? [], perms: p.data ?? [] }
    },
  })
  const [tab, setTab] = useState<"roles" | "users">("users")
  const [roleId, setRoleId] = useState("")
  const [memberId, setMemberId] = useState("")
  const [pick, setPick] = useState<"" | "role" | "member" | "scope" | "memberRole">("")
  const [draftRole, setDraftRole] = useState<{ scope: string; perms: Set<string> } | null>(null)
  const [draftUser, setDraftUser] = useState<{ role: string; over: Record<string, "allow" | "deny"> } | null>(null)
  const [busy, setBusy] = useState(false)

  const groups = useMemo(() => {
    const all = q.data?.perms ?? []
    const known = new Set(GROUPS.flatMap((g) => g.keys.map(([k]) => k)))
    const extra = all.filter((k) => !known.has(k) && !HIDDEN.has(k)).map((k): [string, string] => [k, k])
    const gs = GROUPS.map((g) => ({ ...g, keys: g.keys.filter(([k]) => all.includes(k)) })).filter((g) => g.keys.length)
    return extra.length ? [...gs, { label: "Khác", keys: extra }] : gs
  }, [q.data])
  const role = q.data?.roles.find((r) => r.id === (roleId || q.data?.roles[0]?.id))
  const member = q.data?.members.find((m) => m.id === memberId)
  const memberRole = q.data?.roles.find((r) => r.id === (draftUser?.role ?? member?.roles?.[0]))
  useEffect(() => { if (role) setDraftRole({ scope: role.scope ?? "SELF", perms: new Set(role.permissions.filter((p) => !HIDDEN.has(p))) }) }, [role])
  useEffect(() => { if (member) setDraftUser({ role: member.roles?.[0] ?? "", over: { ...(member.overrides ?? {}) } }) }, [member])

  if (!on) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Phân quyền" /><Empty text="Bạn chưa có quyền phân quyền (rbac.manage)." icon="lock-closed-outline" /></View>
  if (q.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Phân quyền" /><Loading /></View>
  if (q.isError) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Phân quyền" /><ErrorBox error={q.error} retry={() => q.refetch()} /></View>

  const roleDirty = !!(role && draftRole && !role.locked && (draftRole.scope !== (role.scope ?? "SELF") || draftRole.perms.size !== role.permissions.filter((p) => !HIDDEN.has(p)).length || role.permissions.some((p) => !HIDDEN.has(p) && !draftRole.perms.has(p))))
  const userDirty = !!(member && draftUser && (draftUser.role !== (member.roles?.[0] ?? "") || (!memberRole?.locked && !same(draftUser.over, member.overrides ?? {}))))
  const saveRole = async () => {
    if (!role || !draftRole) return
    setBusy(true)
    try { await api(`/api/v1/tenant/roles/${role.id}`, { method: "PUT", body: { scope: draftRole.scope, permissions: [...draftRole.perms] } }); await q.refetch(); Alert.alert("Đã lưu phân quyền", role.name) }
    catch (e) { Alert.alert("Không lưu được phân quyền", e instanceof Error ? e.message : "") } finally { setBusy(false) }
  }
  const saveUser = async () => {
    if (!member || !draftUser) return
    setBusy(true)
    try {
      if (draftUser.role !== (member.roles?.[0] ?? "")) await api(`/api/v1/tenant/members/${member.id}/roles`, { method: "PUT", body: { role_ids: draftUser.role ? [draftUser.role] : [] } })
      if (!memberRole?.locked) await api(`/api/v1/tenant/members/${member.id}/overrides`, { method: "PUT", body: { overrides: draftUser.over } })
      await q.refetch(); Alert.alert("Đã lưu quyền của " + (member.display_name || member.email))
    } catch (e) { Alert.alert("Không lưu được", e instanceof ApiError && e.code === "last_admin" ? "Không thể gỡ Admin cuối cùng." : e instanceof Error ? e.message : "") } finally { setBusy(false) }
  }
  // Quyền thực tế của người dùng: theo vai trò, rồi "cho phép" / "chặn" riêng đè lên.
  const roleHas = (k: string) => !!(memberRole && (memberRole.locked || memberRole.permissions.includes(k)))
  const userHas = (k: string) => (memberRole?.locked ? true : draftUser?.over[k] === "deny" ? false : draftUser?.over[k] === "allow" || roleHas(k))
  const cycle = (k: string) => {
    if (!draftUser || memberRole?.locked) return
    tap()
    const now = userHas(k), base = roleHas(k)
    const over = { ...draftUser.over }
    if (now === base) over[k] = now ? "deny" : "allow"; else delete over[k]
    setDraftUser({ ...draftUser, over })
  }

  const tabs = (
    <View style={s.tabs}>
      {([["users", "Theo người dùng"], ["roles", "Theo vai trò"]] as const).map(([k, label]) => (
        <Pressable key={k} onPress={() => { tap(); setTab(k) }} style={[s.tab, tab === k && { backgroundColor: t.card }]}><Text style={{ fontWeight: "700", color: tab === k ? t.text : t.sub }}>{label}</Text></Pressable>
      ))}
    </View>
  )
  const list = (has: (k: string) => boolean, toggle: (k: string) => void, disabled: boolean, tag?: (k: string) => string) => groups.map((g) => (
    <Card key={g.label} style={{ gap: 2, paddingVertical: 8 }}>
      <Text style={{ color: t.sub, fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 4 }}>{g.label}</Text>
      {g.keys.map(([k, label]) => (
        <View key={k} style={s.perm}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 14 }}>{label}</Text>
            {tag?.(k) ? <Text style={{ color: tag(k) === "Chặn riêng" ? t.bad : t.ok, fontSize: 11, fontWeight: "700" }}>{tag(k)}</Text> : null}
          </View>
          <Switch value={has(k)} disabled={disabled} onValueChange={() => toggle(k)} trackColor={{ true: t.solid, false: t.line }} />
        </View>
      ))}
    </Card>
  ))

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title="Phân quyền" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 130 }} refreshControl={<PullRefresh run={() => Promise.all([q.refetch()])} />}>
        {tabs}
        {tab === "users" ? (
          <>
            <View style={{ flexDirection: "row" }}><FilterButton label="Chọn người dùng" value={member ? member.display_name || member.email : undefined} active={!!member} onPress={() => setPick("member")} /></View>
            {member && draftUser ? (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text style={{ color: t.sub }}>Vai trò:</Text><FilterButton label="Chưa gán" value={memberRole?.name} active={!!draftUser.role} onPress={() => setPick("memberRole")} /></View>
                {memberRole?.locked ? <Notice tone="ok" text={`${memberRole.name} luôn có toàn quyền, không chỉnh riêng được.`} />
                  : <Text style={{ color: t.sub, fontSize: 12, lineHeight: 17 }}>Bật / tắt để cho phép hoặc chặn riêng người này, khác với vai trò. Bấm lại để trở về theo vai trò.</Text>}
                {list(userHas, cycle, !!memberRole?.locked, (k) => (draftUser.over[k] === "allow" ? "Cho phép riêng" : draftUser.over[k] === "deny" ? "Chặn riêng" : ""))}
              </>
            ) : <Empty text="Chọn một người để xem và chỉnh quyền." icon="person-outline" />}
          </>
        ) : role && draftRole ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {q.data.roles.map((r) => (
                <Pressable key={r.id} onPress={() => { tap(); setRoleId(r.id) }} style={[s.chip, r.id === role.id && { backgroundColor: t.solid, borderColor: t.solid }]}><Text style={{ color: r.id === role.id ? "#fff" : t.text, fontWeight: "700", fontSize: 13 }}>{r.name}</Text></Pressable>
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: t.sub }}>Phạm vi dữ liệu:</Text>
              {role.locked ? <Text style={{ color: t.text, fontWeight: "700" }}>Toàn bộ</Text> : role.code === "advertiser" ? <Text style={{ color: t.text, fontWeight: "700" }}>Theo nhà Advertiser</Text>
                : <FilterButton label="Phạm vi" value={SCOPES.find((x) => x.value === draftRole.scope)?.label} active onPress={() => setPick("scope")} />}
            </View>
            {role.locked ? <Notice tone="ok" text={`${role.name} luôn có toàn quyền, không chỉnh riêng được.`} /> : <Notice tone="warn" text={`Đổi quyền của vai trò áp dụng cho mọi người đang là ${role.name}.`} />}
            {list((k) => !!(role.locked || draftRole.perms.has(k)), (k) => { tap(); const p = new Set(draftRole.perms); if (p.has(k)) p.delete(k); else p.add(k); setDraftRole({ ...draftRole, perms: p }) }, !!role.locked)}
          </>
        ) : null}
      </ScrollView>
      {(tab === "users" ? userDirty : roleDirty) ? (
        <View style={s.foot}>
          <View style={{ flex: 1 }}><Button label="Hoàn tác" kind="ghost" disabled={busy} onPress={() => (tab === "users" ? member && setDraftUser({ role: member.roles?.[0] ?? "", over: { ...(member.overrides ?? {}) } }) : role && setDraftRole({ scope: role.scope ?? "SELF", perms: new Set(role.permissions.filter((p) => !HIDDEN.has(p))) }))} /></View>
          <View style={{ flex: 1.4 }}><Button label="Lưu" icon="checkmark-circle-outline" busy={busy} onPress={() => void (tab === "users" ? saveUser() : saveRole())} /></View>
        </View>
      ) : null}
      <PickerSheet open={pick === "member"} title="Người dùng" value={memberId}
        options={[...q.data.members].sort((a, b) => (a.display_name || a.email || "").localeCompare(b.display_name || b.email || "", "vi")).map((m) => ({ value: m.id, label: m.display_name || m.email || "—", sub: [q.data.roles.find((r) => r.id === m.roles?.[0])?.name, m.email].filter(Boolean).join(" · ") }))}
        onPick={setMemberId} onClose={() => setPick("")} />
      <PickerSheet open={pick === "memberRole"} title="Vai trò" value={draftUser?.role ?? ""} options={[{ value: "", label: "Chưa gán" }, ...q.data.roles.map((r) => ({ value: r.id, label: r.name }))]}
        onPick={(v) => setDraftUser((d) => (d ? { ...d, role: v } : d))} onClose={() => setPick("")} />
      <PickerSheet open={pick === "scope"} title="Phạm vi dữ liệu" value={draftRole?.scope ?? ""} options={SCOPES}
        onPick={(v) => setDraftRole((d) => (d ? { ...d, scope: v } : d))} onClose={() => setPick("")} />
    </View>
  )
}

const s = sheet(() => StyleSheet.create({
  tabs: { flexDirection: "row", backgroundColor: t.fill, borderRadius: 12, padding: 3 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 10 },
  chip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 20, backgroundColor: t.card, borderWidth: 1, borderColor: t.line },
  perm: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", gap: 10, padding: 16, paddingBottom: 28, backgroundColor: t.card, borderTopWidth: 1, borderTopColor: t.line },
}))
