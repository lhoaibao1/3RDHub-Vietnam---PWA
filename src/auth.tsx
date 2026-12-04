import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { api, ApiError, loadToken, saveToken, setTenant, setUnauthorizedHandler, store } from "./api"
import { unregisterPush } from "./push"

type Me = { user: User; memberships?: { tenant_id: string; status: string; tenant_status: string }[] }
export type User = { id: string; email: string; display_name?: string; avatar_url?: string }
type LoginResult = { done: true } | { done: false; ticket: string }
type Ctx = {
  ready: boolean
  user: User | null
  login: (email: string, password: string) => Promise<LoginResult>
  login2fa: (ticket: string, code: string) => Promise<void>
  loginWithToken: (token: string) => Promise<void>
  logout: () => Promise<void>
  patchUser: (p: Partial<User>) => void
}
const AuthCtx = createContext<Ctx>(null as never)
export const useAuth = () => useContext(AuthCtx)

type LoginData = { user?: User; token?: string; two_factor?: boolean; ticket?: string }

// Vì sao vừa bị đưa về màn đăng nhập (owner, 2026-12-04: "login tự văng"). Máy chủ tự kết thúc phiên khi không dùng
// quá thời hạn trong Cài đặt → Thời hạn đăng nhập của web (mặc định 30 phút không hoạt động, tối đa 12 giờ). Màn đăng
// nhập đọc cờ này để báo rõ và điền sẵn email. Đối tượng const (không dùng let trần, xem CLAUDE.md).
export const session = { expired: false, email: "" }
const ME_KEY = "hub_me", EMAIL_KEY = "hub_last_email"
export const lastEmail = async () => { try { return (await store.getItemAsync(EMAIL_KEY)) || "" } catch { return "" } }

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  const reset = useCallback(async () => { await saveToken(null); await store.deleteItemAsync(ME_KEY).catch(() => {}); setTenant(null); setUser(null); qc.clear() }, [qc])
  // Một đơn vị thì server tự nhận; nhiều đơn vị thì phải gửi X-Tenant-ID (lấy đơn vị đang hoạt động đầu tiên).
  const adopt = useCallback((me: Me) => {
    const act = (me.memberships ?? []).filter((m) => m.status === "active" && m.tenant_status === "active")
    const tenant = act.length > 1 ? act[0]!.tenant_id : null
    setTenant(tenant)
    setUser(me.user)
    session.expired = false
    // Nhớ người dùng để mở app lúc mất mạng vẫn vào được (không xoá phiên chỉ vì mạng chập chờn).
    void store.setItemAsync(ME_KEY, JSON.stringify({ user: { id: me.user.id, email: me.user.email, display_name: me.user.display_name, avatar_url: me.user.avatar_url }, tenant })).catch(() => {})
    if (me.user.email) void store.setItemAsync(EMAIL_KEY, me.user.email).catch(() => {})
  }, [])

  useEffect(() => {
    // Một lời gọi bị 401: hỏi lại /auth/me trước khi đăng xuất. Chỉ khi phiên thật sự hết hạn mới đưa về màn đăng nhập;
    // 401 lẻ của một API (thiếu quyền, token riêng…) không làm văng tài khoản nữa.
    let checking = false
    setUnauthorizedHandler(() => {
      if (checking) return
      checking = true
      void api("/api/v1/auth/me").then(() => {}, async (e) => {
        if (e instanceof ApiError && e.status === 401) { session.expired = true; session.email = (await lastEmail()) || ""; await reset() }
      }).finally(() => { checking = false })
    })
    ;(async () => {
      if (await loadToken()) {
        try { adopt((await api<{ data: Me }>("/api/v1/auth/me")).data) } catch (e) {
          if (e instanceof ApiError && e.status === 401) { session.expired = true; session.email = await lastEmail(); await saveToken(null) }
          else {
            // Mất mạng / máy chủ chập chờn: giữ phiên, vào app với thông tin đã nhớ; dữ liệu tự tải lại khi có mạng.
            try {
              const c = JSON.parse((await store.getItemAsync(ME_KEY)) || "null") as { user?: User; tenant?: string | null } | null
              if (c?.user) { setTenant(c.tenant ?? null); setUser(c.user) }
            } catch {}
          }
        }
      }
      setReady(true)
    })()
  }, [reset, adopt])

  const finish = async (d: LoginData) => {
    if (!d.token || !d.user) throw new Error("Máy chủ không trả về phiên đăng nhập.")
    await saveToken(d.token)
    try { adopt((await api<{ data: Me }>("/api/v1/auth/me")).data) } catch { setUser(d.user) }
  }

  const value = useMemo<Ctx>(() => ({
    ready, user,
    async login(email, password) {
      const { data } = await api<{ data: LoginData }>("/api/v1/auth/login", { method: "POST", body: { email, password } })
      if (data.two_factor && data.ticket) return { done: false, ticket: data.ticket }
      await finish(data)
      return { done: true }
    },
    async login2fa(ticket, code) {
      const { data } = await api<{ data: LoginData }>("/api/v1/auth/login/2fa", { method: "POST", body: { ticket, code } })
      await finish(data)
    },
    async loginWithToken(token) {
      await saveToken(token)
      try { adopt((await api<{ data: Me }>("/api/v1/auth/me")).data) } catch (e) { await saveToken(null); throw e }
    },
    async logout() {
      await unregisterPush()
      try { await api("/api/v1/auth/logout", { method: "POST" }) } catch {}
      await reset()
    },
    patchUser: (p) => setUser((u) => (u ? { ...u, ...p } : u)),
  }), [ready, user, reset])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
