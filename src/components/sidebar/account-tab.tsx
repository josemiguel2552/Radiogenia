"use client";

// Account and resident-verification strings.
import "@/lib/i18n-account";


import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose } from "@/components/ui/dialog";
import {
  Lock, CreditCard, Check, Loader2, AlertTriangle, CalendarClock,
  ExternalLink, X, Zap, FileText, Mic, TrendingUp, User, Download, Receipt,
  ShieldCheck, Brain, Trash2, Stethoscope, KeyRound,
} from "lucide-react";
import { BILLING_PAUSED } from "@/lib/billing-paused";
import { useT } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { isDesktopBuild } from "@/lib/desktop";
import { clearRecentReports } from "@/lib/recent-reports";
import "@/lib/i18n-local";
import { PLANS, CURRENCY, PUBLIC_PLANS, type SubscriptionPlan } from "@/lib/types";
import { PriceTooltip } from "@/components/shared/price-tooltip";

interface SubInfo {
  plan: SubscriptionPlan;
  planConfig: { label: string; price: number; reports: number; dictationMinutes: number };
  used: number;
  limit: number;
  remaining: number;
  periodStart: string;
  nextPeriodDate: string;
  pendingPlan: SubscriptionPlan | null;
  pendingPlanEffectiveDate: string | null;
  hasStripe: boolean;
  trialEndsAt?: string | null;
  dictation: {
    usedMinutes: number;
    limitMinutes: number;
    remainingMinutes: number;
  };
}

interface BillingDetails {
  paymentMethod: { brand: string; last4: string; expMonth: number; expYear: number } | null;
  nextInvoice: { amountDue: number; currency: string; dueDate: string | null } | null;
  invoices: { id: string; date: string; amount: number; currency: string; pdf: string | null; status: string }[];
}

