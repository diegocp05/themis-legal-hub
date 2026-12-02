import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, Download, Eye, EyeOff, Images, Pencil, Plus, Search, Star, Trash2, UsersRound } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { money } from "@/lib/catalog";
import { type EventCategory, type EventRow, eventCategories, formatDateTime, formatEventDays, slugify } from "@/lib/data";
import { EventPhotos } from "./event-photos";
import { ErrorNote, Field, ImageInput, Panel, Toggle, inputClass } from "./form";

type EventWithPrice = EventRow & { price?: number | null };
type AdminEvent = EventWithPrice & { registrations: { count: number }[] };

function useAdminEvents() {
  return useQuery({
    queryKey: ["admin", "events"],
    queryFn: async () => {
      const { data, error } = await supabase.from("events").select("*, registrations(count)").order("starts_at", { ascending: false });
      if (error) throw error;
      return data as AdminEvent[];
    },
  });
}

export function EventsAdmin() {
  const { data: events = [], isLoading } = useAdminEvents();
  const [form, setForm] = useState<{ mode: "new" } | { mode: "edit"; event: EventWithPrice } | null>(null);
  const [attendees, setAttendees] = useState<EventWithPrice | null>(null);
  const [gallery, setGallery] = useState<EventWithPrice | null>(null);
  const { data: photoRows = [] } = useQuery({
    queryKey: ["admin", "event-photos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("event_photos").select("event_id");
      if (error) throw error;
      return data;
    },
  });
  const queryClient = useQueryClient();

  if (attendees) return <Attendees event={attendees} onBack={() => setAttendees(null)} />;
  if (gallery) return <EventPhotos event={gallery} onBack={() => setGallery(null)} />;

  const remove = async (e: EventWithPrice) => {
    if (!window.confirm(`Excluir "${e.title}"? As inscrições e as fotos deste evento também serão apagadas.`)) return;
    await supabase.from("events").delete().eq("id", e.id);
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    queryClient.invalidateQueries({ queryKey: ["events"] });
  };

  return (
    <Panel
      title="Eventos"
      subtitle="Divulgue eventos, defina inscrições gratuitas ou pagas e controle presenças e pagamentos."
      action={
        <Button onClick={() => setForm({ mode: "new" })}>
          <Plus /> Novo evento
        </Button>
      }
    >
      {form && <EventForm key={form.mode === "edit" ? form.event.id : "new"} initial={form.mode === "edit" ? form.event : null} onDone={() => setForm(null)} />}
      <ul className="divide-y divide-border">
        {isLoading && (
          <li className="p-6">
            <div className="h-12 animate-pulse rounded-lg bg-muted" />
          </li>
        )}
        {events.map((e) => {
          const count = e.registrations[0]?.count ?? 0;
          const photoCount = photoRows.filter((photo) => photo.event_id === e.id).length;
          const price = Number(e.price ?? 0);
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap sm:gap-4 sm:px-5">
              {e.image_url ? (
                <img src={e.image_url} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <CalendarDays size={20} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate font-bold">
                  {e.featured && <Star size={14} className="shrink-0 fill-gold text-gold" />}
                  {e.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatEventDays(e)} · {count}
                  {e.capacity ? `/${e.capacity}` : ""} inscritos · {price > 0 ? money(price) : "Gratuito"}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      e.published ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {e.published ? <Eye size={11} /> : <EyeOff size={11} />}
                    {e.published ? "Publicado" : "Rascunho"}
                  </span>
                  <span className="rounded-full bg-navy-soft px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                    {price > 0 ? `Pago · ${money(price)}` : "Gratuito"}
                  </span>
                  {!e.registration_open && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">Inscrições fechadas</span>
                  )}
                </div>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => setGallery(e)}>
                  <Images size={16} /> Fotos{photoCount ? ` · ${photoCount}` : ""}
                </Button>
                <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => setAttendees(e)}>
                  <UsersRound size={16} /> Inscritos
                </Button>
                <Button variant="outline" size="icon" onClick={() => setForm({ mode: "edit", event: e })} aria-label={`Editar ${e.title}`}>
                  <Pencil size={16} />
                </Button>
                <Button variant="ghost" size="icon" className="text-destructive" onClick={() => remove(e)} aria-label={`Excluir ${e.title}`}>
                  <Trash2 size={16} />
                </Button>
              </div>
            </li>
          );
        })}
        {!isLoading && events.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Nenhum evento cadastrado.</li>}
      </ul>
    </Panel>
  );
}

