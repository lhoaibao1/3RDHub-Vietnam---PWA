import { Alert, ScrollView, View } from "react-native"
import * as Clipboard from "expo-clipboard"
import { useQuery } from "@tanstack/react-query"
import { api } from "../src/api"
import { useMe } from "../src/hooks"
import { day } from "../src/format"
import { share } from "../src/share"
import { TopBar } from "../src/chrome"
import { Hero, InfoGroup, InfoRow } from "../src/detail"
import { Notice } from "../src/form"
import { Button, Empty, ErrorBox, Loading, PullRefresh, t } from "../src/ui"
import { Text } from "../src/text"

// Link mời CTV (owner, 2026-12-01: "app chưa có link giới thiệu người dùng cho AM TL"). Giống trang /account/referral
// của web: GET /tenant/account/referral → { link, code | invite, signup_open, manager, referred[] }; chỉ ai có
// context.can_refer mới thấy. Người đăng ký qua link (hoặc tự nhập mã ở màn Đăng ký) vào nhánh của người mời.
type Person = { name?: string; email?: string; joined_at?: string }
type Referral = { link?: string; code?: string; invite?: string; signup_open?: boolean; manager?: { name?: string; email?: string } | null; referred?: Person[] }

export default function ReferralScreen() {
  const me = useMe()
  const on = !!me.data?.can_refer
  const q = useQuery({ queryKey: ["referral"], queryFn: () => api<{ data: Referral }>("/api/v1/tenant/account/referral").then((r) => r.data), enabled: on })
  if (me.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Mời CTV" /><Loading /></View>
  if (!on) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Mời CTV" /><Empty text="Tài khoản của bạn chưa được bật quyền mời cộng tác viên. Liên hệ quản lý để được bật." icon="lock-closed-outline" /></View>
  if (q.isPending) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Mời CTV" /><Loading /></View>
  if (q.isError) return <View style={{ flex: 1, backgroundColor: t.bg }}><TopBar title="Mời CTV" /><ErrorBox error={q.error} retry={() => q.refetch()} /></View>

  const d = q.data ?? {}
  const link = d.link || ""
  const code = d.code || d.invite || ""
  const role = me.data?.role_code ?? ""
  const lead = role === "team_lead" || role === "am"
  const where = lead ? "Người đăng ký qua link của bạn vào thẳng nhóm của bạn."
    : d.manager?.name && role !== "hod" ? `Người được mời sẽ vào nhóm của quản lý bạn (${d.manager.name}).` : "Người được mời sẽ được quản trị viên xếp nhóm."
  const people = d.referred ?? []
  const copy = async (v: string, what: string) => { await Clipboard.setStringAsync(v); Alert.alert(`Đã chép ${what}`) }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <TopBar title="Mời CTV" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} refreshControl={<PullRefresh run={() => Promise.all([q.refetch()])} />}>
        <Hero>
          <Text style={{ color: "#C9D6F5", fontSize: 13 }}>Link mời cộng tác viên</Text>
          <Text selectable style={{ color: "#fff", fontSize: 16, fontWeight: "800", marginTop: 6 }}>{link || "Chưa có link"}</Text>
          {code ? <Text style={{ color: "#C9D6F5", marginTop: 10 }}>Mã giới thiệu: <Text selectable style={{ color: "#fff", fontWeight: "800" }}>{code}</Text></Text> : null}
          <Text style={{ color: "#C9D6F5", fontSize: 12, marginTop: 10, lineHeight: 17 }}>{where}</Text>
        </Hero>
        {d.signup_open === false ? <Notice tone="warn" text="Đăng ký cộng tác viên đang tạm đóng: người được mời chưa đăng ký được cho tới khi quản trị viên mở lại." /> : null}
        {link ? (
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}><Button label="Chép link" icon="copy-outline" kind="ghost" onPress={() => void copy(link, "link")} /></View>
            <View style={{ flex: 1 }}><Button label="Chia sẻ" icon="share-outline" onPress={() => void share(`Đăng ký làm cộng tác viên 3RDHub qua link này: ${link}`)} /></View>
          </View>
        ) : null}
        {code ? <Button label="Chép mã giới thiệu" kind="ghost" onPress={() => void copy(code, "mã")} /> : null}
        <Text style={{ color: t.sub, fontSize: 12, lineHeight: 17 }}>Người mới bấm link để đăng ký, hoặc mở app 3RDHub → Đăng ký và tự nhập mã giới thiệu ở trên.</Text>
        {d.manager?.name ? (
          <InfoGroup title="Người quản lý bạn">
            <InfoRow first icon="person-outline" label="Quản lý" value={d.manager.name} sub={d.manager.email || undefined} />
          </InfoGroup>
        ) : null}
        <InfoGroup title={`Người bạn đã mời (${people.length})`}>
          {people.length ? people.map((p, i) => (
            <InfoRow key={`${p.email}-${i}`} first={i === 0} icon="person-add-outline" label={p.joined_at ? `Tham gia ${day(p.joined_at)}` : "Người được mời"} value={p.name || p.email || "—"} sub={p.name ? p.email : undefined} />
          )) : <Text style={{ color: t.sub, padding: 14 }}>Chưa có ai đăng ký qua link của bạn.</Text>}
        </InfoGroup>
      </ScrollView>
    </View>
  )
}