const CARD_BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  discover: "Discover",
  diners: "Diners",
  jcb: "JCB",
  unionpay: "UnionPay",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function UsageBar({ used, total, color }: { used: number; total: number; color: string }) {
  const pct = Math.min(100, (used / total) * 100);
  return (
    <div className="w-full h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}


/**
 * What "Cuenta" means on a machine with no account.
 *
 * The hosted panel is subscription, card on file, invoices, password and
 * account deletion — every one of them a thing that lives on a server.
 * The downloadable version has none of them: what it has is a licence,
 * and the only thing worth showing is whose it is and how long it runs.
 *
 * This is also why the cloud panel is not merely hidden here but never
 * mounted: its loaders talk to Supabase from the browser, which in this
 * build has no project to talk to.
 */
function LocalAccountTab() {
  const t = useT();
  const [info, setInfo] = useState<{ email: string | null; plan: string | null; daysLeft: number } | null>(null);

  useEffect(() => {
    fetch("/api/local/activate")
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => { /* the card simply stays empty */ });
  }, []);

  const expiring = info !== null && info.daysLeft <= 7;

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <User className="h-5 w-5 text-brand" />
          {t("nav.account")}
        </h2>
        {info?.email && (
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{info.email}</p>
        )}
      </div>

      {/* One card, because there is one fact: how long this copy runs for.
          The remaining days are the headline rather than a caption — it is
          the only thing on this screen that will ever need acting on, and
          it turns amber in the last week so it is noticed before it bites. */}
      <Card className="overflow-hidden">
        <div className={`h-1 w-full ${expiring
          ? "bg-gradient-to-r from-amber-400 to-amber-500"
          : "rg-franja bg-gradient-to-r from-brand-indigo to-brand-cyan"}`} />
        <CardContent className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${expiring
                ? "bg-amber-500/10" : "bg-emerald-500/10"}`}>
                <ShieldCheck className={`h-5 w-5 ${expiring ? "text-amber-500" : "text-emerald-500"}`} />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">
                  {t("local.account.title")}
                </p>
                {info?.plan && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 capitalize">{info.plan}</p>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className={`text-2xl font-semibold leading-none tabular-nums ${expiring
                ? "text-amber-500" : "text-gray-900 dark:text-white"}`}>
                {info ? info.daysLeft : "—"}
              </p>
              <p className="text-[0.68rem] uppercase tracking-wide text-gray-400 dark:text-gray-500 mt-1">
                {t("local.account.days")}
              </p>
            </div>
          </div>

          <p className="mt-4 pt-4 border-t border-gray-100 dark:border-white/5 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            {t("local.account.note")}
          </p>

          {/* La ventana no tiene barra de direcciones, así que si este
              enlace no está, la pantalla de diagnóstico es inalcanzable
              justo cuando hace falta. */}
          <a
            href="/local/diagnostico"
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            <Stethoscope className="h-3.5 w-3.5" />
            {t("local.account.diagnostico")}
          </a>
          {/* Para pegar una licencia nueva (renovación, o una que traiga la
              clave del modelo ajustado). La pantalla de activación acepta
              una licencia aunque ya haya otra válida. */}
          <a
            href="/local/activate"
            className="mt-3 ml-4 inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {t("local.account.change")}
          </a>
        </CardContent>
      </Card>

      <InformesGuardados />
    </div>
  );
}

/** Dice la verdad sobre lo que queda en el disco, y deja borrarlo. */
function InformesGuardados() {
  const t = useT();
  const [n, setN] = useState<number | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const contar = useCallback(() => {
    fetch("/api/local/informes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setN(d.informes); })
      .catch(() => { /* se queda sin número */ });
  }, []);
  useEffect(() => {
    contar();
    window.addEventListener("radiogenai:report-saved", contar);
    return () => window.removeEventListener("radiogenai:report-saved", contar);
  }, [contar]);

  async function borrar() {
    setBorrando(true);
    try {
      const r = await fetch("/api/local/informes", { method: "DELETE" });
      if (!r.ok) throw new Error();
      clearRecentReports();
      setN(0);
      setAviso({ ok: true, texto: t("local.saved.done") });
    } catch {
      setAviso({ ok: false, texto: t("local.saved.failed") });
      contar();
    }
    setBorrando(false);
    setAbierto(false);
  }

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm font-semibold text-[hsl(var(--foreground))]">{t("local.saved.title")}</p>
          <p className="text-2xl font-semibold leading-none tabular-nums text-[hsl(var(--foreground))]">{n ?? "—"}</p>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[hsl(var(--muted-foreground))]">{t("local.saved.note")}</p>
        <Button variant="outline" size="sm" className="mt-4 text-red-600 dark:text-red-400" disabled={!n} onClick={() => { contar(); setAviso(null); setAbierto(true); }}>
          {t("local.saved.delete")}
        </Button>
        {aviso && <p role="status" className={`mt-3 text-xs ${aviso.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{aviso.texto}</p>}
      </CardContent>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="text-sm">{t("local.saved.confirm_title")}</DialogTitle></DialogHeader>
          <p className="text-xs leading-relaxed text-[hsl(var(--muted-foreground))]">{t("local.saved.confirm").replace("{n}", String(n ?? 0))}</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setAbierto(false)}>{t("local.saved.cancel")}</Button>
            <Button variant="destructive" size="sm" disabled={borrando} onClick={borrar}>{t("local.saved.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function AccountTab() {
  // Before any hook of the cloud panel runs: it loads subscription,
  // billing and consent, none of which exist on this machine.
  if (isDesktopBuild()) return <LocalAccountTab />;

  return <CloudAccountTab />;
}

function CloudAccountTab() {
  const t = useT();
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [userEmail, setUserEmail] = useState("");

  const [sub, setSub] = useState<SubInfo | null>(null);
  const [subLoading, setSubLoading] = useState(true);
  const [changePlanOpen, setChangePlanOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [planChangeLoading, setPlanChangeLoading] = useState(false);
  const [planMsg, setPlanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [billing, setBilling] = useState<BillingDetails | null>(null);
  const [billingLoading, setBillingLoading] = useState(true);
  const [consentRecords, setConsentRecords] = useState<{ document_type: string; document_version: string; accepted_at: string }[]>([]);
  const [consentLoading, setConsentLoading] = useState(true);
  const [cancelSubOpen, setCancelSubOpen] = useState(false);
  const [cancelSubLoading, setCancelSubLoading] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState("");
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");

  const loadSub = useCallback(async () => {
    try {
      const res = await fetch("/api/subscription");
      if (res.ok) setSub(await res.json());
    } catch { /* ignore */ }
    setSubLoading(false);
  }, []);

  const loadBilling = useCallback(async () => {
    try {
      const res = await fetch("/api/billing/details");
      if (res.ok) setBilling(await res.json());
    } catch { /* ignore */ }
    setBillingLoading(false);
  }, []);

  const loadConsent = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("consent_records")
        .select("document_type, document_version, accepted_at")
        .order("accepted_at", { ascending: true });
      if (data) setConsentRecords(data);
    } catch { /* ignore */ }
    setConsentLoading(false);
  }, []);

  useEffect(() => {
    loadSub();
    loadBilling();
    loadConsent();
    createClient().auth.getUser().then(({ data }) => {
      if (data.user?.email) setUserEmail(data.user.email);
    });
  }, [loadSub, loadBilling, loadConsent]);

  const handlePasswordChange = useCallback(async () => {
    setPwMsg(null);
    if (newPw.length < 6) {
      setPwMsg({ ok: false, text: t("account.pw_min_length") });
      return;
    }
    if (newPw !== confirmPw) {
      setPwMsg({ ok: false, text: t("account.pw_mismatch") });
      return;
    }
    setPwLoading(true);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: (await supabase.auth.getUser()).data.user?.email || "",
        password: currentPw,
      });
      if (signInError) {
        setPwMsg({ ok: false, text: t("account.pw_current_wrong") });
        setPwLoading(false);
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: newPw });
      if (error) {
        setPwMsg({ ok: false, text: error.message });
      } else {
        setPwMsg({ ok: true, text: t("account.pw_changed") });
        setCurrentPw("");
        setNewPw("");
        setConfirmPw("");
      }
    } catch {
      setPwMsg({ ok: false, text: t("gen_error") });
    }
    setPwLoading(false);
  }, [currentPw, newPw, confirmPw, t]);

  const handlePlanChange = useCallback(async () => {
    if (!selectedPlan || !sub) return;
    setPlanChangeLoading(true);
    setPlanMsg(null);

    try {
      const res = await fetch("/api/subscription", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: selectedPlan }),
      });
      const data = await res.json();

      if (data.needsCheckout) {
        const checkoutRes = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan: selectedPlan }),
        });
        const checkoutData = await checkoutRes.json();
        if (checkoutData.url) {
          window.location.href = checkoutData.url;
          return;
        }
        // Surface the specific reason (e.g. resident verification required)
        // instead of a generic failure.
        const reason = checkoutRes.status === 403 && selectedPlan === "resident"
          ? t("account.resident_verification_required")
          : checkoutData.error || t("account.checkout_error");
        setPlanMsg({ ok: false, text: reason });
        setPlanChangeLoading(false);
        return;
      }

      if (res.ok) {
        if (data.immediate) {
          setPlanMsg({ ok: true, text: t("account.plan_upgraded") });
        } else if (data.deferred && data.effectiveDate) {
          setPlanMsg({
            ok: true,
            text: t("account.plan_deferred").replace("{date}", formatDate(data.effectiveDate)),
          });
        }
        await loadSub();
        setChangePlanOpen(false);
      } else {
        const reason = res.status === 403 && selectedPlan === "resident"
          ? t("account.resident_verification_required")
          // The cancellation could not be confirmed with the payment
          // provider, so it did NOT happen — say so plainly rather than
          // showing an error code, because the next renewal is still coming.
          : data.error === "cancel_unverified"
          ? t("account.cancel_unverified")
          : data.error || t("gen_error");
        setPlanMsg({ ok: false, text: reason });
      }
    } catch {
      setPlanMsg({ ok: false, text: t("account.checkout_error") });
    }
    setPlanChangeLoading(false);
  }, [selectedPlan, sub, loadSub, t]);

  const cancelPendingPlan = useCallback(async () => {
    try {
      const res = await fetch("/api/subscription", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cancelPending: true }),
      });
      // This used to ignore the reply entirely, so a refusal looked exactly
      // like a success: the pending change simply stayed on screen with no
      // reason given.
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setPlanMsg({
          ok: false,
          text: data?.error === "subscription_gone"
            ? t("account.subscription_gone")
            : data?.error === "reactivate_unverified"
            ? t("account.reactivate_unverified")
            : t("gen_error"),
        });
        await loadSub();
        return;
      }
      await loadSub();
      setPlanMsg(null);
    } catch {
      setPlanMsg({ ok: false, text: t("gen_error") });
    }
  }, [loadSub, t]);

  const openBillingPortal = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = await res.json();
      if (data.url) {
        window.open(data.url, "_blank");
      } else if (data.error === "Stripe not configured") {
        setPlanMsg({ ok: false, text: t("account.stripe_not_configured") });
      }
    } catch { /* ignore */ }
    setPortalLoading(false);
  }, [t]);

  const handleCancelSubscription = useCallback(async () => {
    setCancelSubLoading(true);
    try {
      const res = await fetch("/api/subscription", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: "free" }),
      });
      if (res.ok) {
        await loadSub();
        setCancelSubOpen(false);
        setPlanMsg({ ok: true, text: t("account.cancel_sub_success") });
      }
    } catch { /* ignore */ }
    setCancelSubLoading(false);
  }, [loadSub, t]);

  const handleDeleteAccount = useCallback(async () => {
    setDeleteAccountLoading(true);
    setDeleteAccountError("");
    try {
      const res = await fetch("/api/account/delete", { method: "DELETE" });
      if (res.ok) {
        const supabase = createClient();
        await supabase.auth.signOut();
        window.location.href = "/auth/login";
        return;
      }
    } catch { /* reported below */ }
    setDeleteAccountError(t("account.delete_failed"));
    setDeleteAccountLoading(false);
  }, [t]);

  const isUnlimited = sub?.plan === "unlimited";

  // Only the sellable plans are offered; a legacy plan (e.g. resident) stays
  // visible as the current one so its holder understands what they have.
  const planKeys = Array.from(
    new Set<SubscriptionPlan>([
      ...PUBLIC_PLANS,
      ...(sub?.plan && sub.plan !== "free" ? [sub.plan as SubscriptionPlan] : []),
    ]),
  );

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <User className="h-5 w-5 text-brand" />
          {t("nav.account")}
        </h2>
        {userEmail && (
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{userEmail}</p>
        )}
      </div>

      {/* Subscription overview */}
      {subLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
        </div>
      ) : sub ? (
        <>
          {BILLING_PAUSED && (
            <div className="flex items-start gap-2 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30">
              <Check className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <p className="text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">{t("account.billing_paused")}</p>
            </div>
          )}
          {/* Plan card */}
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-brand/10 flex items-center justify-center">
                    <Zap className="h-5 w-5 text-brand" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">{sub.planConfig.label}</span>
                      <Badge className="text-[10px]">
                        {sub.planConfig.price === 0 ? t("account.free") : <>{CURRENCY}{sub.planConfig.price}/{t("account.month")}<PriceTooltip usd={sub.planConfig.price} /></>}
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {sub.pendingPlan === "free"
                        ? <>{t("account.ends_on")}: {formatDate(sub.pendingPlanEffectiveDate || sub.nextPeriodDate)}</>
                        : sub.trialEndsAt
                        ? <>{t("account.trial_until")} {formatDate(sub.trialEndsAt)}</>
                        : <>{t(BILLING_PAUSED ? "account.next_reset" : "account.next_renewal")}: {formatDate(sub.nextPeriodDate)}</>}
                    </p>
                  </div>
                </div>
                {!BILLING_PAUSED && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs gap-1.5"
                  onClick={() => { setSelectedPlan(null); setChangePlanOpen(true); setPlanMsg(null); }}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  {t("account.change_plan")}
                </Button>
                )}
              </div>

              {sub.trialEndsAt && (
                sub.pendingPlan === "free" ? (
                  <div className="mb-4 flex items-start gap-2 px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700">
                    <CalendarClock className="h-3.5 w-3.5 text-gray-400 mt-0.5 shrink-0" />
                    <p className="text-[11px] leading-snug text-gray-600 dark:text-gray-300">
                      {t("account.trial_until")} <span className="font-semibold">{formatDate(sub.trialEndsAt)}</span>. {t("account.trial_cancelled_note")}
                    </p>
                  </div>
                ) : (
                  <div className="mb-4 flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                    <CalendarClock className="h-3.5 w-3.5 text-amber-500 mt-0.5 shrink-0" />
                    <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                      {t("account.trial_until")} <span className="font-semibold">{formatDate(sub.trialEndsAt)}</span>.{!BILLING_PAUSED && <> {t("account.trial_charge_note")}</>}
                    </p>
                  </div>
                )
              )}

              {/* Usage cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Reports */}
                <div className="p-3.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
                  <div className="flex items-center gap-2 mb-2">
                    <FileText className="h-4 w-4 text-brand" />
                    <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t("account.reports_usage")}</span>
                  </div>
                  <div className="flex items-baseline gap-1 mb-2">
                    <span className="text-2xl font-bold text-gray-900 dark:text-white">{sub.used}</span>
                    <span className="text-sm text-gray-400">/ {isUnlimited ? "∞" : sub.limit}</span>
                  </div>
                  {!isUnlimited && <UsageBar used={sub.used} total={sub.limit} color="bg-brand" />}
                </div>

                {/* Dictation */}
                <div className="p-3.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
                  <div className="flex items-center gap-2 mb-2">
                    <Mic className="h-4 w-4 text-violet-500" />
                    <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t("account.dictation_usage")}</span>
                  </div>
                  <div className="flex items-baseline gap-1 mb-2">
                    <span className="text-2xl font-bold text-gray-900 dark:text-white">{sub.dictation.usedMinutes}</span>
                    <span className="text-sm text-gray-400">/ {isUnlimited ? "∞" : `${sub.dictation.limitMinutes} min`}</span>
                  </div>
                  {!isUnlimited && <UsageBar used={sub.dictation.usedMinutes} total={sub.dictation.limitMinutes} color="bg-violet-500" />}
                </div>
              </div>

              {/* Pending plan change */}
              {sub.pendingPlan && sub.pendingPlanEffectiveDate && (
                <div className="mt-4 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20">
                  <div className="flex items-start gap-2">
                    <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        {sub.pendingPlan === "free"
                          ? <span className="font-semibold">{t("account.pending_cancellation")}</span>
                          : <>{t("account.pending_change")}:{" "}<span className="font-semibold">{PLANS[sub.pendingPlan]?.label}</span></>}
                      </p>
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                        {sub.pendingPlan === "free"
                          ? <>{t("account.access_until")}: {formatDate(sub.pendingPlanEffectiveDate)}</>
                          : <>{t("account.effective_date")}: {formatDate(sub.pendingPlanEffectiveDate)}</>}
                      </p>
                    </div>
                    {!BILLING_PAUSED && <button
                      type="button"
                      onClick={cancelPendingPlan}
                      className="text-amber-500 hover:text-amber-700 dark:hover:text-amber-300 shrink-0"
                      title={t("account.cancel_pending")}
                    >
                      <X className="h-4 w-4" />
                    </button>}
                  </div>
                </div>
              )}

              {planMsg && (
                <p className={`mt-3 text-xs ${planMsg.ok ? "text-green-600" : "text-red-500"}`}>
                  {planMsg.ok ? <Check className="inline h-3 w-3 mr-1" /> : <AlertTriangle className="inline h-3 w-3 mr-1" />}
                  {planMsg.text}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Billing & Payment */}
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-purple-500/10 flex items-center justify-center">
                    <CreditCard className="h-5 w-5 text-purple-500" />
                  </div>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{t("account.billing_payment")}</span>
                </div>
                {!BILLING_PAUSED && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs gap-1.5"
                  onClick={openBillingPortal}
                  disabled={portalLoading}
                >
                  {portalLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <>
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t("account.manage_payment")}
                    </>
                  )}
                </Button>
                )}
              </div>

              {/* Payment method + next charge row */}
              {billingLoading ? (
                <div className="flex justify-center py-3">
                  <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Card on file */}
                  <div className="p-3.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
                    <div className="flex items-center gap-2 mb-2">
                      <CreditCard className="h-4 w-4 text-purple-500" />
                      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t("account.card_on_file")}</span>
                    </div>
                    {billing?.paymentMethod ? (
                      <div>
                        <p className="text-sm font-semibold text-gray-900 dark:text-white">
                          {CARD_BRANDS[billing.paymentMethod.brand] || billing.paymentMethod.brand.toUpperCase()} •••• {billing.paymentMethod.last4}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {t("account.expires")} {String(billing.paymentMethod.expMonth).padStart(2, "0")}/{billing.paymentMethod.expYear}
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-sm text-gray-400 dark:text-gray-500">{t("account.no_payment_method")}</p>
                        {!BILLING_PAUSED && <button
                          type="button"
                          onClick={openBillingPortal}
                          className="text-xs text-brand hover:underline mt-1"
                        >
                          {t("account.add_payment_method")}
                        </button>}
                      </div>
                    )}
                  </div>

                  {/* Next charge */}
                  <div className="p-3.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
                    <div className="flex items-center gap-2 mb-2">
                      <CalendarClock className="h-4 w-4 text-purple-500" />
                      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t("account.next_charge")}</span>
                    </div>
                    {billing?.nextInvoice ? (
                      <div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">
                          {billing.nextInvoice.currency === "usd" ? "$" : billing.nextInvoice.currency.toUpperCase() + " "}
                          {billing.nextInvoice.amountDue.toFixed(2)}
                          {billing.nextInvoice.currency === "usd" && <PriceTooltip usd={billing.nextInvoice.amountDue} />}
                        </p>
                        {billing.nextInvoice.dueDate && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            {t("account.on_date").replace("{date}", formatDate(billing.nextInvoice.dueDate))}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 dark:text-gray-400">{BILLING_PAUSED ? t("account.no_charge") : "—"}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Invoice history */}
              {!billingLoading && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Receipt className="h-4 w-4 text-gray-400" />
                      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t("account.invoices")}</span>
                    </div>
                    {!BILLING_PAUSED && billing && billing.invoices.length > 0 && (
                      <button
                        type="button"
                        onClick={openBillingPortal}
                        className="text-[11px] text-brand hover:underline flex items-center gap-1"
                      >
                        {t("account.view_all_invoices")}
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {billing && billing.invoices.length > 0 ? (
                    <div className="space-y-1.5">
                      {billing.invoices.slice(0, 5).map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between p-2.5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/30"
                        >
                          <div className="flex items-center gap-3">
                            <FileText className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                            <div>
                              <p className="text-xs font-medium text-gray-900 dark:text-white">
                                {inv.currency === "usd" ? "$" : inv.currency.toUpperCase() + " "}
                                {inv.amount.toFixed(2)}
                                {inv.currency === "usd" && <PriceTooltip usd={inv.amount} />}
                              </p>
                              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                {formatDate(inv.date)}
                              </p>
                            </div>
                          </div>
                          {inv.pdf && (
                            <a
                              href={inv.pdf}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-[11px] text-brand hover:underline shrink-0"
                            >
                              <Download className="h-3 w-3" />
                              PDF
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400 dark:text-gray-500 py-2">{t("account.no_invoices")}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-sm text-gray-400">{t("account.sub_error")}</p>
      )}

      {/* Security */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-10 w-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
              <Lock className="h-5 w-5 text-amber-500" />
            </div>
            <div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">{t("account.change_password")}</span>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t("account.pw_min_length")}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              type="password"
              placeholder={t("account.current_password")}
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              className="h-9 text-sm"
            />
            <Input
              type="password"
              placeholder={t("account.new_password")}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="h-9 text-sm"
            />
            <Input
              type="password"
              placeholder={t("account.confirm_password")}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              className="h-9 text-sm"
            />
          </div>
          {pwMsg && (
            <p className={`mt-2 text-xs ${pwMsg.ok ? "text-green-600" : "text-red-500"}`}>
              {pwMsg.ok ? <Check className="inline h-3 w-3 mr-1" /> : <AlertTriangle className="inline h-3 w-3 mr-1" />}
              {pwMsg.text}
            </p>
          )}
          <Button
            size="sm"
            className="mt-3 text-xs"
            onClick={handlePasswordChange}
            disabled={pwLoading || !currentPw || !newPw || !confirmPw}
          >
            {pwLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("account.update_password")}
          </Button>
        </CardContent>
      </Card>

      {/* Danger zone */}
      <Card className="border-red-200 dark:border-red-800">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-red-500/10 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5 text-red-500" />
            </div>
            <div>
              <span className="text-sm font-semibold text-red-600 dark:text-red-400">{t("account.danger_zone")}</span>
            </div>
          </div>

          {/* Cancel subscription - only show if on a paid plan and no pending downgrade to free */}
          {sub && sub.plan !== "free" && sub.pendingPlan !== "free" && (
            <div className="flex items-center justify-between p-3.5 rounded-lg border border-red-100 dark:border-red-900 bg-red-50/50 dark:bg-red-900/20">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{t("account.cancel_subscription")}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t("account.cancel_sub_warning")}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 text-xs border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:text-red-400 dark:hover:bg-red-900/30"
                onClick={() => setCancelSubOpen(true)}
              >
                {t("account.cancel_subscription")}
              </Button>
            </div>
          )}

          {/* Delete account - always visible */}
          <div className="flex items-center justify-between p-3.5 rounded-lg border border-red-100 dark:border-red-900 bg-red-50/50 dark:bg-red-900/20">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">{t("account.delete_account")}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t("account.delete_warning")}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 text-xs border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:text-red-400 dark:hover:bg-red-900/30"
              onClick={() => { setDeleteConfirmEmail(""); setDeleteAccountOpen(true); }}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              {t("account.delete_account")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Cancel subscription dialog */}
      <Dialog open={cancelSubOpen} onOpenChange={setCancelSubOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-500" />
              {t("account.cancel_subscription")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t("account.cancel_sub_warning")}
          </p>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="ghost" size="sm" className="text-xs">{t("cancel")}</Button>
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              className="text-xs"
              onClick={handleCancelSubscription}
              disabled={cancelSubLoading}
            >
              {cancelSubLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("account.cancel_sub_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete account dialog */}
      <Dialog open={deleteAccountOpen} onOpenChange={setDeleteAccountOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-500" />
              {t("account.delete_account")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {t("account.delete_warning")}
            </p>
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400 mb-1 block">
                {t("account.delete_confirm_email")}
              </label>
              <Input
                type="email"
                value={deleteConfirmEmail}
                onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                placeholder={userEmail}
                className="h-9 text-sm"
              />
            </div>
            {deleteAccountError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">{deleteAccountError}</p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="ghost" size="sm" className="text-xs">{t("cancel")}</Button>
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              className="text-xs"
              onClick={handleDeleteAccount}
              disabled={deleteAccountLoading || deleteConfirmEmail !== userEmail}
            >
              {deleteAccountLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("account.delete_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Signed legal documents */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-10 w-10 rounded-xl bg-brand/10 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-brand" />
            </div>
            <div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">{t("account.signed_docs")}</span>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t("account.signed_docs_desc")}</p>
            </div>
          </div>
          {consentLoading ? (
            <div className="flex justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-gray-400" /></div>
          ) : consentRecords.length === 0 ? (
            <p className="text-xs text-gray-400 text-center py-3">{t("account.no_signed_docs")}</p>
          ) : (
            <div className="space-y-2">
              {consentRecords.map((rec) => {
                const DOC_ICONS_MAP: Record<string, typeof FileText> = {
                  terms_of_use: FileText,
                  privacy_policy: Lock,
                  data_processing: ShieldCheck,
                  ai_disclaimer: Brain,
                };
                const Icon = DOC_ICONS_MAP[rec.document_type] || FileText;
                return (
                  <div
                    key={rec.document_type}
                    className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50"
                  >
                    <Icon className="h-4 w-4 text-brand shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-900 dark:text-white">
                        {t(`consent.doc.${rec.document_type}`)}
                      </p>
                      <p className="text-[10px] text-gray-400">
                        {t("account.signed_on")} {new Date(rec.accepted_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · v{rec.document_version}
                      </p>
                    </div>
                    <a
                      href={`/legal/doc/${rec.document_type}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-brand hover:underline flex items-center gap-1 shrink-0"
                    >
                      {t("account.view_document")}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Change plan dialog */}
      <Dialog open={changePlanOpen} onOpenChange={setChangePlanOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">{t("account.change_plan")}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-gray-500">
            {t("account.plan_change_info")}
          </p>
          <div className="space-y-2">
            {planKeys.map((key) => {
              const plan = PLANS[key];
              const isCurrent = sub?.plan === key;
              const isPending = sub?.pendingPlan === key;
              const isSelected = selectedPlan === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => !isCurrent && !isPending && setSelectedPlan(key)}
                  disabled={isCurrent || isPending}
                  className={`w-full text-left p-3.5 rounded-lg border transition-all ${
                    isSelected
                      ? "border-brand bg-brand/5 ring-1 ring-brand"
                      : isCurrent
                        ? "border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 opacity-60"
                        : "border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">{plan.label}</span>
                    <span className="text-sm text-gray-600 dark:text-gray-400">
                      {plan.price === 0 ? t("account.free") : <>{CURRENCY}{plan.price}/{t("account.month")}<PriceTooltip usd={plan.price} /></>}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 space-x-3">
                    <span>{plan.reports} {t("account.reports")}</span>
                    <span>{plan.dictationMinutes} min {t("account.dictation")}</span>
                  </div>
                  {isCurrent && (
                    <Badge variant="secondary" className="text-[9px] mt-1.5">{t("account.current")}</Badge>
                  )}
                  {isPending && (
                    <Badge variant="outline" className="text-[9px] mt-1.5 border-amber-400 text-amber-600">{t("account.pending")}</Badge>
                  )}
                </button>
              );
            })}
          </div>
          {planMsg && (
            <div className={`flex items-start gap-2 text-xs p-3 rounded-lg ${planMsg.ok ? "bg-green-500/10 border border-green-500/20 text-green-600 dark:text-green-400" : "bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400"}`}>
              {planMsg.ok ? <Check className="h-3.5 w-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />}
              <span>{planMsg.text}</span>
            </div>
          )}
          {sub?.nextPeriodDate && !planMsg && (
            <p className="text-[11px] text-gray-400 flex items-center gap-1">
              <CalendarClock className="h-3 w-3" />
              {t("account.change_effective")}: {formatDate(sub.nextPeriodDate)}
            </p>
          )}
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="ghost" size="sm" className="text-xs">{t("cancel")}</Button>
            </DialogClose>
            <Button
              size="sm"
              className="text-xs"
              onClick={handlePlanChange}
              disabled={!selectedPlan || planChangeLoading}
            >
              {planChangeLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("account.confirm_change")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function PasswordSection() {
  const t = useT();
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleChange = useCallback(async () => {
    setMsg(null);
    if (newPw.length < 6) { setMsg({ ok: false, text: t("account.pw_min_length") }); return; }
    if (newPw !== confirmPw) { setMsg({ ok: false, text: t("account.pw_mismatch") }); return; }
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: (await supabase.auth.getUser()).data.user?.email || "",
        password: currentPw,
      });
      if (signInError) { setMsg({ ok: false, text: t("account.pw_current_wrong") }); setLoading(false); return; }
      const { error } = await supabase.auth.updateUser({ password: newPw });
      if (error) { setMsg({ ok: false, text: error.message }); }
      else { setMsg({ ok: true, text: t("account.pw_changed") }); setCurrentPw(""); setNewPw(""); setConfirmPw(""); }
    } catch { setMsg({ ok: false, text: t("gen_error") }); }
    setLoading(false);
  }, [currentPw, newPw, confirmPw, t]);

  return (
    <div>
      <h4 className="text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
        <Lock className="h-3.5 w-3.5" />
        {t("account.change_password")}
      </h4>
      <div className="space-y-2">
        <Input type="password" placeholder={t("account.current_password")} value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className="h-8 text-xs" />
        <Input type="password" placeholder={t("account.new_password")} value={newPw} onChange={(e) => setNewPw(e.target.value)} className="h-8 text-xs" />
        <Input type="password" placeholder={t("account.confirm_password")} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className="h-8 text-xs" />
        {msg && (
          <p className={`text-[11px] ${msg.ok ? "text-green-600" : "text-red-500"}`}>
            {msg.ok ? <Check className="inline h-3 w-3 mr-1" /> : <AlertTriangle className="inline h-3 w-3 mr-1" />}
            {msg.text}
          </p>
        )}
        <Button size="sm" className="text-xs w-full" onClick={handleChange} disabled={loading || !currentPw || !newPw || !confirmPw}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("account.update_password")}
        </Button>
      </div>
    </div>
  );
}