const toLocalInput = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : "");
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

function EventForm({ initial, onDone }: { initial: EventWithPrice | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { data: schedule } = useQuery({
    queryKey: ["admin", "schedule", initial?.id],
    enabled: !!initial,
    queryFn: async () => {
      const { data } = await supabase.from("event_schedule").select("*").eq("event_id", initial!.id).order("sort_order");
      return data ?? [];
    },
  });
  const [v, setV] = useState({
    title: initial?.title ?? "",
    slug: initial?.slug ?? "",
    summary: initial?.summary ?? "",
    description: initial?.description ?? "",
    location: initial?.location ?? "",
    starts_at: toLocalInput(initial?.starts_at ?? null),
    ends_at: toLocalInput(initial?.ends_at ?? null),
    capacity: initial?.capacity?.toString() ?? "",
    price: initial?.price ? Number(initial.price).toFixed(2).replace(".", ",") : "0,00",
    image_url: initial?.image_url ?? null,
    published: initial?.published ?? false,
    featured: initial?.featured ?? false,
    registration_open: initial?.registration_open ?? true,
    category: initial?.category ?? ("faculdade" as EventCategory),
    registration_closes_at: toLocalInput(initial?.registration_closes_at ?? null),
  });
  const [scheduleText, setScheduleText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scheduleValue = scheduleText ?? (schedule ?? []).map((s) => s.label).join("\n");
  const set = <K extends keyof typeof v>(key: K, value: (typeof v)[K]) => setV((cur) => ({ ...cur, [key]: value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = v.price.trim() ? Number.parseFloat(v.price.replace(/\./g, "").replace(",", ".")) : 0;
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return setError("Informe um valor válido para a inscrição (ex.: 0,00 para gratuito ou 25,00).");
    }

    setBusy(true);
    setError("");
    const payload = {
      category: v.category,
      registration_closes_at: fromLocalInput(v.registration_closes_at),
      certificate_enabled: false,
      certificate_complementary_hours: null,
      certificate_mandatory_hours: null,
      certificate_hours: null,
      price: parsedPrice,
      title: v.title.trim(),
      slug: slugify(v.slug || v.title),
      summary: v.summary.trim() || null,
      description: v.description.trim() || null,
      location: v.location.trim() || null,
      starts_at: fromLocalInput(v.starts_at)!,
      ends_at: fromLocalInput(v.ends_at),
      capacity: v.capacity ? Number.parseInt(v.capacity, 10) : null,
      image_url: v.image_url,
      published: v.published,
      featured: v.featured,
      registration_open: v.registration_open,
    };
    const res = initial
      ? await supabase.from("events").update(payload as any).eq("id", initial.id).select("id").single()
      : await supabase.from("events").insert(payload as any).select("id").single();
    if (res.error) {
      setBusy(false);
      return setError(
        res.error.code === "23505"
          ? "Já existe um evento com esse endereço (slug)."
          : res.error.code === "23514"
          ? "Confira as datas: o término deve ser depois do início."
          : "Não foi possível salvar o evento."
      );
    }
    if (scheduleText !== null) {
      const eventId = res.data.id;
      await supabase.from("event_schedule").delete().eq("event_id", eventId);
      const rows = scheduleText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label, i) => ({ event_id: eventId, label, sort_order: i + 1 }));
      if (rows.length) await supabase.from("event_schedule").insert(rows);
    }
    setBusy(false);
    queryClient.invalidateQueries({ queryKey: ["admin"] });
    queryClient.invalidateQueries({ queryKey: ["events"] });
    onDone();
  };

  return (
    <form onSubmit={save} className="grid gap-4 border-b border-border bg-muted/50 p-5 sm:grid-cols-2">
      <Field label="Título">
        <input required value={v.title} onChange={(e) => set("title", e.target.value)} onBlur={() => !v.slug && set("slug", slugify(v.title))} placeholder="Semana Jurídica 2026" className={inputClass} />
      </Field>
      <Field label="Endereço da página" hint={`/eventos/${slugify(v.slug || v.title) || "..."}`}>
        <input value={v.slug} onChange={(e) => set("slug", e.target.value)} placeholder="semana-juridica-2026" className={inputClass} />
      </Field>
      <Field label="Início">
        <input required type="datetime-local" value={v.starts_at} onChange={(e) => set("starts_at", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Término" hint="opcional">
        <input type="datetime-local" value={v.ends_at} onChange={(e) => set("ends_at", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Categoria">
        <select value={v.category} onChange={(e) => set("category", e.target.value as EventCategory)} className={inputClass}>
          {eventCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Valor da inscrição (R$)" hint="deixe 0,00 para evento gratuito">
        <input inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} placeholder="0,00" className={inputClass} />
      </Field>
      <Field label="Local">
        <input value={v.location} onChange={(e) => set("location", e.target.value)} placeholder="Auditório Central" className={inputClass} />
      </Field>
      <Field label="Vagas" hint="deixe vazio para ilimitado">
        <input type="number" min={1} value={v.capacity} onChange={(e) => set("capacity", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Inscrições até" hint="opcional; depois disso o formulário fecha sozinho" className="sm:col-span-2">
        <input type="datetime-local" value={v.registration_closes_at} onChange={(e) => set("registration_closes_at", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Resumo" hint="aparece no destaque da Home" className="sm:col-span-2">
        <input maxLength={200} value={v.summary} onChange={(e) => set("summary", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Descrição" className="sm:col-span-2">
        <textarea rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} className={`${inputClass} h-auto py-2`} />
      </Field>
      <Field label="Programação" hint="um item por linha, ex.: 23 nov · Abertura" className="sm:col-span-2">
        <textarea rows={3} value={scheduleValue} onChange={(e) => setScheduleText(e.target.value)} className={`${inputClass} h-auto py-2`} />
      </Field>
      <ImageInput value={v.image_url} onChange={(url) => set("image_url", url)} folder="events" />
      <div className="grid content-start gap-2.5 pt-1">
        <Toggle label="Publicado no site" checked={v.published} onChange={(x) => set("published", x)} />
        <Toggle label="Inscrições abertas" checked={v.registration_open} onChange={(x) => set("registration_open", x)} />
        <Toggle label="Destaque na Home" checked={v.featured} onChange={(x) => set("featured", x)} />
      </div>
      <ErrorNote text={error} />
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Salvando..." : "Salvar evento"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Attendees({ event, onBack }: { event: EventWithPrice; onBack: () => void }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [payFilter, setPayFilter] = useState<"todos" | "pago" | "pendente">("todos");
  const price = Number(event.price ?? 0);
  const isPaidEvent = price > 0;

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["admin", "registrations", event.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("registrations").select("*").eq("event_id", event.id).order("created_at");
      if (error) throw error;
      return data as Array<(typeof data)[number] & { payment_status?: string }>;
    },
  });

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((r) => {
      const status = r.payment_status === "pago" ? "pago" : "pendente";
      if (isPaidEvent && payFilter !== "todos" && status !== payFilter) return false;
      if (!term) return true;
      return r.full_name.toLowerCase().includes(term) || r.email.includes(term) || r.ra.toLowerCase().includes(term);
    });
  }, [rows, q, payFilter, isPaidEvent]);

  const checkedIn = rows.filter((r) => r.checked_in_at).length;
  const paidCount = rows.filter((r) => r.payment_status === "pago").length;
  const pendingCount = rows.length - paidCount;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin"] });
  };

  const toggleCheckIn = async (id: string, value: boolean) => {
    await supabase.from("registrations").update({ checked_in_at: value ? new Date().toISOString() : null }).eq("id", id);
    refresh();
  };

  const togglePayment = async (id: string, currentStatus?: string) => {
    const next = currentStatus === "pago" ? "pendente" : "pago";
    await supabase.from("registrations").update({ payment_status: next } as any).eq("id", id);
    refresh();
  };

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Remover a inscrição de ${name}?`)) return;
    await supabase.from("registrations").delete().eq("id", id);
    refresh();
  };

  const exportCsv = () => {
    const header = isPaidEvent
      ? ["Nome", "E-mail", "RA", "Inscrito em", "Pagamento", "Presença"]
      : ["Nome", "E-mail", "RA", "Inscrito em", "Presença"];
    const lines = rows.map((r) => {
      const base = [r.full_name, r.email, r.ra, formatDateTime(r.created_at)];
      if (isPaidEvent) base.push(r.payment_status === "pago" ? "Pago" : "Pendente");
      base.push(r.checked_in_at ? "Presente" : "Ausente");
      return base;
    });
    const csv = [header, ...lines].map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `inscritos-${event.slug}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Panel
      title={`Inscritos · ${event.title}`}
      subtitle={`${rows.length}${event.capacity ? ` de ${event.capacity} vagas` : " inscritos"} · ${checkedIn} presença${checkedIn === 1 ? "" : "s"} confirmada${checkedIn === 1 ? "" : "s"}`}
      action={
        <div className="flex gap-2">
          <Button variant="outline" onClick={onBack}>
            <ArrowLeft /> Voltar
          </Button>
          <Button onClick={exportCsv} disabled={!rows.length}>
            <Download /> Exportar CSV
          </Button>
        </div>
      }
    >
      {isPaidEvent && (
        <div className="grid grid-cols-3 gap-3 border-b border-border bg-muted/30 p-4 sm:px-5">
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] font-bold uppercase text-muted-foreground">Valor unitário</p>
            <p className="mt-1 text-lg font-bold">{money(price)}</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] font-bold uppercase text-muted-foreground">Pagos ({paidCount})</p>
            <p className="mt-1 text-lg font-bold text-success">{money(paidCount * price)}</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-[11px] font-bold uppercase text-muted-foreground">Pendentes ({pendingCount})</p>
            <p className="mt-1 text-lg font-bold text-gold">{money(pendingCount * price)}</p>
          </div>
        </div>
      )}

      <div className="space-y-3 border-b border-border p-4 sm:px-5">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, e-mail ou RA" className={`${inputClass} pl-9`} />
        </div>
        {isPaidEvent && (
          <div className="flex gap-2">
            {(["todos", "pago", "pendente"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setPayFilter(f)}
                className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  payFilter === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground"
                }`}
              >
                {f === "todos" ? "Todos" : f === "pago" ? "Pagos" : "Pendentes"}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-5 py-3">Nome</th>
              <th className="px-5 py-3">E-mail</th>
              <th className="px-5 py-3">RA</th>
              {isPaidEvent && <th className="px-5 py-3">Pagamento</th>}
              <th className="px-5 py-3">Presença</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={isPaidEvent ? 6 : 5} className="px-5 py-8">
                  <div className="h-8 animate-pulse rounded bg-muted" />
                </td>
              </tr>
            )}
            {visible.map((r) => {
              const isPaid = r.payment_status === "pago";
              return (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-5 py-4 font-bold">
                    {r.full_name}
                    <p className="text-xs font-normal text-muted-foreground">{formatDateTime(r.created_at)}</p>
                  </td>
                  <td className="px-5 py-4 text-muted-foreground">{r.email}</td>
                  <td className="px-5 py-4 font-mono text-xs font-bold">{r.ra}</td>
                  {isPaidEvent && (
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => togglePayment(r.id, r.payment_status)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
                          isPaid ? "bg-success-soft text-success" : "bg-amber-500/15 text-amber-500 hover:bg-amber-500/25"
                        }`}
                      >
                        {isPaid ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                        {isPaid ? "Pago" : "Confirmar PIX"}
                      </button>
                    </td>
                  )}
                  <td className="px-5 py-4">
                    <Toggle label={r.checked_in_at ? "Presente" : "Ausente"} checked={!!r.checked_in_at} onChange={(x) => toggleCheckIn(r.id, x)} />
                  </td>
                  <td className="px-5 py-4 text-right">
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => remove(r.id, r.full_name)} aria-label={`Remover ${r.full_name}`}>
                      <Trash2 size={16} />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {!isLoading && visible.length === 0 && (
              <tr>
                <td colSpan={isPaidEvent ? 6 : 5} className="px-5 py-8 text-center text-muted-foreground">
                  {rows.length ? "Nenhum inscrito encontrado." : "Ainda não há inscritos neste evento."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}